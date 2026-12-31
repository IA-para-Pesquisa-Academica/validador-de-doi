/* popup.js — o painel lateral do Validador de DOI & PMID.
 *
 *   - Permanece aberto ao trocar de abas e janelas (Side Panel MV3);
 *   - Em UM ÚNICO PASSO ("Validar DOIs e PMIDs"), extrai DOIs e PubMed IDs
 *     (de sites, Google Docs, Word Online, textareas ou PDFs abertos em aba),
 *     consulta todas as bases habilitadas (Crossref, PubMed, DataCite, mEDRA,
 *     JaLC, KISTI) e, se o Unpaywall estiver habilitado, consulta o Unpaywall;
 *   - Botão de olho aberto/fechado para mostrar ou ocultar as marcações na
 *     página, com tooltip "mostrar marcações" ou "ocultar marcações";
 *   - Check em tom de verde nos encontrados e vermelho nos não verificados,
 *     tanto para DOIs quanto para PMIDs;
 *   - Aba de configurações na engrenagem (ao lado do `i` de FAQ) e seletor
 *     de modo Diurno / Noturno / Auto.
 */

"use strict";

(function () {

const I = globalThis.VDOI;
const $ = (id) => document.getElementById(id);

const FONTES_PADRAO = {
  crossref: true,
  pubmed: true,
  datacite: true,
  medra: true,
  jalc: true,
  kisti: true,
  /* Rastreia a versão publicada de um preprint. A camada do Crossref é de graça
   * — a relação vem no registro que já foi buscado; a do bioRxiv/medRxiv custa
   * uma requisição e só para o prefixo 10.1101. */
  preprint: true,
  /* O arXiv não manda cabeçalho CORS e limita taxa: só funciona dentro da
   * extensão, e por isso vem desligado. */
  arxiv: false,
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
  marcasOcultas: false,
  temMarcasNaPagina: false,
  consultando: false,
  email: "",
  idioma: I.I18N.idiomaPadraoNavegador(),
  modoTema: "auto",
  fontes: Object.assign({}, FONTES_PADRAO),
  ultimaSessao: null,
  origemPedida: "",
  pedidoPermissao: null,
};

function T() {
  return I.I18N.obter(E.idioma);
}

function estados() {
  const t = T();
  return {
    pendente:    { sinal: "?", rotulo: t.estPendente },
    ok:          { sinal: "\u2713", rotulo: t.estOk },
    alerta:      { sinal: "\u26a0", rotulo: t.estAlerta },
    inexistente: { sinal: "\u2717", rotulo: t.estInexistente },
    erro:        { sinal: "\u2717", rotulo: t.estErro },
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
  return !!(
    E.fontes.crossref || E.fontes.pubmed || E.fontes.datacite ||
    E.fontes.medra || E.fontes.jalc || E.fontes.kisti
  );
}

function listaNomesFontesAtivas() {
  const l = [];
  if (E.fontes.crossref) l.push("Crossref");
  if (E.fontes.pubmed) l.push("PubMed");
  if (E.fontes.datacite) l.push("DataCite");
  if (E.fontes.medra) l.push("mEDRA");
  if (E.fontes.jalc) l.push("JaLC");
  if (E.fontes.kisti) l.push("KISTI");
  if (E.fontes.unpaywall) l.push("Unpaywall");
  return l;
}

/* Devolve o DOI consultável no Unpaywall: para um DOI normal é ele próprio;
 * para um PMID validado no PubMed que possui `doiAssociado`, usa o DOI associado! */
function doiParaUnpaywall(identificador, res) {
  if (!I.DOI.ehPmid(identificador)) return identificador;
  return (res && res.doiAssociado) ? res.doiAssociado : "";
}

function obraEmUmaLinha(r) {
  const p = [];
  if (r.agencia) p.push(r.agencia);
  if (r.autores && r.autores.length) {
    p.push(r.autores.slice(0, 2).join("; ") + (r.nAutores > 2 ? " et al." : ""));
  }
  if (r.onde) p.push(r.onde);
  if (r.ano) p.push(String(r.ano));
  if (r.doiAssociado) p.push("DOI: " + r.doiAssociado);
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

/* ─────────────────────────── Botão Olho (mostrar / ocultar marcações) ── */

function atualizarBotaoOlho() {
  const t = T();
  const btn = $("btn-visibilidade");

  const habilitado = E.temMarcasNaPagina && !E.pdf;
  btn.disabled = !habilitado;

  /* Quando as marcações estão visíveis -> olho fechado (ação), tooltip = "ocultar marcações".
   * Quando as marcações estão ocultas  -> olho aberto (ação), tooltip = "mostrar marcações". */
  const rotulo = E.marcasOcultas ? t.mostrarMarcacoes : t.ocultarMarcacoes;
  btn.classList.toggle("esta-oculto", !!E.marcasOcultas);
  btn.setAttribute("aria-pressed", String(!!E.marcasOcultas));
  btn.setAttribute("title", rotulo);
  btn.setAttribute("aria-label", rotulo);
}

async function alternarVisibilidadeMarcas() {
  const aba = await abaAtual();
  if (!aba || aba.id == null) return;
  const novoOcultar = !E.marcasOcultas;
  await enviar({
    tipo: "visibilidade-marcas",
    abaId: aba.id,
    ocultar: novoOcultar,
  });
  E.marcasOcultas = novoOcultar;
  atualizarBotaoOlho();
  $("estado").textContent = E.marcasOcultas
    ? T().marcasOcultadasEstado
    : T().marcasExibidasEstado;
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
  $("t-desc-pubmed").textContent = t.fontePubmedDesc;
  $("t-desc-datacite").textContent = t.fonteDataciteDesc;
  $("t-desc-medra").textContent = t.fonteMedraDesc;
  $("t-desc-jalc").textContent = t.fonteJalcDesc;
  $("t-desc-kisti").textContent = t.fonteKistiDesc;
  $("t-desc-preprint").textContent = t.fontePreprintDesc;
  $("t-desc-arxiv").textContent = t.fonteArxivDesc;
  $("t-desc-unpaywall").textContent = t.fonteUnpaywallDesc;

  $("t-sites-titulo").textContent = t.sitesTitulo;
  $("t-sites-ajuda").textContent = t.sitesAjuda;
  $("t-todos-sites").textContent = t.todosSites;
  $("t-desc-todos-sites").textContent = t.descTodosSites;
  $("liberar-site").textContent = t.btnLiberarSite;

  $("btn-faq").title = t.btnFaqTitulo;
  $("btn-faq").setAttribute("aria-label", t.btnFaqTitulo);
  $("t-faq-titulo").textContent = t.faqTitulo;
  $("fechar-faq").textContent = t.faqFechar;

  $("t-privacidade").textContent = t.privacidade;
  $("varrer").textContent = t.btnValidarTudo;
  $("ler-docs").textContent = t.btnLerDocs;
  $("abrir-visao-pdf").textContent = t.btnVisaoPdf;
  $("copiar").textContent = t.btnCopiar;
  $("baixar-csv").textContent = t.btnBaixarCsv;
  $("baixar-csv").title = t.btnBaixarCsvTit;
  $("baixar-xlsx").textContent = t.btnBaixarXlsx;
  $("baixar-xlsx").title = t.btnBaixarXlsxTit;
  $("t-rodape-fontes").textContent = t.rodapeFontes;
  $("t-projeto-autor").textContent = t.projetoAutor;

  atualizarBadgeEmail(E.email);
  atualizarBotaoOlho();
  renderizarFaq();
  aplicarSessaoNaTela(E.ultimaSessao);
  if (E.pedidoPermissao) mostrarAvisoPermissao(E.pedidoPermissao);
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
  $("chk-pubmed").checked = !!E.fontes.pubmed;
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
    pubmed: !fts || fts.pubmed !== false,
    datacite: !fts || fts.datacite !== false,
    medra: !fts || fts.medra !== false,
    jalc: !fts || fts.jalc !== false,
    kisti: !fts || fts.kisti !== false,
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

/* ─────────────────────────── Unpaywall ── */

async function buscarUnpaywallIndividual(identificador, doiAlvo) {
  const t = T();
  const ch = I.DOI.chave(identificador);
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
    doi: doiAlvo,
    chaveSessao: ch,
    email: E.email,
    abaId: E.aba,
  });

  E.unpaywall.set(ch, info || { estado: "erro", detalhe: t.semRespUnpaywall });
  desenhar();
}

function montarBlocoUnpaywall(identificador, ch, res) {
  const t = T();
  const doiAlvo = doiParaUnpaywall(identificador, res);
  const info = E.unpaywall.get(ch);

  if (!doiAlvo && !info) return null;
  if (!E.fontes.unpaywall && !info) return null;

  const barra = document.createElement("div");
  barra.className = "item-acoes";

  if (!info) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-unpaywall";
    btn.textContent = t.btnBuscarUnpaywall;
    btn.title = t.btnBuscarUnpaywallTit;
    btn.addEventListener("click", () => buscarUnpaywallIndividual(identificador, doiAlvo));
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

  if (doiAlvo) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-unpaywall";
    btn.textContent = t.btnBuscarUnpaywall;
    btn.addEventListener("click", () => buscarUnpaywallIndividual(identificador, doiAlvo));
    barra.appendChild(btn);
  }

  if (info.detalhe) {
    const msg = document.createElement("span");
    msg.className = "oa-msg erro";
    msg.textContent = info.detalhe;
    barra.appendChild(msg);
  }
  return barra;
}

/* ─────────────────────────── Desenho da lista e resumo ── */

/* ─────────────────────────── Avisos do registro no cartão do painel ──
 *
 * Três perguntas além de "existe?": o artigo foi retratado ou corrigido, é
 * preprint de algo que já saiu publicado, e o que está escrito na página bate
 * com o registro. Tudo vem pronto do service worker — a comparação é local, e
 * nada disso custou requisição além da que já se fazia. */

const ROTULO_ALERTA_PAINEL = {
  "retratado": "alertaRetratado",
  "retratado-em-parte": "alertaRetratadoEmParte",
  "preocupacao": "alertaPreocupacao",
  "corrigido": "alertaCorrigido",
};

const ALERTAS_GRAVES = ["retratado", "retratado-em-parte", "preocupacao"];

function estadoVisualDe(r) {
  if (!r || !r.estado) return "pendente";
  if (r.estado === "ok" && ALERTAS_GRAVES.indexOf(r.alerta) >= 0) return "alerta";
  return r.estado;
}

function linhaAviso(classe, texto) {
  const p = document.createElement("p");
  p.className = classe;
  p.textContent = texto;
  return p;
}

function linhasDeAviso(r, t) {
  const saida = [];
  if (!r) return saida;

  /* 1. Retratação, correção, expressão de preocupação */
  const chave = ROTULO_ALERTA_PAINEL[r.alerta];
  if (chave && r.avisos && r.avisos.length) {
    const grave = ALERTAS_GRAVES.indexOf(r.alerta) >= 0;
    saida.push(linhaAviso(grave ? "aviso-grave" : "aviso-nota", t[chave]));
    for (const a of r.avisos.slice(0, 3)) {
      const fonte = /retraction-watch/i.test(a.fonte) ? t.avisoFonteRw
                  : (/publisher/i.test(a.fonte) ? t.avisoFonteEd : "");
      saida.push(linhaAviso("meta", t.avisoLinha(a.rotulo || a.tipo, a.data, a.doi) + fonte));
    }
  }

  /* 2. Preprint e versão publicada */
  if (r.ehPreprint || r.preprintDe) {
    saida.push(linhaAviso("aviso-nota",
      r.preprintDe ? t.preprintEh(r.preprintDe) : t.preprintSemNome));
    if (r.publicadoComo && r.publicadoComo.doi) {
      saida.push(linhaAviso("aviso-nota", t.preprintSaiu(r.publicadoComo.doi)));
    } else if (r.preprintSemPublicacao) {
      saida.push(linhaAviso("meta", t.preprintSemSaida));
    }
  }

  /* 3. Referência escrita contra registro */
  const c = r.conferencia;
  if (c && c.comparavel) {
    if (c.ano && c.ano.estado === "diverge") {
      saida.push(linhaAviso("aviso-grave", t.confAnoDiverge(c.ano.naReferencia, c.ano.noRegistro)));
    }
    if (c.autor && c.autor.estado === "ausente" && c.autor.noRegistro) {
      saida.push(linhaAviso("aviso-grave", t.confAutorAusente(c.autor.noRegistro)));
    }
    if (!(c.divergencias && c.divergencias.length) && c.confere && c.confere.length) {
      const nomes = { ano: t.confCampoAno, autor: t.confCampoAutor, onde: t.confCampoOnde };
      saida.push(linhaAviso("meta", t.confOk(c.confere.map(k => nomes[k]).join(", "))));
    }
  }
  return saida;
}

function desenhar() {
  const t = T();
  const EST = estados();
  const lista = $("lista");
  lista.textContent = "";
  for (const doi of E.dois) {
    const ch = I.DOI.chave(doi);
    const r = E.resultado.get(ch);
    const est = estadoVisualDe(r);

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
    linkDoi.textContent = I.DOI.ehPmid(doi)
      ? "PMID: " + I.DOI.numeroPmid(doi)
      : doi;
    d.appendChild(linkDoi);
    div.appendChild(d);

    if (est === "ok" || est === "alerta") {
      const o = document.createElement("p");
      o.className = "obra";
      o.textContent = r.titulo || t.semTitulo;
      div.appendChild(o);
      const m = document.createElement("p");
      m.className = "meta";
      m.textContent = obraEmUmaLinha(r);
      div.appendChild(m);
      for (const linha of linhasDeAviso(r, t)) div.appendChild(linha);
    } else if (est !== "pendente") {
      const m = document.createElement("p");
      m.className = "meta";
      m.textContent = EST[est].rotulo + (r && r.detalhe ? " \u2014 " + r.detalhe : "");
      div.appendChild(m);
    }

    const blocoOa = montarBlocoUnpaywall(doi, ch, r);
    if (blocoOa) div.appendChild(blocoOa);
    lista.appendChild(div);
  }
  $("bloco-copiar").hidden = E.dois.length === 0 || (E.resultado.size === 0 && E.unpaywall.size === 0);
}

function resumirResultados() {
  const t = T();
  const n = { ok: 0, alerta: 0, inexistente: 0, erro: 0, pendente: 0, oa: 0, diverge: 0 };
  for (const d of E.dois) {
    const ch = I.DOI.chave(d);
    const r = E.resultado.get(ch);
    const est = estadoVisualDe(r);
    n[est] = (n[est] || 0) + 1;
    if (r && r.conferencia && r.conferencia.divergencias && r.conferencia.divergencias.length) {
      n.diverge++;
    }
    const oa = E.unpaywall.get(ch);
    if (oa && oa.estado === "aberto") n.oa++;
  }
  const partes = [];
  if (n.ok + n.alerta + n.inexistente + n.erro > 0) {
    partes.push(plural(n.ok + n.alerta, t.confereUm, t.conferemMuitos));
    if (n.alerta) partes.push(n.alerta + " " + t.comAvisoSuf);
    if (n.diverge) partes.push(n.diverge + " " + t.comDivergenciaSuf);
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
    E.marcasOcultas = false;
    E.temMarcasNaPagina = false;
    E.consultando = false;
    $("aviso-docs").hidden = true;
    $("aviso-pdf").hidden = true;
    $("acoes-visao-pdf").hidden = true;
    $("bloco-conferir").hidden = true;
    mostrarProgresso("", false);
    $("estado").textContent = t.estadoInicial;
    $("varrer").disabled = false;
    atualizarBotaoOlho();
    return;
  }

  E.docs = !!sessao.docs;
  E.pdf = !!sessao.pdf;
  E.leitorId = sessao.leitorId || "";
  E.dois = sessao.dois || [];
  E.marcasOcultas = !!sessao.ocultas;
  E.temMarcasNaPagina = !E.pdf && ((sessao.n || 0) > 0 || E.dois.length > 0);
  E.consultando = !!sessao.consultando;
  atualizarBotaoOlho();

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

  $("estado").textContent = E.marcasOcultas
    ? t.marcasOcultadasEstado
    : (plural(E.dois.length, t.doiDistinto, t.doisDistintos) +
       (sessao.n ? ", " + plural(sessao.n, t.marcaAtiva, t.marcasAtivas) : "") + ".");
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
  if (E.aba !== aba.id) esconderAvisoPermissao();
  E.aba = aba.id;
  E.urlAba = aba.url || "";
  const sessao = await enviar({ tipo: "estado-aba", abaId: E.aba, url: E.urlAba });
  aplicarSessaoNaTela(sessao);
}

/* ─────────────────────────── Permissão por site (optional_host_permissions) ── */

/* A extensão instala sem `<all_urls>`. Quando o service worker avisa que não
 * alcançou a aba, o painel mostra o botão abaixo — e é aqui que
 * `chrome.permissions.request` tem de ser chamado, porque ele exige gesto do
 * usuário e o service worker não tem gesto nenhum. */

const TODOS_OS_SITES = ["http://*/*", "https://*/*"];

function esconderAvisoPermissao() {
  E.origemPedida = "";
  E.pedidoPermissao = null;
  $("aviso-permissao").hidden = true;
  $("aviso-permissao-txt").textContent = "";
}

/* Mostra o pedido. Devolve `true` quando a resposta era mesmo de permissão,
 * para quem chamou saber que não precisa escrever erro na tela. */
function mostrarAvisoPermissao(r) {
  if (!r || !r.precisaPermissao) return false;
  const t = T();
  const porMotivo = {
    pdf: t.permPdf,
    varredura: t.permVarredura,
    docs: t.permDocs,
    aba: t.permAba,
  };
  /* Sem origem nomeada (o Chrome escondeu o endereço da aba), o único pedido
   * possível é o de todos os sites. */
  E.origemPedida = r.origem || "";
  E.pedidoPermissao = r;
  $("aviso-permissao-txt").textContent = porMotivo[r.motivo] || r.erro || t.permVarredura;
  $("liberar-site").textContent = r.origem ? t.btnLiberarSite : t.todosSites;
  $("aviso-permissao").hidden = false;
  $("bloco-conferir").hidden = true;
  mostrarProgresso("", false);
  $("estado").textContent = "";
  return true;
}

async function liberarSitePedido() {
  const t = T();
  const alvo = E.origemPedida ? [E.origemPedida] : TODOS_OS_SITES;
  let concedida = false;
  try {
    concedida = await chrome.permissions.request({ origins: alvo });
  } catch (e) {
    concedida = false;
  }
  if (!concedida) {
    $("aviso-permissao-txt").textContent = t.permNegada;
    return;
  }
  esconderAvisoPermissao();
  await atualizarChaveTodosSites();
  await validarTudoEmUmPasso();
}

/* Deixa a chave das configurações em dia com o que o Chrome realmente
 * concedeu — o usuário pode ter retirado a permissão em chrome://extensions. */
async function atualizarChaveTodosSites() {
  let tem = false;
  try {
    tem = await chrome.permissions.contains({ origins: TODOS_OS_SITES });
  } catch (e) {
    tem = false;
  }
  $("chk-todos-sites").checked = tem;
  return tem;
}

function mostrarStatusSites(msg) {
  const st = $("status-sites");
  if (!msg) {
    st.hidden = true;
    st.textContent = "";
    return;
  }
  st.hidden = false;
  st.textContent = msg;
}

async function aoAlternarTodosSites(ligado) {
  const t = T();
  if (ligado) {
    let concedida = false;
    try {
      concedida = await chrome.permissions.request({ origins: TODOS_OS_SITES });
    } catch (e) {
      concedida = false;
    }
    $("chk-todos-sites").checked = concedida;
    mostrarStatusSites(concedida ? t.todosSitesLigado : t.permNegada);
    if (concedida) {
      esconderAvisoPermissao();
      await sincronizarAbaAtiva();
    }
    return;
  }
  try {
    await chrome.permissions.remove({ origins: TODOS_OS_SITES });
  } catch (e) {}
  await atualizarChaveTodosSites();
  mostrarStatusSites(t.todosSitesDesligado);
}

/* ─────────────────────────── Fluxo único: Achar + Bases + Unpaywall ── */

async function validarTudoEmUmPasso() {
  const t = T();

  const digitado = ($("mailto").value || "").trim();
  if (digitado !== E.email) {
    const ok = await salvarEmailConfig(false);
    if (!ok) {
      alternarConfig(true);
      return;
    }
  }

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
  esconderAvisoPermissao();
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
      if (mostrarAvisoPermissao(r)) return;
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
    if (mostrarAvisoPermissao(r)) return;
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
    const rotuloId = I.DOI.ehPmid(doi) ? ("PMID: " + I.DOI.numeroPmid(doi)) : doi;
    L.push(EST[est].sinal + " " + rotuloId);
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

/* ─────────────────────────── Relatório em CSV / XLSX ── */

/* Tabela única usada pelos dois formatos: cabeçalho traduzido e uma linha
 * por identificador (DOI ou PMID), com o estado para colorir no .xlsx. */
function tabelaRelatorio() {
  const t = T();
  const EST = estados();
  const cabecalho = [
    t.colId, t.colTipo, t.colEstado, t.colFonte, t.colTitulo, t.colAutores,
    t.colPublicacao, t.colAno, t.colEditora, t.colDoiAssociado, t.colOa,
    t.colLink, t.colDetalhe,
  ];
  const linhas = E.dois.map((doi) => {
    const ch = I.DOI.chave(doi);
    const r = E.resultado.get(ch) || {};
    const est = r.estado || "pendente";
    const oa = E.unpaywall.get(ch);
    const pmid = I.DOI.ehPmid(doi);
    const autores = Array.isArray(r.autores) ? r.autores.join("; ") : (r.autores || "");
    const ano = r.ano != null && r.ano !== "" && !isNaN(Number(r.ano))
      ? { t: "n", v: Number(r.ano) } : { t: "s", v: r.ano || "" };
    const valores = [
      { t: "s", v: pmid ? I.DOI.numeroPmid(doi) : doi },
      { t: "s", v: pmid ? "PMID" : "DOI" },
      { t: "s", v: EST[est] ? EST[est].rotulo : est },
      { t: "s", v: r.agencia || "" },
      { t: "s", v: r.titulo || "" },
      { t: "s", v: autores },
      { t: "s", v: r.onde || "" },
      ano,
      { t: "s", v: r.editora || "" },
      { t: "s", v: r.doiAssociado || "" },
      { t: "s", v: oa && oa.estado === "aberto" && oa.url ? oa.url : "" },
      { t: "s", v: I.DOI.url(doi) },
      { t: "s", v: est === "ok" ? "" : (r.detalhe || "") },
    ];
    const comentario = [EST[est] ? EST[est].sinal + " " + EST[est].rotulo : est];
    if (r.titulo) comentario.push(r.titulo);
    const quem = obraEmUmaLinha(r);
    if (quem) comentario.push(quem);
    if (r.detalhe && est !== "ok") comentario.push(r.detalhe);
    return { estado: est, valores, comentario };
  });
  return { cabecalho, linhas };
}

function csvRelatorio() {
  const { cabecalho, linhas } = tabelaRelatorio();
  const cel = (v) => {
    let s = v == null ? "" : String(v);
    /* Evita injeção de fórmula ao abrir no Excel / LibreOffice / Sheets. */
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const L = [cabecalho.map(cel).join(",")];
  for (const ln of linhas) L.push(ln.valores.map((c) => cel(c.v)).join(","));
  return "\ufeff" + L.join("\r\n") + "\r\n";
}

function nomeArquivoRelatorio(ext) {
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, "0");
  return "validador-doi-" + d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) +
    "-" + p2(d.getHours()) + p2(d.getMinutes()) + "." + ext;
}

function baixarArquivo(nome, conteudo, tipo) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  mostrarProgresso(T().relatorioBaixado.replace("{arquivo}", nome), false);
}

function baixarCsv() {
  baixarArquivo(nomeArquivoRelatorio("csv"), csvRelatorio(), "text/csv;charset=utf-8");
}

function baixarXlsx() {
  const { cabecalho, linhas } = tabelaRelatorio();
  const bytes = I.EXPORTAR.gerarXlsxTabela({
    cabecalho,
    linhas,
    larguras: [30, 8, 28, 14, 48, 36, 32, 8, 24, 26, 40, 36, 34],
    nomeAba: T().abaPlanilha,
    autor: "Validador de DOI & PMID",
  });
  baixarArquivo(nomeArquivoRelatorio("xlsx"), bytes,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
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
    ["chk-pubmed", "pubmed"],
    ["chk-datacite", "datacite"],
    ["chk-medra", "medra"],
    ["chk-jalc", "jalc"],
    ["chk-kisti", "kisti"],
    ["chk-preprint", "preprint"],
    ["chk-arxiv", "arxiv"],
    ["chk-unpaywall", "unpaywall"],
  ]) {
    $(id).addEventListener("change", (ev) => aoAlternarFonte(chave, ev.target.checked));
  }

  $("varrer").addEventListener("click", validarTudoEmUmPasso);
  $("btn-visibilidade").addEventListener("click", alternarVisibilidadeMarcas);
  $("ler-docs").addEventListener("click", lerDocsCompleto);
  $("liberar-site").addEventListener("click", liberarSitePedido);
  $("chk-todos-sites").addEventListener("change",
    (ev) => aoAlternarTodosSites(ev.target.checked));
  $("abrir-visao-pdf").addEventListener("click", () => {
    if (E.leitorId) enviar({ tipo: "abrir-leitor-pdf", leitorId: E.leitorId });
  });

  $("copiar").addEventListener("click", async () => {
    await navigator.clipboard.writeText(relatorio());
    mostrarProgresso(T().relatorioCopiado, false);
  });
  $("baixar-csv").addEventListener("click", baixarCsv);
  $("baixar-xlsx").addEventListener("click", baixarXlsx);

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

  await atualizarChaveTodosSites();
  await sincronizarAbaAtiva();
}

ligar();

})();
