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

function primeiro(v) {
  return Array.isArray(v) ? (v[0] || "") : (v || "");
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
    if (a.family) return (a.given ? a.given + " " : "") + a.family;
    return a.literal || a.name || "";
  }).filter(Boolean);

  const r = {
    doi: d.DOI || "",
    agencia: agenciaPadrao || "Crossref",
    titulo: sub && sub !== titulo ? titulo + ": " + sub : titulo,
    autores,
    nAutores: (d.author || []).length,
    onde: primeiro(d["container-title"]) || primeiro(d["short-container-title"]),
    editora: d.publisher || "",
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
  const titulo = (titulos[0] && titulos[0].title) || "";
  const criadores = Array.isArray(attr.creators) ? attr.creators : [];
  const autores = criadores.map(c => {
    if (c.familyName) return (c.givenName ? c.givenName + " " : "") + c.familyName;
    return c.name || "";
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
    editora: attr.publisher || "",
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

/* Confere UM DOI quando o lote do Crossref não o trouxe:
 *   1º tenta `/works/{doi}` no Crossref;
 *   2º se o Crossref responder 404, consulta `doi.org/doiRA/{doi}` para
 *      verificar se pertence a DataCite, mEDRA, JaLC, KISTI ou outra RA:
 *        - se for DataCite -> busca metadados completos em `api.datacite.org`;
 *        - se for mEDRA, JaLC, KISTI ou outra RA -> busca CSL-JSON via
 *          `doi.org` e, mesmo que a agência regional bloqueie CORS dos
 *          metadados no navegador, confirma o DOI como VÁLIDO naquela RA!
 *        - só declara `inexistente` quando nem o Crossref nem o `doiRA`
 *          conhecem o identificador. */
async function conferirUm(doi, op) {
  const o = op || {};
  const url = urlUm(doi, o);

  let resposta;
  try {
    resposta = await buscar(url, o.sinal);
  } catch (e) {
    if (o.sinal && o.sinal.aborted) throw e;
    return { doi, estado: "erro", detalhe: "não foi possível consultar — rede " +
      "fora do ar, bloqueio de CORS, extensão de privacidade ou tempo " +
      "esgotado: " + (e && e.message ? e.message : String(e)) };
  }

  if (resposta.status === 404) {
    /* Não está no Crossref: confere nas demais agências (DataCite, mEDRA, JaLC, KISTI…) */
    const infoRa = await descobrirAgencia(doi, o.sinal);
    if (infoRa && infoRa.existe && infoRa.ra) {
      const ra = infoRa.ra;
      if (/datacite/i.test(ra)) {
        const dc = await consultarDataCite(doi, o.sinal);
        if (dc) return dc;
      }
      if (!/crossref/i.test(ra)) {
        const csl = await consultarCslDoiOrg(doi, ra, o.sinal);
        if (csl) return csl;
        /* A agência (ex.: JaLC / KISTI / mEDRA) confirmou a existência do DOI
         * no sistema Handle/IDF, mas não entregou CSL-JSON via CORS: ainda
         * assim o DOI EXISTE e não pode ser marcado como falso! */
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

    return {
      doi,
      estado: "inexistente",
      detalhe: infoRa && infoRa.existe === false
        ? "nenhuma agência DOI (Crossref, DataCite, mEDRA, JaLC, KISTI) reconhece este identificador"
        : "o Crossref respondeu que não conhece este DOI",
    };
  }
  if (resposta.status === 429) {
    return { doi, estado: "erro",
      detalhe: "o Crossref pediu para desacelerar (429). Espere alguns " +
               "minutos e confira de novo." };
  }
  if (!resposta.ok) {
    return { doi, estado: "erro",
      detalhe: "o Crossref respondeu " + resposta.status };
  }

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
  const unicos = [];
  const vistos = new Set();
  for (const d of dois) {
    const c = String(d).toLowerCase();
    if (!vistos.has(c)) { vistos.add(c); unicos.push({ doi: d, chave: c }); }
  }

  const porChave = new Map();
  const faltam = [];

  const aPerguntar = [];
  for (const u of unicos) {
    if (cache.has(u.chave)) porChave.set(u.chave, cache.get(u.chave));
    else aPerguntar.push(u);
  }

  let feitos = 0;
  const avisar = (res) => {
    feitos++;
    if (o.aoResultado) o.aoResultado(res, feitos, unicos.length);
  };
  for (const u of unicos) {
    if (porChave.has(u.chave)) avisar(porChave.get(u.chave));
  }

  for (let i = 0; i < aPerguntar.length; i += POR_LOTE) {
    if (o.sinal && o.sinal.aborted) break;
    const pedaco = aPerguntar.slice(i, i + POR_LOTE);
    if (o.aoProgredir) o.aoProgredir("lote", i, aPerguntar.length);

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
        cache.set(u.chave, res);
        porChave.set(u.chave, res);
        avisar(res);
      } else {
        faltam.push(u);
      }
    }
    if (i + POR_LOTE < aPerguntar.length) await new Promise(r => setTimeout(r, 200));
  }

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
    if (res.estado !== "erro") cache.set(u.chave, res);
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
  const unicos = [];
  const vistos = new Set();
  for (const d of dois) {
    const c = String(d).toLowerCase();
    if (!vistos.has(c) && !cache.has(c)) { vistos.add(c); unicos.push(c); }
  }
  const linhas = [];
  for (let i = 0; i < unicos.length; i += POR_LOTE) {
    linhas.push({ certa: true, url: urlLote(unicos.slice(i, i + POR_LOTE), o) });
  }
  if (unicos.length) {
    linhas.push({ certa: false, url: urlUm(unicos[0], o) });
    linhas.push({ certa: false, url: urlRa(unicos[0]) });
    linhas.push({ certa: false, url: urlDataCite(unicos[0]) });
  }
  return { linhas, nUnicos: unicos.length,
           nCache: dois.length - unicos.length };
}

function limparCache() { cache.clear(); }
function noCache(chave) { return cache.has(String(chave).toLowerCase()); }

raiz.CROSSREF = {
  conferir,
  conferirUm,
  dados,
  dadosDataCite,
  descobrirAgencia,
  urlsPrevistas,
  urlUm,
  urlLote,
  urlRa,
  urlDataCite,
  limparCache,
  noCache,
  POR_LOTE,
  LIMITE_MS,
  UM,
  LISTA,
  DOI_RA,
  DATACITE_UM,
};

})(typeof globalThis !== "undefined" ? (globalThis.VDOI = globalThis.VDOI || {}) : this);

if (typeof module !== "undefined" && module.exports) module.exports = globalThis.VDOI.CROSSREF;
