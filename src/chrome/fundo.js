/* fundo.js — o service worker da extensão Validador de DOI.
 *
 *   1. Alterna dinamicamente o ícone da barra do Chrome com fundo
 *      transparente (cinza escuro no modo claro do navegador; cinza claro
 *      no modo noturno);
 *   2. Abre o painel lateral (Side Panel) persistente entre abas e janelas;
 *   3. Injeta `marcar.js` em todos os frames acessíveis da aba (`allFrames: true`),
 *      cobrindo sites comuns, campos `<textarea>`, Word Online (que roda em
 *      iframe `officeapps.live.com`), Google Docs (`<canvas>` com camada de
 *      overlay + exportação opcional do texto completo) e visualizadores web
 *      de PDF;
 *   4. Extrai texto/OCR de PDFs abertos no PDFium do Chrome (`pdf.js`) e
 *      oferece visualização com marcas e tooltips em `leitor/leitor-pdf.html`;
 *   5. Consulta Crossref, DataCite, mEDRA, JaLC e KISTI (via `nucleo/crossref.js`)
 *      e versões em acesso aberto no Unpaywall (`api.unpaywall.org`).
 */

"use strict";

importScripts("nucleo/doi.js", "nucleo/crossref.js", "pdf.js");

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

/* ─────────────────────────── 2. Sessões por aba e painel lateral ── */

function obterSessao(abaId, url) {
  let s = sessoesPorAba.get(abaId);
  if (!s || (url && s.url && s.url !== url)) {
    s = {
      url: url || (s && s.url) || "",
      docs: false,
      pdf: false,
      leitorId: "",
      n: 0,
      dois: [],
      resultados: new Map(),
      unpaywall: new Map(),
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
    vazia: !s.dois.length && !s.docs && !s.pdf && !s.consultando && !s.aviso,
    url: s.url,
    docs: s.docs,
    pdf: s.pdf,
    leitorId: s.leitorId || "",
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

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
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
  const r = await executarVarredura(aba.id, aba.url);
  avisarPainel({ tipo: "sessao-atualizada", abaId: aba.id, sessao: r });
});

/* ─────────────────────────── 3. Injeção multi-frame (sites, Word Online, Docs) ── */

function pareceUrlPdf(url) {
  if (!url) return false;
  return /\.pdf(?:$|[?#&])/i.test(url) ||
    /\/(?:pdf|epdf)\//i.test(url) && !/html/i.test(url);
}

/* Lista os frames da aba onde nosso script está vivo (ou injeta em todos os
 * frames permitidos pela permissão activeTab, alcançando inclusive o iframe
 * `officeapps.live.com` do Word Online!). */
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
    /* Tenta ao menos o frame principal (0) */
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
  /* Manda para o frame 0 e, se webNavigation/executeScript tiver subframes,
   * broadcast via tabs.sendMessage sem frameId entrega a todos os ouvintes da aba! */
  return chrome.tabs.sendMessage(abaId, msg);
}

/* ─────────────────────────── 4. Leitura de PDFs com OCR / camada de texto ── */

async function analisarPdfPorUrl(abaId, urlPdf) {
  /* Tenta ler os bytes do PDF diretamente da URL da aba ativa (funciona para
   * PDFs `https://` públicos ou autenticados na sessão, e para `file://` se o
   * usuário habilitou "Permitir acesso a URLs de arquivo" em chrome://extensions). */
  try {
    const resp = await fetch(urlPdf, { credentials: "include", cache: "force-cache" });
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    const ct = (resp.headers.get("content-type") || "").toLowerCase();
    const buf = await resp.arrayBuffer();
    const u8 = new Uint8Array(buf, 0, Math.min(16, buf.byteLength));
    const ass = String.fromCharCode.apply(null, u8);
    if (!ct.includes("pdf") && ass.indexOf("%PDF-") < 0) {
      return null; /* Não era PDF binário */
    }
    return processarBufferPdf(abaId, urlPdf, urlPdf.split("/").pop().split("?")[0] || "Documento PDF", buf);
  } catch (e) {
    /* Exemplo: `file://` sem a chave "Permitir acesso a URLs de arquivo" marcada */
    const s = obterSessao(abaId, urlPdf);
    s.pdf = true;
    s.aviso = "O Chrome bloqueou a leitura direta deste PDF pelo visualizador interno. " +
      "Selecione o arquivo PDF no botão “Abrir PDF local com tooltips” abaixo (ou ative " +
      "“Permitir acesso a URLs de arquivo” nas opções da extensão em chrome://extensions).";
    return serializarSessao(abaId, s);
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
  /* Limita o cache em memória aos últimos 10 PDFs abertos */
  if (textosLeitorPdf.size > 10) {
    const primeiro = textosLeitorPdf.keys().next().value;
    textosLeitorPdf.delete(primeiro);
  }

  const s = obterSessao(abaId, urlRef);
  s.pdf = true;
  s.leitorId = leitorId;
  s.n = achados.length;
  s.dois = dois;
  s.aviso = extraido.temTexto
    ? "PDF lido (" + dois.length + " DOI(s) encontrado(s) na camada de texto/OCR). " +
      "Clique em “Abrir visão com tooltips do PDF” para passar o cursor sobre os DOIs marcados no texto."
    : "Este PDF parece conter apenas imagens digitalizadas sem camada de texto/OCR.";
  return serializarSessao(abaId, s);
}

/* ─────────────────────────── 5. Execução da varredura ── */

async function executarVarredura(abaId, urlAba) {
  /* Página do próprio leitor-pdf da extensão: já tem `marcar.js` carregado */
  if (urlAba && urlAba.startsWith(chrome.runtime.getURL("leitor/"))) {
    const r = await falarFrame(abaId, 0, { tipo: "varrer" }).catch(() => null);
    if (r) {
      const s = obterSessao(abaId, urlAba);
      s.n = r.n || 0;
      s.dois = r.dois || [];
      return serializarSessao(abaId, s);
    }
  }

  const prep = await prepararFrames(abaId);
  if (!prep.ok) {
    /* Se o Chrome recusou injeção (ex.: visualizador PDFium nativo de um .pdf),
     * cai automaticamente no extrator de PDF com OCR/texto! */
    if (pareceUrlPdf(urlAba) || /mhjfbmdgcfjbbpaeojofohoefgiehjai|pdf/i.test(prep.erro || "")) {
      const viaPdf = await analisarPdfPorUrl(abaId, urlAba);
      if (viaPdf) return viaPdf;
    }
    return {
      erro: "nesta página o Chrome não deixa injetar scripts (" + prep.erro + "). " +
        "Se for um arquivo PDF, use o botão “Abrir PDF com tooltips” abaixo.",
    };
  }

  /* Varre todos os frames injetados (página principal + iframes como Word Online) */
  const porChave = new Map();
  let totalMarcas = 0;
  let achouDocs = false;
  let aviso = "";
  let enderecoReal = urlAba || "";
  const resultadosExistentes = [];

  for (const fid of prep.frameIds) {
    const r = await falarFrame(abaId, fid, { tipo: "varrer" }).catch(() => null);
    if (!r) continue;
    if (r.docs) achouDocs = true;
    if (r.aviso && !aviso) aviso = r.aviso;
    if (fid === 0 && r.endereco) enderecoReal = r.endereco;
    totalMarcas += r.n || 0;
    for (const d of r.dois || []) {
      const ch = I.DOI.chave(d);
      if (!porChave.has(ch)) porChave.set(ch, d);
    }
    for (const res of r.resultados || []) resultadosExistentes.push(res);
  }

  /* Caso a aba seja um `<embed type="application/pdf">` num wrapper HTML sem DOIs no wrapper */
  if (porChave.size === 0 && pareceUrlPdf(urlAba)) {
    const viaPdf = await analisarPdfPorUrl(abaId, urlAba);
    if (viaPdf) return viaPdf;
  }

  const s = obterSessao(abaId, enderecoReal);
  s.docs = achouDocs;
  s.pdf = false;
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

/* ─────────────────────────── 6. Conferência (Crossref + DataCite + mEDRA + JaLC + KISTI) ── */

async function conferir(dois, op, abaId, urlAba) {
  const s = abaId != null ? obterSessao(abaId, urlAba) : null;
  if (s) {
    s.consultando = true;
    s.feitos = 0;
    s.total = (dois || []).length;
    s.fase = "lote";
  }

  try {
    const lista = await I.CROSSREF.conferir(dois, {
      mailto: op && op.mailto,
      aoProgredir: (fase) => { if (s) s.fase = fase; },
      aoResultado: (res, feitos, total) => {
        const ch = I.DOI.chave(res.pedido || res.doi);
        if (s) {
          s.resultados.set(ch, res);
          s.feitos = feitos;
          s.total = total;
        }
        /* Atualiza os tooltips e marcas em todos os frames da aba (inclusive overlays do Google Docs / Word Online!) */
        if (abaId != null) {
          difundirParaAba(abaId, { tipo: "resultado", res }).catch(() => {});
        }
        avisarPainel({
          tipo: "progresso-crossref",
          abaId,
          res,
          feitos,
          total,
          fase: s ? s.fase : "lote",
        });
      },
    });
    return lista;
  } finally {
    if (s) s.consultando = false;
  }
}

/* ─────────────────────────── 7. Unpaywall ── */

async function consultarUnpaywall(doi, email, abaId) {
  const mail = String(email || "").trim();
  if (!mail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) {
    return {
      estado: "sem-email",
      detalhe: "Informe e salve seu e-mail nas configurações para consultar o Unpaywall.",
    };
  }

  const ch = I.DOI.chave(doi);
  if (cacheUnpaywall.has(ch)) {
    const guardado = cacheUnpaywall.get(ch);
    if (abaId != null && sessoesPorAba.has(abaId)) {
      sessoesPorAba.get(abaId).unpaywall.set(ch, guardado);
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
    cacheUnpaywall.set(ch, r404);
    if (abaId != null && sessoesPorAba.has(abaId)) {
      sessoesPorAba.get(abaId).unpaywall.set(ch, r404);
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

  cacheUnpaywall.set(ch, info);
  if (abaId != null && sessoesPorAba.has(abaId)) {
    sessoesPorAba.get(abaId).unpaywall.set(ch, info);
  }
  return info;
}

/* ─────────────────────────── 8. Google Docs (documento inteiro + overlay) ── */

async function lerDocs(url, abaId) {
  const m = /\/document\/d\/([^/]+)/.exec(url || "");
  if (!m) return { erro: "este endereço não é um documento do Google Docs" };

  const temPermissao = await chrome.permissions.contains({
    origins: ["https://docs.google.com/document/*"],
  });
  if (!temPermissao) return { precisaPermissao: true };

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

  /* Ativa também as marcas e tooltips em overlay na página do Google Docs! */
  if (abaId != null) {
    await prepararFrames(abaId);
    await difundirParaAba(abaId, { tipo: "varrer", doisExtras: dois }).catch(() => {});
    const s = obterSessao(abaId, url);
    s.docs = true;
    s.n = achados.length;
    s.dois = dois;
    s.aviso = "";
  }

  return { docs: true, n: achados.length, dois, palavras };
}

/* ─────────────────────────── roteador de mensagens ── */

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
        for (const d of msg.dois || []) {
          const ch = I.DOI.chave(d);
          if (!set.has(ch)) { s.dois.push(d); set.add(ch); }
        }
        s.n = Math.max(s.n || 0, msg.n || 0);
        avisarPainel({
          tipo: "sessao-atualizada",
          abaId,
          sessao: serializarSessao(abaId, s),
        });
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
        avisarPainel({
          tipo: "sessao-atualizada",
          abaId,
          sessao: serializarSessao(abaId, s),
        });
      }
      responder({ ok: true });
      return;
    }

    if (msg.tipo === "registrar-pdf-local") {
      const leitorId = "pdf-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
      textosLeitorPdf.set(leitorId, {
        titulo: msg.titulo || "PDF local",
        texto: msg.texto || "",
        abaOrigem: abaId,
      });
      const urlLeitor = chrome.runtime.getURL("leitor/leitor-pdf.html?id=" + encodeURIComponent(leitorId));
      const novaAba = await chrome.tabs.create({ url: urlLeitor });
      responder({ ok: true, abaId: novaAba.id, leitorId });
      return;
    }

    if (msg.tipo === "abrir-leitor-pdf") {
      if (!msg.leitorId || !textosLeitorPdf.has(msg.leitorId)) {
        responder({ ok: false, erro: "Reexecute a leitura do PDF primeiro." });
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
    if (msg.tipo === "varrer") {
      responder(await executarVarredura(abaId, msg.url));
      return;
    }
    if (msg.tipo === "conferir") {
      responder(await conferir(msg.dois || [], msg.op || {}, abaId, msg.url));
      return;
    }
    if (msg.tipo === "unpaywall") {
      responder(await consultarUnpaywall(msg.doi, msg.email, abaId));
      return;
    }
    if (msg.tipo === "docs") {
      responder(await lerDocs(msg.url, abaId));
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
