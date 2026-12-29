/* word-doc.js — ponte entre o Validador de DOI e a API Office.js do Microsoft Word.
 *
 * Faz dentro do Word (Desktop Windows, Desktop macOS e Word Online) o papel
 * equivalente ao de `marcar.js` + `dica.js` na extensão do Chrome:
 *   - `lerDoisDoDocumento()` lê os parágrafos do corpo, notas de rodapé e
 *     notas de fim (`WordApi 1.5` quando disponível, com fallback limpo para
 *     `WordApi 1.1`), extrai todos os DOIs com o mesmo `VDOI.DOI.achar` e
 *     marca preliminarmente em cinza claro ("Turquoise" / "LightGray");
 *   - `aplicarResultadoNoDocumento()` pinta no documento real o realce
 *     amarelo (`"Yellow"`) para DOIs encontrados e vermelho (`"Red"`) para
 *     DOIs não encontrados, e insere um **balão de comentário nativo do Word**
 *     (`range.insertComment(...)`, `WordApi 1.4+`) com os metadados completos
 *     do Crossref / DataCite / mEDRA / JaLC / KISTI (prefixado com `[Validador de DOI]`
 *     para poder ser removido ou atualizado sem apagar comentários humanos do autor!);
 *   - `selecionarDoiNoDocumento(doi)` leva o cursor do Word direto até o DOI
 *     quando o usuário clica nele na lista lateral;
 *   - `limparMarcasDoDocumento()` remove os realces dos DOIs e apaga apenas
 *     os comentários inseridos por `[Validador de DOI]`.
 */

"use strict";

(function (raiz) {

const I = raiz;
const MARCA_COMENTARIO = "[Validador de DOI]";

function wordDisponivel() {
  return typeof Word !== "undefined" && typeof Word.run === "function";
}

function suportaApi(versao) {
  try {
    return typeof Office !== "undefined" &&
      Office.context &&
      Office.context.requirements &&
      Office.context.requirements.isSetSupported("WordApi", String(versao));
  } catch (e) {
    return false;
  }
}

/* No Word `range.search()` aceita no máximo 255 caracteres e não aceita
 * quebras de linha `\r` sem normalizar. Recorta com segurança. */
function termoBuscaSeguro(bruto, doiLimpo) {
  const limpo = String(bruto || doiLimpo || "").replace(/[\r\n\t]+/g, "").trim();
  const s = limpo.length >= 8 && limpo.length <= 240 ? limpo : String(doiLimpo || "").slice(0, 240);
  return s;
}

/* Monta o texto do balão de comentário nativo do Word no idioma escolhido. */
function montarTextoComentarioWord(doi, res, idioma) {
  const idm = String(idioma || "pt").toLowerCase();
  const est = res && res.estado ? res.estado : "pendente";
  const ag = (res && res.agencia) || "Crossref";
  const L = [MARCA_COMENTARIO];

  if (est === "ok" && res) {
    if (idm === "en") {
      L.push(ag + ": DOI verified");
      if (res.titulo) L.push("Title: " + res.titulo);
      if (res.autores && res.autores.length) {
        L.push("Authors: " + res.autores.slice(0, 5).join("; ") + (res.nAutores > 5 ? " et al." : ""));
      }
      if (res.onde) L.push("Venue: " + res.onde);
      if (res.ano) L.push("Year: " + res.ano);
    } else if (idm === "es") {
      L.push(ag + ": DOI verificado");
      if (res.titulo) L.push("Título: " + res.titulo);
      if (res.autores && res.autores.length) {
        L.push("Autores: " + res.autores.slice(0, 5).join("; ") + (res.nAutores > 5 ? " et al." : ""));
      }
      if (res.onde) L.push("Publicación: " + res.onde);
      if (res.ano) L.push("Año: " + res.ano);
    } else {
      L.push(ag + ": DOI encontrado");
      if (res.titulo) L.push("Título: " + res.titulo);
      if (res.autores && res.autores.length) {
        L.push("Autores: " + res.autores.slice(0, 5).join("; ") + (res.nAutores > 5 ? " et al." : ""));
      }
      if (res.onde) L.push("Publicação: " + res.onde);
      if (res.ano) L.push("Ano: " + res.ano);
    }
    const det = [];
    if (res.volume) det.push("v. " + res.volume);
    if (res.numero) det.push("n. " + res.numero);
    if (res.paginas) det.push("p. " + res.paginas);
    if (det.length) L.push(det.join(" · "));
    if (res.citacoes != null) {
      L.push((idm === "en" ? "Citations: " : idm === "es" ? "Citas: " : "Citações: ") + res.citacoes);
    }
    L.push(I.DOI.url(doi));
  } else if (est === "inexistente") {
    if (idm === "en") {
      L.push("NOT FOUND in Crossref, DataCite, mEDRA, JaLC or KISTI");
      L.push("Queried DOI: " + doi);
      L.push("Check for typos in the original source: " + I.DOI.url(doi));
    } else if (idm === "es") {
      L.push("NO ENCONTRADO en Crossref, DataCite, mEDRA, JaLC ni KISTI");
      L.push("DOI consultado: " + doi);
      L.push("Revisa posibles errores tipográficos: " + I.DOI.url(doi));
    } else {
      L.push("NÃO ENCONTRADO no Crossref, DataCite, mEDRA, JaLC ou KISTI");
      L.push("DOI consultado: " + doi);
      L.push("Confira a digitação na fonte original: " + I.DOI.url(doi));
    }
  } else {
    L.push("DOI: " + doi);
    if (res && res.detalhe) L.push(res.detalhe);
  }
  return L.join("\n");
}

/* Remove apenas comentários anteriores criados por este suplemento (`[Validador de DOI]`),
 * preservando intactos quaisquer comentários do orientador, parecerista ou autor. */
async function removerComentariosPropriosNoContexto(context) {
  if (!suportaApi("1.4")) return 0;
  try {
    const coms = context.document.body.getComments();
    coms.load("items/content");
    await context.sync();
    let removidos = 0;
    for (const c of coms.items) {
      if (typeof c.content === "string" && c.content.indexOf(MARCA_COMENTARIO) === 0) {
        c.delete();
        removidos++;
      }
    }
    if (removidos > 0) await context.sync();
    return removidos;
  } catch (e) {
    return 0;
  }
}

/* Lê o documento Word aberto (corpo + notas de rodapé/fim quando suportadas)
 * e devolve `{ achados, grupos, dois, n }`. */
async function varrerDocumento(op) {
  const o = op || {};
  if (!wordDisponivel()) {
    throw new Error("O suplemento não está rodando dentro do Microsoft Word.");
  }

  return Word.run(async (context) => {
    const pars = context.document.body.paragraphs;
    pars.load("items/text");

    let notaRodapeCorpo = null;
    let notaFimCorpo = null;
    if (suportaApi("1.5")) {
      try {
        notaRodapeCorpo = context.document.body.footnotes.getFirstOrNullObject();
        notaFimCorpo = context.document.body.endnotes.getFirstOrNullObject();
      } catch (e) {}
    }

    await context.sync();

    const textos = pars.items.map(p => p.text || "");

    /* Tenta ler texto consolidado de notas de rodapé e notas de fim (WordApi 1.5+) */
    if (suportaApi("1.5")) {
      try {
        const fn = context.document.body.footnotes;
        const en = context.document.body.endnotes;
        fn.load("items");
        en.load("items");
        await context.sync();
        const corposNotas = [];
        for (const it of fn.items) {
          const b = it.body;
          b.load("text");
          corposNotas.push(b);
        }
        for (const it of en.items) {
          const b = it.body;
          b.load("text");
          corposNotas.push(b);
        }
        if (corposNotas.length) {
          await context.sync();
          for (const b of corposNotas) {
            if (b.text) textos.push(b.text);
          }
        }
      } catch (e) { /* versões sem coleção de notas: segue com o corpo */ }
    }

    const textoCompleto = textos.join("\n\n");
    const achados = I.DOI.achar(textoCompleto, { remendarQuebras: true });
    const grupos = I.DOI.agrupar(achados);

    /* Se o usuário pediu realce preliminar ao achar DOIs, aplica cinza claro ("LightGray") */
    if (o.marcarPendente && grupos.length > 0) {
      const buscas = [];
      for (const g of grupos) {
        const termo = termoBuscaSeguro(g.ocorrencias[0] && g.ocorrencias[0].bruto, g.doi);
        if (!termo) continue;
        const col = context.document.body.search(termo, { matchCase: false, matchWildcards: false });
        col.load("items");
        buscas.push(col);
      }
      await context.sync();
      let marcas = 0;
      for (const col of buscas) {
        for (const rng of col.items) {
          rng.font.highlightColor = "LightGray";
          marcas++;
        }
      }
      if (marcas > 0) await context.sync();
    }

    return {
      n: achados.length,
      achados,
      grupos,
      dois: grupos.map(g => g.doi),
    };
  });
}

/* Aplica no documento Word o destaque amarelo/vermelho e os balões de
 * comentário nativos para um conjunto de resultados. */
async function anotarResultados(grupos, mapaResultados, op) {
  const o = op || {};
  const usarRealce = o.realce !== false;
  const usarComentarios = o.comentarios !== false;
  const idioma = o.idioma || "pt";

  if (!wordDisponivel() || (!usarRealce && !usarComentarios)) return;

  return Word.run(async (context) => {
    /* Limpa comentários anteriores do próprio Validador para não duplicar balões */
    if (usarComentarios) {
      await removerComentariosPropriosNoContexto(context);
    }

    const fila = [];
    for (const g of grupos) {
      const res = mapaResultados.get(g.chave);
      if (!res) continue;

      /* Coleciona as variantes literais encontradas no texto (ex.: caso um DOI
       * apareça nu numa página e com maiúsculas em outra) */
      const termosVistos = new Set();
      for (const oc of g.ocorrencias || []) {
        const t = termoBuscaSeguro(oc.bruto, g.doi);
        if (t) termosVistos.add(t);
      }
      if (!termosVistos.size) termosVistos.add(termoBuscaSeguro(g.doi, g.doi));

      for (const termo of termosVistos) {
        const col = context.document.body.search(termo, { matchCase: false, matchWildcards: false });
        col.load("items");
        fila.push({ g, res, col });
      }
    }

    await context.sync();

    const podeComentar = usarComentarios && suportaApi("1.4");
    for (const item of fila) {
      const est = item.res.estado;
      const cor = est === "ok" ? "Yellow" : (est === "inexistente" ? "Red" : "LightGray");
      const txtCom = podeComentar
        ? montarTextoComentarioWord(item.g.doi, item.res, idioma)
        : "";

      for (const rng of item.col.items) {
        if (usarRealce) {
          rng.font.highlightColor = cor;
        }
        if (podeComentar) {
          try {
            rng.insertComment(txtCom);
          } catch (e) {}
        }
      }
    }

    await context.sync();
  });
}

/* Navega até a primeira ocorrência do DOI no documento Word ao clicar nele na lista. */
async function selecionarDoi(doi, brutoOpcional) {
  if (!wordDisponivel()) return;
  return Word.run(async (context) => {
    const termo = termoBuscaSeguro(brutoOpcional, doi);
    const col = context.document.body.search(termo, { matchCase: false, matchWildcards: false });
    col.load("items");
    await context.sync();
    if (col.items.length > 0) {
      col.items[0].select();
      await context.sync();
    }
  });
}

/* Remove os realces dos DOIs conhecidos e apaga os comentários `[Validador de DOI]`. */
async function limparMarcas(grupos) {
  if (!wordDisponivel()) return;
  return Word.run(async (context) => {
    await removerComentariosPropriosNoContexto(context);

    const buscas = [];
    for (const g of grupos || []) {
      const termos = new Set([termoBuscaSeguro(g.doi, g.doi)]);
      for (const oc of g.ocorrencias || []) {
        const t = termoBuscaSeguro(oc.bruto, g.doi);
        if (t) termos.add(t);
      }
      for (const termo of termos) {
        if (!termo) continue;
        const col = context.document.body.search(termo, { matchCase: false, matchWildcards: false });
        col.load("items");
        buscas.push(col);
      }
    }
    if (buscas.length) {
      await context.sync();
      for (const col of buscas) {
        for (const rng of col.items) {
          /* `null` remove o realce no Word Office.js */
          rng.font.highlightColor = null;
        }
      }
      await context.sync();
    }
  });
}

raiz.WORD_DOC = {
  wordDisponivel,
  suportaApi,
  varrerDocumento,
  anotarResultados,
  selecionarDoi,
  limparMarcas,
  montarTextoComentarioWord,
  MARCA_COMENTARIO,
};

})(globalThis.VDOI = globalThis.VDOI || {});
