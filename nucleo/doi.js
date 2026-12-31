/* doi.js — acha DOIs num texto e normaliza cada um.
 *
 * SEM REDE. Este arquivo não faz requisição nenhuma: ele só olha para o
 * texto que já está na memória. Quem conversa com o Crossref é
 * crossref.js, e só ele.
 *
 * O QUE É UM DOI, PARA EFEITO DE BUSCA
 * -----------------------------------
 * Um DOI tem duas partes separadas por barra: o prefixo, sempre "10."
 * seguido de 4 a 9 dígitos, e o sufixo, que a editora escolhe. O sufixo é
 * OPACO — a norma (ISO 26324) não diz o que pode haver nele, e na prática
 * há ponto, parêntese, dois-pontos, ponto-e-vírgula, colchete, sinal de
 * maior e menor. Isto é um DOI real, e é dos mais citados da estatística:
 *
 *     10.1002/(SICI)1097-0258(19980815)17:15<1661::AID-SIM968>3.0.CO;2-2
 *
 * Qualquer regex que trate o sufixo como "letras, números e hífen" perde
 * esse e todos os antigos da Wiley e da American Fisheries Society. Por
 * isso a classe de caracteres aqui é larga, e a precisão vem do recorte
 * das pontas, não do estreitamento do meio.
 *
 * O PROBLEMA DAS PONTAS
 * ---------------------
 * O sufixo é largo, então a dificuldade está em saber onde ele ACABA. Num
 * texto corrido o DOI quase sempre vem seguido de pontuação da frase:
 *
 *     ... (SILVA, 2020). Disponível em: https://doi.org/10.1038/nature12373.
 *                                                                         ^
 * Aquele ponto final é da frase, não do DOI. E este fecha-parêntese é do
 * parêntese, não do DOI:
 *
 *     ... (doi:10.1038/nature12373)
 *
 * Mas este fecha-parêntese É do DOI:
 *
 *     ... 10.1002/(SICI)1097-0258(19980815)
 *
 * A diferença não está no caractere: está no equilíbrio. Um ")" que não
 * tem "(" correspondente dentro do que se casou veio de fora. É por isso
 * que aparar() conta os pares em vez de cortar por lista de caracteres.
 *
 * O PROBLEMA DA QUEBRA DE LINHA
 * -----------------------------
 * Texto colado de PDF traz o DOI partido na quebra de linha:
 *
 *     https://doi.org/10.1038/
 *     s41586-020-2649-2
 *
 * Ignorar isso devolveria "10.1038" sem sufixo — um DOI inexistente, que
 * o Crossref reprovaria, e a pessoa concluiria que a referência é falsa
 * quando o problema era o copiar-e-colar. Remendamos a quebra, mas só
 * onde quebrador de linha nenhum inventa caractere: logo depois de "/" ou
 * de "-". Uma quebra depois de letra ou dígito pode ser fim de DOI
 * mesmo, e juntar ali grudaria duas coisas distintas.
 *
 * A quebra nem sempre chega como quebra. Extrair texto de PDF costuma
 * entregar a mudança de linha (e de coluna) como ESPAÇO, e aí
 *
 *     10.1111/j.1742-1241.2008.01729.x
 *
 * chega como "10.1111/j.1742- 1241.2008.01729.x" e vira "10.1111/j.1742-",
 * que não existe. Por isso o remendo trata espaço e tabulação como trata
 * "\n": só depois de "/" ou "-", nunca depois de letra ou dígito.
 *
 * Três caracteres invisíveis entram na mesma conta — hífen suave (U+00AD)
 * e larguras zero (U+200B a U+200D, U+FEFF) —, que páginas e PDFs usam
 * para marcar onde a palavra PODE quebrar: somem, e o que sobra é o DOI.
 * E dois hífens tipográficos, U+2010 e U+2011, viram o "-" ASCII: DOI é
 * ASCII por norma, então quem os imprimiu quis dizer hífen.
 */

"use strict";

(function (raiz) {

/* Caracteres aceitos no sufixo. Base: a classe que o próprio Crossref
 * publica ([-._;()/:A-Z0-9]), mais <>[]+#* que aparecem em DOIs antigos.
 * Ficam DE FORA de propósito:
 *   - "," : em lista de referências separa itens muito mais vezes do que
 *     compõe sufixo;
 *   - "?", "&", "=" : em URLs e links de editoras/Google Scholar delimitam
 *     query string (ex.: `10.1093/femsle/fnw263?domain=...` ou `&hl=pt-BR`). */
const SUFIXO = "-._;()/:a-zA-Z0-9<>\\[\\]+#*";

/* Duas formas da mesma busca: com e sem remendo de quebra de linha.
 *
 * O ramo do remendo ([-/] seguido de quebra) vem ANTES do ramo comum, e a
 * ordem é a coisa toda. "-" e "/" também estão em SUFIXO, então o ramo
 * comum casaria o "-" sozinho, o "+" daria o passo por satisfeito e a
 * busca terminaria ali, com "10.1007/978-3-" por DOI. Motor de regex não
 * desfaz um casamento que já deu certo — ele só volta atrás quando falha.
 * Pôr o remendo primeiro faz com que a junção seja TENTADA a cada "-" e a
 * cada "/", e ela falha de imediato (em um caractere) quando não há quebra
 * logo depois. Escrever isso com lookbehind seria mais direto, mas o
 * Safari só passou a entendê-lo na versão 16.4.
 *
 * O trecho opcional logo depois da barra do prefixo cobre o corte mais
 * comum de todos, que é justamente depois dela:
 *
 *     https://doi.org/10.1038/
 *     s41586-020-2649-2
 *
 * Tem um custo conhecido: um "10.1234/" truncado no fim de uma linha gruda
 * na primeira palavra da linha seguinte e vira um DOI que não existe. O
 * dado de entrada nesse caso já estava quebrado, e o resultado é um
 * "não encontrado" em vez de um DOI faltando — mas é um falso achado, e
 * por isso o remendo é desligável na página. */
/* Onde a linha foi partida: quebra de verdade, ou o espaço em que a
 * extração de PDF a transformou. O limite de dois espaços é de propósito —
 * "10.1234/abc-   palavra solta" é prosa, não DOI partido. */
const QUEBRA = "(?:[\\r\\n]+[ \\t]*|[ \\t]{1,2})";

/* Invisíveis que marcam onde a palavra pode quebrar: somem sem deixar
 * nada no lugar. Hífen suave e os de largura zero. */
const INVIS = "[\\u00ad\\u200b\\u200c\\u200d\\ufeff]";

/* Hífen tipográfico e hífen não separável: viram "-" ASCII. */
const HIFEN_UNI = "[\\u2010\\u2011]";

const INTEIRO = "\\b10\\.\\d{4,9}/(?:" + QUEBRA + ")?" +
                "(?:[-/" + "\\u2010\\u2011" + "]" + QUEBRA + "(?=[" + SUFIXO + "])" +
                "|" + INVIS + "+|" + HIFEN_UNI + "|[" + SUFIXO + "])+";
const SIMPLES = "\\b10\\.\\d{4,9}/[" + SUFIXO + "]+";

/* Rótulos que costumam vir antes do DOI. Marcados para que a página possa
 * sublinhar o endereço inteiro: destacar só o "10.1038/..." no meio de uma
 * URL deixa o resto pendurado e parece defeito. */
const ROTULOS = [
  "https://doi.org/", "http://doi.org/", "https://www.doi.org/",
  "http://www.doi.org/", "https://dx.doi.org/", "http://dx.doi.org/",
  "doi.org/", "dx.doi.org/", "doi:", "doi :", "doi",
];

/* Padrões explícitos de PubMed ID (PMID) em texto corrido e URLs oficiais:
 *   - `PMID: 23868262`, `PMID 23868262`, `PubMed ID: 23868262`, `PubMed: 23868262`
 *   - `https://pubmed.ncbi.nlm.nih.gov/23868262/`
 *   - `https://www.ncbi.nlm.nih.gov/pubmed/23868262`
 * Exigimos o rótulo ou a URL do PubMed para nunca confundir números soltos
 * (anos, páginas, telefones, CEPs) com PMIDs. */
const RE_PMID_TEXTO =
  /(?:https?:\/\/(?:www\.)?(?:pubmed\.ncbi\.nlm\.nih\.gov|ncbi\.nlm\.nih\.gov\/pubmed)\/|(?:^|[^\w-])(?:PMID|PubMed(?:\s+ID)?)\s*[:#]?\s*)([1-9]\d{0,8})(?:\/)?(?=$|[^\d])/gi;

/* Pontuação que nunca pertence ao fim de um DOI. Note a ausência de ")",
 * "]" e ">": esses três dependem de equilíbrio, e aparar() os trata à
 * parte. */
const PONTA_SOLTA = ".,;:!?'\"\u2019\u201d\u00bb\u2026";

function conta(s, c) {
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s[i] === c) n++;
  return n;
}

/* Poda artefatos de URL de editoras (OUP/Silverchair, Wiley, Springer,
 * Tandfonline, Sage, etc.) quando o DOI aparece embutido no caminho de um
 * PDF ou página de artigo, por exemplo:
 *   10.1093/femsle/fnw263/23932425/fnw263.pdf
 *   10.1002/anie.202001234/epdf
 *   10.1080/0001.2020.12345/full
 * Só corta sufixos de rota inequivocamente pertencentes a servidor web
 * (nunca mexe em sufixos normais com barras como `10.1093/femsle/fnw263`
 * ou SICI `10.1002/(sici)1099-1697(199803/04)...`). */
function limparCaminhoUrl(s) {
  let r = s;
  /* 1. Padrão Silverchair / OUP: <prefixo>/<periódico>/<artigo>/<id-numérico>/<arquivo>.pdf */
  r = r.replace(
    /^(10\.\d{4,9}\/[^/\s]+(?:\/[^/\s]+)?)\/\d{5,}\/[^/\s]+\.(?:pdf|html?|epub|xml)$/i,
    "$1"
  );
  /* 2. Sufixos finais de rota de visualização/download em portais de periódicos */
  r = r.replace(
    /\/(?:epdf|pdf|full|fulltext|abstract|figures|suppl|supplementary|metrics|peer-review)(?:\/[^/\s]*)?$/i,
    ""
  );
  /* 3. Arquivo `.pdf` pendurado como segmento extra após o identificador */
  r = r.replace(/^(10\.\d{4,9}\/[^/\s]+\/[^/\s]+)\/[^/\s]+\.pdf$/i, "$1");

  /* 4. bioRxiv e medRxiv: a versão e a rota da página vêm COLADAS no DOI,
   *    sem barra nem separador nenhum —
   *      /content/10.1101/2024.05.30.596730v1.full.pdf
   *    e o DOI é só `10.1101/2024.05.30.596730`. Sem esta poda, cada link
   *    da própria página do preprint (`v1`, `v1.full-text`, `v1.article-info`,
   *    `v1.article-metrics`, `v1.external-links`, `v1.full.pdf+html`) vira um
   *    identificador que agência nenhuma reconhece, e o leitor vê meia dúzia
   *    de marcas vermelhas ao lado do DOI verdadeiro — falso alarme no lugar
   *    exato onde a ferramenta precisa ser confiável.
   *
   *    O corte é estreito de propósito: só o prefixo 10.1101, só as duas
   *    formas de sufixo que esses dois servidores emitem (`AAAA.MM.DD.nnnnnn`
   *    e o número antigo de seis ou sete dígitos) e só quando vem `v` seguido
   *    de dígito. Research Square, que versiona DOI DE VERDADE com `/v1`, tem
   *    barra antes e não é tocado; os periódicos do Cold Spring Harbor, que
   *    dividem o prefixo 10.1101 (`10.1101/gad...`, `10.1101/gr...`,
   *    `10.1101/pdb.prot...`), não casam com nenhuma das duas formas. */
  r = r.replace(
    /^(10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d{6,}|\d{6,7}))v\d+(?:[.+][\w.+-]*)?$/i,
    "$1"
  );
  return r;
}

/* Tira do fim o que é da frase, e não do identificador. Devolve o DOI
 * aparado; não mexe no começo, que a própria busca já ancorou em "10.". */
function aparar(s) {
  /* Corta query string (?a=b ou &hl=pt-BR...) e fragmento de URL (#sec, #page=2)
   * caso tenham entrado na string bruta vinda de um href ou texto colado. */
  let base = String(s || "");
  const qIdx = base.search(/[?&]/);
  if (qIdx >= 0) base = base.slice(0, qIdx);
  base = base.replace(/#[a-zA-Z][a-zA-Z0-9_-]*(?:=.*)?$/, "");

  let fim = base.length;
  for (;;) {
    if (fim === 0) break;
    const c = base[fim - 1];
    const dentro = base.slice(0, fim);

    if (/\s/.test(c)) { fim--; continue; }
    if (PONTA_SOLTA.indexOf(c) >= 0) { fim--; continue; }
    /* Barra final: nenhum sufixo registrado termina em barra, e ela
     * aparece quando o DOI veio de uma URL com barra de sobra. */
    if (c === "/") { fim--; continue; }

    /* Os três que dependem de equilíbrio. Se o fechamento não tem
     * abertura correspondente DENTRO do que se casou, ele veio de fora. */
    if (c === ")" && conta(dentro, "(") < conta(dentro, ")")) { fim--; continue; }
    if (c === "]" && conta(dentro, "[") < conta(dentro, "]")) { fim--; continue; }
    if (c === ">" && conta(dentro, "<") < conta(dentro, ">")) { fim--; continue; }

    break;
  }
  /* A poda de rota de servidor web vem por último: as regras são ancoradas
   * no fim da string, e um DOI citado entre parênteses ou com ponto final
   * escaparia delas se rodasse antes da limpeza da pontuação da frase. */
  return limparCaminhoUrl(base.slice(0, fim));
}

/* Tira as quebras de linha que remendamos e os espaços em volta. */
function juntar(s) {
  return s
    .replace(/[\r\n]+[ \t]*|[ \t]+/g, "")
    .replace(/[\u00ad\u200b\u200c\u200d\ufeff]/g, "")
    .replace(/[\u2010\u2011]/g, "-")
    .trim();
}

/* Normaliza um DOI (ou `PMID: 123456` quando `op.incluirPmid` ou prefixo explícito):
 * aceita URL, prefixo "doi:", espaço em volta e ponto final.
 * Devolve o DOI nu (ou `"PMID:123456"` se for um PMID explícito), ou null. */
function ehPmid(s) {
  return /^pmid:[1-9]\d{0,8}$/i.test(String(s || "").trim());
}

function numeroPmid(s) {
  const m = /^pmid:([1-9]\d{0,8})$/i.exec(String(s || "").trim());
  return m ? m[1] : null;
}

function normalizarPmid(bruto) {
  const s = juntar(String(bruto || "")).replace(/^[\s<\u201c"'(\[]+|[\s>\u201d"').,;:\]]+$/g, "");
  if (!s) return null;
  let m = /^pmid\s*[:#]?\s*([1-9]\d{0,8})$/i.exec(s);
  if (m) return "PMID:" + m[1];
  m = /^pubmed(?:\s+id)?\s*[:#]?\s*([1-9]\d{0,8})$/i.exec(s);
  if (m) return "PMID:" + m[1];
  m = /(?:pubmed\.ncbi\.nlm\.nih\.gov|ncbi\.nlm\.nih\.gov\/pubmed)\/([1-9]\d{0,8})(?:$|[/?#&])/i.exec(s);
  if (m) return "PMID:" + m[1];
  return null;
}

function normalizar(bruto) {
  let s = juntar(String(bruto || ""));
  const pm = normalizarPmid(s);
  if (pm) return pm;
  s = s.replace(/^[\s<\u201c"'(\[]+/, "");
  const i = s.search(/10\.\d{4,9}\//);
  if (i < 0) return null;
  s = aparar(s.slice(i));
  return forma(s) ? s : null;
}

/* Confere só a FORMA. Forma boa não quer dizer que o identificador exista —
 * quem sabe disso é o registro oficial, não a expressão regular. */
function forma(s) {
  const txt = String(s || "");
  return /^10\.\d{4,9}\/[^\s]+$/.test(txt) || ehPmid(txt);
}

/* A chave de comparação. DOI e PMID são insensíveis a caixa: `PMID:23868262`
 * vira `pmid:23868262` e `10.1038/Nature12373` vira `10.1038/nature12373`. */
function chave(doi) {
  return String(doi || "").trim().toLowerCase();
}

/* Normaliza o DOI de um href.
 *
 * Existe à parte de normalizar() por causa do percent-encoding. Numa URL,
 * "10.1002/(SICI)..." costuma viajar como "10.1002/%28SICI%29...", e sem
 * desescapar isso vira um DOI diferente do mesmo trabalho — foi assim que
 * a extensão chegou a listar seis DOIs onde havia cinco, contando a forma
 * escapada da própria marca que ela tinha acabado de pôr na página.
 *
 * Desescapar texto corrido, em normalizar(), seria errado: o sufixo é
 * opaco, e um "%" ali pode ser um "%" mesmo. Num href não pode — ali o
 * "%" é sintaxe. Daí serem duas funções. */
function daUrl(href) {
  let s = String(href || "").trim();
  if (!s || /^(?:javascript|mailto|tel|data|blob):/i.test(s)) return null;

  /* Se a URL é um redirecionador (ex.: Google Scholar `/scholar_url?url=...`,
   * OUP/CrossMark `?doi=10.1093/...`, proxy `?target=https://doi.org/...`),
   * olha primeiro os parâmetros da query string antes de olhar o caminho,
   * ou extrai do caminho sem a query string! */
  const qPos = s.indexOf("?");
  const hPos = s.indexOf("#");
  const corte = qPos >= 0 && hPos >= 0 ? Math.min(qPos, hPos)
              : (qPos >= 0 ? qPos : hPos);
  const caminho = corte >= 0 ? s.slice(0, corte) : s;
  const query = qPos >= 0 ? s.slice(qPos + 1, hPos >= 0 && hPos > qPos ? hPos : s.length) : "";

  const decodificar = (v) => {
    let r = v;
    if (/%[0-9a-fA-F]{2}/.test(r)) {
      try { r = decodeURIComponent(r); }
      catch (e) { /* escape malformado: segue com o original */ }
    }
    return r;
  };

  /* 1. Tenta extrair o DOI do caminho da URL (já livre de ?query e #hash).
   *    Se o próprio caminho tiver `&param=...` pendurado (comum em URLs de
   *    redirecionamento do Google sem `?`, ex.: `.../fnw263.pdf&hl=pt-BR&sa=T`),
   *    `aparar()` corta no primeiro `&`. */
  const doCaminho = normalizar(decodificar(caminho));
  if (doCaminho) return doCaminho;

  /* 1b. Tenta extrair um PubMed ID (PMID) de links de `pubmed.ncbi.nlm.nih.gov/12345/`
   *     ou `ncbi.nlm.nih.gov/pubmed/12345` ou `?term=12345[uid]`. */
  const pmDireto = normalizarPmid(decodificar(caminho));
  if (pmDireto) return pmDireto;

  /* 2. Se não estava no caminho (ex.: `/redirect?doi=10.1093/femsle/fnw263&login=false`),
   *    examina cada parâmetro GET individualmente, já separado nos `&`. */
  if (query) {
    if (/ncbi\.nlm\.nih\.gov\/pubmed/i.test(caminho)) {
      const mUid = /(?:^|&)(?:list_uids|term|id)=([1-9]\d{0,8})(?:$|&|%5B|\[)/i.exec(query);
      if (mUid) return "PMID:" + mUid[1];
    }
    for (const par of query.split("&")) {
      const eq = par.indexOf("=");
      const nomeParam = eq >= 0 ? par.slice(0, eq).toLowerCase() : "";
      const val = decodificar(eq >= 0 ? par.slice(eq + 1) : par);
      if ((nomeParam === "pmid" || nomeParam === "pubmed_id") && /^[1-9]\d{0,8}$/.test(val.trim())) {
        return "PMID:" + val.trim();
      }
      const achado = normalizar(val);
      if (achado) return achado;
    }
  }
  return null;
}

function url(doi) {
  const pm = numeroPmid(doi);
  if (pm) {
    return "https://pubmed.ncbi.nlm.nih.gov/" + encodeURIComponent(pm) + "/";
  }
  /* Só o caminho é escapado: a barra entre prefixo e sufixo é separador e
   * precisa continuar barra. */
  return "https://doi.org/" + String(doi || "").split("/")
    .map(encodeURIComponent).join("/");
}

/* Olha para trás, a partir de `i`, procurando um rótulo conhecido.
 * Devolve o índice onde o rótulo começa, ou `i` se não houver. */
function recuar(texto, i) {
  const antes = texto.slice(Math.max(0, i - 24), i).toLowerCase();
  for (const r of ROTULOS) {
    if (antes.endsWith(r)) return i - r.length;
    /* "doi: 10.1038/..." e "DOI 10.1038/...", com espaço no meio. */
    const comEspaco = antes.replace(/\s+$/, "");
    if (comEspaco.endsWith(r) && /\s+$/.test(antes)) {
      return i - (antes.length - comEspaco.length) - r.length;
    }
  }
  return i;
}

/* Acha todos os PubMed IDs (PMIDs) explícitos num texto (`PMID: 23868262`,
 * `PubMed ID: 23868262` ou URLs `https://pubmed.ncbi.nlm.nih.gov/23868262/`). */
function acharPmids(texto) {
  const t = String(texto || "");
  const re = new RegExp(RE_PMID_TEXTO.source, "gi");
  const saida = [];
  let m;
  while ((m = re.exec(t)) !== null) {
    const completo = m[0];
    const digitos = m[1];
    /* Se o casamento começou num caractere separador antes de PMID (ex.: `(PMID: 123)`),
     * avança `inicio` para o começo real de `PMID` / `PubMed` / `http`. */
    const deslocRel = completo.search(/(?:https?:\/\/|PMID|PubMed)/i);
    const inicio = m.index + (deslocRel > 0 ? deslocRel : 0);
    const fim = m.index + completo.length;
    const idNorm = "PMID:" + digitos;
    saida.push({
      tipo: "pmid",
      pmid: digitos,
      doi: idNorm,
      chave: chave(idNorm),
      bruto: t.slice(inicio, fim),
      inicio,
      fim,
      inicioRotulo: inicio,
      remendado: false,
    });
  }
  return saida;
}

/* Acha todos os DOIs (e opcionalmente PMIDs, por padrão `incluirPmid: true`) de um texto.
 *
 * Cada achado traz as duas coordenadas que a página precisa: `inicio`/`fim`
 * delimitam o identificador dentro do texto ORIGINAL, e `inicioRotulo` recua
 * até o "https://doi.org/" ou o "doi:", quando havia um. */
function achar(texto, op) {
  const o = op || {};
  const remendar = o.remendarQuebras !== false;
  const incluirPmid = o.incluirPmid !== false;
  const t = String(texto || "");
  const re = new RegExp(remendar ? INTEIRO : SIMPLES, "g");
  const saida = [];
  let m;

  while ((m = re.exec(t)) !== null) {
    const bruto = m[0];
    const aparado = aparar(juntar(bruto));
    if (!forma(aparado)) continue;

    /* `fim` tem de voltar ao texto original, e aparar() trabalhou sobre a
     * versão sem quebras. Reconta-se o sufixo exato do DOI aparado dentro
     * do bruto para suportar também podas de caminho (como `/12345/art.pdf`). */
    let k = 0;
    let consumidos = 0;
    while (k < bruto.length && consumidos < aparado.length) {
      if (!/[\r\n \t\u00ad\u200b\u200c\u200d\ufeff]/.test(bruto[k])) consumidos++;
      k++;
    }
    const cortado = bruto.length - k;

    const inicio = m.index;
    const fim = m.index + bruto.length - cortado;
    saida.push({
      tipo: "doi",
      doi: aparado,
      chave: chave(aparado),
      bruto: t.slice(inicio, fim),
      inicio,
      fim,
      inicioRotulo: recuar(t, inicio),
      /* Espaço, tabulação e os invisíveis só aparecem no recorte quando
       * houve remendo: nenhum deles está em SUFIXO. */
      remendado: /[\r\n \t\u00ad\u200b\u200c\u200d\u2010\u2011]/.test(t.slice(inicio, fim)),
    });

    /* Um DOI pode conter outro como sufixo em casos patológicos; seguir de
     * onde este terminou evita casar duas vezes a mesma região. */
    re.lastIndex = Math.max(re.lastIndex, fim);
  }

  if (incluirPmid && /(?:pmid|pubmed)/i.test(t)) {
    const pmids = acharPmids(t);
    for (const p of pmids) {
      /* Garante que nunca se sobreponha a um DOI já casado */
      const sobrepoe = saida.some(d => !(p.fim <= d.inicio || p.inicio >= d.fim));
      if (!sobrepoe) saida.push(p);
    }
    saida.sort((a, b) => a.inicio - b.inicio);
  }

  return saida;
}

/* Acha identificadores numa SEQUÊNCIA de pedaços de texto — tipicamente os nós
 * de texto de uma página, na ordem em que aparecem.
 *
 * POR QUE ISTO EXISTE E NÃO BASTA CHAMAR achar() EM CADA PEDAÇO
 * Páginas partem um identificador entre elementos. A do PubMed é o caso que
 * motivou isto:
 *
 *   <span class="id-label"> PMID: </span>
 *   <strong class="current-id">43258576</strong>
 *
 * São três pedaços de texto — " PMID: ", a indentação do HTML, e o número — e
 * nenhum casa sozinho. Juntar tudo numa string só, por outro lado, inventaria
 * identificador onde a página não tem nenhum, grudando o fim de um parágrafo
 * no começo do seguinte. A regra do meio é esta:
 *
 *   - pedaço só de espaço não produz nada e não corta a cauda: entra nela como
 *     UM espaço, por mais indentação que haja. Acumular tudo encheria a janela
 *     de espaço em branco e faria um rótulo solto alcançar um número vários
 *     elementos adiante;
 *   - pedaço que é só dígitos e não casa sozinho é reexaminado junto com a
 *     cauda do pedaço anterior, e SÓ se essa cauda terminar num rótulo à
 *     espera de número. Um número sozinho nunca vira PMID: a exigência do
 *     rótulo continua de pé. A condição do rótulo pendurado é o que impede o
 *     outro erro, o de somar dígito a um identificador que já estava inteiro —
 *     ["PMID: 3426584", "1"], numa tabela, não pode virar PMID:34265841;
 *   - qualquer outro pedaço vale pelo que ele mesmo contém, e sua cauda (os
 *     últimos 40 caracteres) fica guardada para o pedaço seguinte.
 *
 * Devolve achados com `indice` — a posição do pedaço em que o identificador
 * TERMINA — e `inicio`/`fim` relativos a esse pedaço. Quem marca a página
 * sublinha só o trecho que cai dentro daquele nó. */
const JANELA_CAUDA = 40;

/* Cauda que termina em rótulo à espera do número: "PMID:", "PMID", "PubMed ID:",
 * e o mesmo para DOI. O que vem depois do rótulo até o fim só pode ser espaço —
 * se houver dígito ali, o identificador já começou nesta cauda e juntar o
 * pedaço seguinte só faria crescer um número que já estava certo. */
const ROTULO_PENDURADO =
  /(?:^|[^0-9A-Za-z])(?:pmid|pubmed(?:\s*id)?|doi)\s*[:.\-\u2013\u2014]?\s*$/i;

function acharEmPedacos(pedacos, op) {
  const lista = Array.isArray(pedacos) ? pedacos : [];
  const saida = [];
  let cauda = "";

  for (let i = 0; i < lista.length; i++) {
    const texto = String(lista[i] == null ? "" : lista[i]);

    if (!texto.trim()) {
      if (cauda && !/\s$/.test(cauda)) cauda += " ";
      continue;
    }

    const proprios = achar(texto, op);

    if (!proprios.length && /^\s*[1-9]\d{0,8}\s*$/.test(texto) &&
        cauda && ROTULO_PENDURADO.test(cauda)) {
      for (const a of achar(cauda + texto, op)) {
        /* Só interessa o que termina DENTRO deste pedaço: o que acabou na
         * cauda já saiu quando o pedaço anterior passou por aqui. */
        if (a.fim <= cauda.length) continue;
        saida.push(Object.assign({}, a, {
          indice: i,
          inicio: Math.max(0, a.inicio - cauda.length),
          fim: a.fim - cauda.length,
        }));
      }
      cauda = "";
      continue;
    }

    cauda = texto.slice(-JANELA_CAUDA);
    for (const a of proprios) saida.push(Object.assign({}, a, { indice: i }));
  }

  return saida;
}

/* Junta as ocorrências do mesmo DOI ou PMID. A página marca todas, mas o registro
 * é consultado uma vez por identificador distinto. */
function agrupar(achados) {
  const porChave = new Map();
  for (const a of achados) {
    let g = porChave.get(a.chave);
    if (!g) {
      g = { chave: a.chave, doi: a.doi, tipo: a.tipo || (ehPmid(a.doi) ? "pmid" : "doi"), ocorrencias: [] };
      porChave.set(a.chave, g);
    }
    g.ocorrencias.push(a);
  }
  return Array.from(porChave.values());
}

raiz.DOI = { achar, acharEmPedacos, acharPmids, agrupar, normalizar, normalizarPmid,
             ehPmid, numeroPmid, daUrl, aparar, forma, chave, url,
             SUFIXO, ROTULOS };

})(typeof globalThis !== "undefined" ? (globalThis.VDOI = globalThis.VDOI || {}) : this);

if (typeof module !== "undefined" && module.exports) module.exports = globalThis.VDOI.DOI;
