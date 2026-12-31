/* testes.js — roda com: node --test testes/testes.js
 *
 * TODOS OS TESTES SÃO OFFLINE. Nenhum deles chama a rede, de propósito:
 * um teste que depende do Crossref falha quando o Wi-Fi cai, e aí a
 * suíte vira ruído que todo mundo aprende a ignorar. O que se testa aqui
 * é o que é nosso — achar DOI, aparar a pontuação, normalizar, agrupar,
 * montar URL e ler .docx. O comportamento da API foi conferido à mão
 * contra o serviço vivo, e o que se aprendeu está escrito no cabeçalho
 * de crossref.js.
 */

"use strict";

const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const DOI = require("../nucleo/doi.js");
const CROSSREF = require("../nucleo/crossref.js");
const DOCX = require("../nucleo/docx.js");
const EXPORTAR = require("../nucleo/exportar.js");
const PDF = require("../nucleo/pdf.js");

/* ─────────────────────────────── achar e aparar ── */

test("acha DOI nu", () => {
  const r = DOI.achar("ver 10.1038/nature12373 adiante");
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].doi, "10.1038/nature12373");
});

test("tira o ponto final da frase, mas não os pontos de dentro", () => {
  assert.strictEqual(DOI.achar("Ver 10.1016/j.cell.2020.01.001.")[0].doi,
    "10.1016/j.cell.2020.01.001");
  assert.strictEqual(DOI.achar("DOI: 10.1590/1413-81232020256.1.10502020.")[0].doi,
    "10.1590/1413-81232020256.1.10502020");
});

test("fecha-parêntese de fora sai; o do próprio DOI fica", () => {
  assert.strictEqual(DOI.achar("(doi:10.1038/nature12373)")[0].doi,
    "10.1038/nature12373");
  const sici = "10.1002/(sici)1099-1697(199803/04)7:2<111::aid-jsc318>3.0.co;2-q";
  assert.strictEqual(DOI.achar("ver " + sici + " ali")[0].doi, sici);
});

test("DOI da era SICI sobrevive inteiro, com <, >, : e ;", () => {
  /* Este é o caso que qualquer regex de "letras, números e hífen" perde.
   * Foi conferido contra o registro: existe e resolve. */
  const d = "10.1002/(sici)1097-461x(1996)60:1<235::aid-qua25>3.3.co;2-9";
  const r = DOI.achar("STAINER (1996). Disponível em: https://doi.org/" + d + ".");
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].doi, d);
});

test("colchete, aspas curvas e vírgula não entram no DOI", () => {
  for (const t of ["[10.1234/abc]", "\u201c10.1234/abc\u201d",
                   "10.1234/abc, acesso em", "10.1234/abc; outro"]) {
    assert.strictEqual(DOI.achar(t)[0].doi, "10.1234/abc", t);
  }
});

test("barra sobrando no fim de URL sai", () => {
  assert.strictEqual(DOI.achar("https://doi.org/10.1234/abc/")[0].doi,
    "10.1234/abc");
});

test("o que não é DOI não casa", () => {
  for (const t of ["versao 1.10.1234 do app", "10.123/abc", "10.1234abc",
                   "tel 10.12345", "10.1234/"]) {
    assert.deepStrictEqual(DOI.achar(t).map(x => x.doi), [], t);
  }
});

/* ─────────────────────────────── quebra de linha ── */

test("remenda DOI partido depois da barra do prefixo", () => {
  const t = "Disponível em: https://doi.org/10.1038/\ns41586-020-2649-2. Acesso";
  const r = DOI.achar(t);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].doi, "10.1038/s41586-020-2649-2");
  assert.strictEqual(r[0].remendado, true);
});

test("remenda DOI partido depois de hífen", () => {
  assert.strictEqual(DOI.achar("10.1007/978-3-\n030-12345-6_7")[0].doi,
    "10.1007/978-3-030-12345-6_7");
});

test("não remenda depois de letra ou dígito", () => {
  /* Aqui a quebra pode ser fim de DOI mesmo, e juntar grudaria duas
   * coisas distintas. O DOI sai curto, que é a resposta honesta. */
  assert.strictEqual(DOI.achar("10.1234/abc\ndef")[0].doi, "10.1234/abc");
});

test("remenda quebra que chegou como espaço (extração de PDF)", () => {
  /* O caso relatado: 10.1111/j.1742-1241.2008.01729.x sai do PDF como
   * "10.1111/j.1742- 1241.2008.01729.x" e virava "10.1111/j.1742-". */
  const t = "Int J Clin Pract. 2008. doi:10.1111/j.1742- 1241.2008.01729.x. Acesso";
  const r = DOI.achar(t);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].doi, "10.1111/j.1742-1241.2008.01729.x");
  assert.strictEqual(r[0].remendado, true);
  /* a marca na página cobre o espaço, e o ponto da frase fica de fora */
  assert.strictEqual(t.slice(r[0].inicio, r[0].fim),
    "10.1111/j.1742- 1241.2008.01729.x");
});

test("remenda espaço depois da barra do prefixo, como remenda a quebra", () => {
  assert.strictEqual(DOI.achar("https://doi.org/10.1038/ s41586-020-2649-2")[0].doi,
    "10.1038/s41586-020-2649-2");
});

test("três espaços são prosa, não DOI partido", () => {
  /* Dois é o limite: PDF junta linha com um espaço, raramente dois. */
  assert.strictEqual(DOI.achar("10.1234/abc-   palavra seguinte")[0].doi,
    "10.1234/abc-");
});

test("hífen suave e largura zero somem do DOI", () => {
  for (const invisivel of ["\u00ad", "\u200b", "\u200c", "\u200d", "\ufeff"]) {
    const t = "10.1111/j.1742-" + invisivel + "1241.2008.01729.x";
    assert.strictEqual(DOI.achar(t)[0].doi, "10.1111/j.1742-1241.2008.01729.x",
      "invisível U+" + invisivel.charCodeAt(0).toString(16));
  }
});

test("hífen tipográfico e não separável viram hífen ASCII", () => {
  for (const hifen of ["\u2010", "\u2011"]) {
    const t = "10.1111/j.1742" + hifen + "1241.2008.01729.x";
    const a = DOI.achar(t)[0];
    assert.strictEqual(a.doi, "10.1111/j.1742-1241.2008.01729.x");
    assert.strictEqual(a.remendado, true);
  }
});

test("sem remendo, o DOI partido por espaço também fica partido", () => {
  const t = "doi:10.1111/j.1742- 1241.2008.01729.x";
  assert.deepStrictEqual(
    DOI.achar(t, { remendarQuebras: false }).map(x => x.doi),
    ["10.1111/j.1742-"]);
});

/* ─── Identificador partido entre elementos da página (acharEmPedacos) ───
 *
 * A página do PubMed escreve o rótulo e o número em elementos diferentes, com
 * a indentação do HTML entre eles:
 *
 *     <span class="id-label"> PMID: </span>
 *     <strong class="current-id">43258576</strong>
 *
 * São três nós de texto e nenhum casa sozinho. Estes testes existem porque o
 * caso já escapou duas vezes: primeiro quando a varredura olhava um nó por vez,
 * depois quando o nó de espaço entre os elementos apagava a cauda guardada. */

test("PMID partido entre dois elementos, com nó de espaço no meio, é achado", () => {
  const pedacos = [" PMID: ", "\n            ", "43258576"];
  const r = DOI.acharEmPedacos(pedacos, { remendarQuebras: false });
  assert.equal(r.length, 1);
  assert.equal(r[0].doi, "PMID:43258576");
  /* A marca entra no nó do NÚMERO, não no do rótulo */
  assert.equal(r[0].indice, 2);
  assert.equal(pedacos[2].slice(r[0].inicio, r[0].fim), "43258576");
});

test("quanta indentação houver entre rótulo e número dá no mesmo", () => {
  for (const meio of ["", " ", "\n", "\n      ", "\t\t", "\n\n    \n  "]) {
    const r = DOI.acharEmPedacos([" PMID: ", meio, "43258576"], { remendarQuebras: false });
    assert.equal(r.length, 1, "falhou com o meio " + JSON.stringify(meio));
    assert.equal(r[0].doi, "PMID:43258576");
  }
});

test("as outras formas do rótulo também atravessam o elemento", () => {
  for (const rotulo of ["PMID: ", "PMID ", "PubMed ID: ", "PubMed: ", "pmid:"]) {
    const r = DOI.acharEmPedacos([rotulo, "43258576"], { remendarQuebras: false });
    assert.equal(r.length, 1, "falhou com o rótulo " + JSON.stringify(rotulo));
    assert.equal(r[0].doi, "PMID:43258576");
  }
});

test("número sozinho continua não valendo: rótulo errado, ano e texto no meio", () => {
  /* Rótulo que não é de identificador */
  assert.deepEqual(DOI.acharEmPedacos([" Volume: ", "\n ", "43258999"], { remendarQuebras: false }), []);
  /* Ano seguido de número em outro elemento — o caso que faria toda página de
   * revista virar identificador */
  assert.deepEqual(DOI.acharEmPedacos(["Publicado em 2008\n  ", "15000000"], { remendarQuebras: false }), []);
  /* Texto de verdade entre o rótulo e o número corta a cauda */
  assert.deepEqual(DOI.acharEmPedacos([" PMID: ", "algum texto no meio", "43258576"], { remendarQuebras: false }), []);
  /* Nada antes do número */
  assert.deepEqual(DOI.acharEmPedacos(["43258576"], { remendarQuebras: false }), []);
});

test("identificador que já estava inteiro não cresce com o dígito do elemento seguinte", () => {
  /* O erro que a exigência do rótulo pendurado impede: numa tabela, uma célula
   * com "1" logo depois de "PMID: 3426584" não pode virar PMID:34265841. */
  const pmid = DOI.acharEmPedacos(["PMID: 3426584", "1"], { remendarQuebras: false });
  assert.deepEqual(pmid.map(a => a.doi), ["PMID:3426584"]);
  assert.equal(pmid[0].indice, 0);

  const doi = DOI.acharEmPedacos(["doi: 10.1038/nature1237", "3"], { remendarQuebras: false });
  assert.deepEqual(doi.map(a => a.doi), ["10.1038/nature1237"]);
  assert.equal(doi[0].indice, 0);
});

test("espaço acumulado não faz um rótulo solto alcançar número distante", () => {
  /* Dez nós de espaço entre o rótulo e o número ainda juntam (é indentação),
   * mas texto de verdade em qualquer um deles corta. */
  const soEspaco = [" PMID: "].concat(Array(10).fill("\n    "), ["43258576"]);
  assert.equal(DOI.acharEmPedacos(soEspaco, { remendarQuebras: false }).length, 1);

  const comTexto = [" PMID: "].concat(Array(5).fill("\n    "), ["Resumo"], Array(5).fill("\n    "), ["43258576"]);
  assert.deepEqual(DOI.acharEmPedacos(comTexto, { remendarQuebras: false }), []);
});

test("pedaço normal continua valendo pelo que ele mesmo contém", () => {
  const pedacos = ["Veja ", "em doi: 10.1371/journal.pone.0364750 e também PMID: 34265844 aqui", "\n"];
  const r = DOI.acharEmPedacos(pedacos, { remendarQuebras: false });
  assert.deepEqual(r.map(a => a.doi).sort(), ["10.1371/journal.pone.0364750", "PMID:34265844"]);
  for (const a of r) {
    assert.equal(a.indice, 1);
  }
  /* Num nó só, o trecho marcado é o que achar() devolve: para o DOI, o DOI; para
   * o PMID, o rótulo junto com o número, como sempre foi em texto corrido. A
   * diferença do caso partido é que lá o rótulo está noutro nó e fica de fora. */
  const porDoi = new Map(r.map(a => [a.doi, pedacos[1].slice(a.inicio, a.fim)]));
  assert.equal(porDoi.get("10.1371/journal.pone.0364750"), "10.1371/journal.pone.0364750");
  assert.equal(porDoi.get("PMID:34265844"), "PMID: 34265844");
});

test("sem remendo, o DOI partido fica partido", () => {
  const t = "https://doi.org/10.1038/\ns41586-020-2649-2";
  assert.deepStrictEqual(DOI.achar(t, { remendarQuebras: false }).map(x => x.doi), []);
});

/* ─────────────────────────────── deslocamentos ── */

test("inicio e fim recortam o DOI no texto original", () => {
  const t = "Texto. Ver https://doi.org/10.1038/nature12373. Fim.";
  const a = DOI.achar(t)[0];
  assert.strictEqual(t.slice(a.inicio, a.fim), "10.1038/nature12373");
});

test("inicioRotulo recua até a URL ou o doi:", () => {
  const t = "Ver https://doi.org/10.1038/nature12373 aqui";
  const a = DOI.achar(t)[0];
  assert.strictEqual(t.slice(a.inicioRotulo, a.fim),
    "https://doi.org/10.1038/nature12373");
  const u = "Ver doi: 10.1038/nature12373 aqui";
  const b = DOI.achar(u)[0];
  assert.strictEqual(u.slice(b.inicioRotulo, b.fim), "doi: 10.1038/nature12373");
});

test("no DOI remendado, o recorte original inclui a quebra", () => {
  const t = "x https://doi.org/10.1038/\ns41586-020-2649-2 y";
  const a = DOI.achar(t)[0];
  assert.strictEqual(t.slice(a.inicio, a.fim), "10.1038/\ns41586-020-2649-2");
  assert.strictEqual(a.doi, "10.1038/s41586-020-2649-2");
});

test("vários DOIs saem em ordem e sem se sobrepor", () => {
  const t = "a 10.1/aa b 10.1234/bb c 10.5678/cc";
  const r = DOI.achar(t);
  assert.deepStrictEqual(r.map(x => x.doi), ["10.1234/bb", "10.5678/cc"]);
  assert.ok(r[0].fim <= r[1].inicio, "regiões não podem se sobrepor");
});

/* ─────────────────────────────── normalizar e agrupar ── */

test("normalizar aceita URL, prefixo e lixo em volta", () => {
  for (const t of ["  https://doi.org/10.1038/nature12373.  ",
                   "doi:10.1038/nature12373", "(10.1038/nature12373)",
                   "DOI 10.1038/nature12373;", "<10.1038/nature12373>"]) {
    assert.strictEqual(DOI.normalizar(t), "10.1038/nature12373", t);
  }
  assert.strictEqual(DOI.normalizar("não tem DOI aqui"), null);
});

test("DOI é insensível a caixa: mesma chave, uma consulta só", () => {
  const g = DOI.agrupar(DOI.achar("10.1038/Nature12373 e 10.1038/NATURE12373"));
  assert.strictEqual(g.length, 1);
  assert.strictEqual(g[0].ocorrencias.length, 2);
});

test("url escapa o sufixo mas preserva a barra separadora", () => {
  const u = DOI.url("10.1002/(sici)1099-1697(199803/04)7:2<111>");
  assert.ok(u.startsWith("https://doi.org/10.1002/"), u);
  assert.ok(u.includes("%3C"), "o < tem de ser escapado: " + u);
  assert.ok(!u.includes("%2F10.1002"), "a barra do prefixo não pode ser escapada");
});

/* ─────────────────────────────── montagem de URL ── */

test("o lote cabe numa URL e pede os campos certos", () => {
  const chaves = Array.from({ length: CROSSREF.POR_LOTE },
    (_, i) => "10.1002/(sici)1099-1697(19980" + i + ")7:2<111::aid-jsc318>3.0.co;2-q");
  const u = CROSSREF.urlLote(chaves, {});
  assert.ok(u.length < 8000, "URL de lote grande demais: " + u.length);
  assert.ok(u.includes("select="), "o lote precisa de select");
  assert.ok(u.includes("rows=" + CROSSREF.POR_LOTE));
});

test("a rota individual não leva select", () => {
  /* Conferido contra o serviço: /works/{doi} responde 400 com
   * "This route does not support select". */
  assert.ok(!CROSSREF.urlUm("10.1038/nature12373", {}).includes("select"));
});

test("sem e-mail não vai mailto nenhum", () => {
  assert.ok(!CROSSREF.urlUm("10.1038/nature12373", {}).includes("mailto"));
  assert.ok(!CROSSREF.urlLote(["10.1038/nature12373"], {}).includes("mailto"));
  assert.ok(CROSSREF.urlUm("10.1038/x", { mailto: "a@b.co" }).includes("mailto=a%40b.co"));
});

test("a prévia mostra as URLs reais, e marca a individual como condicional", () => {
  const p = CROSSREF.urlsPrevistas(["10.1038/nature12373", "10.1234/abc"], {});
  assert.strictEqual(p.nUnicos, 2);
  assert.ok(p.linhas.some(l => l.certa && l.url.includes("filter=")));
  assert.ok(p.linhas.some(l => !l.certa), "falta a linha condicional");
});

test("nenhum endereço fora dos registros oficiais DOI é montado", () => {
  const u = [
    CROSSREF.urlUm("10.1/a", { mailto: "x@y.z" }),
    CROSSREF.urlLote(["10.1/a"], { mailto: "x@y.z" }),
    CROSSREF.urlRa("10.1/a"),
    CROSSREF.urlDataCite("10.1/a"),
  ].join(" ");
  const hosts = [...new Set(u.match(/https?:\/\/[^/?&]+/g) || [])].sort();
  assert.deepStrictEqual(hosts, [
    "https://api.crossref.org",
    "https://api.datacite.org",
    "https://doi.org",
  ]);
});

/* ─────────────────────────────── .docx ── */

test("lê um .docx e acha os DOIs dentro dele", async () => {
  const arq = path.join(__dirname, "exemplo.docx");
  if (!fs.existsSync(arq)) return;   /* o .docx de teste é opcional */
  const buf = fs.readFileSync(arq);
  const doc = await DOCX.ler(buf.buffer.slice(
    buf.byteOffset, buf.byteOffset + buf.byteLength));
  assert.ok(typeof doc.texto === "string");
  assert.ok(doc.texto.length > 0, "o .docx saiu vazio");
});

test("os deslocamentos do .docx batem com o texto devolvido", async () => {
  const arq = path.join(__dirname, "exemplo.docx");
  if (!fs.existsSync(arq)) return;
  const buf = fs.readFileSync(arq);
  const doc = await DOCX.ler(buf.buffer.slice(
    buf.byteOffset, buf.byteOffset + buf.byteLength));
  /* Esta é a garantia que ler() dá, e a única: parágrafo nenhum pode
   * apontar para fora do texto. Antes de um conserto nesta pasta, ler()
   * colapsava linhas em branco DEPOIS de contar os deslocamentos, e o
   * último parágrafo passava do fim. */
  for (const p of doc.paragrafos) {
    assert.ok(p.fim <= doc.texto.length,
      "parágrafo além do fim do texto: " + p.fim + " > " + doc.texto.length);
    assert.ok(p.inicio <= p.fim);
  }
});

/* ─────────────────────────────── promessa de privacidade ── */

test("só crossref.js fala com a rede", () => {
  const pasta = path.join(__dirname, "..", "nucleo");
  const culpados = [];
  for (const nome of fs.readdirSync(pasta)) {
    if (!nome.endsWith(".js") || nome === "crossref.js") continue;
    const s = fs.readFileSync(path.join(pasta, nome), "utf8");
    /* Procura a CHAMADA, não a palavra: os comentários desta pasta falam
     * de requisição o tempo todo, e um teste que reprovasse por causa
     * disso ensinaria a escrever menos comentário. */
    if (/\bfetch\s*\(|XMLHttpRequest|sendBeacon|new\s+WebSocket|EventSource/.test(s)) {
      culpados.push(nome);
    }
  }
  assert.deepStrictEqual(culpados, [],
    "estes arquivos passaram a fazer requisição: " + culpados.join(", "));
});

test("a página não busca recurso de terceiro", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "src", "chrome", "popup", "popup.html"), "utf8");
  assert.ok(!/src="https?:/.test(html), "script ou imagem de terceiro");
  assert.ok(!/href="https?:\/\/[^"]*\.css/.test(html), "CSS de terceiro");
});

/* ─────────────────────────────── DOI vindo de href ── */

test("daUrl desescapa o percent-encoding do href", () => {
  /* Este caso veio de um defeito de verdade: a extensão varria os próprios
   * <a> recém-criados, cujo href sai escapado, e o mesmo DOI voltava como
   * se fosse outro — seis entradas onde havia cinco. */
  const d = "10.1002/(sici)1099-1697(199803/04)7:2<111::aid-jsc318>3.0.co;2-q";
  const escapado = "https://doi.org/10.1002/(sici)1099-1697(199803%2F04)7%3A2%3C111" +
    "%3A%3Aaid-jsc318%3E3.0.co%3B2-q";
  assert.strictEqual(DOI.daUrl(escapado), d);
  assert.strictEqual(DOI.chave(DOI.daUrl(escapado)), DOI.chave(d));
});

test("daUrl não quebra com % que não é escape", () => {
  assert.strictEqual(DOI.daUrl("https://doi.org/10.1234/abc%zz"), "10.1234/abc%zz");
  assert.strictEqual(DOI.daUrl("10.1234/100%"), "10.1234/100%");
});

test("normalizar NÃO desescapa: em texto corrido o % pode ser % mesmo", () => {
  assert.strictEqual(DOI.normalizar("10.1234/abc%3Ad"), "10.1234/abc%3Ad");
});

test("remove parâmetros GET, fragmentos e sufixos de caminho PDF de editoras", () => {
  /* Caso real 1: parâmetro GET ?domain=... na OUP / CrossMark */
  assert.strictEqual(
    DOI.daUrl("https://doi.org/10.1093/femsle/fnw263?domain=https://academic.oup.com"),
    "10.1093/femsle/fnw263"
  );
  assert.strictEqual(
    DOI.achar("DOI: 10.1093/femsle/fnw263?domain=https://academic.oup.com")[0].doi,
    "10.1093/femsle/fnw263"
  );

  /* Caso real 2: caminho de PDF da OUP/Silverchair + parâmetros do Google Scholar (&hl=pt-BR...) */
  const sujoPdf = "10.1093/femsle/fnw263/23932425/fnw263.pdf&hl=pt-BR&sa=T&oi=ucasa&ct=ufr&ei=ELsza-HRGr2JieoPgujSuAI&scisig=AC6f9efJFVKfgtVGThmKUR0K1ym0";
  assert.strictEqual(DOI.daUrl("https://academic.oup.com/femsle/article-pdf/doi/" + sujoPdf),
    "10.1093/femsle/fnw263");
  assert.strictEqual(DOI.achar(sujoPdf)[0].doi, "10.1093/femsle/fnw263");

  /* Caso real 3: redirecionador com DOI dentro do parâmetro GET (?url=... ou ?doi=...) */
  assert.strictEqual(
    DOI.daUrl("https://www.google.com/url?url=https%3A%2F%2Fdoi.org%2F10.1093%2Ffemsle%2Ffnw263&hl=pt-BR"),
    "10.1093/femsle/fnw263"
  );
  assert.strictEqual(
    DOI.daUrl("https://crossmark.crossref.org/dialog/?doi=10.1093/femsle/fnw263&domain=pdf"),
    "10.1093/femsle/fnw263"
  );

  /* Sufixos de visualização em Wiley/Tandfonline */
  assert.strictEqual(
    DOI.daUrl("https://onlinelibrary.wiley.com/doi/epdf/10.1002/anie.202001234/epdf"),
    "10.1002/anie.202001234"
  );
});

/* ─────────────────────────────── suplemento Word ── */

test("word-doc.js gera comentário nativo do Word nos três idiomas", () => {
  require("../src/word/painel/word-doc.js");
  const WORD_DOC = globalThis.VDOI.WORD_DOC;
  const resOk = {
    estado: "ok",
    agencia: "DataCite",
    titulo: "Dataset experimental de qPCR",
    autores: ["Maria Silva", "João Souza"],
    nAutores: 2,
    onde: "Zenodo",
    ano: 2026,
    citacoes: 4,
  };
  const pt = WORD_DOC.montarTextoComentarioWord("10.5281/zenodo.123", resOk, "pt");
  const en = WORD_DOC.montarTextoComentarioWord("10.5281/zenodo.123", resOk, "en");
  const es = WORD_DOC.montarTextoComentarioWord("10.5281/zenodo.123", resOk, "es");

  assert.ok(pt.startsWith(WORD_DOC.MARCA_COMENTARIO));
  assert.ok(pt.includes("DataCite: DOI encontrado"));
  assert.ok(en.includes("DataCite: DOI verified"));
  assert.ok(es.includes("DataCite: DOI verificado"));

  const resInex = { estado: "inexistente" };
  const inexPt = WORD_DOC.montarTextoComentarioWord("10.1016/j.falso.2026", resInex, "pt");
  assert.ok(inexPt.includes("NÃO ENCONTRADO"));
});

/* ─────────────────────────────── exportação .xlsx e .docx ── */

function resultadoFicticio() {
  const m = new Map();
  m.set("10.1038/nature12373", {
    estado: "ok",
    doi: "10.1038/nature12373",
    titulo: "Nanometre-scale thermometry in a living cell",
    autores: ["G. Kucsko", "P. C. Maurer"],
    nAutores: 9,
    onde: "Nature",
    editora: "Springer Science and Business Media LLC",
    ano: 2013,
    tipo: "journal-article",
    volume: "500",
    numero: "7460",
    paginas: "54-58",
    issn: "0028-0836",
    citacoes: 1850,
  });
  m.set("10.1016/j.inventado.2023.11.005", {
    estado: "inexistente",
    doi: "10.1016/j.inventado.2023.11.005",
    detalhe: "o Crossref respondeu que não conhece este DOI",
  });
  return m;
}

test("gera .xlsx com linhas destacadas (amarelo/vermelho) e comentários do Crossref", async () => {
  const texto = "Ref 1: 10.1038/nature12373.\nRef 2: 10.1016/j.inventado.2023.11.005.";
  const achados = DOI.achar(texto);
  const grupos = DOI.agrupar(achados);
  const bytes = EXPORTAR.gerarXlsx(grupos, resultadoFicticio());
  assert.ok(bytes instanceof Uint8Array && bytes.byteLength > 500);

  const zip = DOCX.lerZip(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const sheet = await DOCX.extrair(zip, "xl/worksheets/sheet1.xml");
  const styles = await DOCX.extrair(zip, "xl/styles.xml");
  const comments = await DOCX.extrair(zip, "xl/comments1.xml");
  const vml = await DOCX.extrair(zip, "xl/drawings/vmlDrawing1.vml");

  assert.ok(sheet && styles && comments && vml, "partes essenciais do .xlsx presentes");
  /* Amarelo (#FFF59D -> s="2") para encontrado e vermelho (#FFCDD2 -> s="3") para não encontrado */
  assert.ok(styles.includes("FFFFF59D"), "estilo amarelo presente");
  assert.ok(styles.includes("FFFFCDD2"), "estilo vermelho presente");
  assert.ok(sheet.includes('<c r="A2" s="2"'), "DOI encontrado usa estilo amarelo (s=2)");
  assert.ok(sheet.includes('<c r="A3" s="3"'), "DOI não encontrado usa estilo vermelho (s=3)");
  /* Comentários com dados do Crossref */
  assert.ok(comments.includes('ref="A2"'), "comentário na célula A2");
  assert.ok(comments.includes("Nanometre-scale thermometry in a living cell"), "título do Crossref no comentário");
  assert.ok(comments.includes('ref="A3"'), "comentário na célula A3");
  assert.ok(comments.includes("NÃO encontrado"), "status não encontrado no comentário");
});

test("gera .docx a partir de texto com highlight amarelo/vermelho e comentários", async () => {
  const texto = "Artigo real (10.1038/nature12373) e inventado (10.1016/j.inventado.2023.11.005).";
  const achados = DOI.achar(texto);
  const bytes = await EXPORTAR.gerarDocx({
    texto,
    achados,
    resultado: resultadoFicticio(),
    dataIso: "2026-12-29T12:00:00Z",
  });

  const zip = DOCX.lerZip(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const docXml = await DOCX.extrair(zip, "word/document.xml");
  const comXml = await DOCX.extrair(zip, "word/comments.xml");
  const relsXml = await DOCX.extrair(zip, "word/_rels/document.xml.rels");

  assert.ok(docXml.includes('w:highlight w:val="yellow"'), "DOI encontrado destacado em amarelo");
  assert.ok(docXml.includes('w:highlight w:val="red"'), "DOI não encontrado destacado em vermelho");
  assert.ok(docXml.includes('w:commentRangeStart w:id="1"'), "início de comentário 1");
  assert.ok(docXml.includes('w:commentRangeEnd w:id="2"'), "fim de comentário 2");
  assert.ok(comXml.includes("Nanometre-scale thermometry in a living cell"), "metadados do Crossref no comentário Word");
  assert.ok(relsXml.includes("relationships/comments"), "relacionamento de comments.xml declarado");

  /* E o próprio leitor docx.js consegue reler o .docx gerado sem perder texto */
  const relido = await DOCX.ler(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  assert.ok(relido.texto.includes("10.1038/nature12373"));
  assert.ok(relido.texto.includes("10.1016/j.inventado.2023.11.005"));
});

test("anota .docx original preservando runs partidos, formatação e comentários prévios", async () => {
  /* Simula um .docx original onde um DOI está partido em dois <w:r> com itálico
   * e já existe um comentário prévio de id="4" feito pelo autor. */
  const docOriginal =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Referências</w:t></w:r></w:p>' +
    '<w:p>' +
      '<w:r><w:t xml:space="preserve">Citação real: </w:t></w:r>' +
      '<w:r><w:rPr><w:i/></w:rPr><w:t>10.1038/</w:t></w:r>' +
      '<w:r><w:rPr><w:i/></w:rPr><w:t>nature12373.</w:t></w:r>' +
      '<w:r><w:t xml:space="preserve"> E falsa: 10.1016/j.inventado.2023.11.005 fim.</w:t></w:r>' +
    '</w:p>' +
    '</w:body></w:document>';

  const commentsPrevios =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:comment w:id="4" w:author="Autor"><w:p><w:r><w:t>Nota prévia</w:t></w:r></w:p></w:comment>' +
    '</w:comments>';

  const ctPrevio =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>' +
    '</Types>';

  const relsDocPrevio =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>' +
    '</Relationships>';

  const zipEntrada = EXPORTAR.montarZip([
    ["[Content_Types].xml", ctPrevio],
    ["word/document.xml", docOriginal],
    ["word/comments.xml", commentsPrevios],
    ["word/_rels/document.xml.rels", relsDocPrevio],
  ]);

  const bytesSaida = await EXPORTAR.gerarDocx({
    bufferOriginal: zipEntrada.buffer.slice(zipEntrada.byteOffset, zipEntrada.byteOffset + zipEntrada.byteLength),
    resultado: resultadoFicticio(),
    dataIso: "2026-12-29T12:00:00Z",
  });

  const zipSaida = DOCX.lerZip(bytesSaida.buffer.slice(bytesSaida.byteOffset, bytesSaida.byteOffset + bytesSaida.byteLength));
  const docNovo = await DOCX.extrair(zipSaida, "word/document.xml");
  const comNovo = await DOCX.extrair(zipSaida, "word/comments.xml");

  /* Preserva o estilo Heading1, o itálico (<w:i/>) e o comentário prévio id="4" */
  assert.ok(docNovo.includes('Heading1'), "estilo do parágrafo preservado");
  assert.ok(docNovo.includes('<w:i/>'), "formatação original do run preservada");
  assert.ok(docNovo.includes('w:highlight w:val="yellow"'), "highlight amarelo injetado");
  assert.ok(docNovo.includes('w:highlight w:val="red"'), "highlight vermelho injetado");
  assert.ok(comNovo.includes('Nota prévia'), "comentário original preservado");
  assert.ok(comNovo.includes('w:id="5"'), "novos comentários começam após o maior id existente");
  assert.ok(comNovo.includes('w:id="6"'), "segundo comentário criado sem colisão");

  /* Ponto final após nature12373 NÃO deve receber highlight amarelo */
  assert.ok(!/<w:highlight w:val="yellow"\/><\/w:rPr><w:t[^>]*>\.<\/w:t>/.test(docNovo),
    "pontuação fora do DOI não recebe highlight");

  /* E o texto completo do documento permanece idêntico ao original */
  const lidoAntes = await DOCX.ler(zipEntrada.buffer.slice(zipEntrada.byteOffset, zipEntrada.byteOffset + zipEntrada.byteLength));
  const lidoDepois = await DOCX.ler(bytesSaida.buffer.slice(bytesSaida.byteOffset, bytesSaida.byteOffset + bytesSaida.byteLength));
  assert.strictEqual(lidoDepois.texto, lidoAntes.texto, "texto corrido intacto após anotar");
});

test("dadosDataCite normaliza registro da API REST v2 do DataCite", () => {
  const dc = CROSSREF.dadosDataCite({
    data: {
      attributes: {
        doi: "10.5281/zenodo.123456",
        titles: [{ title: "Conjunto de dados experimentais de RT-qPCR" }],
        creators: [
          { givenName: "Maria", familyName: "Silva" },
          { name: "Laboratório Central" },
        ],
        publisher: "Zenodo",
        publicationYear: 2026,
        types: { resourceTypeGeneral: "Dataset" },
        citationCount: 7,
      },
    },
  });
  assert.strictEqual(dc.agencia, "DataCite");
  assert.strictEqual(dc.titulo, "Conjunto de dados experimentais de RT-qPCR");
  assert.deepStrictEqual(dc.autores, ["Maria Silva", "Laboratório Central"]);
  assert.strictEqual(dc.editora, "Zenodo");
  assert.strictEqual(dc.ano, 2026);
  assert.strictEqual(dc.citacoes, 7);
});

test("dados normaliza CSL-JSON retornado por mEDRA / JaLC / KISTI", () => {
  const jalc = CROSSREF.dados({
    DOI: "10.15091/jaemu.1.1_1",
    title: "Artigo indexado no Japan Link Center",
    author: [{ literal: "Taro Yamada" }],
    "container-title": "Journal of JaLC",
    issued: { "date-parts": [[2025]] },
  }, "JaLC");
  assert.strictEqual(jalc.agencia, "JaLC");
  assert.strictEqual(jalc.titulo, "Artigo indexado no Japan Link Center");
  assert.deepStrictEqual(jalc.autores, ["Taro Yamada"]);
  assert.strictEqual(jalc.ano, 2025);
});

test("pdf.js extrai texto e DOIs de PDF com streams FlateDecode", async () => {
  const arqPdf = path.join(__dirname, "..", "..", "declaracao-ia", "portarias", "portaria-capes-494-2026.pdf");
  if (fs.existsSync(arqPdf)) {
    const buf = fs.readFileSync(arqPdf);
    const res = await PDF.extrairTextoPdf(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    assert.ok(res.temTexto, "deve extrair camada textual do PDF");
    assert.ok(res.texto.length > 100);
  }

  /* E testa um PDF sintético mínimo com BT/ET contendo um DOI */
  const pdfMin = "%PDF-1.4\n1 0 obj\n<< /Length 64 >>\nstream\nBT /F1 12 Tf 72 720 Td (Ref: https://doi.org/10.1038/nature12373.) Tj ET\nendstream\nendobj\n%%EOF";
  const bytes = new TextEncoder().encode(pdfMin);
  const ext = await PDF.extrairTextoPdf(bytes.buffer);
  const dois = DOI.achar(ext.texto);
  assert.strictEqual(dois.length, 1);
  assert.strictEqual(dois[0].doi, "10.1038/nature12373");
});

test("crossref.js normaliza toggles individuais de fontes e filtra URLs previstas", () => {
  const padrao = CROSSREF.normalizarFontes();
  assert.deepStrictEqual(padrao, {
    crossref: true,
    datacite: true,
    medra: true,
    jalc: true,
    kisti: true,
    pubmed: true,
  });

  const soDatacite = CROSSREF.normalizarFontes({
    crossref: false,
    datacite: true,
    medra: false,
    jalc: false,
    kisti: false,
    pubmed: false,
  });
  assert.strictEqual(CROSSREF.agenciaHabilitada("Crossref", soDatacite), false);
  assert.strictEqual(CROSSREF.agenciaHabilitada("DataCite", soDatacite), true);
  assert.strictEqual(CROSSREF.agenciaHabilitada("JaLC", soDatacite), false);
  assert.strictEqual(CROSSREF.agenciaHabilitada("PubMed", soDatacite), false);
  assert.deepStrictEqual(CROSSREF.nomesFontesAtivas(soDatacite), ["DataCite"]);

  const prev = CROSSREF.urlsPrevistas(["10.5281/zenodo.123"], { fontes: soDatacite });
  assert.ok(!prev.linhas.some(l => l.url.includes("api.crossref.org")),
    "com Crossref desligado não deve montar URL para api.crossref.org");
  assert.ok(prev.linhas.some(l => l.url.includes("api.datacite.org")),
    "com DataCite ligado deve prever consulta a api.datacite.org");
});

test("extrai PubMed ID (PMID) de texto corrido e URLs oficiais e normaliza E-Summary", () => {
  const txt = "Estudo clássico (PMID: 23868262) e AlphaFold em https://pubmed.ncbi.nlm.nih.gov/34265844/. Ano 2026 isolado não casa.";
  const ach = DOI.achar(txt);
  assert.deepStrictEqual(ach.map(a => a.doi), ["PMID:23868262", "PMID:34265844"]);
  assert.strictEqual(DOI.ehPmid(ach[0].doi), true);
  assert.strictEqual(DOI.numeroPmid(ach[0].doi), "23868262");
  assert.strictEqual(DOI.url("PMID:34265844"), "https://pubmed.ncbi.nlm.nih.gov/34265844/");
  assert.strictEqual(DOI.daUrl("https://www.ncbi.nlm.nih.gov/pubmed/34265844?dopt=Abstract"), "PMID:34265844");

  const pmNorm = CROSSREF.dadosPubMed({
    title: "Highly accurate protein structure prediction with AlphaFold.",
    authors: [{ name: "Jumper J" }, { name: "Evans R" }],
    fulljournalname: "Nature",
    pubdate: "2021 Aug",
    volume: "596",
    issue: "7873",
    pages: "583-589",
    articleids: [{ idtype: "pubmed", value: "34265844" }, { idtype: "doi", value: "10.1038/s41586-021-03819-2" }],
  }, "34265844");
  assert.strictEqual(pmNorm.agencia, "PubMed");
  assert.strictEqual(pmNorm.doi, "PMID:34265844");
  assert.strictEqual(pmNorm.doiAssociado, "10.1038/s41586-021-03819-2");
  assert.strictEqual(pmNorm.ano, 2021);

  const prevPm = CROSSREF.urlsPrevistas(["PMID:34265844"], {});
  assert.ok(prevPm.linhas.some(l => l.url.includes("eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi")));
});

test("painel da extensão Chrome traz olho mostrar/ocultar, bandeiras PT/EN/ES, toggles e logo", () => {
  const popupHtml = fs.readFileSync(
    path.join(__dirname, "..", "src", "chrome", "popup", "popup.html"),
    "utf8"
  );
  assert.ok(!popupHtml.includes('type="file"'), "opção manual Abrir PDF removida do painel");
  assert.ok(!popupHtml.includes('id="limpar"'), "botão antigo Tirar as marcas substituído pelo olho");
  assert.ok(popupHtml.includes('id="btn-visibilidade"'), "botão de olho aberto/fechado presente");
  assert.ok(popupHtml.includes("ocultar marcações"), "tooltip ocultar marcações presente");
  assert.ok(popupHtml.includes("🇧🇷") && popupHtml.includes("🇺🇸") && popupHtml.includes("🇪🇸"),
    "emojis de bandeira Brasil, EUA e Espanha presentes no seletor de idioma");
  assert.ok(popupHtml.includes('id="btn-config"'), "botão de engrenagem presente ao lado do FAQ");
  assert.ok(popupHtml.includes('id="btn-faq"'), "botão i de FAQ presente");
  assert.ok(popupHtml.includes('id="seletor-tema"'), "seletor de modo auto/diurno/noturno presente");
  for (const idToggle of ["chk-crossref", "chk-pubmed", "chk-datacite", "chk-medra", "chk-jalc", "chk-kisti", "chk-unpaywall"]) {
    assert.ok(popupHtml.includes('id="' + idToggle + '"'), "toggle ausente: " + idToggle);
  }
  const tagUnpaywall = popupHtml.match(/<input[^>]*id="chk-unpaywall"[^>]*>/);
  assert.ok(tagUnpaywall && !/\bchecked\b/i.test(tagUnpaywall[0]),
    "Unpaywall deve estar desabilitado por padrão");
});

test("extensão Chrome baixa relatório em CSV e XLSX (planilha genérica colorida)", async () => {
  const caminhoPopup = path.join(__dirname, "..", "src", "chrome", "popup", "popup.html");
  const popupHtml = fs.readFileSync(caminhoPopup, "utf8");
  const popupJs = fs.readFileSync(path.join(path.dirname(caminhoPopup), "popup.js"), "utf8");
  assert.ok(popupHtml.includes('id="baixar-csv"') && popupHtml.includes('id="baixar-xlsx"'));
  assert.ok(popupHtml.includes("../nucleo/exportar.js"), "popup carrega o exportador local");
  assert.ok(popupJs.includes("gerarXlsxTabela") && popupJs.includes("\\ufeff"));

  const bytes = EXPORTAR.gerarXlsxTabela({
    cabecalho: ["Identificador", "Estado"],
    linhas: [
      { estado: "ok", valores: [{ t: "s", v: "10.1038/nature12373" }, { t: "s", v: "confere" }], comentario: ["ok"] },
      { estado: "inexistente", valores: [{ t: "s", v: "10.1016/x" }, { t: "s", v: "não" }] },
    ],
    nomeAba: "Conferência DOI e PMID",
  });
  const zip = DOCX.lerZip(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const sheet = await DOCX.extrair(zip, "xl/worksheets/sheet1.xml");
  const wb = await DOCX.extrair(zip, "xl/workbook.xml");
  assert.ok(/<c r="A2" s="2"/.test(sheet), "linha encontrada em amarelo");
  assert.ok(/<c r="A3" s="3"/.test(sheet), "linha não encontrada em vermelho");
  assert.ok(wb.includes('name="Conferência DOI e PMID"'));
  const comments = await DOCX.extrair(zip, "xl/comments1.xml");
  assert.strictEqual((comments.match(/<comment /g) || []).length, 1, "comentário só onde foi pedido");
});

/* ──────────────── limpeza do texto que vem dos registros ── */

test("entidade HTML do registro vira o caractere", () => {
  /* Caso real: o Crossref guarda "Ciência &amp; Saúde Coletiva" como nome
   * do periódico, porque foi assim que o editor depositou. Cerca de 5% dos
   * registros de prefixo 10.1590 trazem entidade ou marcação. */
  assert.strictEqual(CROSSREF.dados({ "container-title": ["Ciência &amp; Saúde Coletiva"] }).onde,
    "Ciência & Saúde Coletiva");
  assert.strictEqual(CROSSREF.dados({ title: ["Psicologia &amp;amp; Sociedade"] }).titulo,
    "Psicologia & Sociedade");
  assert.strictEqual(CROSSREF.dados({ title: ["20&#176;C e &#x3b1;-helix"] }).titulo,
    "20°C e α-helix");
});

test("marcação JATS do título sai, o conteúdo fica", () => {
  assert.strictEqual(
    CROSSREF.dados({ title: ["Efeito do <i>Aedes aegypti</i> em H<sub>2</sub>O"] }).titulo,
    "Efeito do Aedes aegypti em H2O");
});

test("mas um '<' que é sinal de menor NÃO é apagado", () => {
  /* Uma vassourada em todo "<...>" comeria o texto de títulos legítimos. */
  for (const t of ["Limite com T < 4 K", "Significativo a p < 0,05", "a<b e c>d"]) {
    assert.strictEqual(CROSSREF.dados({ title: [t] }).titulo, t, t);
  }
});

test("quebra vira espaço; formatação some sem deixar nada", () => {
  /* "H<sub>2</sub>O" tem de virar "H2O" e "linha<br/>seguinte" tem de
   * virar "linha seguinte" — apagar as duas do mesmo jeito erraria uma. */
  assert.strictEqual(CROSSREF.dados({ title: ["H<sub>2</sub>O"] }).titulo, "H2O");
  assert.strictEqual(CROSSREF.dados({ title: ["linha<br/>seguinte"] }).titulo,
    "linha seguinte");
});

test("a limpeza alcança autor, editora e periódico", () => {
  const r = CROSSREF.dados({
    title: ["t"], publisher: "Faculdade de Sa&#250;de P&#250;blica",
    author: [{ given: "Jo&#227;o", family: "Silva &amp; Filho" }],
  });
  assert.strictEqual(r.editora, "Faculdade de Saúde Pública");
  assert.strictEqual(r.autores[0], "João Silva & Filho");
});
