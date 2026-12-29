/* popup.js — o painel lateral do Validador de DOI.
 *
 *   - Permanece aberto ao trocar de abas e janelas (Side Panel MV3);
 *   - Em UM ÚNICO PASSO ("Validar DOIs"), extrai os DOIs (de sites, Google Docs,
 *     Word Online, textareas ou PDFs abertos em aba), consulta todas as bases
 *     de referência habilitadas (Crossref, DataCite, mEDRA, JaLC, KISTI) e,
 *     se o Unpaywall estiver habilitado, consulta também o Unpaywall;
 *   - Aba de configurações na engrenagem (ao lado do botão `i` de FAQ) com
 *     e-mail e toggles individuais para cada fonte e Unpaywall (por padrão
 *     desabilitado e exigindo e-mail válido ao habilitar);
 *   - Modo Diurno / Noturno / Automático (do sistema/navegador) via `<select>`;
 *   - Internacionalização em Português, Inglês e Espanhol.
 */

"use strict";

(function () {

const I = globalThis.VDOI;
const $ = (id) => document.getElementById(id);

const FONTES_PADRAO = {
  crossref: true,
  datacite: true,
  medra: true,
  jalc: true,
  kisti: true,
  unpaywall: false, /* Desabilitado por padrão; exige e-mail ao habilitar */
};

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
  modoTema: "auto",
  fontes: Object.assign({}, FONTES_PADRAO),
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

function temFonteReferenciaAtiva() {
  return !!(E.fontes.crossref || E.fontes.datacite || E.fontes.medra || E.fontes.jalc || E.fontes.kisti);
}

function listaNomesFontesAtivas() {
  const l = [];
  if (E.fontes.crossref) l.push("Crossref");
  if (E.fontes.datacite) l.push("DataCite");
  if (E.fontes.medra) l.push("mEDRA");
  if (E.fontes.jalc) l.push("JaLC");
  if (E.fontes.kisti) l.push("KISTI");
  if (E.fontes.unpaywall) l.push("Unpaywall");
  return l;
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

/* ─────────────────────────── Modo Diurno / Noturno / Auto ── */

function normalizarModoTema(v) {
  return v === "diurno" || v === "noturno" ? v : "auto";
}

function aplicarTemaNaTela() {
  const modo = normalizarModoTema(E.modoTema);
  E.modoTema = modo;
  $("seletor-tema").value = modo;
  if (modo === "diurno" || modo === "noturno") {
    document.documentElement.setAttribute("data-tema", modo);
  } else {
    document.documentElement.removeAttribute("data-tema");
  }
}

async function definirModoTemaUsuario(novo) {
  E.modoTema = normalizarModoTema(novo);
  aplicarTemaNaTela();
  try {
    await chrome.storage.local.set({ modoTema: E.modoTema });
    if (chrome.storage.sync) await chrome.storage.sync.set({ modoTema: E.modoTema });
  } catch (e) {}
}

/* ─────────────────────────── Gavetas: Configurações (engrenagem) e FAQ (i) ── */

function alternarConfig(forcar) {
  const painelCfg = $("painel-config");
  const btnCfg = $("btn-config");
  const abrir = typeof forcar === "boolean" ? forcar : painelCfg.hidden;
  if (abrir) alternarFaq(false);
  painelCfg.hidden = !abrir;
  btnCfg.setAttribute("aria-expanded", String(abrir));
}

function alternarFaq(forcar) {
  const painel = $("painel-faq");
  const btn = $("btn-faq");
  const abrir = typeof forcar === "boolean" ? forcar : painel.hidden;
  if (abrir) {
    $("painel-config").hidden = true;
    $("btn-config").setAttribute("aria-expanded", "false");
  }
  painel.hidden = !abrir;
  btn.setAttribute("aria-expanded", String(abrir));
}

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

function aplicarIdiomaNaTela() {
  const t = T();
  document.documentElement.lang = E.idioma === "en" ? "en" : (E.idioma === "es" ? "es" : "pt-BR");
  document.title = t.titulo;
  $("t-titulo").textContent = t.titulo;
  $("t-sub").textContent = t.sub;

  $("seletor-tema").title = t.temaRotulo;
  $("seletor-tema").setAttribute("aria-label", t.temaRotulo);
  $("opt-tema-auto").textContent = t.temaAuto;
  $("opt-tema-diurno").textContent = t.temaDiurno;
  $("opt-tema-noturno").textContent = t.temaNoturno;

  $("btn-config").title = t.btnConfigTitulo;
  $("btn-config").setAttribute("aria-label", t.btnConfigTitulo);
  $("t-config-titulo").textContent = t.configTitulo;
  $("fechar-config").textContent = t.configFechar;
  $("t-config-email-rotulo").textContent = t.configEmailRotulo;
  $("t-config-ajuda").textContent = t.configAjuda;
  $("mailto").placeholder = t.emailPlaceholder;
  $("salvar-config").textContent = t.btnSalvar;

  $("t-fontes-titulo").textContent = t.configFontesTitulo;
  $("t-fontes-ajuda").textContent = t.configFontesAjuda;
  $("t-desc-crossref").textContent = t.fonteCrossrefDesc;
  $("t-desc-datacite").textContent = t.fonteDataciteDesc;
  $("t-desc-medra").textContent = t.fonteMedraDesc;
  $("t-desc-jalc").textContent = t.fonteJalcDesc;
  $("t-desc-kisti").textContent = t.fonteKistiDesc;
  $("t-desc-unpaywall").textContent = t.fonteUnpaywallDesc;

  $("btn-faq").title = t.btnFaqTitulo;
  $("btn-faq").setAttribute("aria-label", t.btnFaqTitulo);
  $("t-faq-titulo").textContent = t.faqTitulo;
  $("fechar-faq").textContent = t.faqFechar;

  $("t-privacidade").textContent = t.privacidade;
  $("varrer").textContent = t.btnValidarTudo;
  $("limpar").textContent = t.btnLimpar;
  $("ler-docs").textContent = t.btnLerDocs;
  $("abrir-visao-pdf").textContent = t.btnVisaoPdf;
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

/* ─────────────────────────── Configurações (e-mail e toggles de fontes) ── */

function mostrarStatusConfig(msg, ehErro) {
  const st = $("config-status");
  if (!msg) {
    st.hidden = true;
    st.textContent = "";
    return;
  }
  st.hidden = false;
  st.className = ehErro ? "config-status erro" : "config-status";
  st.textContent = msg;
}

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

function aplicarFontesNosInputs() {
  $("chk-crossref").checked = !!E.fontes.crossref;
  $("chk-datacite").checked = !!E.fontes.datacite;
  $("chk-medra").checked = !!E.fontes.medra;
  $("chk-jalc").checked = !!E.fontes.jalc;
  $("chk-kisti").checked = !!E.fontes.kisti;
  $("chk-unpaywall").checked = !!E.fontes.unpaywall;
}

async function persistirFontes() {
  try {
    await chrome.storage.local.set({ fontes: E.fontes });
    if (chrome.storage.sync) await chrome.storage.sync.set({ fontes: E.fontes });
  } catch (e) {}
}

async function carregarConfiguracoes() {
  let mail = "";
  let idm = "";
  let tema = "";
  let fts = null;
  const chaves = ["mailto", "idioma", "modoTema", "fontes"];

  try {
    if (chrome.storage && chrome.storage.sync) {
      const s = await chrome.storage.sync.get(chaves);
      if (s && s.mailto) mail = s.mailto;
      if (s && s.idioma) idm = s.idioma;
      if (s && s.modoTema) tema = s.modoTema;
      if (s && s.fontes && typeof s.fontes === "object") fts = s.fontes;
    }
  } catch (e) {}
  try {
    const l = await chrome.storage.local.get(chaves);
    if (!mail && l && l.mailto) mail = l.mailto;
    if (!idm && l && l.idioma) idm = l.idioma;
    if (!tema && l && l.modoTema) tema = l.modoTema;
    if (!fts && l && l.fontes && typeof l.fontes === "object") fts = l.fontes;
  } catch (e) {}

  E.email = String(mail || "").trim();
  E.idioma = idm ? I.I18N.normalizarCodigoIdioma(idm) : I.I18N.idiomaPadraoNavegador();
  E.modoTema = normalizarModoTema(tema);

  E.fontes = {
    crossref: !fts || fts.crossref !== false,
    datacite: !fts || fts.datacite !== false,
    medra: !fts || fts.medra !== false,
    jalc: !fts || fts.jalc !== false,
    kisti: !fts || fts.kisti !== false,
    /* Unpaywall: desabilitado por padrão e nunca ativo sem e-mail válido */
    unpaywall: !!(fts && fts.unpaywall === true && emailValido(E.email)),
  };

  $("mailto").value = E.email;
  $("seletor-idioma").value = E.idioma;
  aplicarTemaNaTela();
  aplicarFontesNosInputs();
}

async function salvarEmailConfig(silencioso) {
  const t = T();
  const bruto = ($("mailto").value || "").trim();
  if (bruto && !emailValido(bruto)) {
    $("mailto").classList.add("campo-erro");
    if (!silencioso) mostrarStatusConfig(t.emailInvalido, true);
    return false;
  }
  $("mailto").classList.remove("campo-erro");
  E.email = bruto;
  atualizarBadgeEmail(E.email);

  /* Se o usuário apagou o e-mail, o Unpaywall é obrigatoriamente desabilitado */
  if (!E.email && E.fontes.unpaywall) {
    E.fontes.unpaywall = false;
    $("chk-unpaywall").checked = false;
    await persistirFontes();
  }

  try {
    await chrome.storage.local.set({ mailto: E.email });
    if (chrome.storage.sync) await chrome.storage.sync.set({ mailto: E.email });
  } catch (e) {}

  if (!silencioso) {
    mostrarStatusConfig(E.email ? t.emailSalvo : t.emailRemovido, false);
    setTimeout(() => mostrarStatusConfig("", false), 3200);
  }
  return true;
}

async function aoAlternarFonte(chave, marcado) {
  const t = T();

  if (chave === "unpaywall" && marcado) {
    /* Valida o e-mail digitado no campo (mesmo que o usuário ainda não tenha clicado em Salvar) */
    const digitado = ($("mailto").value || "").trim();
    if (digitado && emailValido(digitado) && digitado !== E.email) {
      await salvarEmailConfig(true);
    }
    if (!E.email || !emailValido(E.email)) {
      $("chk-unpaywall").checked = false;
      E.fontes.unpaywall = false;
      alternarConfig(true);
      $("mailto").classList.add("campo-erro");
      $("mailto").focus();
      mostrarStatusConfig(t.unpaywallExigeEmail, true);
      return;
    }
    $("mailto").classList.remove("campo-erro");
  }

  E.fontes[chave] = !!marcado;
  await persistirFontes();
  desenhar();
}

/* ─────────────────────────── Unpaywall (individual ou em lote) ── */

async function buscarUnpaywallIndividual(doi) {
  const t = T();
  const ch = I.DOI.chave(doi);
  const digitado = ($("mailto").value || "").trim();
  if (digitado && emailValido(digitado) && digitado !== E.email) {
    await salvarEmailConfig(true);
  }

  if (!E.email || !emailValido(E.email)) {
    alternarConfig(true);
    $("mailto").classList.add("campo-erro");
    $("mailto").focus();
    mostrarStatusConfig(t.unpaywallExigeEmail, true);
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

  E.unpaywall.set(ch, info || { estado: "erro", detalhe: t.semRespUnpaywall });
  desenhar();
}

function montarBlocoUnpaywall(doi, ch) {
  const t = T();
  const info = E.unpaywall.get(ch);

  /* Se o Unpaywall está desabilitado nas configurações e ainda não há resultado
   * consultado para este DOI, não polui o cartão com botão extra. */
  if (!E.fontes.unpaywall && !info) {
    return null;
  }

  const barra = document.createElement("div");
  barra.className = "item-acoes";

  if (!info) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-unpaywall";
    btn.textContent = t.btnBuscarUnpaywall;
    btn.title = t.btnBuscarUnpaywallTit;
    btn.addEventListener("click", () => buscarUnpaywallIndividual(doi));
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
    /* Não abre aba automaticamente! Só abre outra aba quando o usuário clicar. */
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
  btn.addEventListener("click", () => buscarUnpaywallIndividual(doi));
  barra.appendChild(btn);

  if (info.detalhe) {
    const msg = document.createElement("span");
    msg.className = "oa-msg erro";
    msg.textContent = info.detalhe;
    barra.appendChild(msg);
  }
  return barra;
}

/* ─────────────────────────── Desenho da lista e resumo ── */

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

    const blocoOa = montarBlocoUnpaywall(doi, ch);
    if (blocoOa) div.appendChild(blocoOa);
    lista.appendChild(div);
  }
  $("bloco-copiar").hidden = E.dois.length === 0 || (E.resultado.size === 0 && E.unpaywall.size === 0);
}

function resumirResultados() {
  const t = T();
  const n = { ok: 0, inexistente: 0, erro: 0, pendente: 0, oa: 0 };
  for (const d of E.dois) {
    const ch = I.DOI.chave(d);
    const r = E.resultado.get(ch);
    const est = r ? r.estado : "pendente";
    n[est] = (n[est] || 0) + 1;
    const oa = E.unpaywall.get(ch);
    if (oa && oa.estado === "aberto") n.oa++;
  }
  const partes = [];
  if (n.ok + n.inexistente + n.erro > 0) {
    partes.push(plural(n.ok, t.confereUm, t.conferemMuitos));
    if (n.inexistente) partes.push(n.inexistente + " " + t.naoEncontradoSuf);
    if (n.erro) partes.push(n.erro + " " + t.semRespostaSuf);
  }
  if (n.oa > 0) {
    partes.push(n.oa + " " + t.oaEncontradoSuf);
  }
  return partes.length ? partes.join("; ") + "." : "";
}

function textoAvisoPdf(sessao) {
  const t = T();
  if (sessao.pdfStatus === "file-bloqueado") return t.pdfFileBloqueado;
  if (sessao.pdfStatus === "sem-texto") return t.pdfSemTexto;
  if (sessao.pdfStatus === "lido") {
    return t.pdfLidoResumo.replace("{n}", String((sessao.dois || []).length));
  }
  return sessao.aviso || "";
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
    $("acoes-visao-pdf").hidden = true;
    $("bloco-conferir").hidden = true;
    mostrarProgresso("", false);
    $("estado").textContent = t.estadoInicial;
    $("varrer").disabled = false;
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
    const msgPdf = textoAvisoPdf(sessao);
    $("aviso-pdf").hidden = !msgPdf && !E.leitorId;
    $("aviso-pdf-txt").textContent = msgPdf;
    $("acoes-visao-pdf").hidden = !(E.leitorId && E.dois.length > 0);
  } else {
    $("aviso-pdf").hidden = true;
    $("acoes-visao-pdf").hidden = true;
  }

  $("varrer").disabled = E.consultando;

  if (!E.dois.length) {
    $("estado").textContent = E.docs || E.pdf ? "" : t.nenhumDoi;
    $("bloco-conferir").hidden = true;
    if (!E.consultando) mostrarProgresso("", false);
    return;
  }

  $("estado").textContent = plural(E.dois.length, t.doiDistinto, t.doisDistintos) +
    (sessao.n ? ", " + plural(sessao.n, t.marcaAtiva, t.marcasAtivas) : "") + ".";
  $("bloco-conferir").hidden = false;

  if (E.consultando) {
    const rotuloFase = sessao.fase === "unpaywall" ? t.buscandoUnpaywallLote : t.buscandoRefs;
    mostrarProgresso(
      rotuloFase + " (" + (sessao.feitos || 0) +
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

/* ─────────────────────────── Fluxo único: Achar + Bases + Unpaywall ── */

async function validarTudoEmUmPasso() {
  const t = T();

  /* Salva automaticamente qualquer e-mail digitado no campo */
  const digitado = ($("mailto").value || "").trim();
  if (digitado !== E.email) {
    const ok = await salvarEmailConfig(false);
    if (!ok) {
      alternarConfig(true);
      return;
    }
  }

  /* Se Unpaywall estiver habilitado, garante que existe e-mail válido */
  if (E.fontes.unpaywall && (!E.email || !emailValido(E.email))) {
    alternarConfig(true);
    $("mailto").classList.add("campo-erro");
    $("mailto").focus();
    mostrarStatusConfig(t.unpaywallExigeEmail, true);
    return;
  }

  if (!temFonteReferenciaAtiva() && !E.fontes.unpaywall) {
    alternarConfig(true);
    mostrarStatusConfig(t.nenhumaFonteAviso, true);
    return;
  }

  $("varrer").disabled = true;
  mostrarProgresso(t.procurandoDois, true);

  const aba = await abaAtual();
  const abaRef = aba ? aba.id : null;
  E.aba = abaRef;
  E.urlAba = aba ? (aba.url || "") : "";

  const r = await enviar({
    tipo: "validar-completo",
    abaId: abaRef,
    url: E.urlAba,
    op: {
      mailto: E.email || undefined,
      fontes: E.fontes,
    },
  });

  if (E.aba === abaRef) {
    $("varrer").disabled = false;
    if (!r || r.erro) {
      mostrarProgresso("", false);
      $("estado").textContent = (r && r.erro) || "Erro";
      $("bloco-conferir").hidden = true;
      return;
    }
    aplicarSessaoNaTela(r);
  }
}

async function lerDocsCompleto() {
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
  const abaRef = aba ? aba.id : null;
  const r = await enviar({
    tipo: "docs",
    abaId: abaRef,
    url: aba ? aba.url : "",
    op: {
      mailto: E.email || undefined,
      fontes: E.fontes,
    },
  });
  $("ler-docs").disabled = false;

  if (!r || r.erro) {
    mostrarProgresso("", false);
    $("estado").textContent = (r && r.erro) || "Erro";
    return;
  }
  await sincronizarAbaAtiva();
}

function relatorio() {
  const t = T();
  const EST = estados();
  const localeData = E.idioma === "en" ? "en-US" : (E.idioma === "es" ? "es-ES" : "pt-BR");
  const ativas = listaNomesFontesAtivas();
  const L = [t.relCabecalho, new Date().toLocaleString(localeData), ""];
  L.push(t.relAgencias + (ativas.length ? ativas.join(", ") : "\u2014") + ".");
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

  $("btn-config").addEventListener("click", () => alternarConfig());
  $("fechar-config").addEventListener("click", () => alternarConfig(false));

  $("btn-faq").addEventListener("click", () => alternarFaq());
  $("fechar-faq").addEventListener("click", () => alternarFaq(false));

  $("seletor-tema").addEventListener("change", (ev) => definirModoTemaUsuario(ev.target.value));
  $("seletor-idioma").addEventListener("change", (ev) => definirIdiomaUsuario(ev.target.value));

  $("salvar-config").addEventListener("click", () => salvarEmailConfig(false));
  $("mailto").addEventListener("change", () => salvarEmailConfig(false));
  $("mailto").addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") { ev.preventDefault(); salvarEmailConfig(false); }
  });

  for (const [id, chave] of [
    ["chk-crossref", "crossref"],
    ["chk-datacite", "datacite"],
    ["chk-medra", "medra"],
    ["chk-jalc", "jalc"],
    ["chk-kisti", "kisti"],
    ["chk-unpaywall", "unpaywall"],
  ]) {
    $(id).addEventListener("change", (ev) => aoAlternarFonte(chave, ev.target.checked));
  }

  $("varrer").addEventListener("click", validarTudoEmUmPasso);
  $("ler-docs").addEventListener("click", lerDocsCompleto);
  $("abrir-visao-pdf").addEventListener("click", () => {
    if (E.leitorId) enviar({ tipo: "abrir-leitor-pdf", leitorId: E.leitorId });
  });

  $("limpar").addEventListener("click", async () => {
    const aba = await abaAtual();
    await enviar({ tipo: "limpar", abaId: aba ? aba.id : null });
    E.dois = []; E.resultado = new Map(); E.unpaywall = new Map();
    E.ultimaSessao = { vazia: true };
    $("bloco-conferir").hidden = true;
    $("aviso-docs").hidden = true;
    $("aviso-pdf").hidden = true;
    $("acoes-visao-pdf").hidden = true;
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
      if (msg.dois && Array.isArray(msg.dois) && !E.dois.length) {
        E.dois = msg.dois;
        $("bloco-conferir").hidden = !E.dois.length;
      }
      if (msg.res) {
        E.resultado.set(I.DOI.chave(msg.res.pedido || msg.res.doi), msg.res);
        desenhar();
      }
      if (msg.unpaywallPar && Array.isArray(msg.unpaywallPar)) {
        E.unpaywall.set(msg.unpaywallPar[0], msg.unpaywallPar[1]);
        desenhar();
      }
      if (msg.fase === "unpaywall") {
        mostrarProgresso(
          t.buscandoUnpaywallLote + " (" + msg.feitos + " / " + msg.total + ")\u2026",
          msg.feitos < msg.total
        );
      } else {
        const sufixo = msg.fase === "conferindo" ? t.consultandoOutrasRa : "";
        mostrarProgresso(
          t.buscandoRefs + " (" + msg.feitos + " / " + msg.total + ")" + sufixo + "\u2026",
          msg.feitos < msg.total
        );
      }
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
