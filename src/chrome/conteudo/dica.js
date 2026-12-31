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
    alertaEstado: "existe no registro, com aviso grave",
    alertaRetratado: "RETRATADO",
    alertaRetratadoEmParte: "RETRATADO EM PARTE",
    alertaPreocupacao: "EXPRESSÃO DE PREOCUPAÇÃO",
    alertaCorrigido: "TEM CORREÇÃO PUBLICADA",
    avisoLinha: (rotulo, data, doi) => rotulo + (data ? " em " + data : "") + (doi ? " · " + doi : ""),
    avisoFonteRw: " (Retraction Watch)",
    avisoFonteEd: " (editora)",
    retratadoConfira: "O registro continua existindo; o que mudou é o estado dele. Citar artigo retratado às vezes é proposital — num texto que discute a retratação, por exemplo. A ferramenta mostra o que o registro diz, e a leitura é sua.",
    preprintEh: (servidor) => "Preprint do " + servidor + ", sem revisão por pares.",
    preprintSemNome: "Preprint, sem revisão por pares.",
    preprintSaiu: (doi) => "Saiu publicado como " + doi + ".",
    preprintSemSaida: "Não consta versão publicada até agora.",
    preprintConfira: "Citar o preprint é legítimo quando é essa a versão que você leu; vale conferir se a versão revisada mudou o que você está citando.",
    confTitulo: "Referência escrita × registro",
    confAnoDiverge: (naRef, noReg) => "Ano: a referência diz " + naRef + ", o registro diz " + noReg + ".",
    confAutorAusente: (noReg) => "Autoria: nenhum autor do registro (o primeiro é " + noReg + ") aparece nesta referência.",
    confOk: (campos) => "Confere com o registro: " + campos + ".",
    confCampoAno: "ano",
    confCampoAutor: "autoria",
    confCampoOnde: "periódico",
    confDivergeConfira: "Divergência não é prova de nada: periódico abreviado, ano de fascículo diferente do ano online e autoria corporativa produzem o mesmo sinal. Confira a referência na fonte.",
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
    alertaEstado: "in the registry, with a serious notice",
    alertaRetratado: "RETRACTED",
    alertaRetratadoEmParte: "PARTIALLY RETRACTED",
    alertaPreocupacao: "EXPRESSION OF CONCERN",
    alertaCorrigido: "HAS A PUBLISHED CORRECTION",
    avisoLinha: (rotulo, data, doi) => rotulo + (data ? " on " + data : "") + (doi ? " · " + doi : ""),
    avisoFonteRw: " (Retraction Watch)",
    avisoFonteEd: " (publisher)",
    retratadoConfira: "The record still exists; what changed is its status. Citing a retracted article is sometimes deliberate — in a text discussing the retraction, for instance. The tool reports what the registry says; the reading is yours.",
    preprintEh: (servidor) => "Preprint from " + servidor + ", not peer reviewed.",
    preprintSemNome: "Preprint, not peer reviewed.",
    preprintSaiu: (doi) => "Published as " + doi + ".",
    preprintSemSaida: "No published version on record so far.",
    preprintConfira: "Citing the preprint is legitimate when that is the version you read; it is worth checking whether the reviewed version changed what you are citing.",
    confTitulo: "Written reference × registry",
    confAnoDiverge: (naRef, noReg) => "Year: the reference says " + naRef + ", the registry says " + noReg + ".",
    confAutorAusente: (noReg) => "Authorship: no author from the registry (the first is " + noReg + ") appears in this reference.",
    confOk: (campos) => "Matches the registry: " + campos + ".",
    confCampoAno: "year",
    confCampoAutor: "authorship",
    confCampoOnde: "journal",
    confDivergeConfira: "A mismatch proves nothing on its own: abbreviated journal names, issue years differing from online years, and corporate authorship all produce the same signal. Check the reference against the source.",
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
    alertaEstado: "existe en el registro, con aviso grave",
    alertaRetratado: "RETRACTADO",
    alertaRetratadoEmParte: "RETRACTADO EN PARTE",
    alertaPreocupacao: "EXPRESIÓN DE PREOCUPACIÓN",
    alertaCorrigido: "TIENE CORRECCIÓN PUBLICADA",
    avisoLinha: (rotulo, data, doi) => rotulo + (data ? " el " + data : "") + (doi ? " · " + doi : ""),
    avisoFonteRw: " (Retraction Watch)",
    avisoFonteEd: " (editorial)",
    retratadoConfira: "El registro sigue existiendo; lo que cambió es su estado. Citar un artículo retractado a veces es deliberado — en un texto que discute la retractación, por ejemplo. La herramienta muestra lo que dice el registro; la lectura es tuya.",
    preprintEh: (servidor) => "Preprint de " + servidor + ", sin revisión por pares.",
    preprintSemNome: "Preprint, sin revisión por pares.",
    preprintSaiu: (doi) => "Se publicó como " + doi + ".",
    preprintSemSaida: "No consta versión publicada hasta ahora.",
    preprintConfira: "Citar el preprint es legítimo cuando es la versión que leíste; conviene revisar si la versión revisada cambió lo que estás citando.",
    confTitulo: "Referencia escrita × registro",
    confAnoDiverge: (naRef, noReg) => "Año: la referencia dice " + naRef + ", el registro dice " + noReg + ".",
    confAutorAusente: (noReg) => "Autoría: ningún autor del registro (el primero es " + noReg + ") aparece en esta referencia.",
    confOk: (campos) => "Coincide con el registro: " + campos + ".",
    confCampoAno: "año",
    confCampoAutor: "autoría",
    confCampoOnde: "revista",
    confDivergeConfira: "Una divergencia no prueba nada por sí sola: revista abreviada, año de fascículo distinto del año en línea y autoría corporativa producen la misma señal. Revisa la referencia en la fuente.",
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
  /* O identificador existe, e o registro avisa algo grave sobre a obra:
   * retratação, retratação parcial, expressão de preocupação. Nem verde nem
   * vermelho — um terceiro sinal, porque é uma terceira coisa. */
  alerta:      { sinal: "\u26a0", rotulo: DIC[idiomaAtivo].alertaEstado },
  inexistente: { sinal: "\u2717", rotulo: DIC[idiomaAtivo].inexistente },
  erro:        { sinal: "\u2014", rotulo: DIC[idiomaAtivo].erro },
};

/* Qual estado visual uma marca deve ter: o do registro, a não ser que o
 * registro traga aviso grave — aí o verde mentiria. */
function estadoVisual(res) {
  if (!res || !res.estado) return "pendente";
  if (res.estado === "ok" &&
      (res.alerta === "retratado" || res.alerta === "retratado-em-parte" ||
       res.alerta === "preocupacao")) {
    return "alerta";
  }
  return ESTADOS[res.estado] ? res.estado : "pendente";
}

function definirIdioma(cod) {
  const s = String(cod || "").toLowerCase();
  idiomaAtivo = s.startsWith("en") ? "en" : (s.startsWith("es") ? "es" : "pt");
  const T = DIC[idiomaAtivo];
  ESTADOS.pendente.rotulo = T.pendente;
  ESTADOS.ok.rotulo = T.ok;
  ESTADOS.alerta.rotulo = T.alertaEstado;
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

/* ─────────────────────────── Blocos acrescentados à dica do estado "ok" ──
 *
 * Os três respondem perguntas diferentes de "o identificador existe?":
 * se o artigo foi retratado ou corrigido, se é preprint de algo que já saiu
 * publicado, e se o que está escrito na página bate com o registro. Nenhum
 * deles dá veredito: cada um mostra o dado e a sua procedência. */

const ROTULO_ALERTA = {
  "retratado": "alertaRetratado",
  "retratado-em-parte": "alertaRetratadoEmParte",
  "preocupacao": "alertaPreocupacao",
  "corrigido": "alertaCorrigido",
};

/* Retratação e companhia. A classe visual acompanha a gravidade: retratação e
 * preocupação entram como grave, correção como nota. */
function blocoAvisos(d, r, T) {
  if (!r.avisos || !r.avisos.length) return;
  const chaveRotulo = ROTULO_ALERTA[r.alerta];
  if (!chaveRotulo) return;

  const grave = r.alerta === "retratado" || r.alerta === "retratado-em-parte" ||
                r.alerta === "preocupacao";
  d.appendChild(p(grave ? "vd-grave" : "vd-nota", T[chaveRotulo]));

  for (const a of r.avisos.slice(0, 4)) {
    const fonte = /retraction-watch/i.test(a.fonte) ? T.avisoFonteRw
                : (/publisher/i.test(a.fonte) ? T.avisoFonteEd : "");
    d.appendChild(p("vd-meta", T.avisoLinha(a.rotulo || a.tipo, a.data, a.doi) + fonte));
  }
  if (grave) d.appendChild(p("vd-confira", T.retratadoConfira));
}

/* Preprint e a versão publicada. */
function blocoPreprint(d, r, T) {
  if (!r.ehPreprint && !r.preprintDe) return;
  d.appendChild(p("vd-nota",
    r.preprintDe ? T.preprintEh(r.preprintDe) : T.preprintSemNome));
  if (r.publicadoComo && r.publicadoComo.doi) {
    d.appendChild(p("vd-nota", T.preprintSaiu(r.publicadoComo.doi)));
    d.appendChild(p("vd-confira", T.preprintConfira));
  } else if (r.preprintSemPublicacao) {
    d.appendChild(p("vd-meta", T.preprintSemSaida));
  }
}

/* Referência escrita contra registro. */
function blocoConferencia(d, r, T) {
  const c = r.conferencia;
  if (!c || !c.comparavel) return;

  if (c.ano && c.ano.estado === "diverge") {
    d.appendChild(p("vd-grave", T.confAnoDiverge(c.ano.naReferencia, c.ano.noRegistro)));
  }
  if (c.autor && c.autor.estado === "ausente" && c.autor.noRegistro) {
    d.appendChild(p("vd-grave", T.confAutorAusente(c.autor.noRegistro)));
  }
  if (c.divergencias && c.divergencias.length) {
    d.appendChild(p("vd-confira", T.confDivergeConfira));
    return;
  }
  if (c.confere && c.confere.length) {
    const nomes = { ano: T.confCampoAno, autor: T.confCampoAutor, onde: T.confCampoOnde };
    d.appendChild(p("vd-nota", T.confOk(c.confere.map(k => nomes[k]).join(", "))));
  }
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
        [...new Set(r.atualiza.map(u => u.tipo).filter(Boolean))].join(", "),
        r.atualiza.map(u => u.doi).join(", ")
      )));
    }
    blocoAvisos(d, r, T);
    blocoPreprint(d, r, T);
    blocoConferencia(d, r, T);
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

raiz.DICA = { ESTADOS, estadoVisual, definirIdioma, mostrar, mostrarEmRetangulo, esconder,
              remover, obraEmUmaLinha, detalheEmUmaLinha, ID };

})(globalThis.VDOI = globalThis.VDOI || {});
