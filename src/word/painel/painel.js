/* painel.js — controlador do painel lateral do suplemento do Microsoft Word.
 *
 * Mantém a mesma aparência, fluxo, FAQ, i18n (PT / EN / ES), configurações de
 * e-mail, spinner e botão do Unpaywall da extensão do Chrome, além de:
 *   - clicar num DOI na lista leva o cursor do Word direto até o trecho;
 *   - destaca no documento Word em amarelo (encontrado) / vermelho (não
 *     encontrado) e insere os balões de comentário nativos;
 *   - permite baixar a planilha `.xlsx` anotada usando o mesmo `exportar.js`.
 */

"use strict";

(function () {

const I = globalThis.VDOI;
const $ = (id) => document.getElementById(id);

/* Textos específicos do Word que complementam o `i18n.js` compartilhado com o Chrome */
const EXTRA_WORD = {
  pt: {
    subWord: "Acha os DOIs deste documento Word (corpo e notas), destaca em amarelo/vermelho e insere os dados do Crossref, DataCite, mEDRA, JaLC e KISTI como comentários nativos.",
    privWord: "Só os DOIs saem daqui, e só quando você clica. O texto do seu documento Word não é enviado, não é guardado e não sai desta máquina.",
    estadoWord: "Clique em “Achar os DOIs” para analisar este documento.",
    opCom: "Inserir comentários nativos do Word com dados da obra",
    opRealce: "Destacar DOIs (amarelo = encontrado, vermelho = não encontrado)",
    btnXlsx: "Baixar .xlsx",
    abrirDoiOrg: "Abrir doi.org",
    irNoTexto: "Clique para ir até este DOI no documento Word",
    foraDoWord: "Abra este painel dentro do Microsoft Word (Desktop ou Word Online) para ler o documento.",
    anotandoWord: "Inserindo destaques e comentários no documento Word…",
  },
  en: {
    subWord: "Finds DOIs in this Word document (body and notes), highlights in yellow/red, and inserts Crossref, DataCite, mEDRA, JaLC and KISTI metadata as native Word comments.",
    privWord: "Only DOIs leave this app, and only when you click. Your Word document text is never uploaded, stored, or sent anywhere.",
    estadoWord: "Click “Find DOIs” to scan this Word document.",
    opCom: "Insert native Word comments with work metadata",
    opRealce: "Highlight DOIs (yellow = verified, red = not found)",
    btnXlsx: "Download .xlsx",
    abrirDoiOrg: "Open doi.org",
    irNoTexto: "Click to jump to this DOI in the Word document",
    foraDoWord: "Open this task pane inside Microsoft Word (Desktop or Word Online) to scan a document.",
    anotandoWord: "Applying highlights and comments to Word document…",
  },
  es: {
    subWord: "Encuentra los DOI de este documento Word (cuerpo y notas), los resalta en amarillo/rojo e inserta los metadatos de Crossref, DataCite, mEDRA, JaLC y KISTI como comentarios nativos.",
    privWord: "Solo salen los DOI, y solo cuando haces clic. El texto de tu documento Word no se envía, no se guarda y no sale de tu equipo.",
    estadoWord: "Haz clic en “Buscar DOI” para analizar este documento.",
    opCom: "Insertar comentarios nativos de Word con metadatos de la obra",
    opRealce: "Resaltar DOI (amarillo = encontrado, rojo = no encontrado)",
    btnXlsx: "Descargar .xlsx",
    abrirDoiOrg: "Abrir doi.org",
    irNoTexto: "Haz clic para ir a este DOI en el documento Word",
    foraDoWord: "Abre este panel dentro de Microsoft Word (Escritorio o Word Online) para leer el documento.",
    anotandoWord: "Aplicando resaltados y comentarios en el documento Word…",
  },
};

const E = {
  grupos: [],
  dois: [],
  nOcorrencias: 0,
  resultado: new Map(),
  unpaywall: new Map(),
  consultando: false,
  email: "",
  idioma: I.I18N.idiomaPadraoNavegador(),
  varrido: false,
};

const cacheUnpaywall = new Map();

function T() {
  return I.I18N.obter(E.idioma);
}
function TW() {
  return EXTRA_WORD[E.idioma] || EXTRA_WORD.pt;
}

function estados() {
  const t = T();
  return {
    pendente:    { sinal: "?", rotulo: t.estPendente },
    ok:          { sinal: "\u2713", rotulo: t.estOk },
    /* Existe, e o registro avisa algo grave sobre a obra. */
    alerta:      { sinal: "\u26a0", rotulo: t.estAlerta },
    inexistente: { sinal: "\u2717", rotulo: t.estInexistente },
    erro:        { sinal: "\u2014", rotulo: t.estErro },
  };
}

function estadoVisualDe(r) {
  if (!r || !r.estado) return "pendente";
  if (r.estado === "ok" &&
      I.CROSSREF.ALERTAS_GRAVES.indexOf(r.alerta) >= 0) return "alerta";
  return r.estado;
}

/* Recorta o parágrafo da referência do texto que o Word devolveu e compara com
 * o registro. Local: o texto não sai do suplemento. */
function anexarConferencia(g, r) {
  if (!r || r.estado !== "ok" || r.conferencia !== undefined) return;
  if (!I.CONFERENCIA || !E.texto) return;
  const oc = (g.ocorrencias || [])[0];
  if (!oc) return;
  const LIMITE = 600;
  const t = E.texto;
  let ini = oc.inicio;
  let fim = oc.fim;
  while (ini > 0 && oc.inicio - ini < LIMITE && !/\n\s*\n/.test(t.slice(ini - 2, ini + 1))) ini--;
  while (fim < t.length && fim - oc.fim < LIMITE && !/\n\s*\n/.test(t.slice(fim, fim + 3))) fim++;
  const ref = t.slice(ini, fim).replace(/\s+/g, " ").trim();
  try {
    r.conferencia = ref ? I.CONFERENCIA.conferir(ref, r, r.doi || g.doi) : null;
  } catch (e) {
    r.conferencia = null;
  }
}

/* As três linhas de metadado do cartão, iguais às do painel do Chrome. Os
 * rótulos vêm do mesmo i18n.js que a extensão do Chrome usa. */
const ROTULO_ALERTA_PAINEL = {
  "retratado": "alertaRetratado",
  "retratado-em-parte": "alertaRetratadoEmParte",
  "preocupacao": "alertaPreocupacao",
  "corrigido": "alertaCorrigido",
};

function linhasDeAvisoPainel(div, r, t) {
  const nota = (classe, texto) => {
    const el = document.createElement("p");
    el.className = classe;
    el.textContent = texto;
    div.appendChild(el);
  };

  const chaveRotulo = ROTULO_ALERTA_PAINEL[r.alerta];
  if (chaveRotulo && r.avisos && r.avisos.length) {
    const grave = I.CROSSREF.ALERTAS_GRAVES.indexOf(r.alerta) >= 0;
    nota(grave ? "aviso-grave" : "aviso-nota", t[chaveRotulo]);
    for (const a of r.avisos.slice(0, 3)) {
      const fonte = /retraction-watch/i.test(a.fonte) ? t.avisoFonteRw
                  : (/publisher/i.test(a.fonte) ? t.avisoFonteEd : "");
      nota("meta", t.avisoLinha(a.rotulo || a.tipo, a.data, a.doi) + fonte);
    }
  }
  if (r.ehPreprint || r.preprintDe) {
    nota("aviso-nota", r.preprintDe ? t.preprintEh(r.preprintDe) : t.preprintSemNome);
    if (r.publicadoComo && r.publicadoComo.doi) nota("aviso-nota", t.preprintSaiu(r.publicadoComo.doi));
    else if (r.preprintSemPublicacao) nota("meta", t.preprintSemSaida);
  }
  const c = r.conferencia;
  if (c && c.comparavel) {
    if (c.ano && c.ano.estado === "diverge") {
      nota("aviso-grave", t.confAnoDiverge(c.ano.naReferencia, c.ano.noRegistro));
    }
    if (c.autor && c.autor.estado === "ausente" && c.autor.noRegistro) {
      nota("aviso-grave", t.confAutorAusente(c.autor.noRegistro));
    }
    if (!(c.divergencias || []).length && c.confere && c.confere.length) {
      const nomes = { ano: t.confCampoAno, autor: t.confCampoAutor, onde: t.confCampoOnde };
      nota("aviso-nota", t.confOk(c.confere.map(k => nomes[k]).join(", ")));
    }
  }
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

/* ─────────────────────────── armazenamento local (WebView do Office) ── */

function lerPref(chave) {
  try { return localStorage.getItem("vdoi_word_" + chave) || ""; } catch (e) { return ""; }
}
function gravarPref(chave, valor) {
  try { localStorage.setItem("vdoi_word_" + chave, String(valor || "")); } catch (e) {}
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
  const tw = TW();
  document.documentElement.lang = E.idioma === "en" ? "en" : (E.idioma === "es" ? "es" : "pt-BR");
  document.title = t.titulo + " — Word";
  $("t-titulo").textContent = t.titulo;
  $("t-sub").textContent = tw.subWord;
  $("btn-faq").title = t.btnFaqTitulo;
  $("btn-faq").setAttribute("aria-label", t.btnFaqTitulo);
  $("t-faq-titulo").textContent = t.faqTitulo;
  $("fechar-faq").textContent = t.faqFechar;
  $("t-privacidade").textContent = tw.privWord;
  $("t-config-resumo").textContent = t.configResumo;
  $("t-config-ajuda").textContent = t.configAjuda;
  $("mailto").placeholder = t.emailPlaceholder;
  $("salvar-config").textContent = t.btnSalvar;
  $("varrer").textContent = t.btnVarrer;
  $("limpar").textContent = t.btnLimpar;
  $("t-op-comentarios").textContent = tw.opCom;
  $("t-op-realce").textContent = tw.opRealce;
  $("conferir").textContent = t.btnConferir;
  $("baixar-xlsx").textContent = tw.btnXlsx;
  $("copiar").textContent = t.btnCopiar;
  $("t-rodape-fontes").textContent = t.rodapeFontes;
  $("t-projeto-autor").textContent = t.projetoAutor;
  atualizarBadgeEmail(E.email);
  renderizarFaq();
  atualizarEstadoCabecalho();
  desenhar();
}

function definirIdiomaUsuario(novo) {
  E.idioma = I.I18N.normalizarCodigoIdioma(novo);
  $("seletor-idioma").value = E.idioma;
  gravarPref("idioma", E.idioma);
  aplicarIdiomaNaTela();
}

/* ─────────────────────────── configurações ── */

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

function carregarConfiguracoes() {
  E.email = lerPref("mailto").trim();
  const idmSalvo = lerPref("idioma");
  const idmOffice = (typeof Office !== "undefined" && Office.context && Office.context.displayLanguage)
    ? Office.context.displayLanguage : "";
  E.idioma = idmSalvo
    ? I.I18N.normalizarCodigoIdioma(idmSalvo)
    : (idmOffice ? I.I18N.normalizarCodigoIdioma(idmOffice) : I.I18N.idiomaPadraoNavegador());

  $("mailto").value = E.email;
  $("seletor-idioma").value = E.idioma;

  const pCom = lerPref("op_comentarios");
  const pRea = lerPref("op_realce");
  if (pCom === "0") $("op-comentarios").checked = false;
  if (pRea === "0") $("op-realce").checked = false;
}

function salvarConfiguracoes(silencioso) {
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
  gravarPref("mailto", E.email);

  if (!silencioso) {
    st.hidden = false;
    st.className = "config-status";
    st.textContent = E.email ? t.emailSalvo : t.emailRemovido;
    setTimeout(() => { st.hidden = true; }, 3000);
  }
  return true;
}

/* ─────────────────────────── Unpaywall (sem abrir aba sozinho!) ── */

async function consultarUnpaywallDireto(doi, email) {
  const ch = I.DOI.chave(doi);
  if (cacheUnpaywall.has(ch)) return cacheUnpaywall.get(ch);

  const caminho = String(doi).split("/").map(encodeURIComponent).join("/");
  const endpoint = "https://api.unpaywall.org/v2/" + caminho +
    "?email=" + encodeURIComponent(email);

  let resp;
  try {
    resp = await fetch(endpoint, {
      headers: { "Accept": "application/json" },
      referrerPolicy: "no-referrer",
      credentials: "omit",
      cache: "no-store",
    });
  } catch (e) {
    return { estado: "erro", detalhe: (e && e.message) ? e.message : String(e) };
  }

  if (resp.status === 404) {
    const r404 = { estado: "fechado", isOa: false, oaStatus: "not_found" };
    cacheUnpaywall.set(ch, r404);
    return r404;
  }
  if (!resp.ok) {
    return { estado: "erro", detalhe: "HTTP " + resp.status };
  }

  const dados = await resp.json();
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
  };
  cacheUnpaywall.set(ch, info);
  return info;
}

async function buscarUnpaywall(doi) {
  const t = T();
  const ch = I.DOI.chave(doi);
  const digitado = ($("mailto").value || "").trim();
  if (digitado && emailValido(digitado) && digitado !== E.email) {
    salvarConfiguracoes(true);
  }

  if (!E.email || !emailValido(E.email)) {
    $("bloco-config").open = true;
    $("mailto").focus();
    const st = $("config-status");
    st.hidden = false;
    st.className = "config-status erro";
    st.textContent = t.unpaywallExigeEmail;
    E.unpaywall.set(ch, { estado: "sem-email", detalhe: t.unpaywallConfigTopo });
    desenhar();
    return;
  }

  E.unpaywall.set(ch, { estado: "buscando" });
  desenhar();

  const info = await consultarUnpaywallDireto(doi, E.email);
  /* Exibe o botão verde para o usuário abrir apenas se clicar! */
  E.unpaywall.set(ch, info || { estado: "erro", detalhe: t.semRespUnpaywall });
  desenhar();
}

function montarBlocoAcoesItem(g) {
  const t = T();
  const tw = TW();
  const doi = g.doi;
  const ch = g.chave;
  const barra = document.createElement("div");
  barra.className = "item-acoes";

  /* Link para abrir doi.org no navegador externo */
  const ext = document.createElement("a");
  ext.className = "btn-link-doi";
  ext.href = I.DOI.url(doi);
  ext.target = "_blank";
  ext.rel = "noopener noreferrer";
  ext.textContent = tw.abrirDoiOrg;
  barra.appendChild(ext);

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

/* ─────────────────────────── desenho ── */

function atualizarEstadoCabecalho() {
  const t = T();
  const tw = TW();
  if (!E.varrido) {
    $("estado").textContent = I.WORD_DOC.wordDisponivel() ? tw.estadoWord : tw.foraDoWord;
    $("bloco-conferir").hidden = true;
    return;
  }
  if (!E.grupos.length) {
    $("estado").textContent = t.nenhumDoi;
    $("bloco-conferir").hidden = true;
    return;
  }
  $("estado").textContent = plural(E.grupos.length, t.doiDistinto, t.doisDistintos) +
    (E.nOcorrencias ? " (" + E.nOcorrencias + ")" : "") +
    (E.resultado.size ? "." : t.nadaConsultado);
  $("bloco-conferir").hidden = false;
}

function desenhar() {
  const t = T();
  const tw = TW();
  const EST = estados();
  const lista = $("lista");
  lista.textContent = "";

  for (const g of E.grupos) {
    const ch = g.chave;
    const r = E.resultado.get(ch);
    anexarConferencia(g, r);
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
    const btnIr = document.createElement("button");
    btnIr.type = "button";
    btnIr.className = "doi-nav";
    btnIr.title = tw.irNoTexto;
    btnIr.textContent = g.doi;
    btnIr.addEventListener("click", () => {
      const bruto = g.ocorrencias && g.ocorrencias[0] && g.ocorrencias[0].bruto;
      I.WORD_DOC.selecionarDoi(g.doi, bruto).catch(() => {});
    });
    d.appendChild(btnIr);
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
      linhasDeAvisoPainel(div, r, t);
    } else if (est !== "pendente") {
      const m = document.createElement("p");
      m.className = "meta";
      m.textContent = EST[est].rotulo + (r && r.detalhe ? " \u2014 " + r.detalhe : "");
      div.appendChild(m);
    }

    div.appendChild(montarBlocoAcoesItem(g));
    lista.appendChild(div);
  }
  $("bloco-copiar").hidden = E.resultado.size === 0;
}

function resumirResultados() {
  const t = T();
  const n = { ok: 0, alerta: 0, inexistente: 0, erro: 0, pendente: 0 };
  for (const g of E.grupos) {
    const est = estadoVisualDe(E.resultado.get(g.chave));
    n[est] = (n[est] || 0) + 1;
  }
  if (n.ok + n.alerta + n.inexistente + n.erro === 0) return "";
  return plural(n.ok + n.alerta, t.confereUm, t.conferemMuitos) +
    (n.alerta ? " (" + n.alerta + " " + t.comAvisoSuf + ")" : "") +
    (n.inexistente ? "; " + n.inexistente + " " + t.naoEncontradoSuf : "") +
    (n.erro ? "; " + n.erro + " " + t.semRespostaSuf : "") + ".";
}

/* ─────────────────────────── ações no Word ── */

async function varrer() {
  const t = T();
  const tw = TW();
  if (!I.WORD_DOC.wordDisponivel()) {
    $("estado").textContent = tw.foraDoWord;
    return;
  }

  $("varrer").disabled = true;
  mostrarProgresso(t.procurandoDois, true);

  try {
    const r = await I.WORD_DOC.varrerDocumento({
      marcarPendente: $("op-realce").checked,
    });
    E.varrido = true;
    E.grupos = r.grupos;
    E.dois = r.dois;
    E.texto = r.texto || "";
    E.nOcorrencias = r.n;
    E.resultado = new Map();
    mostrarProgresso("", false);
    atualizarEstadoCabecalho();
    desenhar();
  } catch (e) {
    mostrarProgresso("", false);
    $("estado").textContent = (e && e.message) ? e.message : String(e);
  } finally {
    $("varrer").disabled = false;
  }
}

async function conferir() {
  const t = T();
  const tw = TW();
  const digitado = ($("mailto").value || "").trim();
  if (digitado !== E.email) {
    const ok = salvarConfiguracoes(false);
    if (!ok) return;
  }

  E.consultando = true;
  $("conferir").disabled = true;
  mostrarProgresso(t.buscandoRefs + " (0 / " + E.dois.length + ")\u2026", true);

  let fase = "lote";
  try {
    await I.CROSSREF.conferir(E.dois, {
      mailto: E.email || undefined,
      aoProgredir: (f) => { fase = f; },
      aoResultado: (res, feitos, total) => {
        const ch = I.DOI.chave(res.pedido || res.doi);
        E.resultado.set(ch, res);
        desenhar();
        const sufixo = fase === "conferindo" ? t.consultandoOutrasRa : "";
        mostrarProgresso(
          t.buscandoRefs + " (" + feitos + " / " + total + ")" + sufixo + "\u2026",
          feitos < total
        );
      },
    });

    /* Agora aplica os destaques amarelos/vermelhos e os balões de comentário no documento Word! */
    if (I.WORD_DOC.wordDisponivel() && ($("op-realce").checked || $("op-comentarios").checked)) {
      mostrarProgresso(tw.anotandoWord, true);
      await I.WORD_DOC.anotarResultados(E.grupos, E.resultado, {
        realce: $("op-realce").checked,
        comentarios: $("op-comentarios").checked,
        idioma: E.idioma,
      });
    }

    mostrarProgresso(resumirResultados(), false);
    atualizarEstadoCabecalho();
  } catch (e) {
    mostrarProgresso((e && e.message) ? e.message : String(e), false);
  } finally {
    E.consultando = false;
    $("conferir").disabled = false;
  }
}

async function limpar() {
  const t = T();
  if (I.WORD_DOC.wordDisponivel()) {
    try {
      await I.WORD_DOC.limparMarcas(E.grupos);
    } catch (e) {}
  }
  E.varrido = false;
  E.grupos = [];
  E.dois = [];
  E.nOcorrencias = 0;
  E.resultado = new Map();
  E.unpaywall = new Map();
  $("bloco-conferir").hidden = true;
  mostrarProgresso("", false);
  $("estado").textContent = t.marcasRetiradas;
}

function baixarXlsx() {
  try {
    const bytes = I.EXPORTAR.gerarXlsx(E.grupos, E.resultado);
    const blob = new Blob([bytes], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const u = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = u;
    a.download = "conferencia-doi.xlsx";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  } catch (e) {
    mostrarProgresso((e && e.message) ? e.message : String(e), false);
  }
}

function relatorio() {
  const t = T();
  const EST = estados();
  const localeData = E.idioma === "en" ? "en-US" : (E.idioma === "es" ? "es-ES" : "pt-BR");
  const L = [t.relCabecalho, new Date().toLocaleString(localeData), ""];
  L.push(t.relAgencias);
  L.push("");
  for (const g of E.grupos) {
    const r = E.resultado.get(g.chave);
    const est = r ? r.estado : "pendente";
    const oa = E.unpaywall.get(g.chave);
    L.push(EST[est].sinal + " " + g.doi);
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
    L.push("  " + t.relAbrir + ": " + I.DOI.url(g.doi));
    L.push("");
  }
  return L.join("\n");
}

function iniciarInterface() {
  carregarConfiguracoes();
  aplicarIdiomaNaTela();

  $("btn-faq").addEventListener("click", () => alternarFaq());
  $("fechar-faq").addEventListener("click", () => alternarFaq(false));
  $("seletor-idioma").addEventListener("change", (ev) => definirIdiomaUsuario(ev.target.value));

  $("salvar-config").addEventListener("click", () => salvarConfiguracoes(false));
  $("mailto").addEventListener("change", () => salvarConfiguracoes(false));
  $("mailto").addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") { ev.preventDefault(); salvarConfiguracoes(false); }
  });

  $("op-comentarios").addEventListener("change", (ev) =>
    gravarPref("op_comentarios", ev.target.checked ? "1" : "0"));
  $("op-realce").addEventListener("change", (ev) =>
    gravarPref("op_realce", ev.target.checked ? "1" : "0"));

  $("varrer").addEventListener("click", varrer);
  $("conferir").addEventListener("click", conferir);
  $("limpar").addEventListener("click", limpar);
  $("baixar-xlsx").addEventListener("click", baixarXlsx);
  $("copiar").addEventListener("click", async () => {
    await navigator.clipboard.writeText(relatorio());
    mostrarProgresso(T().relatorioCopiado, false);
  });
}

if (typeof Office !== "undefined" && typeof Office.onReady === "function") {
  Office.onReady(() => iniciarInterface());
} else if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", iniciarInterface);
} else {
  iniciarInterface();
}

})();
