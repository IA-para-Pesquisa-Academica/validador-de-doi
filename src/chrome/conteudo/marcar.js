/* marcar.js — acha os DOIs e mostra tooltips em:
 *   1. Sites e portais de artigos (nós de texto + links <a href> / data-doi);
 *   2. Campos <textarea> e <input type="text"> (cálculo de posição do cursor
 *      / hover por espelho tipográfico oculto, sem quebrar o valor editável);
 *   3. Editores ricos baseados em DOM / contenteditable (inclusive Word
 *      Online / Office 365 Web e páginas virtualizadas, com re-varredura
 *      sob rolagem quando o editor virtualiza parágrafos);
 *   4. Google Docs (<canvas>): sobrepõe marcas flutuantes `.vd-overlay`
 *      alinhadas pela camada de acessibilidade / SVG do editor (`.kix-*` /
 *      `[aria-label]`), recalculadas a cada rolagem/zoom, exibindo o mesmo
 *      tooltip `DICA` diretamente sobre a página!
 *   5. Visualizadores de PDF baseados em HTML/texto (PDF.js com `.textLayer`,
 *      leitores web de periódicos e a própria página `leitor-pdf.html` da
 *      extensão para PDFs abertos no PDFium do Chrome).
 */

"use strict";

(function (raiz) {

if (raiz.MARCAR) return;

const I = raiz;
const CLASSE = "vd-marca";
const CLASSE_LINK = "vd-link";
const ID_CAMADA_OVERLAY = "validador-doi-camada-overlay";

const PROIBIDO_DOM = new Set([
  "SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT", "OPTION",
  "A", "CODE", "PRE", "KBD", "SAMP",
]);

const estado = new Map();          /* chave -> resposta do registro */
let marcas = [];                   /* <a.vd-marca> inseridos em nós de texto */
let linksMarcados = [];            /* <a.vd-link> originais decorados */
let camposMarcados = [];           /* { el, ouvintes... } de <textarea> / <input> */
let overlaysDocs = [];             /* DOIs/PMIDs ativos para overlay em canvas/Word */
let doisVarridos = [];             /* última lista de identificadores distintos desta aba */
let marcasOcultas = false;         /* controle do botão olho (mostrar / ocultar marcações) */
let obsVirtual = null;             /* MutationObserver / scroll listener p/ Docs & Word */
let rafAgendado = false;
let medidorCanvas = null;

function ehDocsEditor() {
  return location.hostname === "docs.google.com" &&
    /\/document\//.test(location.pathname) &&
    !!document.querySelector(".kix-canvas-tile-content, .kix-appview-editor, #docs-editor");
}

function ehWordOnline() {
  return /(?:officeapps\.live\.com|sharepoint\.com|office\.com|onedrive\.live\.com)$/i
    .test(location.hostname) ||
    !!document.querySelector("#WACViewPanel, [class*='WACViewPanel'], .OutlineElement, .TextRun");
}

/* ─────────────────────────── utilitários visuais ── */

function abrirDicaElemento(el) {
  if (marcasOcultas) return;
  const ch = el.dataset.vdChave || el.dataset.chave;
  if (!ch) return;
  const r = estado.get(ch);
  const doiTxt = el.dataset.vdDoi || el.textContent;
  I.DICA.mostrar(el, r ? r.estado : "pendente", doiTxt, r);
}

function atualizarVisualElemento(el, baseClasse, doiTxt, res) {
  const est = I.DICA.estadoVisual(res);
  el.classList.remove("vd-e-pendente", "vd-e-ok", "vd-e-alerta", "vd-e-inexistente", "vd-e-erro");
  el.classList.add(baseClasse, "vd-e-" + est);
  el.dataset.vdSinal = I.DICA.ESTADOS[est].sinal;
  if (baseClasse === CLASSE || baseClasse === "vd-overlay") {
    el.dataset.sinal = I.DICA.ESTADOS[est].sinal;
    el.setAttribute("aria-label", "DOI " + doiTxt + ": " +
      I.DICA.ESTADOS[est].rotulo +
      (res && res.estado === "ok" && res.titulo ? ". Registro: " + res.titulo : ""));
  }
}

/* ─────────────────────────── 1. Nós de texto e PDF.js (.textLayer) ── */

/* Verifica se um ancestral é área editável onde partir nós de texto com
 * `splitText` e inserir `<a>` quebraria a edição (ex.: editores contenteditable
 * ativos, inclusive Word Online em modo de edição). Nesses casos, NÃO
 * injetamos `<a>` dentro do contenteditable: em vez disso, desenhamos
 * marcas de overlay externas por coordenadas (`Range.getClientRects()`),
 * dando tooltip perfeito sem tocar num único nó do editor! */
function dentroDeEditavel(no) {
  for (let p = no.parentElement; p; p = p.parentElement) {
    if (p.isContentEditable) return true;
    if (p.id === "WACViewPanel" || (p.className && typeof p.className === "string" &&
        p.className.indexOf("WACViewPanel") >= 0)) {
      return true;
    }
  }
  return false;
}

function* nosDeTextoSeguros(raizDom) {
  const it = document.createTreeWalker(raizDom, NodeFilter.SHOW_TEXT, {
    acceptNode(no) {
      if (!no.nodeValue) return NodeFilter.FILTER_REJECT;
      /* O corte por tamanho existe para não varrer o texto curto de toda
       * página. A exceção é o nó que é só dígitos: ele pode ser o número de
       * um PMID separado do rótulo "PMID:" que ficou no nó anterior, e um
       * PMID antigo tem menos de cinco algarismos. Sozinho ele nunca vira
       * identificador — a exigência do rótulo continua de pé. */
      if (no.nodeValue.length < 5 && !/^\s*\d+\s*$/.test(no.nodeValue)) {
        return NodeFilter.FILTER_REJECT;
      }
      for (let p = no.parentElement; p; p = p.parentElement) {
        if (PROIBIDO_DOM.has(p.tagName)) return NodeFilter.FILTER_REJECT;
        if (p.isContentEditable) return NodeFilter.FILTER_REJECT;
        if (p.id === ID_CAMADA_OVERLAY || p.id === I.DICA.ID) return NodeFilter.FILTER_REJECT;
        if (p.classList && (p.classList.contains(CLASSE) || p.classList.contains("vd-overlay"))) {
          return NodeFilter.FILTER_REJECT;
        }
        if (p.id === "WACViewPanel") return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let n;
  while ((n = it.nextNode())) yield n;
}

function fazerMarca(doi, textoVisivel) {
  const a = document.createElement("a");
  const ch = I.DOI.chave(doi);
  a.className = CLASSE + " vd-e-pendente";
  a.href = I.DOI.url(doi);
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.dataset.chave = ch;
  a.dataset.vdChave = ch;
  a.dataset.vdDoi = doi;
  a.textContent = textoVisivel;
  atualizarVisualElemento(a, CLASSE, textoVisivel, estado.get(ch));
  a.addEventListener("mouseenter", () => abrirDicaElemento(a));
  a.addEventListener("focus", () => abrirDicaElemento(a));
  a.addEventListener("mouseleave", I.DICA.esconder);
  a.addEventListener("blur", I.DICA.esconder);
  return a;
}

/* ─────────────────────────── Texto da referência em volta do identificador ──
 *
 * Para comparar o que está escrito com o que o registro diz, é preciso o texto
 * da referência, não só o identificador. O bloco que o contém é o recorte certo:
 * numa lista de referências cada item é um `<li>`, num texto corrido é o `<p>`,
 * numa tabela é a `<td>`.
 *
 * O recorte para no bloco mais próximo de propósito. Subir mais pegaria a lista
 * inteira, e a comparação acharia o ano e o autor de qualquer referência
 * vizinha — daria "confere" sempre, que é pior do que não comparar.
 *
 * Nada disto sai do navegador: o texto fica aqui, a comparação acontece no
 * painel, e para a rede vai só o identificador. */

const BLOCO_REFERENCIA = "li,p,td,th,dd,dt,blockquote,figcaption,div,section,article,body";
const MAX_REFERENCIA = 600;

function textoDaReferencia(no) {
  const el = no && no.parentElement;
  if (!el) return "";
  const bloco = el.closest ? el.closest(BLOCO_REFERENCIA) : null;
  const alvo = bloco || el;
  const t = String(alvo.textContent || "").replace(/\s+/g, " ").trim();
  if (t.length > MAX_REFERENCIA * 3) {
    /* Bloco grande demais para ser uma referência: fica só a vizinhança do
     * identificador dentro dele. */
    const dentro = String(no.nodeValue || "").replace(/\s+/g, " ").trim();
    const i = dentro ? t.indexOf(dentro) : -1;
    if (i >= 0) {
      return t.slice(Math.max(0, i - MAX_REFERENCIA / 2),
                     i + dentro.length + MAX_REFERENCIA / 2).trim();
    }
    return t.slice(0, MAX_REFERENCIA);
  }
  return t.slice(0, MAX_REFERENCIA);
}

function marcarNo(no, achados) {
  let postas = 0;
  for (let i = achados.length - 1; i >= 0; i--) {
    const a = achados[i];
    if (a.fim > no.nodeValue.length) continue;
    const depois = no.splitText(a.inicio);
    depois.splitText(a.fim - a.inicio);
    const el = fazerMarca(a.doi, depois.nodeValue);
    depois.parentNode.replaceChild(el, depois);
    marcas.push(el);
    postas++;
  }
  return postas;
}

/* ─────────────────────────── 2. Links <a href> existentes ── */

function extrairDoiDeLink(a) {
  const doHref = I.DOI.daUrl(a.getAttribute("href") || "");
  if (doHref) return doHref;
  const dataDoi = a.getAttribute("data-doi") || a.getAttribute("data-article-doi");
  if (dataDoi) {
    const norm = I.DOI.normalizar(dataDoi);
    if (norm) return norm;
  }
  const dataPmid = a.getAttribute("data-pmid") || a.getAttribute("data-pubmed-id");
  if (dataPmid && /^[1-9]\d{0,8}$/.test(dataPmid.trim())) {
    return "PMID:" + dataPmid.trim();
  }
  const txt = (a.textContent || "").trim();
  if (txt.length >= 6 && txt.length <= 200 && /10\.\d{4,9}\/|pmid|pubmed/i.test(txt)) {
    const ach = I.DOI.achar(txt, { remendarQuebras: false });
    if (ach.length === 1) return ach[0].doi;
  }
  return null;
}

function decorarLinkExistente(a, doi) {
  const ch = I.DOI.chave(doi);
  const aoEntrar = () => abrirDicaElemento(a);
  const aoSair = () => I.DICA.esconder();

  a.dataset.vdChave = ch;
  a.dataset.vdDoi = doi;
  const ariaOriginal = a.getAttribute("aria-label");
  const titleOriginal = a.getAttribute("title");
  if (titleOriginal !== null) a.removeAttribute("title");

  atualizarVisualElemento(a, CLASSE_LINK, doi, estado.get(ch));
  a.addEventListener("mouseenter", aoEntrar);
  a.addEventListener("focus", aoEntrar);
  a.addEventListener("mouseleave", aoSair);
  a.addEventListener("blur", aoSair);

  linksMarcados.push({ el: a, aoEntrar, aoSair, ariaOriginal, titleOriginal });
}

/* ─────────────────────────── 3. Campos <textarea> e <input> ──
 *
 * Dentro de um `<textarea>` não podem existir tags filhas HTML. Para mostrar
 * o tooltip exatamente sobre o DOI quando o usuário passa o mouse ou coloca
 * o cursor sobre um DOI dentro de um `<textarea>` (ou `<input type="text">`),
 * criamos sob demanda um espelho invisível com a mesma tipografia, padding,
 * largura e `scrollTop` do campo, medindo os retângulos exatos (`getClientRects`)
 * de cada DOI dentro do campo! */

function retangulosDoiEmTextarea(campo, achados) {
  const rectCampo = campo.getBoundingClientRect();
  if (rectCampo.width < 10 || rectCampo.height < 10) return [];

  const cs = getComputedStyle(campo);
  const espelho = document.createElement("div");
  const props = [
    "boxSizing", "width", "fontFamily", "fontSize", "fontWeight", "fontStyle",
    "letterSpacing", "lineHeight", "textTransform", "wordSpacing", "textIndent",
    "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
    "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
  ];
  for (const p of props) espelho.style[p] = cs[p];
  espelho.style.position = "fixed";
  espelho.style.left = rectCampo.left + "px";
  espelho.style.top = rectCampo.top + "px";
  espelho.style.visibility = "hidden";
  espelho.style.pointerEvents = "none";
  espelho.style.whiteSpace = campo.tagName === "INPUT" ? "pre" : "pre-wrap";
  espelho.style.wordWrap = "break-word";
  espelho.style.overflow = "hidden";
  espelho.style.height = rectCampo.height + "px";

  const val = campo.value || "";
  let pos = 0;
  const spans = [];
  for (const a of achados) {
    if (a.inicio > pos) espelho.appendChild(document.createTextNode(val.slice(pos, a.inicio)));
    const sp = document.createElement("span");
    sp.textContent = val.slice(a.inicio, a.fim);
    espelho.appendChild(sp);
    spans.push({ span: sp, achado: a });
    pos = a.fim;
  }
  if (pos < val.length) espelho.appendChild(document.createTextNode(val.slice(pos)));

  document.body.appendChild(espelho);
  espelho.scrollTop = campo.scrollTop;
  espelho.scrollLeft = campo.scrollLeft;

  const saida = [];
  for (const item of spans) {
    const rects = Array.from(item.span.getClientRects());
    for (const r of rects) {
      /* Só considera retângulos visíveis dentro da janela do textarea */
      if (r.bottom < rectCampo.top || r.top > rectCampo.bottom) continue;
      if (r.right < rectCampo.left || r.left > rectCampo.right) continue;
      saida.push({
        rect: {
          left: Math.max(rectCampo.left, r.left),
          right: Math.min(rectCampo.right, r.right),
          top: Math.max(rectCampo.top, r.top),
          bottom: Math.min(rectCampo.bottom, r.bottom),
          width: r.width,
          height: r.height,
        },
        achado: item.achado,
      });
    }
  }
  espelho.remove();
  return saida;
}

function ligarCampoTexto(campo, porChave) {
  const val = campo.value || "";
  if (val.length < 6 || !/10\.\d{4,9}\/|pmid|pubmed/i.test(val)) return 0;
  const achadosIniciais = I.DOI.achar(val, { remendarQuebras: true });
  if (!achadosIniciais.length) return 0;

  for (const a of achadosIniciais) {
    if (!porChave.has(a.chave)) porChave.set(a.chave, a.doi);
  }

  if (!marcasOcultas) campo.classList.add("vd-campo-com-doi");
  let chaveAberta = null;

  const aoMoverMouse = (ev) => {
    if (marcasOcultas) { I.DICA.esconder(); return; }
    const ach = I.DOI.achar(campo.value || "", { remendarQuebras: true });
    if (!ach.length) { I.DICA.esconder(); return; }
    const caixas = retangulosDoiEmTextarea(campo, ach);
    const x = ev.clientX, y = ev.clientY;
    const hit = caixas.find(c =>
      x >= c.rect.left - 2 && x <= c.rect.right + 2 &&
      y >= c.rect.top - 2 && y <= c.rect.bottom + 2
    );
    if (hit) {
      const ch = hit.achado.chave;
      chaveAberta = ch;
      const r = estado.get(ch);
      I.DICA.mostrarEmRetangulo(hit.rect, r ? r.estado : "pendente", hit.achado.doi, r);
    } else if (chaveAberta) {
      chaveAberta = null;
      I.DICA.esconder();
    }
  };

  const aoCursor = () => {
    if (marcasOcultas) return;
    const pos = typeof campo.selectionStart === "number" ? campo.selectionStart : -1;
    if (pos < 0) return;
    const ach = I.DOI.achar(campo.value || "", { remendarQuebras: true });
    const noCursor = ach.find(a => pos >= a.inicio && pos <= a.fim);
    if (!noCursor) return;
    const caixas = retangulosDoiEmTextarea(campo, [noCursor]);
    const r = estado.get(noCursor.chave);
    const alvoRect = caixas.length ? caixas[0].rect : campo.getBoundingClientRect();
    chaveAberta = noCursor.chave;
    I.DICA.mostrarEmRetangulo(alvoRect, r ? r.estado : "pendente", noCursor.doi, r);
  };

  const aoSair = () => {
    chaveAberta = null;
    I.DICA.esconder();
  };

  campo.addEventListener("mousemove", aoMoverMouse);
  campo.addEventListener("keyup", aoCursor);
  campo.addEventListener("click", aoCursor);
  campo.addEventListener("mouseleave", aoSair);
  campo.addEventListener("blur", aoSair);

  camposMarcados.push({ campo, aoMoverMouse, aoCursor, aoSair });
  return achadosIniciais.length;
}

/* ─────────────────────────── 4. Overlays p/ Google Docs, Word Online e contenteditable ──
 *
 * No Google Docs (<canvas>) e no Word Online / editores contenteditable, não
 * podemos partir os nós do editor sem estragar a digitação. Em vez disso,
 * desenhamos links/retângulos `<a class="vd-overlay">` numa camada flutuante
 * (`#validador-doi-camada-overlay`) alinhada sobre o texto visível na tela,
 * recalculando no `requestAnimationFrame` durante a rolagem! */

function camadaOverlay() {
  let el = document.getElementById(ID_CAMADA_OVERLAY);
  if (!el) {
    el = document.createElement("div");
    el.id = ID_CAMADA_OVERLAY;
    document.body.appendChild(el);
  }
  return el;
}

function medirPrefixoCanvas(el, texto, ate, largTotal) {
  if (!medidorCanvas) {
    const c = document.createElement("canvas");
    medidorCanvas = c.getContext && c.getContext("2d");
  }
  if (medidorCanvas) {
    try {
      const cs = getComputedStyle(el);
      const fonte = cs.font && cs.font !== "" ? cs.font
        : (cs.fontStyle + " " + cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily);
      if (fonte && cs.fontSize && cs.fontSize !== "0px") {
        medidorCanvas.font = fonte;
        const tot = medidorCanvas.measureText(texto).width;
        if (tot > 0) {
          const fator = largTotal > 0 ? largTotal / tot : 1;
          return medidorCanvas.measureText(texto.slice(0, ate)).width * fator;
        }
      }
    } catch (e) {}
  }
  return texto.length > 0 ? largTotal * (ate / texto.length) : 0;
}

/* Coleta retângulos de DOIs em:
 *   (a) Camada de acessibilidade / SVG do Google Docs (`[aria-label]`, `.kix-lineview`)
 *   (b) Nós de texto dentro de editores `contenteditable` ou Word Online (`#WACViewPanel`, `.TextRun`, `.OutlineElement`)
 *       usando `Range.getClientRects()` (precisão sub-pixel real, sem tocar no DOM!). */
function coletarRetangulosOverlay(porChaveRegistro) {
  const caixas = [];

  /* (a) Google Docs: elementos SVG / aria-label de linha */
  if (ehDocsEditor()) {
    const raizDocs = document.querySelector(".kix-appview-editor, #docs-editor") || document.body;
    const vistos = new Set();
    for (const el of raizDocs.querySelectorAll("[aria-label], .kix-lineview, .kix-wordhtmlgenerator-word-node")) {
      const t = el.getAttribute("aria-label") || el.textContent || "";
      if (t.length < 6 || !/10\.\d{4,9}\/|pmid|pubmed/i.test(t)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 6 || r.height < 6 || r.height > 240) continue;
      const idUnico = t + "@" + Math.round(r.top) + "," + Math.round(r.left);
      if (vistos.has(idUnico)) continue;
      vistos.add(idUnico);

      const ach = I.DOI.achar(t, { remendarQuebras: false });
      for (const a of ach) {
        if (porChaveRegistro && !porChaveRegistro.has(a.chave)) porChaveRegistro.set(a.chave, a.doi);
        const x0 = medirPrefixoCanvas(el, t, a.inicio, r.width);
        const x1 = medirPrefixoCanvas(el, t, a.fim, r.width);
        caixas.push({
          doi: a.doi,
          chave: a.chave,
          left: r.left + Math.min(x0, x1),
          top: r.top,
          width: Math.max(12, Math.abs(x1 - x0)),
          height: r.height,
        });
      }
    }
  }

  /* (b) Editores contenteditable e Word Online (`#WACViewPanel`, `.OutlineElement`, `[contenteditable]`)
   *     No Word Online, um mesmo parágrafo frequentemente divide o DOI em
   *     vários `<span class="TextRun">` consecutivos (ex.: `10.1038/` num span
   *     e `nature12373` no seguinte). Por isso varremos no nível dos blocos
   *     de parágrafo (`.Paragraph`, `.OutlineElement`, `p`, ou raízes
   *     `contenteditable` simples), concatenamos seus nós de texto com mapa de
   *     offset e pedimos `Range.getClientRects()` entre o nó inicial e o nó
   *     final exatos! */
  const seletoresBloco = ehWordOnline()
    ? ".Paragraph, .OutlineElement, #WACViewPanel p, [contenteditable='true'] p, [contenteditable='true']"
    : "[contenteditable='true'], [contenteditable='']";

  const blocosCand = Array.from(document.querySelectorAll(seletoresBloco));
  const nosConsumidos = new Set();

  for (const bloco of blocosCand) {
    if (bloco.id === ID_CAMADA_OVERLAY || bloco.id === I.DICA.ID) continue;
    /* Se for um container gigante que tem sub-parágrafos já na lista, pula para os filhos */
    if (bloco.matches("[contenteditable]") &&
        bloco.querySelector(".Paragraph, .OutlineElement, p")) {
      /* Ainda processaremos os filhos <p>/.Paragraph e depois o que sobrar */
    }

    const segmentos = [];
    let acumulado = "";
    const it = document.createTreeWalker(bloco, NodeFilter.SHOW_TEXT, {
      acceptNode(no) {
        if (nosConsumidos.has(no)) return NodeFilter.FILTER_REJECT;
        if (!no.nodeValue) return NodeFilter.FILTER_REJECT;
        for (let p = no.parentElement; p && p !== bloco; p = p.parentElement) {
          if (PROIBIDO_DOM.has(p.tagName)) return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let no;
    while ((no = it.nextNode())) {
      const ini = acumulado.length;
      acumulado += no.nodeValue;
      segmentos.push({ no, ini, fim: acumulado.length });
    }
    if (acumulado.length < 6 || !/10\.\d{4,9}\/|pmid|pubmed/i.test(acumulado)) continue;

    const ach = I.DOI.achar(acumulado, { remendarQuebras: false });
    if (!ach.length) continue;

    for (const s of segmentos) nosConsumidos.add(s.no);

    const acharPosNo = (offsetGlobal, ehFim) => {
      for (const seg of segmentos) {
        if (ehFim ? (offsetGlobal >= seg.ini && offsetGlobal <= seg.fim)
                  : (offsetGlobal >= seg.ini && offsetGlobal < seg.fim)) {
          return { no: seg.no, offset: offsetGlobal - seg.ini };
        }
      }
      const ult = segmentos[segmentos.length - 1];
      return { no: ult.no, offset: ult.no.nodeValue.length };
    };

    for (const a of ach) {
      if (porChaveRegistro && !porChaveRegistro.has(a.chave)) {
        porChaveRegistro.set(a.chave, a.doi);
      }
      try {
        const pIni = acharPosNo(a.inicio, false);
        const pFim = acharPosNo(a.fim, true);
        const range = document.createRange();
        range.setStart(pIni.no, pIni.offset);
        range.setEnd(pFim.no, pFim.offset);
        for (const r of Array.from(range.getClientRects())) {
          if (r.width < 4 || r.height < 4) continue;
          caixas.push({
            doi: a.doi,
            chave: a.chave,
            left: r.left,
            top: r.top,
            width: r.width,
            height: r.height,
          });
        }
      } catch (e) {}
    }
  }

  return caixas;
}

function redesenharOverlays() {
  rafAgendado = false;
  const camada = document.getElementById(ID_CAMADA_OVERLAY);
  if (!overlaysDocs.length && !ehDocsEditor() && !ehWordOnline() &&
      !document.querySelector("[contenteditable='true'], [contenteditable='']")) {
    if (camada) camada.textContent = "";
    return;
  }

  const novosDois = new Map();
  const caixas = coletarRetangulosOverlay(novosDois);
  const alvo = camadaOverlay();
  alvo.textContent = "";

  if (!caixas.length) return;

  /* Se durante a rolagem de um documento virtualizado (Google Docs / Word Online)
   * apareceram DOIs novos na tela, incorpora à lista da aba e avisa o service worker! */
  let descobriuNovo = false;
  const setAtuais = new Set(doisVarridos.map(d => I.DOI.chave(d)));
  for (const [ch, d] of novosDois) {
    if (!setAtuais.has(ch)) {
      doisVarridos.push(d);
      setAtuais.add(ch);
      descobriuNovo = true;
    }
  }
  if (descobriuNovo) {
    chrome.runtime.sendMessage({
      tipo: "dois-descobertos-rolagem",
      dois: doisVarridos,
      n: marcas.length + linksMarcados.length + camposMarcados.length + caixas.length,
    }).catch(() => {});
  }

  const frag = document.createDocumentFragment();
  for (const c of caixas) {
    const a = document.createElement("a");
    a.className = "vd-overlay";
    a.href = I.DOI.url(c.doi);
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.dataset.vdChave = c.chave;
    a.dataset.vdDoi = c.doi;
    a.style.left = (window.scrollX + c.left) + "px";
    a.style.top = (window.scrollY + c.top) + "px";
    a.style.width = c.width + "px";
    a.style.height = c.height + "px";
    atualizarVisualElemento(a, "vd-overlay", c.doi, estado.get(c.chave));
    a.addEventListener("mouseenter", () => abrirDicaElemento(a));
    a.addEventListener("focus", () => abrirDicaElemento(a));
    a.addEventListener("mouseleave", I.DICA.esconder);
    a.addEventListener("blur", I.DICA.esconder);
    frag.appendChild(a);
  }
  alvo.appendChild(frag);
}

function agendarOverlays() {
  if (rafAgendado) return;
  rafAgendado = true;
  requestAnimationFrame(redesenharOverlays);
}

function ativarObservadorVirtual() {
  if (obsVirtual) return;
  window.addEventListener("scroll", agendarOverlays, { passive: true, capture: true });
  window.addEventListener("resize", agendarOverlays, { passive: true });
  try {
    const alvoObs = document.querySelector(".kix-appview-editor, #docs-editor, #WACViewPanel") || document.body;
    obsVirtual = new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.target && (m.target.id === ID_CAMADA_OVERLAY || m.target.id === I.DICA.ID)) continue;
        agendarOverlays();
        break;
      }
    });
    obsVirtual.observe(alvoObs, { childList: true, subtree: true });
  } catch (e) {}
}

function desativarObservadorVirtual() {
  if (obsVirtual) {
    obsVirtual.disconnect();
    obsVirtual = null;
  }
  window.removeEventListener("scroll", agendarOverlays, { capture: true });
  window.removeEventListener("resize", agendarOverlays);
}

/* ─────────────────────────── varredura principal ── */

function definirVisibilidadeMarcas(ocultar) {
  marcasOcultas = !!ocultar;
  const raizHtml = document.documentElement;
  if (raizHtml) {
    if (marcasOcultas) raizHtml.classList.add("vd-marcas-ocultas");
    else raizHtml.classList.remove("vd-marcas-ocultas");
  }
  for (const c of camposMarcados) {
    if (marcasOcultas) c.campo.classList.remove("vd-campo-com-doi");
    else c.campo.classList.add("vd-campo-com-doi");
  }
  if (marcasOcultas) I.DICA.esconder();
  return { ok: true, ocultas: marcasOcultas };
}

function varrer(doisExtras) {
  const cacheAnterior = new Map(estado);
  limpar();
  definirVisibilidadeMarcas(false);
  for (const [k, v] of cacheAnterior) estado.set(k, v);

  const porChave = new Map();
  /* chave do identificador -> texto da referência em que ele apareceu */
  const referencias = new Map();
  if (Array.isArray(doisExtras)) {
    for (const d of doisExtras) {
      const ch = I.DOI.chave(d);
      if (ch && !porChave.has(ch)) porChave.set(ch, d);
    }
  }

  let total = 0;

  /* 1. Nós de texto normais (sites, periódicos, PDF.js `.textLayer`, leitor-pdf)
   *
   * A decisão de o que casa mora no núcleo, em `I.DOI.acharEmPedacos`: ele
   * recebe os nós de texto na ordem da página e sabe que um identificador
   * pode estar partido entre elementos — o rótulo "PMID:" num `<span>`, a
   * indentação do HTML, e o número num `<strong>`. Aqui ficou só a parte que
   * precisa do DOM: percorrer os nós e sublinhar o trecho devolvido.
   *
   * `indice` diz em que nó o identificador TERMINA, e é nele que a marca
   * entra: o rótulo, que ficou no nó anterior, não é sublinhado. */
  if (!ehDocsEditor()) {
    const nos = Array.from(nosDeTextoSeguros(document.body));
    const porNo = new Map();
    for (const a of I.DOI.acharEmPedacos(nos.map(n => n.nodeValue), { remendarQuebras: false })) {
      if (!porChave.has(a.chave)) porChave.set(a.chave, a.doi);
      if (!referencias.has(a.chave)) {
        const ref = textoDaReferencia(nos[a.indice]);
        if (ref) referencias.set(a.chave, ref);
      }
      let fila = porNo.get(a.indice);
      if (!fila) { fila = []; porNo.set(a.indice, fila); }
      fila.push(a);
    }
    for (const [i, achados] of porNo) total += marcarNo(nos[i], achados);
  }

  /* 2. Links <a href> já existentes na página */
  for (const a of document.querySelectorAll("a:not(.vd-marca):not(.vd-overlay)")) {
    const d = extrairDoiDeLink(a);
    if (!d) continue;
    const ch = I.DOI.chave(d);
    if (!porChave.has(ch)) porChave.set(ch, d);
    if ((a.textContent || "").trim().length > 0) {
      decorarLinkExistente(a, d);
      total++;
    }
  }

  /* 3. Campos <textarea> e <input> de texto com DOIs */
  for (const campo of document.querySelectorAll("textarea, input[type='text'], input[type='search'], input[type='url'], input:not([type])")) {
    total += ligarCampoTexto(campo, porChave);
  }

  /* 4. Overlays para Google Docs (<canvas>), Word Online e áreas contenteditable */
  const caixasOverlay = coletarRetangulosOverlay(porChave);
  if (caixasOverlay.length > 0 || ehDocsEditor() || ehWordOnline()) {
    overlaysDocs = Array.from(porChave.values());
    total += caixasOverlay.length;
    ativarObservadorVirtual();
    redesenharOverlays();
  }

  doisVarridos = Array.from(porChave.values());

  const ehDocs = ehDocsEditor();
  return {
    docs: ehDocs,
    wordOnline: ehWordOnline(),
    n: total,
    dois: doisVarridos,
    resultados: Array.from(estado.values()),
    titulo: document.title,
    endereco: location.href,
    referencias: Array.from(referencias.entries()),
    aviso: ehDocs && doisVarridos.length === 0
      ? "Google Docs detectado: use “Ler documento completo do Google Docs” abaixo para buscar todos os DOIs do arquivo (e ativar os tooltips nas linhas visíveis)."
      : "",
  };
}

function aplicar(res) {
  if (!res) return;
  const ch = I.DOI.chave(res.pedido || res.doi);
  estado.set(ch, res);
  for (const el of marcas) {
    if (el.dataset.vdChave !== ch) continue;
    atualizarVisualElemento(el, CLASSE, el.textContent, res);
  }
  for (const item of linksMarcados) {
    if (item.el.dataset.vdChave !== ch) continue;
    atualizarVisualElemento(item.el, CLASSE_LINK, item.el.dataset.vdDoi || "", res);
  }
  for (const ov of document.querySelectorAll("a.vd-overlay")) {
    if (ov.dataset.vdChave !== ch) continue;
    atualizarVisualElemento(ov, "vd-overlay", ov.dataset.vdDoi || "", res);
  }
}

function estadoAtual() {
  return {
    docs: ehDocsEditor(),
    wordOnline: ehWordOnline(),
    varrido: doisVarridos.length > 0 || marcas.length > 0 || linksMarcados.length > 0 || camposMarcados.length > 0,
    ocultas: marcasOcultas,
    n: marcas.length + linksMarcados.length + camposMarcados.length +
       document.querySelectorAll("a.vd-overlay").length,
    dois: doisVarridos,
    resultados: Array.from(estado.values()),
    titulo: document.title,
    endereco: location.href,
  };
}

function limpar() {
  desativarObservadorVirtual();
  marcasOcultas = false;
  if (document.documentElement) document.documentElement.classList.remove("vd-marcas-ocultas");
  overlaysDocs = [];
  const cam = document.getElementById(ID_CAMADA_OVERLAY);
  if (cam) cam.remove();

  for (const el of marcas) {
    const pai = el.parentNode;
    if (!pai) continue;
    pai.replaceChild(document.createTextNode(el.textContent), el);
    pai.normalize();
  }
  marcas = [];

  for (const item of linksMarcados) {
    const el = item.el;
    el.removeEventListener("mouseenter", item.aoEntrar);
    el.removeEventListener("focus", item.aoEntrar);
    el.removeEventListener("mouseleave", item.aoSair);
    el.removeEventListener("blur", item.aoSair);
    el.classList.remove(
      CLASSE_LINK, "vd-e-pendente", "vd-e-ok", "vd-e-inexistente", "vd-e-erro"
    );
    delete el.dataset.vdChave;
    delete el.dataset.vdDoi;
    delete el.dataset.vdSinal;
    if (item.titleOriginal !== null) el.setAttribute("title", item.titleOriginal);
    if (item.ariaOriginal !== null) el.setAttribute("aria-label", item.ariaOriginal);
  }
  linksMarcados = [];

  for (const c of camposMarcados) {
    c.campo.classList.remove("vd-campo-com-doi");
    c.campo.removeEventListener("mousemove", c.aoMoverMouse);
    c.campo.removeEventListener("keyup", c.aoCursor);
    c.campo.removeEventListener("click", c.aoCursor);
    c.campo.removeEventListener("mouseleave", c.aoSair);
    c.campo.removeEventListener("blur", c.aoSair);
  }
  camposMarcados = [];

  doisVarridos = [];
  estado.clear();
  I.DICA.esconder();
}

chrome.runtime.onMessage.addListener((msg, remetente, responder) => {
  if (!msg || !msg.tipo) return;
  if (msg.tipo === "ping") { responder({ ok: true }); return; }
  if (msg.tipo === "estado") { responder(estadoAtual()); return; }
  if (msg.tipo === "varrer") { responder(varrer(msg.doisExtras)); return; }
  if (msg.tipo === "resultado") { aplicar(msg.res); responder({ ok: true }); return; }
  if (msg.tipo === "visibilidade-marcas") { responder(definirVisibilidadeMarcas(!!msg.ocultar)); return; }
  if (msg.tipo === "limpar") { limpar(); I.DICA.remover(); responder({ ok: true }); return; }
});

document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") I.DICA.esconder();
});
window.addEventListener("scroll", I.DICA.esconder, { passive: true });

raiz.MARCAR = { varrer, aplicar, limpar, definirVisibilidadeMarcas, estadoAtual, ehDocsEditor, ehWordOnline };

})(globalThis.VDOI = globalThis.VDOI || {});
