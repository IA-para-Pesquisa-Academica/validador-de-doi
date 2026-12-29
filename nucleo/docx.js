/* docx.js — lê .docx sem biblioteca nenhuma.
 *
 * Um .docx é um ZIP com XML dentro. Para ler o texto bastam duas coisas
 * que o navegador já tem: a leitura do diretório central do ZIP, que é
 * aritmética de deslocamento sobre um ArrayBuffer, e `DecompressionStream`
 * com "deflate-raw", que faz o INFLATE. Nenhuma das duas precisa de
 * dependência externa — e é por isso que este arquivo existe em vez de um
 * import de CDN: o site inteiro vive sob a regra de não buscar recurso de
 * terceiro, e o documento de quem usa não pode sair da máquina.
 *
 * O que se extrai, e por que mais do que o texto
 * ---------------------------------------------
 * Além do texto corrido, saem os limites de cada parágrafo e de cada
 * `run` (o trecho contíguo com a mesma formatação, que é a unidade real
 * do Word). Os limites dos runs carregam a posição no XML de origem.
 * Isso é o que permitiria, adiante, devolver um .docx com os DOIs
 * conferidos marcados no próprio arquivo. Hoje a página usa só os
 * parágrafos, para montar o documento na tela; os deslocamentos de XML
 * ficam guardados porque recalculá-los depois significaria reler o
 * arquivo.
 *
 * Também se extrai o texto das notas de rodapé, das notas de fim e dos
 * comentários. Para esta ferramenta isso não é detalhe: em boa parte das
 * normas de citação — e em praticamente todo trabalho de Direito e de
 * História — a referência completa, com DOI, mora na nota de rodapé e não
 * numa lista no fim. Ler só o corpo do documento deixaria de fora
 * justamente onde os DOIs estão.
 */

"use strict";

(function (raiz) {

/* ────────────────────────────────────────────── ZIP ── */

function acharEOCD(dv, n) {
  /* O registro de fim do diretório central tem 22 bytes mais o
   * comentário, que pode ter até 65 535. Procura-se de trás para a
   * frente, que é o que a especificação manda. */
  const minimo = Math.max(0, n - 22 - 65535);
  for (let i = n - 22; i >= minimo; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) return i;
  }
  return -1;
}

function lerZip(buffer) {
  const dv = new DataView(buffer);
  const n = buffer.byteLength;
  const eocd = acharEOCD(dv, n);
  if (eocd < 0) throw new Error("não parece um .docx: fim do ZIP não encontrado");

  const nEntradas = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const entradas = new Map();
  const utf8 = new TextDecoder("utf-8");

  for (let k = 0; k < nEntradas; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const metodo    = dv.getUint16(p + 10, true);
    const compactado = dv.getUint32(p + 20, true);
    const original   = dv.getUint32(p + 24, true);
    const nNome     = dv.getUint16(p + 28, true);
    const nExtra    = dv.getUint16(p + 30, true);
    const nComent   = dv.getUint16(p + 32, true);
    const local     = dv.getUint32(p + 42, true);
    const nome = utf8.decode(new Uint8Array(buffer, p + 46, nNome));
    entradas.set(nome, { metodo, compactado, original, local });
    p += 46 + nNome + nExtra + nComent;
  }
  return { dv, buffer, entradas };
}

async function extrair(zip, nome) {
  const e = zip.entradas.get(nome);
  if (!e) return null;
  /* O cabeçalho local repete nome e extra com tamanhos próprios: os do
   * diretório central não servem para achar o início dos dados. */
  const nNome  = zip.dv.getUint16(e.local + 26, true);
  const nExtra = zip.dv.getUint16(e.local + 28, true);
  const inicio = e.local + 30 + nNome + nExtra;
  const dados = new Uint8Array(zip.buffer, inicio, e.compactado);

  let bytes;
  if (e.metodo === 0) {
    bytes = dados;
  } else if (e.metodo === 8) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("este navegador não tem DecompressionStream; " +
        "abra o .docx num navegador atual ou cole o texto");
    }
    const fluxo = new Blob([dados]).stream()
      .pipeThrough(new DecompressionStream("deflate-raw"));
    bytes = new Uint8Array(await new Response(fluxo).arrayBuffer());
  } else {
    throw new Error("compressão não suportada no .docx (método " + e.metodo + ")");
  }
  return new TextDecoder("utf-8").decode(bytes);
}

/* ────────────────────────────────────────────── XML ── */

function desescapar(s) {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-z]+);/g, (todo, ent) => {
    if (ent[0] === "#") {
      const cp = ent[1] === "x" || ent[1] === "X"
        ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : todo;
    }
    const tabela = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00A0" };
    return tabela[ent] !== undefined ? tabela[ent] : todo;
  });
}

/* Transforma o document.xml em texto, guardando as fronteiras.
 *
 * Deliberadamente por expressão regular, e não por DOMParser: assim o
 * mesmo código roda no navegador e nos testes em Node, e o resultado não
 * depende de como cada implementação trata espaço de nomes. Para
 * extrair texto de OOXML isso basta — a estrutura relevante (`w:p`,
 * `w:t`, `w:tab`, `w:br`) é regular e não aninha. */
function lerDocumentoXml(xml) {
  const partes = [];
  const paragrafos = [];
  const runs = [];
  let fora = 0;

  const reP = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>|<w:p\b[^>]*\/>/g;
  let mp;
  while ((mp = reP.exec(xml))) {
    const inicioParagrafo = fora;
    const interno = mp[1] || "";
    const baseXml = mp.index + (mp[0].length - interno.length - 7);

    /* Estilo do parágrafo, para a página saber o que é título. */
    const estilo = /<w:pStyle\b[^>]*w:val="([^"]*)"/.exec(interno);

    const re = /<w:t\b([^>]*)>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:cr\b[^>]*\/>/g;
    let m;
    while ((m = re.exec(interno))) {
      if (m[2] !== undefined) {
        const texto = desescapar(m[2]);
        if (texto) {
          runs.push({
            inicio: fora, fim: fora + texto.length,
            xmlInicio: baseXml + m.index, xmlFim: baseXml + m.index + m[0].length,
          });
          partes.push(texto);
          fora += texto.length;
        }
      } else if (m[0].indexOf("<w:tab") === 0) {
        partes.push("\t"); fora += 1;
      } else {
        partes.push("\n"); fora += 1;
      }
    }

    paragrafos.push({
      inicio: inicioParagrafo, fim: fora,
      estilo: estilo ? estilo[1] : null,
      titulo: !!(estilo && /^(Heading|Ttulo|Titulo|T[íi]tulo)/i.test(estilo[1])),
    });
    partes.push("\n\n");
    fora += 2;
  }

  return { texto: partes.join(""), paragrafos, runs };
}

/* ───────────────────────────────────────── entrada ── */

async function ler(arrayBuffer) {
  const zip = lerZip(arrayBuffer);

  const principal = await extrair(zip, "word/document.xml");
  if (principal === null) {
    throw new Error("o arquivo é um ZIP, mas não tem word/document.xml — " +
      "não é um .docx (um .doc antigo ou um .odt não servem aqui)");
  }
  const doc = lerDocumentoXml(principal);

  /* Notas e comentários saem à parte, cada um com seu rótulo, e quem
   * chama decide se e como junta ao corpo. Saem porque é em nota de
   * rodapé que a referência completa mora, em boa parte das normas de
   * citação; vêm separados porque juntá-los aqui obrigaria a recalcular
   * os deslocamentos de `paragrafos`, e esta função perderia a única
   * garantia que ela dá. */
  const anexos = [];
  for (const [arquivo, rotulo] of [
    ["word/footnotes.xml", "Notas de rodapé"],
    ["word/endnotes.xml", "Notas de fim"],
    ["word/comments.xml", "Comentários do documento"],
  ]) {
    try {
      const xml = await extrair(zip, arquivo);
      if (!xml) continue;
      const t = lerDocumentoXml(xml).texto.trim();
      if (t.replace(/\s/g, "").length > 20) anexos.push({ rotulo, texto: t });
    } catch (e) { /* anexo ilegível não impede ler o corpo */ }
  }

  return {
    /* O texto sai INTACTO, sem colapsar linhas em branco e sem aparar o
     * fim. Parece desleixo e é o contrário: `paragrafos` e `runs` guardam
     * deslocamentos contados sobre este texto, e qualquer retoque aqui os
     * deslocaria em silêncio — a marca no documento cairia alguns
     * caracteres ao lado, e só num arquivo com linha em branco sobrando,
     * que é o tipo de defeito que não aparece em teste nenhum. Quem quiser
     * o texto enxuto que o enxugue depois de usar as posições. */
    texto: doc.texto,
    paragrafos: doc.paragrafos,
    runs: doc.runs,
    anexos,
    arquivos: Array.from(zip.entradas.keys()),
  };
}

raiz.DOCX = { ler, lerZip, extrair, lerDocumentoXml, desescapar };

})(typeof globalThis !== "undefined" ? (globalThis.VDOI = globalThis.VDOI || {}) : this);

if (typeof module !== "undefined" && module.exports) module.exports = globalThis.VDOI.DOCX;
