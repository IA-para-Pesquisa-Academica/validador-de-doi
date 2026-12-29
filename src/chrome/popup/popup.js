/* popup.js — o painel lateral do Validador de DOI.
 *
 * Permanece aberto ao trocar de abas e janelas (Side Panel MV3), restaurando
 * a sessão de cada aba; suporta sites, Google Docs, Word Online, textareas e
 * leitura de PDFs com OCR/texto, conferência integrada (Crossref, DataCite,
 * mEDRA, JaLC, KISTI), busca de acesso aberto via Unpaywall (sem abrir aba
 * automaticamente — só quando o usuário clicar no link verde), FAQ integrado
 * no botão `i` e internacionalização em Português, Inglês e Espanhol.
 */

"use strict";

(function () {

const I = globalThis.VDOI;
const $ = (id) => document.getElementById(id);

const E = {
  aba: null,
  urlAba: "",
  dois: [],
  resultado: new Map(),
  unpaywall: new Map(),
  docs: false,
  pdf: false,
  leitorId: "",
  consultando: false,
  email: "",
  idioma: I.I18N.idiomaPadraoNavegador(),
  ultimaSessao: null,
};

function T() {
  return I.I18N.obter(E.idioma);
}

function estados() {
  const t = T();
  return {
    pendente:    { sinal: "?", rotulo: t.estPendente },
    ok:          { sinal: "\u2713", rotulo: t.estOk },
    inexistente: { sinal: "\u2717", rotulo: t.estInexistente },
    erro:        { sinal: "\u2014", rotulo: t.estErro },
  };
}

const enviar = (msg) => chrome.runtime.sendMessage(msg);

async function abaAtual() {
  const [a] = await chrome.tabs.query({ active: true, currentWindow: true });
  return a || null;
}

function plural(n, um, muitos) {
  return n + " " + (n === 1 ? um : muitos);
}

function emailValido(s) {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(s || "").trim());
}

function obraEmUmaLinha(r) {
  const p = [];
  if (r.agencia) p.push(r.agencia);
  if (r.autores && r.autores.length) {
    p.push(r.autores.slice(0, 2).join("; ") + (r.nAutores > 2 ? " et al." : ""));
  }
  if (r.onde) p.push(r.onde);
  if (r.ano) p.push(String(r.ano));
  return p.join(" \u00b7 ");
}

function mostrarProgresso(texto, carregando) {
  const bloco = $("bloco-progresso");
  const sp = $("spinner");
  const p = $("progresso");
  if (!texto && !carregando) {
    bloco.hidden = true;
    sp.hidden = true;
    p.textContent = "";
    return;
  }
  bloco.hidden = false;
  sp.hidden = !carregando;
  p.textContent = texto || "";
}

/* ─────────────────────────── FAQ e i18n ── */

function renderizarFaq() {
  const t = T();
  const alvo = $("faq-lista");
  alvo.textContent = "";
  for (const [pergunta, resposta] of t.faqItens) {
    const det = document.createElement("details");
    const sum = document.createElement("summary");
    sum.textContent = pergunta;
    const p = document.createElement("p");
    p.textContent = resposta;
    det.appendChild(sum);
    det.appendChild(p);
    alvo.appendChild(det);
  }
}

function alternarFaq(forcar) {
  const painel = $("painel-faq");
  const btn = $("btn-faq");
  const abrir = typeof forcar === "boolean" ? forcar : painel.hidden;
  painel.hidden = !abrir;
  btn.setAttribute("aria-expanded", String(abrir));
}

function aplicarIdiomaNaTela() {
  const t = T();
  document.documentElement.lang = E.idioma === "en" ? "en" : (E.idioma === "es" ? "es" : "pt-BR");
  document.title = t.titulo;
  $("t-titulo").textContent = t.titulo;
  $("t-sub").textContent = t.sub;
  $("btn-faq").title = t.btnFaqTitulo;
  $("btn-faq").setAttribute("aria-label", t.btnFaqTitulo);
  $("t-faq-titulo").textContent = t.faqTitulo;
  $("fechar-faq").textContent = t.faqFechar;
  $("t-privacidade").textContent = t.privacidade;
  $("t-config-resumo").textContent = t.configResumo;
  $("t-config-ajuda").textContent = t.configAjuda;
  $("mailto").placeholder = t.emailPlaceholder;
  $("salvar-config").textContent = t.btnSalvar;
  $("varrer").textContent = t.btnVarrer;
  $("limpar").textContent = t.btnLimpar;
  $("t-abrir-pdf").textContent = t.btnAbrirPdf;
  $("rotulo-pdf-local").title = t.btnAbrirPdfTitulo;
  $("ler-docs").textContent = t.btnLerDocs;
  $("abrir-visao-pdf").textContent = t.btnVisaoPdf;
  $("conferir").textContent = t.btnConferir;
  $("copiar").textContent = t.btnCopiar;
  $("t-rodape-fontes").textContent = t.rodapeFontes;
  $("t-projeto-autor").textContent = t.projetoAutor;
  atualizarBadgeEmail(E.email);
  renderizarFaq();
  aplicarSessaoNaTela(E.ultimaSessao);
}

async function definirIdiomaUsuario(novo) {
  E.idioma = I.I18N.normalizarCodigoIdioma(novo);
  $("seletor-idioma").value = E.idioma;
  try {
    await chrome.storage.local.set({ idioma: E.idioma });
    if (chrome.storage.sync) await chrome.storage.sync.set({ idioma: E.idioma });
  } catch (e) {}
  aplicarIdiomaNaTela();
}

/* ─────────────────────────── configurações do usuário ── */

function atualizarBadgeEmail(mail) {
  const b = $("badge-email");
  if (mail && emailValido(mail)) {
    b.textContent = mail;
    b.className = "badge-email ok";
  } else {
    b.textContent = T().semEmail;
    b.className = "badge-email";
  }
}

async function carregarConfiguracoes() {
  let mail = "";
  let idm = "";
  try {
    if (chrome.storage && chrome.storage.sync) {
      const s = await chrome.storage.sync.get(["mailto", "idioma"]);
      if (s && s.mailto) mail = s.mailto;
      if (s && s.idioma) idm = s.idioma;
    }
  } catch (e) {}
  try {
    const l = await chrome.storage.local.get(["mailto", "idioma"]);
    if (!mail && l && l.mailto) mail = l.mailto;
    if (!idm && l && l.idioma) idm = l.idioma;
  } catch (e) {}

  E.email = String(mail || "").trim();
  E.idioma = idm ? I.I18N.normalizarCodigoIdioma(idm) : I.I18N.idiomaPadraoNavegador();
  $("mailto").value = E.email;
  $("seletor-idioma").value = E.idioma;
}

async function salvarConfiguracoes(silencioso) {
  const t = T();
  const bruto = ($("mailto").value || "").trim();
  const st = $("config-status");
  if (bruto && !emailValido(bruto)) {
    if (!silencioso) {
      st.hidden = false;
      st.className = "config-status erro";
      st.textContent = t.emailInvalido;
    }
    return false;
  }
  E.email = bruto;
  atualizarBadgeEmail(E.email);
  try {
    await chrome.storage.local.set({ mailto: E.email });
    if (chrome.storage.sync) await chrome.storage.sync.set({ mailto: E.email });
  } catch (e) {}

  if (!silencioso) {
    st.hidden = false;
    st.className = "config-status";
    st.textContent = E.email ? t.emailSalvo : t.emailRemovido;
    setTimeout(() => { st.hidden = true; }, 3000);
  }
  return true;
}

/* ─────────────────────────── Unpaywall ── */

async function buscarUnpaywall(doi) {
  const t = T();
  const ch = I.DOI.chave(doi);
  const digitado = ($("mailto").value || "").trim();
  if (digitado && emailValido(digitado) && digitado !== E.email) {
    await salvarConfiguracoes(true);
  }

  if (!E.email || !emailValido(E.email)) {
    $("bloco-config").open = true;
    $("mailto").focus();
    const st = $("config-status");
    st.hidden = false;
    st.className = "config-status erro";
    st.textContent = t.unpaywallExigeEmail;
    E.unpaywall.set(ch, {
      estado: "sem-email",
      detalhe: t.unpaywallConfigTopo,
    });
    desenhar();
    return;
  }

  E.unpaywall.set(ch, { estado: "buscando" });
  desenhar();

  const info = await enviar({
    tipo: "unpaywall",
    doi,
    email: E.email,
    abaId: E.aba,
  });

  /* Não abre aba automaticamente! Apenas exibe o botão verde de link
   * ("Abrir PDF aberto (Unpaywall)") para o usuário abrir se e quando clicar. */
  E.unpaywall.set(ch, info || { estado: "erro", detalhe: t.semRespUnpaywall });
  desenhar();
}

function montarBlocoUnpaywall(doi, ch) {
  const t = T();
  const barra = document.createElement("div");
  barra.className = "item-acoes";
  const info = E.unpaywall.get(ch);

  if (!info) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-unpaywall";
    btn.textContent = t.btnBuscarUnpaywall;
    btn.title = t.btnBuscarUnpaywallTit;
    btn.addEventListener("click", () => buscarUnpaywall(doi));
    barra.appendChild(btn);
    return barra;
  }

  if (info.estado === "buscando") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-unpaywall";
    btn.disabled = true;
    const sp = document.createElement("span");
    sp.className = "spinner spinner-peq";
    btn.appendChild(sp);
    btn.appendChild(document.createTextNode(t.buscandoUnpaywall));
    barra.appendChild(btn);
    return barra;
  }

  if (info.estado === "aberto" && info.url) {
    const link = document.createElement("a");
    link.className = "btn-unpaywall oa-aberto";
    link.href = info.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = info.urlPdf ? t.abrirPdfUnpaywall : t.abrirOaUnpaywall;
    barra.appendChild(link);

    if (info.oaStatus) {
      const m = document.createElement("span");
      m.className = "oa-msg";
      m.textContent = "OA: " + info.oaStatus;
      barra.appendChild(m);
    }
    return barra;
  }

  if (info.estado === "fechado") {
    const span = document.createElement("span");
    span.className = "oa-msg";
    span.textContent = t.semOaUnpaywall;
    barra.appendChild(span);
    return barra;
  }

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn-unpaywall";
  btn.textContent = t.btnBuscarUnpaywall;
  btn.addEventListener("click", () => buscarUnpaywall(doi));
  barra.appendChild(btn);

  if (info.detalhe) {
    const msg = document.createElement("span");
    msg.className = "oa-msg erro";
    msg.textContent = info.detalhe;
    barra.appendChild(msg);
  }
  return barra;
}

/* ─────────────────────────── desenho da lista ── */

function desenhar() {
  const t = T();
  const EST = estados();
  const lista = $("lista");
  lista.textContent = "";
  for (const doi of E.dois) {
    const ch = I.DOI.chave(doi);
    const r = E.resultado.get(ch);
    const est = r ? r.estado : "pendente";

    const div = document.createElement("div");
    div.className = "item e-" + est;

    const s = document.createElement("span");
    s.className = "sinal";
    s.textContent = EST[est].sinal;
    s.title = EST[est].rotulo;
    div.appendChild(s);

    const d = document.createElement("div");
    d.className = "doi";
    const linkDoi = document.createElement("a");
    linkDoi.href = I.DOI.url(doi);
    linkDoi.target = "_blank";
    linkDoi.rel = "noopener noreferrer";
    linkDoi.textContent = doi;
    d.appendChild(linkDoi);
    div.appendChild(d);

    if (est === "ok") {
      const o = document.createElement("p");
      o.className = "obra";
      o.textContent = r.titulo || t.semTitulo;
      div.appendChild(o);
      const m = document.createElement("p");
      m.className = "meta";
      m.textContent = obraEmUmaLinha(r);
      div.appendChild(m);
    } else if (est !== "pendente") {
      const m = document.createElement("p");
      m.className = "meta";
      m.textContent = EST[est].rotulo + (r && r.detalhe ? " \u2014 " + r.detalhe : "");
      div.appendChild(m);
    }

    div.appendChild(montarBlocoUnpaywall(doi, ch));
    lista.appendChild(div);
  }
  $("bloco-copiar").hidden = E.resultado.size === 0;
}

function resumirResultados() {
  const t = T();
  const n = { ok: 0, inexistente: 0, erro: 0, pendente: 0 };
  for (const d of E.dois) {
    const r = E.resultado.get(I.DOI.chave(d));
    const est = r ? r.estado : "pendente";
    n[est] = (n[est] || 0) + 1;
  }
  if (n.ok + n.inexistente + n.erro === 0) return "";
  return plural(n.ok, t.confereUm, t.conferemMuitos) +
    (n.inexistente ? "; " + n.inexistente + " " + t.naoEncontradoSuf : "") +
    (n.erro ? "; " + n.erro + " " + t.semRespostaSuf : "") + ".";
}

function aplicarSessaoNaTela(sessao) {
  E.ultimaSessao = sessao;
  const t = T();
  E.resultado = new Map();
  E.unpaywall = new Map();

  if (!sessao || sessao.vazia) {
    E.dois = [];
    E.docs = false;
    E.pdf = false;
    E.leitorId = "";
    E.consultando = false;
    $("aviso-docs").hidden = true;
    $("aviso-pdf").hidden = true;
    $("bloco-conferir").hidden = true;
    mostrarProgresso("", false);
    $("estado").textContent = t.estadoInicial;
    $("conferir").disabled = false;
    return;
  }

  E.docs = !!sessao.docs;
  E.pdf = !!sessao.pdf;
  E.leitorId = sessao.leitorId || "";
  E.dois = sessao.dois || [];
  E.consultando = !!sessao.consultando;

  for (const r of sessao.resultados || []) {
    E.resultado.set(I.DOI.chave(r.pedido || r.doi), r);
  }
  for (const par of sessao.unpaywall || []) {
    if (Array.isArray(par) && par.length === 2) E.unpaywall.set(par[0], par[1]);
  }

  if (E.docs) {
    $("aviso-docs").hidden = false;
    $("aviso-docs-txt").textContent = sessao.aviso || t.docsAvisoPadrao;
  } else {
    $("aviso-docs").hidden = true;
  }

  if (E.pdf) {
    $("aviso-pdf").hidden = false;
    $("aviso-pdf-txt").textContent = sessao.aviso || "PDF";
    $("abrir-visao-pdf").hidden = !E.leitorId;
  } else {
    $("aviso-pdf").hidden = true;
  }

  if (!E.dois.length) {
    $("estado").textContent = E.docs || E.pdf ? "" : t.nenhumDoi;
    $("bloco-conferir").hidden = true;
    mostrarProgresso("", false);
    return;
  }

  $("estado").textContent = plural(E.dois.length, t.doiDistinto, t.doisDistintos) +
    (sessao.n ? ", " + plural(sessao.n, t.marcaAtiva, t.marcasAtivas) : "") +
    (E.resultado.size ? "." : t.nadaConsultado);
  $("bloco-conferir").hidden = false;
  $("conferir").disabled = E.consultando;

  if (E.consultando) {
    mostrarProgresso(
      t.buscandoRefs + " (" + (sessao.feitos || 0) +
      " / " + (sessao.total || E.dois.length) + ")\u2026",
      true
    );
  } else {
    mostrarProgresso(resumirResultados(), false);
  }

  desenhar();
}

async function sincronizarAbaAtiva() {
  const aba = await abaAtual();
  if (!aba || aba.id == null) {
    E.aba = null;
    E.urlAba = "";
    aplicarSessaoNaTela(null);
    return;
  }
  E.aba = aba.id;
  E.urlAba = aba.url || "";
  const sessao = await enviar({ tipo: "estado-aba", abaId: E.aba, url: E.urlAba });
  aplicarSessaoNaTela(sessao);
}

/* ─────────────────────────── ações principais ── */

async function varrer() {
  const t = T();
  $("varrer").disabled = true;
  mostrarProgresso(t.procurandoDois, true);

  const aba = await abaAtual();
  E.aba = aba ? aba.id : null;
  E.urlAba = aba ? (aba.url || "") : "";
  const r = await enviar({ tipo: "varrer", abaId: E.aba, url: E.urlAba });
  $("varrer").disabled = false;
  mostrarProgresso("", false);

  if (!r || r.erro) {
    $("estado").textContent = (r && r.erro) || "Erro";
    $("bloco-conferir").hidden = true;
    return;
  }
  aplicarSessaoNaTela(r);
}

async function abrirPdfLocal(arquivo) {
  if (!arquivo) return;
  const t = T();
  mostrarProgresso(t.extraindoPdf + arquivo.name + "\u2026", true);
  try {
    const buf = await arquivo.arrayBuffer();
    const extraido = await I.PDF.extrairTextoPdf(buf);
    await enviar({
      tipo: "registrar-pdf-local",
      titulo: arquivo.name,
      texto: extraido.texto || "",
      abaId: E.aba,
    });
    mostrarProgresso("", false);
  } catch (e) {
    mostrarProgresso("", false);
    $("estado").textContent = (e && e.message) ? e.message : String(e);
  }
}

async function lerDocs() {
  const t = T();
  const aba = await abaAtual();
  let concedida = true;
  try {
    const jaTem = await chrome.permissions.contains({
      origins: ["https://docs.google.com/document/*"],
    });
    if (!jaTem) {
      concedida = await chrome.permissions.request({
        origins: ["https://docs.google.com/document/*"],
      });
    }
  } catch (e) { concedida = true; }
  if (!concedida) {
    $("estado").textContent = t.semPermissaoDocs;
    return;
  }
  $("ler-docs").disabled = true;
  mostrarProgresso(t.lendoDocs, true);
  const r = await enviar({
    tipo: "docs",
    abaId: aba ? aba.id : null,
    url: aba ? aba.url : "",
  });
  $("ler-docs").disabled = false;
  mostrarProgresso("", false);

  if (!r || r.erro) {
    $("estado").textContent = (r && r.erro) || "Erro";
    return;
  }
  await sincronizarAbaAtiva();
}

async function conferir() {
  const t = T();
  const digitado = ($("mailto").value || "").trim();
  if (digitado !== E.email) {
    const ok = await salvarConfiguracoes(false);
    if (!ok) return;
  }

  E.consultando = true;
  $("conferir").disabled = true;
  mostrarProgresso(t.buscandoRefs + " (0 / " + E.dois.length + ")\u2026", true);

  const abaRef = E.aba;
  const res = await enviar({
    tipo: "conferir",
    dois: E.dois,
    abaId: abaRef,
    url: E.urlAba,
    op: { mailto: E.email || undefined },
  });

  if (E.aba === abaRef) {
    E.consultando = false;
    for (const r of res || []) E.resultado.set(I.DOI.chave(r.pedido || r.doi), r);
    desenhar();
    mostrarProgresso(resumirResultados(), false);
    $("conferir").disabled = false;
  }
}

function relatorio() {
  const t = T();
  const EST = estados();
  const localeData = E.idioma === "en" ? "en-US" : (E.idioma === "es" ? "es-ES" : "pt-BR");
  const L = [t.relCabecalho, new Date().toLocaleString(localeData), ""];
  L.push(t.relAgencias);
  L.push("");
  for (const doi of E.dois) {
    const ch = I.DOI.chave(doi);
    const r = E.resultado.get(ch);
    const est = r ? r.estado : "pendente";
    const oa = E.unpaywall.get(ch);
    L.push(EST[est].sinal + " " + doi);
    L.push("  " + EST[est].rotulo + (r && r.agencia ? " [" + r.agencia + "]" : ""));
    if (est === "ok") {
      L.push("  " + t.relObra + ": " + (r.titulo || t.semTitulo));
      const a = obraEmUmaLinha(r);
      if (a) L.push("  " + t.relQuem + ": " + a);
    } else if (r && r.detalhe) {
      L.push("  " + t.relMotivo + ": " + r.detalhe);
    }
    if (oa && oa.estado === "aberto" && oa.url) {
      L.push("  " + t.relOa + ": " + oa.url);
    }
    L.push("  " + t.relAbrir + ": " + I.DOI.url(doi));
    L.push("");
  }
  return L.join("\n");
}

async function ligar() {
  await carregarConfiguracoes();
  aplicarIdiomaNaTela();

  $("btn-faq").addEventListener("click", () => alternarFaq());
  $("fechar-faq").addEventListener("click", () => alternarFaq(false));
  $("seletor-idioma").addEventListener("change", (ev) => definirIdiomaUsuario(ev.target.value));

  $("salvar-config").addEventListener("click", () => salvarConfiguracoes(false));
  $("mailto").addEventListener("change", () => salvarConfiguracoes(false));
  $("mailto").addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") { ev.preventDefault(); salvarConfiguracoes(false); }
  });

  $("varrer").addEventListener("click", varrer);
  $("conferir").addEventListener("click", conferir);
  $("ler-docs").addEventListener("click", lerDocs);
  $("abrir-visao-pdf").addEventListener("click", () => {
    if (E.leitorId) enviar({ tipo: "abrir-leitor-pdf", leitorId: E.leitorId });
  });
  $("arquivo-pdf-local").addEventListener("change", (ev) => {
    const arq = ev.target.files && ev.target.files[0];
    if (arq) abrirPdfLocal(arq);
    ev.target.value = "";
  });

  $("limpar").addEventListener("click", async () => {
    const aba = await abaAtual();
    await enviar({ tipo: "limpar", abaId: aba ? aba.id : null });
    E.dois = []; E.resultado = new Map(); E.unpaywall = new Map();
    E.ultimaSessao = { vazia: true };
    $("bloco-conferir").hidden = true;
    $("aviso-docs").hidden = true;
    $("aviso-pdf").hidden = true;
    mostrarProgresso("", false);
    $("estado").textContent = T().marcasRetiradas;
  });
  $("copiar").addEventListener("click", async () => {
    await navigator.clipboard.writeText(relatorio());
    mostrarProgresso(T().relatorioCopiado, false);
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || !msg.tipo) return;
    if (msg.tipo === "progresso-crossref" && msg.abaId === E.aba) {
      const t = T();
      if (msg.res) {
        E.resultado.set(I.DOI.chave(msg.res.pedido || msg.res.doi), msg.res);
        desenhar();
      }
      const sufixo = msg.fase === "conferindo" ? t.consultandoOutrasRa : "";
      mostrarProgresso(
        t.buscandoRefs + " (" + msg.feitos + " / " + msg.total + ")" + sufixo + "\u2026",
        msg.feitos < msg.total
      );
    } else if (msg.tipo === "sessao-atualizada" && msg.abaId === E.aba) {
      aplicarSessaoNaTela(msg.sessao);
    }
  });

  chrome.tabs.onActivated.addListener(() => sincronizarAbaAtiva());
  chrome.tabs.onUpdated.addListener((abaId, mudanca) => {
    if (abaId === E.aba && mudanca.status === "complete") {
      sincronizarAbaAtiva();
    }
  });

  await sincronizarAbaAtiva();
}

ligar();

})();
