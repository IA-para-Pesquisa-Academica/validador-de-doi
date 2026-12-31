/* exportar.js — gera .xlsx e .docx anotados, localmente no navegador.
 *
 * SEM REDE. Nenhuma dependência externa, nenhum import de CDN: tanto o
 * SpreadsheetML (.xlsx) quanto o WordprocessingML (.docx) são pacotes
 * OOXML (ZIP com XML dentro), montados em memória a partir do texto/DOCX
 * aberto e das respostas que já voltaram do Crossref.
 *
 * Convenção visual pedida nos dois formatos:
 *   - amarelo = DOI encontrado no Crossref ("ok")
 *   - vermelho = DOI não encontrado no Crossref ("inexistente")
 *   - âmbar = encontrado, com aviso no registro ("alerta": retratação,
 *     retratação parcial, expressão de preocupação)
 *   - dados do Crossref anexados na forma de comentário nativo (nota de
 *     célula no Excel / LibreOffice Calc e balão de comentário no Word /
 *     LibreOffice Writer / Google Docs).
 *
 * Quando a entrada da página veio de um .docx aberto pelo usuário, o
 * arquivo exportado preserva o pacote original (estilos, imagens, tabelas,
 * cabeçalhos, notas) e injeta apenas o realce (<w:highlight>) e as marcas
 * de comentário (<w:commentRangeStart>, <w:commentRangeEnd>,
 * <w:commentReference>) nos trechos correspondentes aos DOIs do corpo,
 * mesclando com eventuais comentários que o documento já trouxesse.
 * Quando a entrada foi texto colado, gera um .docx limpo com os mesmos
 * parágrafos, realces e comentários.
 */

"use strict";

(function (raiz) {

/* ───────────────────────────────────────── ZIP (método 0) ── */

function crc32(bytes) {
  let tabela = crc32.tabela;
  if (!tabela) {
    tabela = crc32.tabela = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      tabela[n] = c >>> 0;
    }
  }
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) {
    crc = (crc >>> 8) ^ tabela[(crc ^ bytes[i]) & 0xFF];
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

/* Monta um ZIP armazenado (método 0, sem compressão).
 * `arquivos` é uma lista de [nome, conteudo], onde `conteudo` pode ser
 * string UTF-8 ou Uint8Array (para preservar binários como imagens de um
 * .docx original sem recompactar). Devolve Uint8Array. */
function montarZip(arquivos) {
  const cod = new TextEncoder();
  const partes = [];
  const central = [];
  let desloc = 0;

  const u16 = (v) => [v & 0xFF, (v >>> 8) & 0xFF];
  const u32 = (v) => [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF];

  for (const [nome, conteudo] of arquivos) {
    const dados = typeof conteudo === "string" ? cod.encode(conteudo)
      : (conteudo instanceof Uint8Array ? conteudo : new Uint8Array(conteudo));
    const nomeB = cod.encode(nome);
    const soma = crc32(dados);

    const cab = new Uint8Array([].concat(
      u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(33),
      u32(soma), u32(dados.length), u32(dados.length),
      u16(nomeB.length), u16(0)
    ));
    partes.push(cab, nomeB, dados);

    const cen = new Uint8Array([].concat(
      u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(33),
      u32(soma), u32(dados.length), u32(dados.length),
      u16(nomeB.length), u16(0), u16(0), u16(0), u16(0), u32(0),
      u32(desloc)
    ));
    central.push(cen, nomeB);
    desloc += cab.length + nomeB.length + dados.length;
  }

  let tamDir = 0;
  for (const b of central) tamDir += b.length;

  const fim = new Uint8Array([].concat(
    u32(0x06054b50), u16(0), u16(0), u16(arquivos.length),
    u16(arquivos.length), u32(tamDir), u32(desloc), u16(0)
  ));

  let total = desloc + tamDir + fim.length;
  const saida = new Uint8Array(total);
  let pos = 0;
  for (const b of partes) { saida.set(b, pos); pos += b.length; }
  for (const b of central) { saida.set(b, pos); pos += b.length; }
  saida.set(fim, pos);
  return saida;
}

/* Extrai os bytes descomprimidos de uma entrada do ZIP lido por docx.js. */
async function extrairBytes(zip, nome) {
  const e = zip.entradas.get(nome);
  if (!e) return null;
  const nNome  = zip.dv.getUint16(e.local + 26, true);
  const nExtra = zip.dv.getUint16(e.local + 28, true);
  const inicio = e.local + 30 + nNome + nExtra;
  const dados = new Uint8Array(zip.buffer, inicio, e.compactado);

  if (e.metodo === 0) return new Uint8Array(dados);
  if (e.metodo === 8) {
    const fluxo = new Blob([dados]).stream()
      .pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(fluxo).arrayBuffer());
  }
  throw new Error("compressão não suportada no .docx (método " + e.metodo + ")");
}

/* ───────────────────────────────────────── XML e texto ── */

/* Remove caracteres de controle inválidos em XML 1.0 (exceto \t, \n, \r)
 * e escapa entidades básicas. */
function escXml(v) {
  const s = v == null ? "" : String(v);
  return s
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* Avisos graves do registro: a obra existe, e o registro diz algo sobre ela
 * que muda o peso da citação. Amarelo diria só "encontrado". */
const ALERTAS_GRAVES = ["retratado", "retratado-em-parte", "preocupacao"];

const ROTULO_ALERTA = {
  "retratado": "RETRATADO",
  "retratado-em-parte": "RETRATADO EM PARTE",
  "preocupacao": "EXPRESSÃO DE PREOCUPAÇÃO",
  "corrigido": "TEM CORREÇÃO PUBLICADA",
};

function estadoDe(resultado, chave) {
  const r = resultado && typeof resultado.get === "function"
    ? resultado.get(chave) : null;
  if (!r || !r.estado) return "pendente";
  if (r.estado === "ok" && ALERTAS_GRAVES.indexOf(r.alerta) >= 0) return "alerta";
  return r.estado;
}

/* As três linhas novas do comentário: o que o registro avisa sobre a obra,
 * se é preprint, e como a referência escrita se compara ao registro. Tudo
 * metadado — nada disso exigiu mandar o documento a lugar nenhum. */
function linhasDeAviso(r) {
  const L = [];
  if (r.avisos && r.avisos.length && ROTULO_ALERTA[r.alerta]) {
    L.push("AVISO DO REGISTRO: " + ROTULO_ALERTA[r.alerta]);
    for (const a of r.avisos.slice(0, 4)) {
      const fonte = /retraction-watch/i.test(a.fonte) ? " (Retraction Watch)"
                  : (/publisher/i.test(a.fonte) ? " (editora)" : "");
      L.push("  " + (a.rotulo || a.tipo) +
        (a.data ? " em " + a.data : "") + (a.doi ? " -> " + a.doi : "") + fonte);
    }
  }
  if (r.ehPreprint || r.preprintDe) {
    L.push(r.preprintDe
      ? "Preprint do " + r.preprintDe + ", sem revisão por pares."
      : "Preprint, sem revisão por pares.");
    if (r.publicadoComo && r.publicadoComo.doi) {
      L.push("Saiu publicado como " + r.publicadoComo.doi + ".");
    } else if (r.preprintSemPublicacao) {
      L.push("Não consta versão publicada até agora.");
    }
  }
  const c = r.conferencia;
  if (c && c.comparavel) {
    if (c.ano && c.ano.estado === "diverge") {
      L.push("Referência × registro — ano: a referência diz " + c.ano.naReferencia +
        ", o registro diz " + c.ano.noRegistro + ".");
    }
    if (c.autor && c.autor.estado === "ausente" && c.autor.noRegistro) {
      L.push("Referência × registro — autoria: nenhum autor do registro (o " +
        "primeiro é " + c.autor.noRegistro + ") aparece nesta referência.");
    }
    if (!(c.divergencias || []).length && c.confere && c.confere.length) {
      const nomes = { ano: "ano", autor: "autoria", onde: "periódico" };
      L.push("Referência × registro: confere em " +
        c.confere.map(k => nomes[k]).join(", ") + ".");
    }
  }
  return L;
}

function urlDoi(doi) {
  if (raiz.DOI && typeof raiz.DOI.url === "function") return raiz.DOI.url(doi);
  return "https://doi.org/" + String(doi || "").split("/")
    .map(encodeURIComponent).join("/");
}

/* Linhas de texto do comentário (usadas tanto no balão do Word quanto na
 * nota de célula do Excel). */
function linhasComentario(doi, chave, resultado) {
  const r = resultado && typeof resultado.get === "function"
    ? resultado.get(chave) : null;
  const est = r && r.estado ? r.estado : "pendente";
  const L = [];

  if (est === "ok" && r) {
    for (const linha of linhasDeAviso(r)) L.push(linha);
    L.push((r.agencia || "Crossref") + ": DOI encontrado");
    L.push("DOI: " + (r.doi || doi));
    if (r.titulo) L.push("Título: " + r.titulo);
    if (r.autores && r.autores.length) {
      const lista = r.autores.slice(0, 6).join("; ") +
        (r.nAutores > 6 ? " et al." : "");
      L.push("Autores: " + lista);
    }
    if (r.onde) L.push("Publicação: " + r.onde);
    if (r.editora) L.push("Editora: " + r.editora);
    if (r.ano) L.push("Ano: " + r.ano);
    const det = [];
    if (r.volume) det.push("v. " + r.volume);
    if (r.numero) det.push("n. " + r.numero);
    if (r.paginas) det.push("p. " + r.paginas);
    if (r.tipo) det.push("tipo: " + r.tipo);
    if (det.length) L.push("Detalhes: " + det.join(" · "));
    if (r.issn) L.push("ISSN: " + r.issn);
    if (r.isbn) L.push("ISBN: " + r.isbn);
    if (r.citacoes != null) L.push("Citações no Crossref: " + r.citacoes);
    if (r.atualiza && r.atualiza.length) {
      L.push("AVISO: atualização/retratação (" +
        r.atualiza.map(u => u.tipo + " -> " + u.doi).join(", ") + ")");
    }
    L.push("Link: " + urlDoi(doi));
  } else if (est === "inexistente") {
    L.push("Registro DOI (Crossref / DataCite / mEDRA / JaLC / KISTI): NÃO encontrado");
    L.push("DOI consultado: " + doi);
    if (r && r.detalhe) L.push("Detalhe: " + r.detalhe);
    L.push("Nota: verifique a digitação ou abra " + urlDoi(doi) + ".");
  } else if (est === "erro") {
    L.push("Crossref: erro na consulta");
    L.push("DOI: " + doi);
    if (r && r.detalhe) L.push("Motivo: " + r.detalhe);
    L.push("Link: " + urlDoi(doi));
  } else {
    L.push("Crossref: ainda não conferido");
    L.push("DOI: " + doi);
    L.push("Clique em “Conferir no Crossref” antes de exportar para incluir os metadados.");
  }
  return L;
}

/* Cor do realce no Word (<w:highlight w:val="..."/>).
 * Amarelo = encontrado; vermelho = não encontrado; verde-oliva ("darkYellow",
 * a cor mais próxima de âmbar que o Word oferece) = encontrado com aviso
 * grave no registro, que não é a mesma coisa que estar errado. */
function corHighlightWord(est) {
  if (est === "ok") return "yellow";
  if (est === "alerta") return "darkYellow";
  if (est === "inexistente") return "red";
  if (est === "erro") return "lightGray";
  return null;
}

/* ───────────────────────────────────────── .XLSX ── */

function colLetra(idx0) {
  let n = idx0 + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/* Gera um arquivo .xlsx (Uint8Array) com todos os DOIs agrupados:
 *   - linha inteira destacada em amarelo (encontrado) ou vermelho (não
 *     encontrado);
 *   - comentário nativo do Excel (nota + desenho VML para compatibilidade
 *     universal com Excel, LibreOffice Calc e Numbers) na célula do DOI,
 *     contendo os dados retornados pelo Crossref. */
function gerarXlsx(grupos, resultado) {
  const cabecalho = [
    "DOI", "Ocorrências", "Estado", "Título (Crossref)", "Autores",
    "Publicação / Periódico", "Ano", "Tipo", "Volume", "Número",
    "Páginas", "Editora", "ISSN", "ISBN", "Citações",
    "Aviso do registro", "Preprint", "Referência × registro",
    "URL", "Detalhe",
  ];

  const ROTULO_ESTADO = {
    ok: "Encontrado no Crossref",
    alerta: "Encontrado, com aviso no registro",
    inexistente: "Não encontrado no Crossref",
    erro: "Erro na consulta",
    pendente: "Não conferido",
  };

  /* Uma célula por sinal, para quem filtra a planilha. */
  const colAviso = (r) => (r.avisos && r.avisos.length && ROTULO_ALERTA[r.alerta])
    ? ROTULO_ALERTA[r.alerta] + " (" + r.avisos.length + ")" : "";
  const colPreprint = (r) => {
    if (!r.ehPreprint && !r.preprintDe) return "";
    /* Aqui é célula de planilha, não frase: sem nome de servidor, a palavra
     * genérica serve de valor da coluna. */
    const nome = r.preprintDe || "preprint";
    if (r.publicadoComo && r.publicadoComo.doi) {
      return nome + " -> publicado como " + r.publicadoComo.doi;
    }
    return nome + (r.preprintSemPublicacao ? " (sem versão publicada)" : "");
  };
  const colConferencia = (r) => {
    const c = r.conferencia;
    if (!c || !c.comparavel) return "";
    if (c.divergencias && c.divergencias.length) {
      return "diverge em " + c.divergencias.join(", ");
    }
    return c.confere && c.confere.length ? "confere em " + c.confere.join(", ") : "";
  };

  const linhas = grupos.map((g) => {
    const est = estadoDe(resultado, g.chave);
    const r = (resultado && resultado.get(g.chave)) || {};
    const valores = [
      { t: "s", v: g.doi },
      { t: "n", v: g.ocorrencias ? g.ocorrencias.length : 1 },
      { t: "s", v: ROTULO_ESTADO[est] || est },
      { t: "s", v: r.titulo || "" },
      { t: "s", v: (r.autores || []).join("; ") },
      { t: "s", v: r.onde || "" },
      r.ano != null && r.ano !== "" ? { t: "n", v: r.ano } : { t: "s", v: "" },
      { t: "s", v: r.tipo || "" },
      { t: "s", v: r.volume || "" },
      { t: "s", v: r.numero || "" },
      { t: "s", v: r.paginas || "" },
      { t: "s", v: r.editora || "" },
      { t: "s", v: r.issn || "" },
      { t: "s", v: r.isbn || "" },
      typeof r.citacoes === "number" ? { t: "n", v: r.citacoes } : { t: "s", v: "" },
      { t: "s", v: colAviso(r) },
      { t: "s", v: colPreprint(r) },
      { t: "s", v: colConferencia(r) },
      { t: "s", v: urlDoi(g.doi) },
      { t: "s", v: r.detalhe || "" },
    ];
    return { estado: est, valores, comentario: linhasComentario(g.doi, g.chave, resultado) };
  });

  const larguras = [
    36, 13, 32, 48, 36, 32, 8, 18, 10, 10, 14, 24, 14, 16, 12,
    26, 34, 24, 42, 34,
  ];
  return gerarXlsxTabela({ cabecalho, linhas, larguras });
}

/* Planilha genérica com o mesmo visual: cabeçalho azul-marinho, linha amarela
 * (encontrado), vermelha (não encontrado) ou cinza (erro / pendente), filtro,
 * cabeçalho congelado e comentário opcional na coluna A.
 *   op.cabecalho: ["Coluna", ...]
 *   op.linhas:    [{ estado, valores: [{t:"s"|"n", v}], comentario?: [linhas] }]
 *   op.larguras:  larguras das colunas (opcional)
 *   op.nomeAba / op.autor (opcionais) */
function gerarXlsxTabela(op) {
  const cabecalho = op.cabecalho || [];
  const linhasEnt = op.linhas || [];
  const larguras = op.larguras || cabecalho.map(() => 22);
  const nomeAba = escXml(String(op.nomeAba || "Conferência de DOI").replace(/[\\\/?*\[\]:]/g, " ").slice(0, 31));
  const autor = escXml(op.autor || "Validador de DOI (Crossref)");

  /* Estilos (xl/styles.xml):
   *   0 = padrão
   *   1 = cabeçalho (fundo azul-marinho #15365C, texto branco em negrito)
   *   2 = encontrado -> amarelo (#FFF59D, texto #1A1A1A)
   *   3 = não encontrado -> vermelho (#FFCDD2, texto #7F1D1D, negrito no DOI)
   *   4 = erro / pendente -> cinza neutro (#F3F4F6)
   *   5 = aviso no registro -> âmbar (#FFE9C7, texto #7A4E00) */
  const stylesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="5">' +
      '<font><sz val="11"/><color rgb="FF1A1A1A"/><name val="Calibri"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
      '<font><sz val="11"/><color rgb="FF1A1A1A"/><name val="Calibri"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FF7F1D1D"/><name val="Calibri"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FF7A4E00"/><name val="Calibri"/></font>' +
    '</fonts>' +
    '<fills count="7">' +
      '<fill><patternFill patternType="none"/></fill>' +
      '<fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FF15365C"/><bgColor indexed="64"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF59D"/><bgColor indexed="64"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFFFCDD2"/><bgColor indexed="64"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFF3F4F6"/><bgColor indexed="64"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFFFE9C7"/><bgColor indexed="64"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="2">' +
      '<border><left/><right/><top/><bottom/><diagonal/></border>' +
      '<border>' +
        '<left style="thin"><color rgb="FFD0D7DE"/></left>' +
        '<right style="thin"><color rgb="FFD0D7DE"/></right>' +
        '<top style="thin"><color rgb="FFD0D7DE"/></top>' +
        '<bottom style="thin"><color rgb="FFD0D7DE"/></bottom>' +
        '<diagonal/>' +
      '</border>' +
    '</borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="6">' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
      '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
      '<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
      '<xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
      '<xf numFmtId="0" fontId="4" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
    '</cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>';

  const celTexto = (ref, val, s) => {
    const str = val == null ? "" : String(val);
    const pres = /^\s|\s$|\n/.test(str) ? ' xml:space="preserve"' : "";
    return '<c r="' + ref + '" s="' + s + '" t="inlineStr"><is><t' + pres + '>' +
      escXml(str) + '</t></is></c>';
  };
  const celNum = (ref, val, s) =>
    '<c r="' + ref + '" s="' + s + '"><v>' + Number(val) + '</v></c>';

  const linhasXml = [];
  /* Linha 1: cabeçalho */
  const celsCab = cabecalho.map((h, j) => celTexto(colLetra(j) + "1", h, 1)).join("");
  linhasXml.push('<row r="1" ht="24" customHeight="1">' + celsCab + '</row>');

  const comentarios = []; /* { ref, linha0, col0, texto } */

  linhasEnt.forEach((ln, idx) => {
    const numLinha = idx + 2;
    const est = ln.estado;
    const s = est === "ok" ? 2
            : (est === "inexistente" ? 3 : (est === "alerta" ? 5 : 4));
    const valores = ln.valores || [];

    const cels = valores.map((item, j) => {
      const ref = colLetra(j) + numLinha;
      return item.t === "n" ? celNum(ref, item.v, s) : celTexto(ref, item.v, s);
    }).join("");

    linhasXml.push('<row r="' + numLinha + '">' + cels + '</row>');

    if (!ln.comentario || !ln.comentario.length) return;
    const linhasCom = ln.comentario;
    comentarios.push({
      ref: "A" + numLinha,
      linha0: numLinha - 1,
      col0: 0,
      linhas: linhasCom,
    });
  });

  const colsXml = '<cols>' + larguras.map((w, i) =>
    '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'
  ).join("") + '</cols>';

  const ultimaCol = colLetra(cabecalho.length - 1);
  const ultimaLin = Math.max(1, linhasEnt.length + 1);
  const dim = 'A1:' + ultimaCol + ultimaLin;
  const temCom = comentarios.length > 0;

  const sheetXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"' +
    ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<dimension ref="' + dim + '"/>' +
    '<sheetViews><sheetView workbookViewId="0">' +
      '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
    '</sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="18"/>' +
    colsXml +
    '<sheetData>' + linhasXml.join("") + '</sheetData>' +
    '<autoFilter ref="' + dim + '"/>' +
    (temCom ? '<legacyDrawing r:id="rIdVml1"/>' : '') +
    '</worksheet>';

  const commentsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<authors><author>' + autor + '</author></authors>' +
    '<commentList>' +
    comentarios.map((c) => {
      const cab = c.linhas[0] || "";
      const resto = c.linhas.slice(1).join("\n");
      return '<comment ref="' + c.ref + '" authorId="0"><text>' +
        '<r><rPr><b/><sz val="9"/><color rgb="FF15365C"/><rFont val="Calibri"/></rPr>' +
        '<t xml:space="preserve">' + escXml(cab + (resto ? "\n" : "")) + '</t></r>' +
        (resto
          ? '<r><rPr><sz val="9"/><color rgb="FF1A1A1A"/><rFont val="Calibri"/></rPr>' +
            '<t xml:space="preserve">' + escXml(resto) + '</t></r>'
          : '') +
        '</text></comment>';
    }).join("") +
    '</commentList></comments>';

  /* VML exigido pelo Excel para posicionar e exibir notas/comentários de
   * célula sem acusar reparo ao abrir a planilha. */
  const vmlXml =
    '<xml xmlns:v="urn:schemas-microsoft-com:vml"' +
    ' xmlns:o="urn:schemas-microsoft-com:office:office"' +
    ' xmlns:x="urn:schemas-microsoft-com:office:excel">' +
    '<o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="1"/></o:shapelayout>' +
    '<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe">' +
      '<v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/>' +
    '</v:shapetype>' +
    comentarios.map((c, idx) => {
      const id = 1025 + idx;
      const r0 = c.linha0;
      const r1 = r0 + Math.min(10, Math.max(4, c.linhas.length));
      return '<v:shape id="_x0000_s' + id + '" type="#_x0000_t202"' +
        ' style="position:absolute;margin-left:108pt;margin-top:6pt;width:260pt;height:125pt;z-index:' + (idx + 1) + ';visibility:hidden"' +
        ' fillcolor="#ffffe1" o:insetmode="auto">' +
        '<v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/>' +
        '<v:path o:connecttype="none"/><v:textbox style="mso-direction-alt:auto">' +
        '<div style="text-align:left"></div></v:textbox>' +
        '<x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/>' +
        '<x:Anchor>1, 15, ' + r0 + ', 4, 5, 30, ' + r1 + ', 18</x:Anchor>' +
        '<x:AutoFill>False</x:AutoFill>' +
        '<x:Row>' + r0 + '</x:Row><x:Column>' + c.col0 + '</x:Column>' +
        '</x:ClientData></v:shape>';
    }).join("") +
    '</xml>';

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"' +
    ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets><sheet name="' + nomeAba + '" sheetId="1" r:id="rId1"/></sheets>' +
    '</workbook>';

  const workbookRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '</Relationships>';

  const sheetRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rIdCom1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="../comments1.xml"/>' +
    '<Relationship Id="rIdVml1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing" Target="../drawings/vmlDrawing1.vml"/>' +
    '</Relationships>';

  const rootRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    (temCom
      ? '<Override PartName="/xl/comments1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>'
      : '') +
    '</Types>';

  const entradas = [
    ["[Content_Types].xml", contentTypes],
    ["_rels/.rels", rootRels],
    ["xl/workbook.xml", workbookXml],
    ["xl/_rels/workbook.xml.rels", workbookRels],
    ["xl/styles.xml", stylesXml],
    ["xl/worksheets/sheet1.xml", sheetXml],
  ];
  if (temCom) {
    entradas.push(["xl/worksheets/_rels/sheet1.xml.rels", sheetRels]);
    entradas.push(["xl/comments1.xml", commentsXml]);
    entradas.push(["xl/drawings/vmlDrawing1.vml", vmlXml]);
  }
  return montarZip(entradas);
}

/* ───────────────────────────────────────── .DOCX ── */

function montarComentarioWordXml(id, dataIso, linhas) {
  const cab = linhas[0] || "";
  const resto = linhas.slice(1);
  const pCab = '<w:p><w:pPr><w:spacing w:after="40"/></w:pPr>' +
    '<w:r><w:rPr><w:b/><w:sz w:val="18"/></w:rPr>' +
    '<w:t xml:space="preserve">' + escXml(cab) + '</w:t></w:r></w:p>';
  const ps = resto.map((l) =>
    '<w:p><w:pPr><w:spacing w:after="20"/></w:pPr>' +
    '<w:r><w:rPr><w:sz w:val="18"/></w:rPr>' +
    '<w:t xml:space="preserve">' + escXml(l) + '</w:t></w:r></w:p>'
  ).join("");
  return '<w:comment w:id="' + id + '" w:author="Validador de DOI (Crossref)"' +
    ' w:date="' + dataIso + '" w:initials="DOI">' + pCab + ps + '</w:comment>';
}

function injetarHighlightEmRPr(rPrXml, cor) {
  if (!cor) return rPrXml || "";
  const tag = '<w:highlight w:val="' + cor + '"/>';
  if (!rPrXml) return '<w:rPr>' + tag + '</w:rPr>';
  if (/<w:highlight\b[^>]*\/>/.test(rPrXml)) {
    return rPrXml.replace(/<w:highlight\b[^>]*\/>/, tag);
  }
  return rPrXml.replace(/<\/w:rPr>/, tag + '</w:rPr>');
}

/* Gera um .docx novo a partir de texto puro (aba "Colar texto"), marcando
 * cada ocorrência de DOI com <w:highlight> (amarelo ou vermelho) e um
 * comentário lateral com os dados do Crossref. */
function gerarDocxDeTexto(texto, achados, resultado, dataIso) {
  const t = String(texto || "");
  const ord = (achados || []).slice().sort((a, b) => a.inicio - b.inicio);
  let proxId = 1;
  const comentariosXml = [];

  /* Marca onde há DOI para não cortar parágrafo no meio de um DOI remendado. */
  const dentro = new Uint8Array(t.length + 1);
  for (const a of ord) {
    for (let i = a.inicio; i < a.fim && i < t.length; i++) dentro[i] = 1;
  }

  /* Divide o texto em parágrafos a cada quebra de linha fora de DOI. */
  const pars = [];
  let ini = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "\n" && !dentro[i]) {
      pars.push({ inicio: ini, fim: i });
      ini = i + 1;
    }
  }
  if (ini <= t.length) pars.push({ inicio: ini, fim: t.length });

  const runTexto = (str, cor) => {
    if (!str) return "";
    /* Preserva quebras internas (ex.: DOI remendado) como espaço ou <w:br/>. */
    const pedacos = str.replace(/\r\n/g, "\n").split("\n");
    const rPr = cor ? '<w:rPr><w:highlight w:val="' + cor + '"/></w:rPr>' : '';
    const conteudo = pedacos.map((p, k) =>
      (k > 0 ? '<w:br/>' : '') + '<w:t xml:space="preserve">' + escXml(p) + '</w:t>'
    ).join("");
    return '<w:r>' + rPr + conteudo + '</w:r>';
  };

  const corpoPars = pars.map((p) => {
    let pos = p.inicio;
    let runsXml = "";
    for (const a of ord) {
      if (a.inicio >= p.fim || a.fim <= p.inicio) continue;
      const aIni = Math.max(p.inicio, a.inicio);
      const aFim = Math.min(p.fim, a.fim);
      if (aIni > pos) runsXml += runTexto(t.slice(pos, aIni), null);

      const est = estadoDe(resultado, a.chave);
      const cor = corHighlightWord(est);
      const cid = proxId++;
      comentariosXml.push(montarComentarioWordXml(
        cid, dataIso, linhasComentario(a.doi, a.chave, resultado)
      ));

      runsXml += '<w:commentRangeStart w:id="' + cid + '"/>' +
        runTexto(t.slice(aIni, aFim), cor) +
        '<w:commentRangeEnd w:id="' + cid + '"/>' +
        '<w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr>' +
        '<w:commentReference w:id="' + cid + '"/></w:r>';
      pos = aFim;
    }
    if (pos < p.fim) runsXml += runTexto(t.slice(pos, p.fim), null);
    return '<w:p><w:pPr><w:spacing w:after="120"/></w:pPr>' + runsXml + '</w:p>';
  }).join("");

  const temCom = comentariosXml.length > 0;

  const docXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:body>' + corpoPars +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418"/>' +
    '</w:sectPr></w:body></w:document>';

  const stylesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:docDefaults><w:rPrDefault><w:rPr>' +
    '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>' +
    '<w:sz w:val="22"/><w:lang w:val="pt-BR"/>' +
    '</w:rPr></w:rPrDefault></w:docDefaults>' +
    '<w:style w:type="character" w:styleId="CommentReference">' +
    '<w:name w:val="annotation reference"/><w:rPr><w:sz w:val="16"/></w:rPr>' +
    '</w:style></w:styles>';

  const commentsFile =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    comentariosXml.join("") + '</w:comments>';

  const docRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    (temCom
      ? '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>'
      : '') +
    '</Relationships>';

  const rootRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>';

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    (temCom
      ? '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.wordprocessingml.comments+xml"/>'
      : '') +
    '</Types>';

  /* Nota: o ContentType oficial de comments.xml em WordprocessingML é
   * application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml */
  const contentTypesCorreto = contentTypes.replace(
    "wordprocessingml.wordprocessingml.comments+xml",
    "wordprocessingml.comments+xml"
  );

  const entradas = [
    ["[Content_Types].xml", contentTypesCorreto],
    ["_rels/.rels", rootRels],
    ["word/document.xml", docXml],
    ["word/styles.xml", stylesXml],
    ["word/_rels/document.xml.rels", docRels],
  ];
  if (temCom) entradas.push(["word/comments.xml", commentsFile]);
  return montarZip(entradas);
}

/* Anota um XML de parte do Word (como word/document.xml) preservando toda
 * a estrutura, formatação, links, tabelas e parágrafos originais.
 *
 * Para cada parágrafo <w:p>, mapeia os elementos <w:r> e seus <w:t> na
 * mesma escala de caracteres usada por docx.js, divide apenas os runs onde
 * um DOI começa ou termina, aplica <w:highlight> nos runs do DOI e envolve
 * o DOI com <w:commentRangeStart/> … <w:commentRangeEnd/><w:commentReference/>. */
function anotarXmlWord(xml, achados, resultado, estadoId, dataIso) {
  const desescapar = raiz.DOCX && raiz.DOCX.desescapar
    ? raiz.DOCX.desescapar
    : (s) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<")
              .replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");

  const ord = (achados || []).slice().sort((a, b) => a.inicio - b.inicio);
  let fora = 0;

  /* Percorre os parágrafos exatamente na mesma cadência de docx.lerDocumentoXml
   * para que os deslocamentos [inicio, fim) batam caractere por caractere. */
  const reP = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>|<w:p\b[^>]*\/>/g;
  const edicoes = []; /* { xmlIni, xmlFim, novo } em ordem crescente */
  let mp;

  while ((mp = reP.exec(xml))) {
    const pIniTexto = fora;
    if (mp[1] === undefined) {
      /* <w:p/> vazio: em lerDocumentoXml ele soma "\n\n" (2 chars) */
      fora += 2;
      continue;
    }
    const interno = mp[1];
    const baseInterno = mp.index + mp[0].indexOf(">") + 1;

    /* Localiza cada <w:r>...</w:r> dentro do parágrafo, bem como <w:tab/>,
     * <w:br/>, <w:cr/> fora ou dentro de runs, avançando `fora` exatamente
     * como lerDocumentoXml faz. */
    const tokens = [];
    const reRun = /<w:r\b([^>]*)>([\s\S]*?)<\/w:r>/g;
    let mr;
    let cursorXml = 0;

    const avancarAvulsos = (trecho) => {
      const reAv = /<w:t\b([^>]*)>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:cr\b[^>]*\/>/g;
      let ma;
      while ((ma = reAv.exec(trecho))) {
        if (ma[2] !== undefined) {
          const tx = desescapar(ma[2]);
          fora += tx.length;
        } else {
          fora += 1;
        }
      }
    };

    while ((mr = reRun.exec(interno))) {
      if (mr.index > cursorXml) {
        avancarAvulsos(interno.slice(cursorXml, mr.index));
      }
      const attrsRun = mr[1] || "";
      const corpoRun = mr[2] || "";
      const rPrMatch = /^\s*(<w:rPr\b[\s\S]*?<\/w:rPr>|<w:rPr\b[^>]*\/>)/.exec(corpoRun);
      const rPrXml = rPrMatch ? rPrMatch[1] : "";
      const restoRun = rPrMatch ? corpoRun.slice(rPrMatch[0].length) : corpoRun;

      /* Um run simples tem apenas um ou mais <w:t>, <w:tab/>, <w:br/>, <w:cr/>.
       * Se tiver elementos complexos (ex.: <w:drawing>, <w:fldChar>,
       * <w:footnoteReference>), ainda contamos o texto dele, mas só
       * reescrevemos o run se ele for puramente textual. */
      const restoLimpo = restoRun
        .replace(/<w:t\b[^>]*>[\s\S]*?<\/w:t>/g, "")
        .replace(/<w:(?:tab|br|cr)\b[^>]*\/>/g, "")
        .trim();
      const puroTexto = restoLimpo.length === 0;

      const pecas = [];
      const reItem = /<w:t\b([^>]*)>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:cr\b[^>]*\/>/g;
      let mi;
      const runIniTexto = fora;
      while ((mi = reItem.exec(restoRun))) {
        if (mi[2] !== undefined) {
          const tx = desescapar(mi[2]);
          if (tx) {
            pecas.push({ tipo: "t", texto: tx, ini: fora, fim: fora + tx.length });
            fora += tx.length;
          }
        } else if (mi[0].indexOf("<w:tab") === 0) {
          pecas.push({ tipo: "tab", xml: mi[0], ini: fora, fim: fora + 1 });
          fora += 1;
        } else {
          pecas.push({ tipo: "br", xml: mi[0], ini: fora, fim: fora + 1 });
          fora += 1;
        }
      }
      const runFimTexto = fora;

      if (puroTexto && pecas.length > 0) {
        tokens.push({
          xmlIni: baseInterno + mr.index,
          xmlFim: baseInterno + mr.index + mr[0].length,
          attrsRun,
          rPrXml,
          pecas,
          ini: runIniTexto,
          fim: runFimTexto,
        });
      }
      cursorXml = mr.index + mr[0].length;
    }
    if (cursorXml < interno.length) {
      avancarAvulsos(interno.slice(cursorXml));
    }

    const pFimTexto = fora;
    fora += 2; /* "\n\n" ao fim do parágrafo em lerDocumentoXml */

    /* Filtra DOIs que tocam este parágrafo. */
    const doisPar = ord.filter(a => a.inicio < pFimTexto && a.fim > pIniTexto);
    if (!doisPar.length || !tokens.length) continue;

    /* Atribui um commentId para cada DOI do parágrafo que cruza algum token. */
    const doisAtivos = [];
    for (const a of doisPar) {
      const toca = tokens.some(tk => a.inicio < tk.fim && a.fim > tk.ini);
      if (!toca) continue;
      const cid = estadoId.prox++;
      const est = estadoDe(resultado, a.chave);
      estadoId.comentarios.push(montarComentarioWordXml(
        cid, dataIso, linhasComentario(a.doi, a.chave, resultado)
      ));
      doisAtivos.push({
        inicio: a.inicio,
        fim: a.fim,
        cid,
        cor: corHighlightWord(est),
        abriu: false,
        fechou: false,
      });
    }
    if (!doisAtivos.length) continue;

    /* Para cada token que intercepta pelo menos um DOI, fatia suas peças
     * nos limites exatos de início/fim do DOI. */
    for (const tk of tokens) {
      const relevantes = doisAtivos.filter(d => d.inicio < tk.fim && d.fim > tk.ini);
      if (!relevantes.length) continue;

      /* Pontos de corte dentro de [tk.ini, tk.fim]. */
      const cortesSet = new Set([tk.ini, tk.fim]);
      for (const p of tk.pecas) { cortesSet.add(p.ini); cortesSet.add(p.fim); }
      for (const d of relevantes) {
        if (d.inicio > tk.ini && d.inicio < tk.fim) cortesSet.add(d.inicio);
        if (d.fim > tk.ini && d.fim < tk.fim) cortesSet.add(d.fim);
      }
      const cortes = Array.from(cortesSet).sort((x, y) => x - y);

      let substituto = "";
      for (let k = 0; k < cortes.length - 1; k++) {
        const sIni = cortes[k];
        const sFim = cortes[k + 1];
        if (sFim <= sIni) continue;

        /* Abre comentários cujo DOI começa neste segmento (ou começou antes
         * num trecho não-token e ainda não abriu). */
        for (const d of relevantes) {
          if (!d.abriu && sIni >= d.inicio && sIni < d.fim) {
            substituto += '<w:commentRangeStart w:id="' + d.cid + '"/>';
            d.abriu = true;
          }
        }

        const doiCobridor = relevantes.find(d => sIni >= d.inicio && sFim <= d.fim);
        const cor = doiCobridor ? doiCobridor.cor : null;
        const rPr = cor ? injetarHighlightEmRPr(tk.rPrXml, cor) : tk.rPrXml;

        /* Descobre qual peça cobre [sIni, sFim]. */
        const peca = tk.pecas.find(p => sIni >= p.ini && sFim <= p.fim);
        if (peca) {
          let miolo = "";
          if (peca.tipo === "t") {
            const sub = peca.texto.slice(sIni - peca.ini, sFim - peca.ini);
            miolo = '<w:t xml:space="preserve">' + escXml(sub) + '</w:t>';
          } else {
            miolo = peca.xml;
          }
          substituto += '<w:r' + tk.attrsRun + '>' + rPr + miolo + '</w:r>';
        }

        /* Fecha comentários cujo DOI termina exatamente em sFim (ou cujo
         * último token tocado no parágrafo encerra aqui). */
        for (const d of relevantes) {
          const ultimoTokenDoDoi = tokens
            .filter(t2 => d.inicio < t2.fim && d.fim > t2.ini)
            .pop();
          const fimEfetivo = ultimoTokenDoDoi
            ? Math.min(d.fim, ultimoTokenDoDoi.fim) : d.fim;
          if (d.abriu && !d.fechou && sFim >= fimEfetivo) {
            substituto += '<w:commentRangeEnd w:id="' + d.cid + '"/>' +
              '<w:r><w:rPr><w:sz w:val="16"/></w:rPr>' +
              '<w:commentReference w:id="' + d.cid + '"/></w:r>';
            d.fechou = true;
          }
        }
      }

      edicoes.push({ xmlIni: tk.xmlIni, xmlFim: tk.xmlFim, novo: substituto });
    }
  }

  if (!edicoes.length) return xml;

  let out = "";
  let pos = 0;
  for (const ed of edicoes) {
    out += xml.slice(pos, ed.xmlIni) + ed.novo;
    pos = ed.xmlFim;
  }
  out += xml.slice(pos);
  return out;
}

/* Preserva o .docx original enviado pelo usuário, anotando os DOIs em
 * word/document.xml (e também em word/footnotes.xml e word/endnotes.xml,
 * quando presentes!) e mesclando os comentários do Crossref em
 * word/comments.xml. */
async function anotarDocxOriginal(arrayBuffer, achadosCorpo, resultado, dataIso) {
  const zip = raiz.DOCX.lerZip(arrayBuffer);
  const utf8 = new TextDecoder("utf-8");
  const arquivosMap = new Map();

  for (const nome of zip.entradas.keys()) {
    arquivosMap.set(nome, await extrairBytes(zip, nome));
  }

  /* Descobre o maior w:id já existente em word/comments.xml para não
   * colidir com comentários do próprio autor. */
  let maxId = 0;
  let commentsOrigXml = null;
  if (arquivosMap.has("word/comments.xml")) {
    commentsOrigXml = utf8.decode(arquivosMap.get("word/comments.xml"));
    const reId = /w:id="(\d+)"/g;
    let m;
    while ((m = reId.exec(commentsOrigXml))) {
      const v = parseInt(m[1], 10);
      if (v > maxId) maxId = v;
    }
  }

  const estadoId = { prox: maxId + 1, comentarios: [] };

  /* 1. Corpo principal (word/document.xml) usando os achados já calculados
   *    ou recalculando sobre o texto puro do corpo para não depender de
   *    anexos concatenados. */
  const docXmlOrig = utf8.decode(arquivosMap.get("word/document.xml"));
  const lidoCorpo = raiz.DOCX.lerDocumentoXml(docXmlOrig);
  const opRemendo = achadosCorpo && achadosCorpo._remendar !== undefined
    ? achadosCorpo._remendar : true;
  const achadosDoc = raiz.DOI.achar(lidoCorpo.texto, { remendarQuebras: opRemendo });
  const docXmlNovo = anotarXmlWord(docXmlOrig, achadosDoc, resultado, estadoId, dataIso);
  arquivosMap.set("word/document.xml", docXmlNovo);

  /* 2. Notas de rodapé e notas de fim: destaca os DOIs nelas com amarelo /
   *    vermelho também (o Word não permite commentRange dentro de footnotes,
   *    então nas notas aplica-se apenas o realce <w:highlight>). */
  for (const parteNota of ["word/footnotes.xml", "word/endnotes.xml"]) {
    if (!arquivosMap.has(parteNota)) continue;
    const xmlNota = utf8.decode(arquivosMap.get(parteNota));
    const lidoNota = raiz.DOCX.lerDocumentoXml(xmlNota);
    const achNota = raiz.DOI.achar(lidoNota.texto, { remendarQuebras: opRemendo });
    if (!achNota.length) continue;
    const dummy = { prox: 900000, comentarios: [] };
    let xmlNotaAnot = anotarXmlWord(xmlNota, achNota, resultado, dummy, dataIso);
    /* Remove marcas de comentário de dentro das notas, mantendo o highlight. */
    xmlNotaAnot = xmlNotaAnot
      .replace(/<w:commentRangeStart\b[^>]*\/>/g, "")
      .replace(/<w:commentRangeEnd\b[^>]*\/>/g, "")
      .replace(/<w:r><w:rPr><w:sz w:val="16"\/><\/w:rPr><w:commentReference\b[^>]*\/><\/w:r>/g, "");
    arquivosMap.set(parteNota, xmlNotaAnot);
  }

  /* 3. Se geramos comentários novos, grava/mescla word/comments.xml e
   *    garante o relacionamento em word/_rels/document.xml.rels e o
   *    ContentType em [Content_Types].xml. */
  if (estadoId.comentarios.length > 0) {
    if (commentsOrigXml && /<\/w:comments>/.test(commentsOrigXml)) {
      const mesclado = commentsOrigXml.replace(
        /<\/w:comments>/,
        estadoId.comentarios.join("") + "</w:comments>"
      );
      arquivosMap.set("word/comments.xml", mesclado);
    } else {
      const novoComments =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        estadoId.comentarios.join("") + '</w:comments>';
      arquivosMap.set("word/comments.xml", novoComments);
    }

    const tipoRelComments = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments";
    const caminhoRelsDoc = "word/_rels/document.xml.rels";
    if (arquivosMap.has(caminhoRelsDoc)) {
      let relsXml = utf8.decode(arquivosMap.get(caminhoRelsDoc));
      if (relsXml.indexOf(tipoRelComments) < 0) {
        let maxRid = 0;
        const reRid = /Id="rId(\d+)"/g;
        let mr;
        while ((mr = reRid.exec(relsXml))) {
          const n = parseInt(mr[1], 10);
          if (n > maxRid) maxRid = n;
        }
        const novoRel = '<Relationship Id="rId' + (maxRid + 1) +
          '" Type="' + tipoRelComments + '" Target="comments.xml"/>';
        relsXml = relsXml.replace(/<\/Relationships>/, novoRel + "</Relationships>");
        arquivosMap.set(caminhoRelsDoc, relsXml);
      }
    } else {
      const relsXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="' + tipoRelComments + '" Target="comments.xml"/>' +
        '</Relationships>';
      arquivosMap.set(caminhoRelsDoc, relsXml);
    }

    if (arquivosMap.has("[Content_Types].xml")) {
      let ctXml = utf8.decode(arquivosMap.get("[Content_Types].xml"));
      if (!/PartName="\/word\/comments\.xml"/i.test(ctXml)) {
        const override = '<Override PartName="/word/comments.xml"' +
          ' ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>';
        ctXml = ctXml.replace(/<\/Types>/, override + "</Types>");
        arquivosMap.set("[Content_Types].xml", ctXml);
      }
    }
  }

  return montarZip(Array.from(arquivosMap.entries()));
}

async function gerarDocx(op) {
  const o = op || {};
  const dataIso = o.dataIso || new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  if (o.bufferOriginal) {
    const ach = o.achados || [];
    ach._remendar = o.remendarQuebras !== false;
    return anotarDocxOriginal(o.bufferOriginal, ach, o.resultado, dataIso);
  }
  return gerarDocxDeTexto(o.texto || "", o.achados || [], o.resultado, dataIso);
}

raiz.EXPORTAR = {
  estadoDe,
  gerarXlsx,
  gerarXlsxTabela,
  gerarDocx,
  gerarDocxDeTexto,
  anotarDocxOriginal,
  linhasComentario,
  montarZip,
  crc32,
};

})(typeof globalThis !== "undefined" ? (globalThis.VDOI = globalThis.VDOI || {}) : this);

if (typeof module !== "undefined" && module.exports) module.exports = globalThis.VDOI.EXPORTAR;
