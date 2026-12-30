/* dica.js — a dica que aparece sobre um DOI marcado, com suporte a PT, EN e ES.
 *
 * A dica é montada com nós de DOM, nunca com innerHTML: o texto vem da
 * página de terceiro e do registro, e nenhum dos dois é confiável a ponto
 * de virar marcação.
 */

"use strict";

(function (raiz) {

const DIC = {
  pt: {
    pendente: "ainda não conferido",
    ok: "confere com o registro",
    inexistente: "nenhuma agência DOI reconhece este identificador",
    erro: "não foi possível consultar",
    registro: "Registro",
    citacaoUm: " citação",
    citacoesMuitas: " citações",
    semTitulo: "(registro sem título)",
    semAutoria: "(registro sem autoria nem ano)",
    avisoRetrat: (tipos, dois) => "Este identificador é um aviso de " + tipos + ", referente a " + dois + ".",
    okConfira: (ag) => "O identificador existe" + (ag ? " (" + ag + ")" : "") +
      ". Falta a pergunta que só você responde: é esta a obra que a referência cita?",
    inexTitulo: "Identificador não encontrado nas bases habilitadas",
    inexGrave: "Confira a digitação na fonte original.",
    inexConfira: "Conferido nas bases habilitadas (Crossref, PubMed, DataCite, mEDRA, JaLC, KISTI). Isto indica DOI/PMID inexistente ou erro de digitação, mas não prova autoria por IA.",
    erroTitulo: "Não foi possível consultar",
    erroConfira: "Isto não diz nada sobre o identificador — diz que a consulta de rede não completou.",
    pendTitulo: "Ainda não verificado",
    pendConfira: "Nada saiu deste navegador. Clique em Validar no painel lateral.",
  },
  en: {
    pendente: "not verified yet",
    ok: "verified in registry",
    inexistente: "not recognized by any DOI agency",
    erro: "could not query registry",
    registro: "Registry",
    citacaoUm: " citation",
    citacoesMuitas: " citations",
    semTitulo: "(untitled record)",
    semAutoria: "(no authorship or year in record)",
    avisoRetrat: (tipos, dois) => "This identifier is a notice of " + tipos + " referring to " + dois + ".",
    okConfira: (ag) => "This identifier exists" + (ag ? " (" + ag + ")" : "") +
      ". Now check what only a human reader can verify: is this the work actually cited?",
    inexTitulo: "Identifier not found in enabled databases",
    inexGrave: "Check for typos against the original source.",
    inexConfira: "Checked against enabled databases (Crossref, PubMed, DataCite, mEDRA, JaLC, KISTI). A missing DOI/PMID may indicate a typo or hallucination, never standalone proof of AI use.",
    erroTitulo: "Could not query registry",
    erroConfira: "This says nothing about the identifier itself — the network request did not complete.",
    pendTitulo: "Not verified yet",
    pendConfira: "Nothing has left your browser. Use the extension side panel to validate.",
  },
  es: {
    pendente: "aún no verificado",
    ok: "coincide con el registro",
    inexistente: "ninguna agencia DOI reconoce este identificador",
    erro: "no se pudo consultar",
    registro: "Registro",
    citacaoUm: " cita",
    citacoesMuitas: " citas",
    semTitulo: "(registro sin título)",
    semAutoria: "(registro sin autoría ni año)",
    avisoRetrat: (tipos, dois) => "Este identificador es un aviso de " + tipos + ", referente a " + dois + ".",
    okConfira: (ag) => "El identificador existe" + (ag ? " (" + ag + ")" : "") +
      ". Falta la pregunta que solo tú respondes: ¿es esta la obra que cita la referencia?",
    inexTitulo: "Identificador no encontrado en las bases habilitadas",
    inexGrave: "Revisa la escritura en la fuente original.",
    inexConfira: "Verificado en las bases habilitadas (Crossref, PubMed, DataCite, mEDRA, JaLC, KISTI). Indica DOI/PMID inexistente o error tipográfico, pero no prueba uso de IA.",
    erroTitulo: "No se pudo consultar",
    erroConfira: "Esto no dice nada sobre el identificador: la consulta de red no se completó.",
    pendTitulo: "Aún no verificado",
    pendConfira: "Nada ha salido de este navegador. Usa el panel lateral para validar.",
  },
};

function detectarIdiomaInicial() {
  const nav = (typeof chrome !== "undefined" && chrome.i18n && chrome.i18n.getUILanguage)
    ? chrome.i18n.getUILanguage()
    : (typeof navigator !== "undefined" ? navigator.language : "pt-BR");
  const s = String(nav || "").toLowerCase();
  if (s.startsWith("en")) return "en";
  if (s.startsWith("es")) return "es";
  return "pt";
}

let idiomaAtivo = detectarIdiomaInicial();
let modoTemaAtivo = "auto";

const ESTADOS = {
  pendente:    { sinal: "?", rotulo: DIC[idiomaAtivo].pendente },
  ok:          { sinal: "\u2713", rotulo: DIC[idiomaAtivo].ok },
  inexistente: { sinal: "\u2717", rotulo: DIC[idiomaAtivo].inexistente },
  erro:        { sinal: "\u2014", rotulo: DIC[idiomaAtivo].erro },
};

function definirIdioma(cod) {
  const s = String(cod || "").toLowerCase();
  idiomaAtivo = s.startsWith("en") ? "en" : (s.startsWith("es") ? "es" : "pt");
  const T = DIC[idiomaAtivo];
  ESTADOS.pendente.rotulo = T.pendente;
  ESTADOS.ok.rotulo = T.ok;
  ESTADOS.inexistente.rotulo = T.inexistente;
  ESTADOS.erro.rotulo = T.erro;
}

function definirTemaDica(modo) {
  modoTemaAtivo = modo === "diurno" || modo === "noturno" ? modo : "auto";
  const d = document.getElementById(ID);
  if (d) {
    if (modoTemaAtivo === "auto") delete d.dataset.vdTema;
    else d.dataset.vdTema = modoTemaAtivo;
  }
}

/* Sincroniza com a preferência salva pelo usuário no painel lateral */
if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
  chrome.storage.local.get(["idioma", "modoTema"], (g) => {
    if (g && g.idioma) definirIdioma(g.idioma);
    if (g && g.modoTema) definirTemaDica(g.modoTema);
  });
  if (chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((mudancas) => {
      if (mudancas.idioma && mudancas.idioma.newValue) {
        definirIdioma(mudancas.idioma.newValue);
      }
      if (mudancas.modoTema) {
        definirTemaDica(mudancas.modoTema.newValue);
      }
    });
  }
}

const ID = "validador-doi-dica";

function p(classe, texto) {
  const el = document.createElement("p");
  if (classe) el.className = classe;
  el.textContent = texto;
  return el;
}

function obraEmUmaLinha(r) {
  const partes = [];
  if (r.autores && r.autores.length) {
    partes.push(r.autores.slice(0, 3).join("; ") + (r.nAutores > 3 ? " et al." : ""));
  }
  if (r.onde) partes.push(r.onde);
  if (r.ano) partes.push(String(r.ano));
  return partes.join(" \u00b7 ");
}

function detalheEmUmaLinha(r) {
  const T = DIC[idiomaAtivo];
  const q = [];
  if (r.agencia) q.push(T.registro + ": " + r.agencia);
  if (r.doiAssociado) q.push("DOI: " + r.doiAssociado);
  if (r.volume) q.push("v. " + r.volume);
  if (r.numero) q.push("n. " + r.numero);
  if (r.paginas) q.push("p. " + r.paginas);
  if (r.tipo) q.push(r.tipo);
  if (r.editora) q.push(r.editora);
  if (r.issn) q.push("ISSN " + r.issn);
  if (r.isbn) q.push("ISBN " + r.isbn);
  if (r.citacoes != null) {
    q.push(r.citacoes + (r.citacoes === 1 ? T.citacaoUm : T.citacoesMuitas));
  }
  return q.join(" \u00b7 ");
}

function caixa() {
  let d = document.getElementById(ID);
  if (!d) {
    d = document.createElement("div");
    d.id = ID;
    d.setAttribute("role", "tooltip");
    d.hidden = true;
    document.body.appendChild(d);
  }
  if (modoTemaAtivo === "auto") delete d.dataset.vdTema;
  else d.dataset.vdTema = modoTemaAtivo;
  return d;
}

function montar(estado, doiTexto, r) {
  const T = DIC[idiomaAtivo];
  const d = caixa();
  d.textContent = "";
  d.className = "vd-e-" + estado;

  const h = document.createElement("h4");

  if (estado === "ok") {
    h.textContent = r.titulo || T.semTitulo;
    d.appendChild(h);
    d.appendChild(p("vd-doi", doiTexto));
    d.appendChild(p(null, obraEmUmaLinha(r) || T.semAutoria));
    const m = detalheEmUmaLinha(r);
    if (m) d.appendChild(p("vd-meta", m));
    if (r.atualiza) {
      d.appendChild(p("vd-grave", T.avisoRetrat(
        r.atualiza.map(u => u.tipo).join(", "),
        r.atualiza.map(u => u.doi).join(", ")
      )));
    }
    d.appendChild(p("vd-confira", T.okConfira(r.agencia)));
  } else if (estado === "inexistente") {
    h.textContent = T.inexTitulo;
    d.appendChild(h);
    d.appendChild(p("vd-doi", doiTexto));
    d.appendChild(p("vd-grave", T.inexGrave));
    d.appendChild(p("vd-confira", T.inexConfira));
  } else if (estado === "erro") {
    h.textContent = T.erroTitulo;
    d.appendChild(h);
    d.appendChild(p("vd-doi", doiTexto));
    if (r && r.detalhe) d.appendChild(p(null, r.detalhe));
    d.appendChild(p("vd-confira", T.erroConfira));
  } else {
    h.textContent = T.pendTitulo;
    d.appendChild(h);
    d.appendChild(p("vd-doi", doiTexto));
    d.appendChild(p("vd-confira", T.pendConfira));
  }
  return d;
}

function mostrarEmRetangulo(rect, estado, doiTexto, r) {
  const d = montar(estado, doiTexto, r);
  d.hidden = false;
  const larg = d.offsetWidth, alt = d.offsetHeight;
  const livreX = document.documentElement.clientWidth;
  const livreY = document.documentElement.clientHeight;

  let x = window.scrollX + rect.left;
  if (rect.left + larg > livreX - 8) x = window.scrollX + Math.max(8, livreX - larg - 8);
  let y = window.scrollY + rect.bottom + 8;
  if (rect.bottom + alt + 8 > livreY) y = window.scrollY + cTopAcima(rect.top, alt);

  d.style.left = x + "px";
  d.style.top = Math.max(window.scrollY + 4, y) + "px";
}

function cTopAcima(top, alt) {
  return top - alt - 8;
}

function mostrar(alvo, estado, doiTexto, r) {
  mostrarEmRetangulo(alvo.getBoundingClientRect(), estado, doiTexto, r);
}

function esconder() {
  const d = document.getElementById(ID);
  if (d) d.hidden = true;
}

function remover() {
  const d = document.getElementById(ID);
  if (d) d.remove();
}

raiz.DICA = { ESTADOS, definirIdioma, mostrar, mostrarEmRetangulo, esconder,
              remover, obraEmUmaLinha, detalheEmUmaLinha, ID };

})(globalThis.VDOI = globalThis.VDOI || {});
