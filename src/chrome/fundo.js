/* fundo.js — o service worker da extensão Validador de DOI.
 *
 *   1. Alterna dinamicamente o ícone da barra do Chrome com fundo
 *      transparente (cinza escuro no modo claro do navegador; cinza claro
 *      no modo noturno);
 *   2. Abre o painel lateral (Side Panel) persistente entre abas e janelas;
 *   3. Injeta `marcar.js` em todos os frames acessíveis da aba (`allFrames: true`),
 *      cobrindo sites comuns, campos `<textarea>`, Word Online (`officeapps.live.com`),
 *      Google Docs (`<canvas>` com camada de overlay) e visualizadores web;
 *   4. Extrai texto/OCR diretamente de PDFs abertos em abas do navegador
 *      (inclusive PDFs servidos em rotas dinâmicas sem `.pdf` na URL ou no
 *      visualizador interno PDFium do Chrome);
 *   5. Executa em UM ÚNICO PASSO a extração de DOIs, a consulta nas bases de
 *      referência habilitadas pelo usuário (Crossref, DataCite, mEDRA, JaLC,
 *      KISTI) e, quando habilitado nas configurações, a busca de PDFs em
 *      acesso aberto no Unpaywall (`api.unpaywall.org`).
 */

"use strict";

importScripts("nucleo/doi.js", "nucleo/crossref.js", "nucleo/conferencia.js", "pdf.js");

const I = globalThis.VDOI;

const ARQUIVOS = ["nucleo/doi.js", "conteudo/dica.js", "conteudo/marcar.js"];
const ESTILO = ["conteudo/marcas.css"];

const sessoesPorAba = new Map();
const cacheUnpaywall = new Map();
const textosLeitorPdf = new Map(); /* id -> { titulo, texto, abaOrigem } */

/* ─────────────────────────── 1. Ícone adaptativo ao tema do Chrome ── */

async function aplicarIconeTema(escuro) {
  const prefixo = escuro ? "icones/escuro-" : "icones/claro-";
  try {
    await chrome.action.setIcon({
      path: {
        16: prefixo + "16.png",
        32: prefixo + "32.png",
        48: prefixo + "48.png",
        128: prefixo + "128.png",
      },
    });
    await chrome.storage.local.set({ temaEscuroIcone: !!escuro });
  } catch (e) {}
}

async function iniciarObservadorTema() {
  try {
    const g = await chrome.storage.local.get("temaEscuroIcone");
    if (g && typeof g.temaEscuroIcone === "boolean") {
      await aplicarIconeTema(g.temaEscuroIcone);
    }
  } catch (e) {}

  if (!chrome.offscreen) return;
  try {
    if (chrome.offscreen.hasDocument && await chrome.offscreen.hasDocument()) return;
    await chrome.offscreen.createDocument({
      url: "tema-icone.html",
      reasons: ["MATCH_MEDIA"],
      justification: "Detectar modo claro ou noturno do Chrome para alternar o ícone transparente da extensão.",
    });
  } catch (e) { /* documento offscreen já existe ou versão sem suporte */ }
}

iniciarObservadorTema();
chrome.runtime.onStartup.addListener(iniciarObservadorTema);

/* ─────────────────────────── 2. Configurações salvas e sessões por aba ── */

async function lerOpcoesSalvas() {
  let mailto = "";
  let fontes = {
    crossref: true,
    pubmed: true,
    datacite: true,
    medra: true,
    jalc: true,
    kisti: true,
    preprint: true,
    arxiv: false,
    unpaywall: false,
  };
  try {
    if (chrome.storage && chrome.storage.sync) {
      const s = await chrome.storage.sync.get(["mailto", "fontes"]);
      if (s && s.mailto) mailto = String(s.mailto).trim();
      if (s && s.fontes && typeof s.fontes === "object") {
        fontes = Object.assign({}, fontes, s.fontes);
      }
    }
  } catch (e) {}
  try {
    const l = await chrome.storage.local.get(["mailto", "fontes"]);
    if (!mailto && l && l.mailto) mailto = String(l.mailto).trim();
    if (l && l.fontes && typeof l.fontes === "object") {
      fontes = Object.assign({}, fontes, l.fontes);
    }
  } catch (e) {}

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mailto)) {
    fontes.unpaywall = false;
  }
  return { mailto: mailto || undefined, fontes };
}

function obterSessao(abaId, url) {
  let s = sessoesPorAba.get(abaId);
  if (!s || (url && s.url && s.url !== url)) {
    s = {
      url: url || (s && s.url) || "",
      docs: false,
      pdf: false,
      pdfStatus: "",
      leitorId: "",
      ocultas: false,
      n: 0,
      dois: [],
      resultados: new Map(),
      unpaywall: new Map(),
      /* chave do identificador -> texto da referência em que ele apareceu na
       * página. Fica aqui, na memória do service worker, e é descartado com a
       * sessão: serve só para comparar com o registro e nunca vai para a rede. */
      referencias: new Map(),
      consultando: false,
      feitos: 0,
      total: 0,
      fase: "",
      aviso: "",
    };
    sessoesPorAba.set(abaId, s);
  } else if (url) {
    s.url = url;
  }
  return s;
}

function serializarSessao(abaId, s) {
  if (!s) return { abaId, vazia: true };
  return {
    abaId,
    vazia: !s.dois.length && !s.docs && !s.pdf && !s.consultando && !s.aviso && !s.pdfStatus,
    url: s.url,
    docs: s.docs,
    pdf: s.pdf,
    pdfStatus: s.pdfStatus || "",
    leitorId: s.leitorId || "",
    ocultas: !!s.ocultas,
    n: s.n,
    dois: s.dois,
    resultados: Array.from(s.resultados.values()),
    unpaywall: Array.from(s.unpaywall.entries()),
    consultando: s.consultando,
    feitos: s.feitos,
    total: s.total,
    fase: s.fase,
    aviso: s.aviso || "",
  };
}

function avisarPainel(evento) {
  chrome.runtime.sendMessage(evento).catch(() => {});
}

chrome.tabs.onRemoved.addListener((abaId) => {
  sessoesPorAba.delete(abaId);
});

/* O painel é aberto pelo nosso próprio `action.onClicked`, e NÃO por
 * `openPanelOnActionClick: true`.
 *
 * POR QUE A DIFERENÇA IMPORTA
 * Quando `openPanelOnActionClick` é true o Chrome consome o clique no ícone
 * para abrir o painel e não dispara `action.onClicked` — e é justamente o
 * disparo da ação que concede o `activeTab`. Sem `activeTab` a extensão não
 * enxerga nem o endereço da aba (`tab.url` volta vazio) nem consegue injetar
 * `marcar.js`. Como a extensão deixou de pedir `<all_urls>`, abrir o painel
 * por aqui é o que mantém o uso normal funcionando sem permissão nenhuma:
 * você clica no ícone, o Chrome concede a aba, o painel abre e a varredura
 * roda. O preço é que o clique no ícone só abre o painel, não o fecha. */
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: false })
  .catch(() => {});

chrome.action.onClicked.addListener(async (aba) => {
  if (!aba || aba.id == null) return;
  try { await chrome.sidePanel.open({ tabId: aba.id }); } catch (e) {}
});

chrome.runtime.onInstalled.addListener(() => {
  iniciarObservadorTema();
  chrome.contextMenus.create({
    id: "validar-doi",
    title: chrome.i18n.getMessage("menuValidar") || "Validar os DOIs desta página",
    contexts: ["page", "selection"],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, aba) => {
  if (info.menuItemId !== "validar-doi" || !aba) return;
  try { await chrome.sidePanel.open({ tabId: aba.id }); } catch (e) {}
  const op = await lerOpcoesSalvas();
  const r = await validarCompleto(aba.id, aba.url, op);
  avisarPainel({ tipo: "sessao-atualizada", abaId: aba.id, sessao: r });
});

/* ─────────────────────────── 2b. Permissão por site (optional_host_permissions) ── */

/* POR QUE ISTO EXISTE
 * A extensão não pede `<all_urls>` na instalação. O que ela traz de fábrica é:
 *
 *   - `activeTab`, que dá acesso temporário à aba quando VOCÊ aciona a
 *     extensão (clique no ícone da barra ou item do menu de contexto);
 *   - `host_permissions` só para os endereços das bases que ela consulta
 *     (Crossref, DataCite, PubMed, doi.org, mEDRA, JaLC, KISTI, Unpaywall).
 *
 * Isso cobre o uso normal: você abre a página, clica no ícone, a varredura
 * roda. O que NÃO cobre, e por isso precisa de permissão pedida na hora:
 *
 *   - varrer uma aba para a qual você só trocou, sem clicar no ícone de novo
 *     (o painel lateral fica aberto e segue a aba ativa);
 *   - baixar os bytes de um PDF aberto na aba, porque esse `fetch` sai do
 *     service worker e `activeTab` não o alcança;
 *   - entrar em quadros embutidos de outra origem (o editor do Word Online,
 *     por exemplo).
 *
 * Nesses casos o painel mostra um botão que chama `chrome.permissions.request`
 * — que exige gesto do usuário e por isso vive no painel, nunca aqui. */

/* Converte a URL de uma aba no padrão de origem que `chrome.permissions` usa.
 * Devolve null para o que não dá para pedir: `file:`, `chrome:`, `about:`,
 * páginas da própria extensão. */
function origemPadrao(url) {
  try {
    const u = new URL(String(url || ""));
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.origin + "/*";
  } catch (e) {
    return null;
  }
}

/* Já temos permissão concedida para este endereço? Para o que não é http(s)
 * devolve `true`, porque ali o problema nunca é permissão de site. */
async function temAcessoAoSite(url) {
  const org = origemPadrao(url);
  if (!org) return true;
  try {
    return await chrome.permissions.contains({ origins: [org] });
  } catch (e) {
    return false;
  }
}

/* Resposta padrão quando falta permissão para o site da aba. O painel lê
 * `precisaPermissao` e `origem` e desenha o botão de liberar. */
function faltaPermissao(url, motivo, texto) {
  return {
    erro: texto,
    precisaPermissao: true,
    motivo: motivo,
    origem: origemPadrao(url),
  };
}

/* ─────────────────────────── 3. Injeção multi-frame (sites, Word Online, Docs) ── */

function pareceUrlPdf(url) {
  if (!url) return false;
  return /\.pdf(?:$|[?#&])/i.test(url) ||
    (/\/(?:pdf|epdf|article-pdf)\b/i.test(url) && !/\.html?(?:$|[?#])/i.test(url));
}

async function prepararFrames(abaId) {
  try {
    await chrome.scripting.insertCSS({
      target: { tabId: abaId, allFrames: true },
      files: ESTILO,
    });
    const resExec = await chrome.scripting.executeScript({
      target: { tabId: abaId, allFrames: true },
      files: ARQUIVOS,
    });
    const frameIds = (resExec || [])
      .map(r => r && typeof r.frameId === "number" ? r.frameId : null)
      .filter(f => f !== null);
    return { ok: true, frameIds: frameIds.length ? frameIds : [0] };
  } catch (e) {
    try {
      await chrome.scripting.insertCSS({ target: { tabId: abaId }, files: ESTILO });
      await chrome.scripting.executeScript({ target: { tabId: abaId }, files: ARQUIVOS });
      return { ok: true, frameIds: [0] };
    } catch (e2) {
      return {
        ok: false,
        erro: e2 && e2.message ? e2.message : String(e2),
      };
    }
  }
}

function falarFrame(abaId, frameId, msg) {
  return frameId != null
    ? chrome.tabs.sendMessage(abaId, msg, { frameId })
    : chrome.tabs.sendMessage(abaId, msg);
}

async function difundirParaAba(abaId, msg) {
  return chrome.tabs.sendMessage(abaId, msg);
}

/* ─────────────────────────── 4. Extração de PDFs abertos em aba ── */

/* Verifica se a aba atual contém um `<embed type="application/pdf">` ou
 * `contentType === "application/pdf"` (padrão do Chrome quando um servidor
 * entrega um PDF em qualquer URL, mesmo sem `.pdf` no endereço!), e retorna
 * o `src` real do PDF se houver. */
async function detectarPdfEmbutidoNaAba(abaId) {
  try {
    const res = await chrome.scripting.executeScript({
      target: { tabId: abaId },
      func: () => {
        const ct = String(document.contentType || "").toLowerCase();
        const emb = document.querySelector(
          "embed[type='application/pdf'], iframe[src*='.pdf'], object[type='application/pdf']"
        );
        if (ct.includes("pdf")) {
          return { ehPdf: true, url: location.href };
        }
        if (emb) {
          const src = emb.getAttribute("src") || emb.getAttribute("data") || "";
          /* No Chrome PDF Viewer wrapper, o `<embed>` interno usa `about:blank` ou
           * `chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/...`, caso em que
           * o PDF real está na própria `location.href` da aba! */
          if (!src || src === "about:blank" || src.startsWith("chrome-extension://")) {
            return { ehPdf: true, url: location.href };
          }
          try {
            return { ehPdf: true, url: new URL(src, location.href).href };
          } catch (e) {
            return { ehPdf: true, url: location.href };
          }
        }
        return { ehPdf: false, url: "" };
      },
    });
    return (res && res[0] && res[0].result) || { ehPdf: false, url: "" };
  } catch (e) {
    return { ehPdf: false, url: "" };
  }
}

async function analisarPdfAbertoNaAba(abaId, urlPdf, urlSessao) {
  if (!urlPdf || /^(?:chrome|edge|about|chrome-extension):/i.test(urlPdf)) {
    return null;
  }
  try {
    const resp = await fetch(urlPdf, { credentials: "include", cache: "force-cache" });
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    const ct = (resp.headers.get("content-type") || "").toLowerCase();
    const buf = await resp.arrayBuffer();
    const u8 = new Uint8Array(buf, 0, Math.min(32, buf.byteLength));
    const ass = String.fromCharCode.apply(null, u8);
    if (!ct.includes("pdf") && ass.indexOf("%PDF-") < 0) {
      return null; /* Não é um PDF */
    }
    const nomeTitulo = decodeURIComponent((urlPdf.split("/").pop() || "").split(/[?#]/)[0]) || "PDF";
    return processarBufferPdf(abaId, urlSessao || urlPdf, nomeTitulo, buf);
  } catch (e) {
    if (/^file:/i.test(urlPdf)) {
      const s = obterSessao(abaId, urlSessao || urlPdf);
      s.pdf = true;
      s.pdfStatus = "file-bloqueado";
      s.aviso = "";
      return serializarSessao(abaId, s);
    }
    /* Os bytes saem daqui, do service worker, e `activeTab` não cobre `fetch`:
     * sem permissão para este site o pedido falha antes de sair. A conferência
     * vem DEPOIS da tentativa, de propósito — `permissions.contains` não
     * enxerga a concessão temporária do `activeTab`, e checar antes recusaria
     * um pedido que teria funcionado. */
    if (!(await temAcessoAoSite(urlPdf))) {
      return faltaPermissao(urlPdf, "pdf",
        "Para ler o PDF aberto nesta aba a extensão precisa de permissão para este site.");
    }
    return null;
  }
}

async function processarBufferPdf(abaId, urlRef, titulo, arrayBuffer) {
  const extraido = await I.PDF.extrairTextoPdf(arrayBuffer);
  const achados = I.DOI.achar(extraido.texto || "", { remendarQuebras: true });
  const grupos = I.DOI.agrupar(achados);
  const dois = grupos.map(g => g.doi);

  const leitorId = "pdf-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  textosLeitorPdf.set(leitorId, {
    titulo,
    texto: extraido.texto || "",
    abaOrigem: abaId,
  });
  if (textosLeitorPdf.size > 10) {
    const primeiro = textosLeitorPdf.keys().next().value;
    textosLeitorPdf.delete(primeiro);
  }

  const s = obterSessao(abaId, urlRef);
  s.pdf = true;
  s.pdfStatus = extraido.temTexto ? "lido" : "sem-texto";
  s.leitorId = leitorId;
  s.n = achados.length;
  s.dois = dois;
  s.aviso = "";
  return serializarSessao(abaId, s);
}

/* ─────────────────────────── 5. Execução da varredura da aba ── */

async function executarVarredura(abaId, urlAba) {
  /* Página do próprio leitor-pdf da extensão: já tem `marcar.js` carregado */
  if (urlAba && urlAba.startsWith(chrome.runtime.getURL("leitor/"))) {
    const r = await falarFrame(abaId, 0, { tipo: "varrer" }).catch(() => null);
    if (r) {
      const s = obterSessao(abaId, urlAba);
      s.n = r.n || 0;
      s.dois = r.dois || [];
      for (const res of r.resultados || []) {
        s.resultados.set(I.DOI.chave(res.pedido || res.doi), res);
      }
      return serializarSessao(abaId, s);
    }
  }

  /* 1. Verifica primeiro se a aba é um PDF aberto no navegador (wrapper `<embed type="application/pdf">`) */
  const detPdf = await detectarPdfEmbutidoNaAba(abaId);
  if (detPdf.ehPdf) {
    const viaPdf = await analisarPdfAbertoNaAba(abaId, detPdf.url || urlAba, urlAba);
    if (viaPdf) return viaPdf;
  }

  /* 2. Injeta `marcar.js` nos frames da aba */
  const prep = await prepararFrames(abaId);
  if (!prep.ok) {
    /* Se o Chrome recusou injeção (ex.: visualizador PDFium isolado ou URL direta de PDF),
     * tenta ler diretamente os bytes da URL aberta na aba caso seja um PDF! */
    const viaPdf = await analisarPdfAbertoNaAba(abaId, urlAba, urlAba);
    if (viaPdf) return viaPdf;

    /* Sem `activeTab` nem permissão de site o Chrome esconde até o endereço da
     * aba (`tab.url` volta vazio), e aí não há origem para nomear no pedido:
     * o painel oferece liberar todos os sites. */
    if (!urlAba) {
      return faltaPermissao("", "aba",
        "A extensão não tem acesso a esta aba. Clique no ícone dela nesta aba, " +
        "ou libere todos os sites nas configurações.");
    }
    /* Recusa mais comum desde que a extensão deixou de pedir `<all_urls>`:
     * o painel lateral seguiu a aba ativa, mas `activeTab` só vale para a aba
     * em que você acionou a extensão. Ou você clica no ícone de novo, ou
     * libera o site. */
    if (!(await temAcessoAoSite(urlAba))) {
      return faltaPermissao(urlAba, "varredura",
        "Para varrer esta aba sem clicar no ícone da extensão é preciso liberar este site.");
    }

    return {
      erro: "Nesta aba o navegador não permite ler o conteúdo (" + prep.erro + ").",
    };
  }

  /* 3. Varre todos os frames injetados (página principal + iframes como Word Online) */
  const porChave = new Map();
  let totalMarcas = 0;
  let achouDocs = false;
  let aviso = "";
  let enderecoReal = urlAba || "";
  const resultadosExistentes = [];
  const refsDaVarredura = new Map();

  for (const fid of prep.frameIds) {
    const r = await falarFrame(abaId, fid, { tipo: "varrer" }).catch(() => null);
    if (!r) continue;
    if (r.docs) achouDocs = true;
    if (r.aviso && !aviso) aviso = r.aviso;
    if (fid === 0 && r.endereco) enderecoReal = r.endereco;
    for (const [ch, texto] of r.referencias || []) {
      if (ch && texto && !refsDaVarredura.has(ch)) refsDaVarredura.set(ch, texto);
    }
    totalMarcas += r.n || 0;
    for (const d of r.dois || []) {
      const ch = I.DOI.chave(d);
      if (!porChave.has(ch)) porChave.set(ch, d);
    }
    for (const res of r.resultados || []) resultadosExistentes.push(res);
  }

  /* 3b. O endereço da aba também é texto, e às vezes é o único lugar onde o
   *     identificador aparece inteiro. Na página de um artigo do PubMed o
   *     rótulo "PMID:" e o número ficam em elementos diferentes, e nenhum
   *     nó de texto casa sozinho — mas a URL,
   *     https://pubmed.ncbi.nlm.nih.gov/43257855/, casa. O mesmo vale para
   *     https://doi.org/10.1038/... aberto direto na barra de endereço.
   *     Entra sem marca na página: não há nó de texto para sublinhar. */
  for (const a of I.DOI.achar(enderecoReal || "", { remendarQuebras: false })) {
    if (!porChave.has(a.chave)) porChave.set(a.chave, a.doi);
  }

  /* Caso nenhum DOI tenha saído do DOM e a URL da aba seja um PDF */
  if (porChave.size === 0 && pareceUrlPdf(urlAba)) {
    const viaPdf = await analisarPdfAbertoNaAba(abaId, urlAba, urlAba);
    if (viaPdf) return viaPdf;
  }

  const s = obterSessao(abaId, enderecoReal);
  for (const [ch, texto] of refsDaVarredura) s.referencias.set(ch, texto);
  s.docs = achouDocs;
  s.pdf = false;
  s.pdfStatus = "";
  s.ocultas = false;
  s.n = totalMarcas;
  s.dois = Array.from(porChave.values());
  s.aviso = aviso;
  for (const res of resultadosExistentes) {
    s.resultados.set(I.DOI.chave(res.pedido || res.doi), res);
  }
  for (const doi of s.dois) {
    const ch = I.DOI.chave(doi);
    if (s.resultados.has(ch)) {
      difundirParaAba(abaId, { tipo: "resultado", res: s.resultados.get(ch) }).catch(() => {});
    }
  }
  return serializarSessao(abaId, s);
}

async function consultarEstadoAba(abaId, urlAba) {
  if (abaId == null) return { vazia: true };
  let s = sessoesPorAba.get(abaId);

  const vivo = await falarFrame(abaId, 0, { tipo: "estado" }).catch(() => null);
  if (vivo && (vivo.varrido || vivo.docs)) {
    s = obterSessao(abaId, vivo.endereco || urlAba || "");
    s.docs = !!vivo.docs;
    s.ocultas = !!vivo.ocultas;
    if (vivo.varrido && (!s.dois.length || vivo.dois.length >= s.dois.length)) {
      s.n = Math.max(s.n || 0, vivo.n || 0);
      s.dois = vivo.dois || s.dois;
      for (const res of vivo.resultados || []) {
        s.resultados.set(I.DOI.chave(res.pedido || res.doi), res);
      }
    }
    return serializarSessao(abaId, s);
  }

  if (s && urlAba && s.url && s.url !== urlAba) {
    sessoesPorAba.delete(abaId);
    return { abaId, vazia: true };
  }
  return serializarSessao(abaId, s);
}

/* ─────────────────────────── 6. Bases de referência + Unpaywall em 1 passo ── */

/* ─────────────────────────── Conferência do metadado contra o texto citado ──
 *
 * O registro já veio; o texto da referência já está na sessão. Comparar os dois
 * é trabalho local, feito aqui mesmo, e é o que pega o erro que o "existe" não
 * pega: o identificador certo colado na referência errada.
 *
 * Nada é enviado a lugar nenhum para isso. A comparação acontece dentro do
 * service worker, com o que já estava em memória, e o resultado viaja junto do
 * registro para o painel e para a dica na página. */
function anexarConferencia(s, res) {
  if (!s || !res || res.estado !== "ok" || res.conferencia) return res;
  const ch = I.DOI.chave(res.pedido || res.doi);
  const ref = s.referencias && s.referencias.get(ch);
  if (!ref) return res;
  try {
    res.conferencia = I.CONFERENCIA.conferir(ref, res, res.doi || res.pedido);
  } catch (e) {
    /* Comparação é conveniência: se ela falhar, o registro continua valendo. */
  }
  return res;
}

async function conferirBases(dois, op, abaId, urlAba) {
  const o = op || {};
  const fontes = I.CROSSREF.normalizarFontes(o.fontes);
  const temAlgumaBase = fontes.crossref || fontes.pubmed || fontes.datacite || fontes.medra || fontes.jalc || fontes.kisti;
  if (!temAlgumaBase || !dois || !dois.length) return [];

  const s = abaId != null ? obterSessao(abaId, urlAba) : null;
  if (s) {
    s.consultando = true;
    s.feitos = 0;
    s.total = dois.length;
    s.fase = "lote";
  }

  const saida = await I.CROSSREF.conferir(dois, {
    mailto: o.mailto,
    fontes,
    aoProgredir: (fase) => { if (s) s.fase = fase; },
    aoResultado: (res, feitos, total) => {
      const ch = I.DOI.chave(res.pedido || res.doi);
      anexarConferencia(s, res);
      if (s) {
        s.resultados.set(ch, res);
        s.feitos = feitos;
        s.total = total;
      }
      if (abaId != null) {
        difundirParaAba(abaId, { tipo: "resultado", res }).catch(() => {});
      }
      avisarPainel({
        tipo: "progresso-crossref",
        abaId,
        dois: s ? s.dois : dois,
        res,
        feitos,
        total,
        fase: s ? s.fase : "lote",
      });
    },
  });

  /* Resultado que veio do cache não passa por `aoResultado`: a comparação é
   * refeita aqui para todos, e `anexarConferencia` não repete o que já fez. */
  for (const r of saida) anexarConferencia(s, r);
  return saida;
}

async function consultarUnpaywall(doi, email, abaId, chaveSessao) {
  const mail = String(email || "").trim();
  if (!mail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) {
    return {
      estado: "sem-email",
      detalhe: "Informe e salve seu e-mail nas configurações para consultar o Unpaywall.",
    };
  }

  const chDoi = I.DOI.chave(doi);
  const chSes = chaveSessao ? I.DOI.chave(chaveSessao) : chDoi;
  if (cacheUnpaywall.has(chDoi)) {
    const guardado = cacheUnpaywall.get(chDoi);
    if (abaId != null && sessoesPorAba.has(abaId)) {
      sessoesPorAba.get(abaId).unpaywall.set(chSes, guardado);
    }
    return guardado;
  }

  const caminho = String(doi).split("/").map(encodeURIComponent).join("/");
  const endpoint = "https://api.unpaywall.org/v2/" + caminho +
    "?email=" + encodeURIComponent(mail);

  let resp;
  try {
    resp = await fetch(endpoint, {
      headers: { "Accept": "application/json" },
      referrerPolicy: "no-referrer",
      credentials: "omit",
      cache: "no-store",
    });
  } catch (e) {
    return {
      estado: "erro",
      detalhe: "Falha de rede ao consultar o Unpaywall: " +
        (e && e.message ? e.message : String(e)),
    };
  }

  if (resp.status === 404) {
    const r404 = { estado: "fechado", isOa: false, oaStatus: "not_found",
                   detalhe: "DOI não indexado no Unpaywall." };
    cacheUnpaywall.set(chDoi, r404);
    if (abaId != null && sessoesPorAba.has(abaId)) {
      sessoesPorAba.get(abaId).unpaywall.set(chSes, r404);
    }
    return r404;
  }
  if (resp.status === 422 || resp.status === 403) {
    return {
      estado: "erro",
      detalhe: "O Unpaywall recusou o e-mail informado (" + resp.status + "). Verifique o endereço nas configurações.",
    };
  }
  if (!resp.ok) {
    return { estado: "erro", detalhe: "O Unpaywall respondeu HTTP " + resp.status + "." };
  }

  let dados;
  try {
    dados = await resp.json();
  } catch (e) {
    return { estado: "erro", detalhe: "Resposta ilegível do Unpaywall." };
  }

  const melhor = dados && dados.best_oa_location;
  const urlPdf = (melhor && melhor.url_for_pdf) || "";
  const urlLanding = (melhor && melhor.url) || "";
  const urlFinal = urlPdf || urlLanding || "";
  const info = {
    estado: dados && dados.is_oa && urlFinal ? "aberto" : "fechado",
    isOa: !!(dados && dados.is_oa),
    oaStatus: (dados && dados.oa_status) || "closed",
    url: urlFinal,
    urlPdf,
    urlLanding,
    versao: (melhor && melhor.version) || "",
    hospedeiro: (melhor && melhor.host_type) || "",
  };

  cacheUnpaywall.set(chDoi, info);
  if (abaId != null && sessoesPorAba.has(abaId)) {
    sessoesPorAba.get(abaId).unpaywall.set(chSes, info);
  }
  return info;
}

async function consultarUnpaywallLote(dois, email, abaId, urlAba) {
  const mail = String(email || "").trim();
  if (!dois || !dois.length || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return;

  const s = abaId != null ? obterSessao(abaId, urlAba) : null;

  /* Monta a lista de alvos consultáveis no Unpaywall (DOIs diretos + PMIDs que
   * já receberam `doiAssociado` do PubMed E-Summary). */
  const alvos = [];
  for (const id of dois) {
    const ch = I.DOI.chave(id);
    if (I.DOI.ehPmid(id)) {
      const resPm = s && s.resultados.get(ch);
      if (resPm && resPm.doiAssociado) {
        alvos.push({ chSessao: ch, doiAlvo: resPm.doiAssociado });
      }
    } else {
      alvos.push({ chSessao: ch, doiAlvo: id });
    }
  }
  if (!alvos.length) return;

  if (s) {
    s.consultando = true;
    s.fase = "unpaywall";
    s.feitos = 0;
    s.total = alvos.length;
  }

  const CONCORRENCIA = 3;
  let indice = 0;
  let concluidos = 0;

  async function trabalhador() {
    while (indice < alvos.length) {
      const i = indice++;
      const item = alvos[i];
      const info = await consultarUnpaywall(item.doiAlvo, mail, abaId, item.chSessao);
      concluidos++;
      if (s) {
        s.unpaywall.set(item.chSessao, info);
        s.feitos = concluidos;
        s.total = alvos.length;
      }
      avisarPainel({
        tipo: "progresso-crossref",
        abaId,
        dois: s ? s.dois : dois,
        unpaywallPar: [item.chSessao, info],
        feitos: concluidos,
        total: alvos.length,
        fase: "unpaywall",
      });
    }
  }

  const workers = [];
  for (let k = 0; k < Math.min(CONCORRENCIA, alvos.length); k++) {
    workers.push(trabalhador());
  }
  await Promise.all(workers);
}

/* Executa todo o fluxo em um único passo:
 *   1. Acha os DOIs na página / editor / PDF aberto na aba;
 *   2. Consulta as bases de referência habilitadas;
 *   3. Se o Unpaywall estiver habilitado (com e-mail), consulta o Unpaywall. */
async function validarCompleto(abaId, urlAba, op) {
  const varredura = await executarVarredura(abaId, urlAba);
  if (!varredura || varredura.erro) return varredura;

  const s = abaId != null ? obterSessao(abaId, varredura.url || urlAba) : null;
  const dois = (s && s.dois) || varredura.dois || [];
  if (!dois.length) return serializarSessao(abaId, s);

  /* Envia imediatamente a lista de DOIs achados para o painel já desenhar os cartões */
  if (s) {
    s.resultados.clear();
    s.consultando = true;
    avisarPainel({
      tipo: "sessao-atualizada",
      abaId,
      sessao: serializarSessao(abaId, s),
    });
  }

  const opEfetiva = op || (await lerOpcoesSalvas());
  const fts = (opEfetiva && opEfetiva.fontes) || {};

  try {
    await conferirBases(dois, opEfetiva, abaId, varredura.url || urlAba);
    if (fts.unpaywall && opEfetiva.mailto) {
      await consultarUnpaywallLote(dois, opEfetiva.mailto, abaId, varredura.url || urlAba);
    }
  } finally {
    if (s) s.consultando = false;
  }

  return serializarSessao(abaId, s);
}

/* ─────────────────────────── 7. Google Docs (documento inteiro + validação em 1 passo) ── */

async function lerDocs(url, abaId, op) {
  const m = /\/document\/d\/([^/]+)/.exec(url || "");
  if (!m) return { erro: "este endereço não é um documento do Google Docs" };

  const temPermissao = await chrome.permissions.contains({
    origins: ["https://docs.google.com/document/*"],
  });
  if (!temPermissao) {
    return {
      erro: "Para ler o documento inteiro a extensão precisa de permissão para o Google Docs.",
      precisaPermissao: true,
      motivo: "docs",
      origem: "https://docs.google.com/document/*",
    };
  }

  const exportar = "https://docs.google.com/document/d/" + m[1] + "/export?format=txt";
  let texto;
  try {
    const r = await fetch(exportar, { credentials: "include", cache: "no-store" });
    if (!r.ok) {
      return { erro: "o Docs respondeu " + r.status +
        (r.status === 401 || r.status === 403
          ? " — entre na conta que tem acesso a este documento" : "") };
    }
    texto = await r.text();
  } catch (e) {
    return { erro: "não deu para buscar o texto exportado: " +
      (e && e.message ? e.message : String(e)) };
  }

  if (/^\s*<(!doctype|html)/i.test(texto)) {
    return { erro: "o Docs devolveu uma página de login em vez do texto. " +
      "Abra o documento numa aba, confirme que ele carrega, e tente de novo." };
  }

  const achados = I.DOI.achar(texto, { remendarQuebras: true });
  const grupos = I.DOI.agrupar(achados);
  const dois = grupos.map(g => g.doi);
  const palavras = texto.trim() ? texto.trim().split(/\s+/).length : 0;

  if (abaId != null) {
    await prepararFrames(abaId);
    await difundirParaAba(abaId, { tipo: "varrer", doisExtras: dois }).catch(() => {});
    const s = obterSessao(abaId, url);
    s.docs = true;
    s.n = achados.length;
    s.dois = dois;
    s.aviso = "";

    if (dois.length) {
      const opEfetiva = op || (await lerOpcoesSalvas());
      const fts = (opEfetiva && opEfetiva.fontes) || {};
      try {
        await conferirBases(dois, opEfetiva, abaId, url);
        if (fts.unpaywall && opEfetiva.mailto) {
          await consultarUnpaywallLote(dois, opEfetiva.mailto, abaId, url);
        }
      } finally {
        s.consultando = false;
      }
    }
  }

  return { docs: true, n: achados.length, dois, palavras };
}

/* ─────────────────────────── Roteador de mensagens ── */

chrome.runtime.onMessage.addListener((msg, remetente, responder) => {
  (async () => {
    if (!msg || !msg.tipo) { responder({ ok: false }); return; }

    if (msg.tipo === "tema-navegador") {
      await aplicarIconeTema(!!msg.escuro);
      responder({ ok: true });
      return;
    }

    const abaId = msg.abaId != null ? msg.abaId
      : (remetente.tab ? remetente.tab.id : null);

    if (msg.tipo === "dois-descobertos-rolagem") {
      if (abaId != null) {
        const s = obterSessao(abaId, remetente.tab && remetente.tab.url);
        const set = new Set(s.dois.map(d => I.DOI.chave(d)));
        const novos = [];
        for (const d of msg.dois || []) {
          const ch = I.DOI.chave(d);
          if (!set.has(ch)) {
            s.dois.push(d);
            set.add(ch);
            novos.push(d);
          }
        }
        s.n = Math.max(s.n || 0, msg.n || 0);
        avisarPainel({
          tipo: "sessao-atualizada",
          abaId,
          sessao: serializarSessao(abaId, s),
        });
        /* Se surgiram DOIs novos durante a rolagem em Docs / Word Online, valida-os automaticamente! */
        if (novos.length && !s.consultando) {
          const opSalvas = await lerOpcoesSalvas();
          try {
            await conferirBases(novos, opSalvas, abaId, s.url);
            if (opSalvas.fontes && opSalvas.fontes.unpaywall && opSalvas.mailto) {
              await consultarUnpaywallLote(novos, opSalvas.mailto, abaId, s.url);
            }
          } finally {
            s.consultando = false;
            avisarPainel({
              tipo: "sessao-atualizada",
              abaId,
              sessao: serializarSessao(abaId, s),
            });
          }
        }
      }
      responder({ ok: true });
      return;
    }

    if (msg.tipo === "obter-texto-leitor") {
      const item = textosLeitorPdf.get(msg.id);
      if (!item) {
        responder({ ok: false, erro: "O texto deste PDF não está mais em memória." });
        return;
      }
      const sOrig = item.abaOrigem != null ? sessoesPorAba.get(item.abaOrigem) : null;
      responder({
        ok: true,
        titulo: item.titulo,
        texto: item.texto,
        resultados: sOrig ? Array.from(sOrig.resultados.values()) : [],
      });
      return;
    }

    if (msg.tipo === "registrar-sessao-leitor") {
      if (abaId != null) {
        const s = obterSessao(abaId, remetente.tab && remetente.tab.url);
        s.n = msg.n || 0;
        s.dois = msg.dois || [];
        s.pdf = false;
        for (const r of msg.resultados || []) {
          s.resultados.set(I.DOI.chave(r.pedido || r.doi), r);
        }
        avisarPainel({
          tipo: "sessao-atualizada",
          abaId,
          sessao: serializarSessao(abaId, s),
        });
      }
      responder({ ok: true });
      return;
    }

    if (msg.tipo === "abrir-leitor-pdf") {
      if (!msg.leitorId || !textosLeitorPdf.has(msg.leitorId)) {
        responder({ ok: false, erro: "Valide a aba do PDF primeiro." });
        return;
      }
      const urlLeitor = chrome.runtime.getURL("leitor/leitor-pdf.html?id=" + encodeURIComponent(msg.leitorId));
      const novaAba = await chrome.tabs.create({ url: urlLeitor });
      responder({ ok: true, abaId: novaAba.id });
      return;
    }

    if (msg.tipo === "estado-aba") {
      responder(await consultarEstadoAba(abaId, msg.url));
      return;
    }
    if (msg.tipo === "validar-completo") {
      responder(await validarCompleto(abaId, msg.url, msg.op));
      return;
    }
    if (msg.tipo === "varrer") {
      responder(await executarVarredura(abaId, msg.url));
      return;
    }
    if (msg.tipo === "conferir") {
      try {
        responder(await conferirBases(msg.dois || [], msg.op || {}, abaId, msg.url));
      } finally {
        const s = abaId != null ? sessoesPorAba.get(abaId) : null;
        if (s) s.consultando = false;
      }
      return;
    }
    if (msg.tipo === "unpaywall") {
      responder(await consultarUnpaywall(msg.doi, msg.email, abaId, msg.chaveSessao));
      return;
    }
    if (msg.tipo === "docs") {
      responder(await lerDocs(msg.url, abaId, msg.op));
      return;
    }
    if (msg.tipo === "visibilidade-marcas") {
      const ocultar = !!msg.ocultar;
      if (abaId != null && sessoesPorAba.has(abaId)) {
        sessoesPorAba.get(abaId).ocultas = ocultar;
      }
      responder(await difundirParaAba(abaId, { tipo: "visibilidade-marcas", ocultar }).catch(() => ({ ok: false })));
      return;
    }
    if (msg.tipo === "limpar") {
      if (abaId != null) sessoesPorAba.delete(abaId);
      responder(await difundirParaAba(abaId, { tipo: "limpar" }).catch(() => ({ ok: false })));
      return;
    }
    responder({ erro: "mensagem desconhecida: " + msg.tipo });
  })();
  return true;
});
