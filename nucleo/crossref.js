/* crossref.js — o ÚNICO arquivo desta ferramenta que fala com a rede.
 *
 * Está sozinho, com nome próprio, para que a afirmação "o resto não faz
 * requisição" seja verificável por `grep` e não só prometida em prosa.
 * Quem auditar confere uma coisa só: que `fetch` aparece aqui e em lugar
 * nenhum mais.
 *
 * AGÊNCIAS DE REGISTRO SUPORTADAS (Crossref, DataCite, mEDRA, JaLC, KISTI…)
 * -------------------------------------------------------------------------
 * Embora o nome histórico do arquivo e do módulo seja `crossref.js` (para
 * preservar a compatibilidade com o site, a extensão e os testes), a
 * conferência agora cobre TODAS as principais agências de registro da
 * International DOI Foundation:
 *
 *   1. Crossref (`api.crossref.org/works`) — caminho primário em lote (até
 *      20 DOIs por requisição) e reconferência individual;
 *   2. Identificação oficial da agência via `https://doi.org/doiRA/{doi}`,
 *      que responde a qual agência de registro (DataCite, mEDRA, JaLC,
 *      KISTI, Airiti, ISTIC, OP, etc.) o DOI pertence, ou se ele realmente
 *      não existe no sistema global Handle/DOI;
 *   3. DataCite (`https://api.datacite.org/dois/{doi}`) — API REST pública
 *      nativa com CORS aberto para datasets, repositórios (Zenodo, Dryad,
 *      Figshare), softwares e teses;
 *   4. Negociação de conteúdo CSL-JSON (`https://doi.org/{doi}` com
 *      `Accept: application/vnd.citationstyles.csl+json`) — devolve os
 *      metadados estruturados de mEDRA, JaLC, KISTI e demais agências da
 *      IDF. Quando uma agência regional não expõe CORS no navegador ou não
 *      entrega CSL-JSON, mas `doiRA` confirmou que o DOI está registrado
 *      nela, o DOI ainda é marcado como válido (`estado: "ok"`) indicando
 *      explicitamente a agência registradora (`agencia: "JaLC"`, etc.) —
 *      nunca mais gerando falso "não encontrado" para DOIs legítimos fora
 *      do Crossref!
 */

"use strict";

(function (raiz) {

const UM = "https://api.crossref.org/works/";
const LISTA = "https://api.crossref.org/works";
const DOI_RA = "https://doi.org/doiRA/";
const DATACITE_UM = "https://api.datacite.org/dois/";
const DOI_CSL = "https://doi.org/";
const PUBMED_SUMMARY = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi";

/* Campos pedidos no lote do Crossref. */
const CAMPOS = [
  "DOI", "title", "subtitle", "author", "issued", "container-title",
  "short-container-title", "publisher", "type", "volume", "issue", "page",
  "ISSN", "ISBN", "update-to", "is-referenced-by-count",
].join(",");

const POR_LOTE = 20;
const LIMITE_MS = 25000;

/* Cache da sessão: o mesmo DOI citado em três lugares pergunta uma vez. */
const cache = new Map();

function comTempo(sinal, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(new Error("tempo esgotado")), ms || LIMITE_MS);
  if (sinal) {
    if (sinal.aborted) ctl.abort();
    else sinal.addEventListener("abort", () => ctl.abort(), { once: true });
  }
  return { sinal: ctl.signal, pronto: () => clearTimeout(t) };
}

function buscar(url, sinal, accept, ms) {
  const t = comTempo(sinal, ms);
  return fetch(url, {
    signal: t.sinal,
    headers: { "Accept": accept || "application/json" },
    referrerPolicy: "no-referrer",
    credentials: "omit",
    cache: "no-store",
  }).finally(t.pronto);
}

/* Escapa o DOI para o caminho da URL, mantendo a barra como separador. */
function noCaminho(doi) {
  return String(doi).split("/").map(encodeURIComponent).join("/");
}

/* Limpa o texto que vem dos registros.
 *
 * POR QUE ISTO É NECESSÁRIO
 * O Crossref guarda o metadado como o editor depositou, e editor deposita
 * entidade HTML: "Ciência &amp; Saúde Coletiva" é o nome real do periódico
 * no registro. Mostrado cru, o leitor vê o "&amp;" na tela. Entre os
 * periódicos brasileiros (prefixo 10.1590) isso aparece em cerca de 5% dos
 * registros — não é caso raro.
 *
 * Alguns depósitos também trazem marcação JATS no título: <i>, <sub>,
 * <sup>, <scp> (versalete) e afins, usados em nome de espécie, fórmula
 * química e notação. Tira-se a MARCAÇÃO, preservando o conteúdo.
 *
 * O que NÃO se faz é apagar todo "<...>": um título legítimo pode conter
 * "T < 4 K" ou "p < 0,05", e uma vassourada genérica comeria o texto. Só
 * as etiquetas conhecidas saem, e por nome.
 */
const ETIQUETAS = "i|em|b|strong|sub|sup|scp|sc|span|u|small|tt|code|" +
                  "italic|bold|roman|sans-serif|monospace|underline|" +
                  "inline-formula|alternatives|mml:[a-z]+|jats:[a-z-]+";
/* Duas formas, e as duas exigentes de propósito:
 *   <i>  </i>  <br/>        etiqueta nua, nada entre o nome e o ">"
 *   <span style="x">        com atributo, e atributo tem "="
 * A exigência do "=" é o que separa etiqueta de expressão. Sem ela,
 * "a<b e c>d" — um título com dois sinais de desigualdade — casava como
 * se "<b e c>" fosse um <b> com atributos, e o título virava "ad". */
const RE_ETIQUETA = new RegExp(
  "</?(?:" + ETIQUETAS + ")\\s*/?>" +
  "|<(?:" + ETIQUETAS + ")\\s+[^<>]*=[^<>]*>", "gi");

const ENTIDADES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0",
  ndash: "\u2013", mdash: "\u2014", lsquo: "\u2018", rsquo: "\u2019",
  ldquo: "\u201c", rdquo: "\u201d", hellip: "\u2026", deg: "\u00b0",
  times: "\u00d7", middot: "\u00b7", eacute: "\u00e9", agrave: "\u00e0",
  ccedil: "\u00e7", atilde: "\u00e3", otilde: "\u00f5", uuml: "\u00fc",
  alpha: "\u03b1", beta: "\u03b2", gamma: "\u03b3", delta: "\u03b4",
  mu: "\u03bc", plusmn: "\u00b1", le: "\u2264", ge: "\u2265",
};

/* Quebra e parágrafo viram ESPAÇO; as demais etiquetas somem sem deixar
 * nada. A diferença não é estética: "H<sub>2</sub>O" tem de virar "H2O",
 * e "linha<br/>seguinte" tem de virar "linha seguinte". Apagar as duas do
 * mesmo jeito grudaria as palavras num caso ou separaria a fórmula no
 * outro. */
const RE_QUEBRA = /<\/?(?:br|p|div)(?:\s[^<>]*)?\/?>/gi;

function texto(v) {
  let s = String(v == null ? "" : v);
  if (!s) return s;
  s = s.replace(RE_QUEBRA, " ").replace(RE_ETIQUETA, "");
  /* Numéricas primeiro, depois nomeadas; "&amp;lt;" (duplamente escapado,
   * que também aparece) resolve-se em duas voltas. */
  for (let volta = 0; volta < 2 && /&[a-zA-Z#]/.test(s); volta++) {
    s = s.replace(/&#x([0-9a-fA-F]+);/g, (_, h) => {
      const n = parseInt(h, 16);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : _;
    });
    s = s.replace(/&#(\d+);/g, (_, d) => {
      const n = parseInt(d, 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : _;
    });
    s = s.replace(/&([a-zA-Z][a-zA-Z0-9]{1,12});/g,
      (casou, nome) => Object.prototype.hasOwnProperty.call(ENTIDADES, nome)
        ? ENTIDADES[nome] : casou);
  }
  return s.replace(/\s+/g, " ").trim();
}

function primeiro(v) {
  return texto(Array.isArray(v) ? (v[0] || "") : (v || ""));
}

function anoDe(d) {
  for (const campo of ["issued", "published-print", "published-online", "published"]) {
    const p = d[campo] && d[campo]["date-parts"] && d[campo]["date-parts"][0];
    if (p && p[0]) return p[0];
  }
  return null;
}

/* Converte o registro do Crossref (ou CSL-JSON padrão de mEDRA / JaLC /
 * KISTI via doi.org) no objeto unificado usado pela interface. */
function dados(d, agenciaPadrao) {
  const titulo = primeiro(d.title);
  const sub = primeiro(d.subtitle);
  const autores = (d.author || []).map(a => {
    if (a.family) return texto((a.given ? a.given + " " : "") + a.family);
    return texto(a.literal || a.name || "");
  }).filter(Boolean);

  const r = {
    doi: d.DOI || "",
    agencia: agenciaPadrao || "Crossref",
    titulo: sub && sub !== titulo ? titulo + ": " + sub : titulo,
    autores,
    nAutores: (d.author || []).length,
    onde: primeiro(d["container-title"]) || primeiro(d["short-container-title"]),
    editora: texto(d.publisher || ""),
    ano: anoDe(d),
    tipo: d.type || "",
    volume: d.volume || "",
    numero: d.issue || "",
    paginas: d.page || "",
    issn: Array.isArray(d.ISSN) ? (d.ISSN[0] || "") : (d.ISSN || ""),
    isbn: Array.isArray(d.ISBN) ? (d.ISBN[0] || "") : (d.ISBN || ""),
    citacoes: typeof d["is-referenced-by-count"] === "number"
      ? d["is-referenced-by-count"] : null,
  };

  const atualiza = (d["update-to"] || []).map(u => ({
    tipo: u.type || "", doi: u.DOI || "",
    ano: u.updated && u.updated["date-parts"] && u.updated["date-parts"][0]
      ? u.updated["date-parts"][0][0] : null,
  })).filter(u => u.doi);
  if (atualiza.length) r.atualiza = atualiza;

  return r;
}

/* Converte o JSON nativo da API REST v2 do DataCite (`api.datacite.org/dois/{doi}`). */
function dadosDataCite(d, doiOriginal) {
  const attr = (d && d.data && d.data.attributes) || {};
  const titulos = Array.isArray(attr.titles) ? attr.titles : [];
  const titulo = texto((titulos[0] && titulos[0].title) || "");
  const criadores = Array.isArray(attr.creators) ? attr.creators : [];
  const autores = criadores.map(c => {
    if (c.familyName) return (c.givenName ? c.givenName + " " : "") + c.familyName;
    return texto(c.name || "");
  }).filter(Boolean);

  const container = attr.container || {};
  const tipos = attr.types || {};
  return {
    doi: attr.doi || doiOriginal || "",
    agencia: "DataCite",
    titulo,
    autores,
    nAutores: criadores.length,
    onde: container.title || "",
    editora: texto(attr.publisher || ""),
    ano: attr.publicationYear || null,
    tipo: tipos.resourceTypeGeneral || tipos.ris || "dataset",
    volume: container.volume || "",
    numero: container.issue || "",
    paginas: container.firstPage
      ? container.firstPage + (container.lastPage ? "-" + container.lastPage : "")
      : "",
    issn: container.identifierType === "ISSN" ? (container.identifier || "") : "",
    isbn: container.identifierType === "ISBN" ? (container.identifier || "") : "",
    citacoes: typeof attr.citationCount === "number" ? attr.citationCount : null,
  };
}

function urlUm(doi, op) {
  const o = op || {};
  return UM + noCaminho(doi) +
    (o.mailto ? "?mailto=" + encodeURIComponent(o.mailto) : "");
}

function urlRa(doi) {
  return DOI_RA + noCaminho(doi);
}

function urlDataCite(doi) {
  return DATACITE_UM + noCaminho(doi);
}

function extrairNumeroPmid(identificador) {
  const m = /^pmid:([1-9]\d{0,8})$/i.exec(String(identificador || "").trim());
  return m ? m[1] : null;
}

function urlPubMedLote(pmids, op) {
  const o = op || {};
  const ids = pmids.map(p => encodeURIComponent(String(p))).join(",");
  return PUBMED_SUMMARY + "?db=pubmed&retmode=json&id=" + ids +
    "&tool=validador-doi" +
    (o.mailto ? "&email=" + encodeURIComponent(o.mailto) : "");
}

/* Converte um item do JSON da NCBI E-Summary (`result[uid]`) no formato
 * unificado usado por tooltips, lista, planilha `.xlsx` e `.docx`. */
function dadosPubMed(item, uid) {
  const tituloBruto = texto((item && item.title) || "");
  const titulo = tituloBruto.replace(/\.$/, "");
  const listaAutores = Array.isArray(item && item.authors) ? item.authors : [];
  const autores = listaAutores.map(a => texto((a && a.name) || "")).filter(Boolean);

  let ano = null;
  const mAno = /\b(1[89]\d{2}|20\d{2})\b/.exec(String((item && (item.pubdate || item.sortpubdate)) || ""));
  if (mAno) ano = parseInt(mAno[1], 10);

  let doiAssociado = "";
  const idsArtigo = Array.isArray(item && item.articleids) ? item.articleids : [];
  for (const aid of idsArtigo) {
    if (aid && String(aid.idtype || "").toLowerCase() === "doi" && aid.value) {
      doiAssociado = String(aid.value).trim();
      break;
    }
  }
  if (!doiAssociado && item && item.elocationid) {
    const mDoi = /\b(10\.\d{4,9}\/[^\s]+)\b/.exec(String(item.elocationid));
    if (mDoi) doiAssociado = mDoi[1];
  }

  const tipos = Array.isArray(item && item.pubtype) ? item.pubtype : [];
  return {
    doi: "PMID:" + uid,
    pmid: String(uid),
    doiAssociado,
    agencia: "PubMed",
    titulo,
    autores,
    nAutores: listaAutores.length,
    onde: texto((item && (item.fulljournalname || item.source)) || ""),
    editora: "NCBI PubMed",
    ano,
    tipo: tipos[0] || "journal-article",
    volume: (item && item.volume) || "",
    numero: (item && item.issue) || "",
    paginas: (item && item.pages) || "",
    issn: (item && (item.essn || item.issn)) || "",
    isbn: "",
    citacoes: null,
  };
}

async function lotePubMed(uids, op) {
  const o = op || {};
  const resposta = await buscar(urlPubMedLote(uids, o), o.sinal, "application/json", 18000);
  if (!resposta.ok) throw new Error("PubMed HTTP " + resposta.status);
  const corpo = await resposta.json();
  const resObj = (corpo && corpo.result) || {};
  const mapa = new Map();

  for (const uid of uids) {
    const chaveUid = String(uid);
    const it = resObj[chaveUid];
    if (!it || it.error) {
      mapa.set(chaveUid, {
        estado: "inexistente",
        pedido: "PMID:" + chaveUid,
        doi: "PMID:" + chaveUid,
        pmid: chaveUid,
        detalhe: "o PubMed (NCBI) não encontrou nenhum artigo com o PMID " + chaveUid,
      });
    } else {
      mapa.set(chaveUid, Object.assign(
        { estado: "ok", pedido: "PMID:" + chaveUid },
        dadosPubMed(it, chaveUid)
      ));
    }
  }
  return mapa;
}

/* Pergunta ao serviço oficial da IDF (`doi.org/doiRA/{doi}`) qual agência
 * administra este DOI. Devolve:
 *   - `{ existe: true, ra: "DataCite" | "mEDRA" | "JaLC" | "KISTI" | ... }`
 *   - `{ existe: false }` quando o status da resposta é "DOI does not exist"
 *     ou "Invalid DOI"
 *   - `null` se a consulta de rede ao doiRA falhar. */
async function descobrirAgencia(doi, sinal) {
  try {
    const resp = await buscar(urlRa(doi), sinal, "application/json", 12000);
    if (!resp.ok) return null;
    const arr = await resp.json();
    const item = Array.isArray(arr) ? arr[0] : null;
    if (!item) return null;
    if (item.RA) return { existe: true, ra: String(item.RA) };
    const st = String(item.status || "").toLowerCase();
    if (st.includes("does not exist") || st.includes("invalid")) {
      return { existe: false, status: item.status };
    }
    return null;
  } catch (e) {
    if (sinal && sinal.aborted) throw e;
    return null;
  }
}

/* Busca metadados na API nativa do DataCite (`api.datacite.org`). */
async function consultarDataCite(doi, sinal) {
  try {
    const resp = await buscar(urlDataCite(doi), sinal, "application/vnd.api+json, application/json", 15000);
    if (!resp.ok) return null;
    const corpo = await resp.json();
    if (!corpo || !corpo.data) return null;
    return Object.assign({ estado: "ok", pedido: doi }, dadosDataCite(corpo, doi));
  } catch (e) {
    if (sinal && sinal.aborted) throw e;
    return null;
  }
}

/* Busca metadados via Content Negotiation CSL-JSON em `https://doi.org/{doi}`
 * para mEDRA, JaLC, KISTI e outras agências da IDF. */
async function consultarCslDoiOrg(doi, agencia, sinal) {
  try {
    const resp = await buscar(
      DOI_CSL + noCaminho(doi),
      sinal,
      "application/vnd.citationstyles.csl+json",
      15000
    );
    if (!resp.ok) return null;
    const csl = await resp.json();
    if (!csl || (typeof csl !== "object")) return null;
    const d = dados(csl, agencia);
    if (!d.doi) d.doi = doi;
    return Object.assign({ estado: "ok", pedido: doi }, d);
  } catch (e) {
    if (sinal && sinal.aborted) throw e;
    return null;
  }
}

/* Normaliza o mapa de fontes habilitadas (todas ligadas por padrão quando
 * `op.fontes` não é passado, mantendo 100% de compatibilidade com o site,
 * a extensão e a suíte de testes). */
function normalizarFontes(fontes) {
  const f = fontes || {};
  return {
    crossref: f.crossref !== false,
    datacite: f.datacite !== false,
    medra: f.medra !== false,
    jalc: f.jalc !== false,
    kisti: f.kisti !== false,
    pubmed: f.pubmed !== false,
  };
}

function agenciaHabilitada(ra, fontes) {
  const s = String(ra || "").toLowerCase();
  if (s.includes("pubmed")) return fontes.pubmed;
  if (s.includes("crossref")) return fontes.crossref;
  if (s.includes("datacite")) return fontes.datacite;
  if (s.includes("medra")) return fontes.medra;
  if (s.includes("jalc")) return fontes.jalc;
  if (s.includes("kisti")) return fontes.kisti;
  /* Outras RAs oficiais da IDF (ex.: Airiti, ISTIC, OP) seguem habilitadas
   * desde que ao menos uma fonte de consulta a doi.org esteja ativa. */
  return fontes.medra || fontes.jalc || fontes.kisti || fontes.datacite || fontes.crossref;
}

function assinaturaFontes(fontes) {
  return [
    fontes.crossref ? "C1" : "C0",
    fontes.datacite ? "D1" : "D0",
    fontes.medra ? "M1" : "M0",
    fontes.jalc ? "J1" : "J0",
    fontes.kisti ? "K1" : "K0",
    fontes.pubmed ? "P1" : "P0",
  ].join("");
}

function nomesFontesAtivas(fontes) {
  const l = [];
  if (fontes.crossref) l.push("Crossref");
  if (fontes.datacite) l.push("DataCite");
  if (fontes.medra) l.push("mEDRA");
  if (fontes.jalc) l.push("JaLC");
  if (fontes.kisti) l.push("KISTI");
  if (fontes.pubmed) l.push("PubMed");
  return l;
}

/* Confere UM DOI nas fontes habilitadas:
 *   1º se `fontes.crossref` estiver ativo, tenta `/works/{doi}` no Crossref;
 *   2º se não estiver no Crossref (ou Crossref estiver desligado) e houver
 *      outra fonte ativa (DataCite, mEDRA, JaLC, KISTI), consulta
 *      `doi.org/doiRA/{doi}` (ou DataCite direto se só DataCite estiver ativo):
 *        - se a RA pertencer a uma fonte habilitada -> busca metadados na API
 *          do DataCite ou via CSL-JSON (`doi.org`);
 *        - se a RA existir mas estiver desabilitada pelo usuário nas
 *          configurações, informa explicitamente no detalhe;
 *        - só declara `inexistente` nas fontes selecionadas quando nenhuma das
 *          fontes habilitadas reconhece o identificador. */
async function conferirUm(doi, op) {
  const o = op || {};
  const fontes = normalizarFontes(o.fontes);
  const ativas = nomesFontesAtivas(fontes);

  const uidPmid = extrairNumeroPmid(doi);
  if (uidPmid) {
    if (!fontes.pubmed) {
      return {
        doi: "PMID:" + uidPmid,
        pedido: doi,
        estado: "inexistente",
        detalhe: "PubMed (PMID) está desabilitado nas configurações",
      };
    }
    try {
      const mPm = await lotePubMed([uidPmid], o);
      return mPm.get(uidPmid) || {
        doi: "PMID:" + uidPmid,
        pedido: doi,
        estado: "inexistente",
        detalhe: "PMID não encontrado no PubMed",
      };
    } catch (e) {
      if (o.sinal && o.sinal.aborted) throw e;
      return {
        doi: "PMID:" + uidPmid,
        pedido: doi,
        estado: "erro",
        detalhe: "não foi possível consultar o PubMed: " + (e && e.message ? e.message : String(e)),
      };
    }
  }

  const ativasDoi = ativas.filter(n => n !== "PubMed");
  if (!ativasDoi.length) {
    return {
      doi,
      estado: "erro",
      detalhe: "nenhuma fonte de DOI está habilitada nas configurações",
    };
  }

  let erroRedeCrossref = null;

  if (fontes.crossref) {
    const url = urlUm(doi, o);
    let resposta = null;
    try {
      resposta = await buscar(url, o.sinal);
    } catch (e) {
      if (o.sinal && o.sinal.aborted) throw e;
      erroRedeCrossref = "não foi possível consultar — rede fora do ar, bloqueio de CORS, extensão de privacidade ou tempo esgotado: " +
        (e && e.message ? e.message : String(e));
    }

    if (resposta) {
      if (resposta.status === 429) {
        return { doi, estado: "erro",
          detalhe: "o Crossref pediu para desacelerar (429). Espere alguns minutos e confira de novo." };
      }
      if (resposta.ok) {
        let corpo;
        try {
          corpo = await resposta.json();
        } catch (e) {
          return { doi, estado: "erro", detalhe: "resposta ilegível do Crossref" };
        }
        const m = corpo && corpo.message;
        if (!m || !m.DOI) {
          return { doi, estado: "erro", detalhe: "resposta sem registro" };
        }
        return Object.assign({ estado: "ok", pedido: doi }, dados(m, "Crossref"));
      }
      if (resposta.status !== 404) {
        erroRedeCrossref = "o Crossref respondeu " + resposta.status;
      }
    }
  }

  const temOutrasFontes = fontes.datacite || fontes.medra || fontes.jalc || fontes.kisti;
  if (!temOutrasFontes) {
    if (erroRedeCrossref) {
      return { doi, estado: "erro", detalhe: erroRedeCrossref };
    }
    return {
      doi,
      estado: "inexistente",
      detalhe: "o Crossref respondeu que não conhece este DOI",
    };
  }

  /* Consulta as demais fontes habilitadas (DataCite, mEDRA, JaLC, KISTI…) */
  const infoRa = await descobrirAgencia(doi, o.sinal);
  if (infoRa && infoRa.existe && infoRa.ra) {
    const ra = infoRa.ra;
    if (!agenciaHabilitada(ra, fontes)) {
      return {
        doi,
        estado: "inexistente",
        detalhe: "registrado na agência " + ra + " (fonte desabilitada nas configurações; fontes ativas: " + ativas.join(", ") + ")",
      };
    }
    if (/datacite/i.test(ra) && fontes.datacite) {
      const dc = await consultarDataCite(doi, o.sinal);
      if (dc) return dc;
    }
    if (/crossref/i.test(ra) && fontes.crossref) {
      const cslCr = await consultarCslDoiOrg(doi, "Crossref", o.sinal);
      if (cslCr) return cslCr;
    }
    if (!/crossref/i.test(ra)) {
      const csl = await consultarCslDoiOrg(doi, ra, o.sinal);
      if (csl) return csl;
      return {
        estado: "ok",
        pedido: doi,
        doi,
        agencia: ra,
        titulo: "(DOI válido registrado na agência " + ra + ")",
        autores: [],
        nAutores: 0,
        onde: "Agência de registro: " + ra,
        editora: "",
        ano: null,
        tipo: "",
        volume: "",
        numero: "",
        paginas: "",
        issn: "",
        isbn: "",
        citacoes: null,
      };
    }
  }

  /* Se doiRA falhou na rede mas DataCite está habilitado, tenta DataCite diretamente */
  if (!infoRa && fontes.datacite) {
    const dcDireto = await consultarDataCite(doi, o.sinal);
    if (dcDireto) return dcDireto;
  }

  if (erroRedeCrossref && !infoRa) {
    return { doi, estado: "erro", detalhe: erroRedeCrossref };
  }

  return {
    doi,
    estado: "inexistente",
    detalhe: infoRa && infoRa.existe === false
      ? "nenhuma agência DOI (" + ativas.join(", ") + ") reconhece este identificador"
      : "não encontrado nas fontes habilitadas (" + ativas.join(", ") + ")",
  };
}

function urlLote(chaves, op) {
  const o = op || {};
  return LISTA + "?filter=" +
    chaves.map(c => "doi:" + encodeURIComponent(c)).join(",") +
    "&select=" + encodeURIComponent(CAMPOS) +
    "&rows=" + chaves.length +
    (o.mailto ? "&mailto=" + encodeURIComponent(o.mailto) : "");
}

async function lote(chaves, op) {
  const o = op || {};
  const resposta = await buscar(urlLote(chaves, o), o.sinal);
  if (!resposta.ok) throw new Error("HTTP " + resposta.status);
  const corpo = await resposta.json();
  const itens = (corpo && corpo.message && corpo.message.items) || [];
  const achados = new Map();
  for (const it of itens) {
    if (it && it.DOI) achados.set(String(it.DOI).toLowerCase(), dados(it, "Crossref"));
  }
  return achados;
}

async function conferir(dois, op) {
  const o = op || {};
  const fontes = normalizarFontes(o.fontes);
  const ativas = nomesFontesAtivas(fontes);
  const sig = assinaturaFontes(fontes);

  const unicos = [];
  const vistos = new Set();
  for (const d of dois) {
    const c = String(d).trim().toLowerCase();
    if (!vistos.has(c)) {
      vistos.add(c);
      unicos.push({
        doi: d,
        chave: c,
        pmid: extrairNumeroPmid(d),
        chaveCache: sig + ":" + c,
      });
    }
  }

  if (!ativas.length) {
    return unicos.map(u => {
      const r = {
        doi: u.doi,
        pedido: u.doi,
        estado: "erro",
        detalhe: "nenhuma fonte de referência está habilitada nas configurações",
      };
      if (o.aoResultado) o.aoResultado(r, 1, unicos.length);
      return r;
    });
  }

  const porChave = new Map();
  const faltam = [];

  const aPerguntarDois = [];
  const aPerguntarPmids = [];
  for (const u of unicos) {
    if (cache.has(u.chaveCache)) {
      porChave.set(u.chave, cache.get(u.chaveCache));
    } else if (u.pmid) {
      aPerguntarPmids.push(u);
    } else {
      aPerguntarDois.push(u);
    }
  }

  let feitos = 0;
  const avisar = (res) => {
    feitos++;
    if (o.aoResultado) o.aoResultado(res, feitos, unicos.length);
  };
  for (const u of unicos) {
    if (porChave.has(u.chave)) avisar(porChave.get(u.chave));
  }

  /* 1. Lote de PMIDs na API E-Summary do NCBI PubMed (até 100 PMIDs por chamada) */
  if (aPerguntarPmids.length) {
    if (!fontes.pubmed) {
      for (const u of aPerguntarPmids) {
        const res = {
          doi: u.doi,
          pedido: u.doi,
          estado: "inexistente",
          detalhe: "PubMed (PMID) está desabilitado nas configurações",
        };
        porChave.set(u.chave, res);
        avisar(res);
      }
    } else {
      const LOTE_PM = 80;
      for (let i = 0; i < aPerguntarPmids.length; i += LOTE_PM) {
        if (o.sinal && o.sinal.aborted) break;
        const pedaco = aPerguntarPmids.slice(i, i + LOTE_PM);
        if (o.aoProgredir) o.aoProgredir("pubmed", i, aPerguntarPmids.length);
        try {
          const mapaPm = await lotePubMed(pedaco.map(u => u.pmid), o);
          for (const u of pedaco) {
            const r = Object.assign(
              {},
              mapaPm.get(u.pmid) || { estado: "inexistente", doi: u.doi, detalhe: "PMID não encontrado" },
              { pedido: u.doi }
            );
            if (r.estado !== "erro") cache.set(u.chaveCache, r);
            porChave.set(u.chave, r);
            avisar(r);
          }
        } catch (e) {
          if (o.sinal && o.sinal.aborted) break;
          for (const u of pedaco) {
            const r = {
              doi: u.doi,
              pedido: u.doi,
              estado: "erro",
              detalhe: "não foi possível consultar o PubMed: " + String((e && e.message) || e),
            };
            porChave.set(u.chave, r);
            avisar(r);
          }
        }
        if (i + LOTE_PM < aPerguntarPmids.length) await new Promise(r => setTimeout(r, 340));
      }
    }
  }

  /* 2. Lote de DOIs no Crossref */
  if (fontes.crossref) {
    for (let i = 0; i < aPerguntarDois.length; i += POR_LOTE) {
      if (o.sinal && o.sinal.aborted) break;
      const pedaco = aPerguntarDois.slice(i, i + POR_LOTE);
      if (o.aoProgredir) o.aoProgredir("lote", i, aPerguntarDois.length);

      let achados = null;
      try {
        achados = await lote(pedaco.map(u => u.chave), o);
      } catch (e) {
        if (o.sinal && o.sinal.aborted) break;
        achados = new Map();
      }

      for (const u of pedaco) {
        const d = achados.get(u.chave);
        if (d) {
          const res = Object.assign({ estado: "ok", pedido: u.doi }, d);
          cache.set(u.chaveCache, res);
          porChave.set(u.chave, res);
          avisar(res);
        } else {
          faltam.push(u);
        }
      }
      if (i + POR_LOTE < aPerguntarDois.length) await new Promise(r => setTimeout(r, 200));
    }
  } else {
    for (const u of aPerguntarDois) faltam.push(u);
  }

  /* 3. Conferência individual de DOIs restantes (Crossref individual / DataCite / mEDRA / JaLC / KISTI) */
  for (let i = 0; i < faltam.length; i++) {
    if (o.sinal && o.sinal.aborted) break;
    const u = faltam[i];
    if (o.aoProgredir) o.aoProgredir("conferindo", i, faltam.length);
    let res;
    try {
      res = await conferirUm(u.doi, o);
    } catch (e) {
      if (o.sinal && o.sinal.aborted) break;
      res = { doi: u.doi, estado: "erro", detalhe: String((e && e.message) || e) };
    }
    if (res.estado !== "erro") cache.set(u.chaveCache, res);
    porChave.set(u.chave, res);
    avisar(res);
    if (i + 1 < faltam.length) await new Promise(r => setTimeout(r, 150));
  }

  if (o.aoProgredir) o.aoProgredir("fim", unicos.length, unicos.length);
  return unicos.map(u => porChave.get(u.chave) ||
    { doi: u.doi, estado: "erro", detalhe: "consulta interrompida" });
}

function urlsPrevistas(dois, op) {
  const o = op || {};
  const fontes = normalizarFontes(o.fontes);
  const sig = assinaturaFontes(fontes);
  const unicosDoi = [];
  const unicosPmid = [];
  const vistos = new Set();
  for (const d of dois) {
    const c = String(d).trim().toLowerCase();
    if (!vistos.has(c) && !cache.has(sig + ":" + c)) {
      vistos.add(c);
      const pm = extrairNumeroPmid(d);
      if (pm) unicosPmid.push(pm);
      else unicosDoi.push(c);
    }
  }
  const linhas = [];
  if (fontes.pubmed && unicosPmid.length) {
    for (let i = 0; i < unicosPmid.length; i += 80) {
      linhas.push({ certa: true, url: urlPubMedLote(unicosPmid.slice(i, i + 80), o) });
    }
  }
  if (fontes.crossref) {
    for (let i = 0; i < unicosDoi.length; i += POR_LOTE) {
      linhas.push({ certa: true, url: urlLote(unicosDoi.slice(i, i + POR_LOTE), o) });
    }
  }
  if (unicosDoi.length) {
    if (fontes.crossref) linhas.push({ certa: false, url: urlUm(unicosDoi[0], o) });
    if (fontes.datacite || fontes.medra || fontes.jalc || fontes.kisti) {
      linhas.push({ certa: false, url: urlRa(unicosDoi[0]) });
    }
    if (fontes.datacite) linhas.push({ certa: false, url: urlDataCite(unicosDoi[0]) });
  }
  const totalUnicos = unicosDoi.length + unicosPmid.length;
  return { linhas, nUnicos: totalUnicos,
           nCache: dois.length - totalUnicos };
}

function limparCache() { cache.clear(); }
function noCache(chave, op) {
  const sig = assinaturaFontes(normalizarFontes(op && op.fontes));
  return cache.has(sig + ":" + String(chave).toLowerCase());
}

raiz.CROSSREF = {
  conferir,
  conferirUm,
  dados,
  dadosDataCite,
  dadosPubMed,
  descobrirAgencia,
  normalizarFontes,
  agenciaHabilitada,
  nomesFontesAtivas,
  urlsPrevistas,
  urlUm,
  urlLote,
  urlRa,
  urlDataCite,
  urlPubMedLote,
  limparCache,
  noCache,
  POR_LOTE,
  LIMITE_MS,
  UM,
  LISTA,
  DOI_RA,
  DATACITE_UM,
  PUBMED_SUMMARY,
};

})(typeof globalThis !== "undefined" ? (globalThis.VDOI = globalThis.VDOI || {}) : this);

if (typeof module !== "undefined" && module.exports) module.exports = globalThis.VDOI.CROSSREF;
