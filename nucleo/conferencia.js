/* conferencia.js — compara a referência ESCRITA com o registro OFICIAL.
 *
 * O PROBLEMA QUE ISTO RESOLVE
 * O validador responde se o identificador existe. Existir não é o bastante: o
 * erro mais silencioso de todos é o DOI que existe e aponta para outro artigo.
 * Acontece quando alguém copia a referência de um lugar e o DOI de outro,
 * quando o gerenciador de referências troca os campos, e quando um modelo de
 * linguagem monta uma referência plausível em volta de um DOI real. Nos três
 * casos o validador diz "existe", de verde, e o erro passa.
 *
 * Este módulo compara o que está escrito na página com o que a agência de
 * registro devolveu: ano, sobrenome do primeiro autor e periódico. Tudo local —
 * o texto da referência não sai do navegador, porque a comparação é feita aqui,
 * com o registro que já tinha sido buscado.
 *
 * O QUE ELE NÃO FAZ, DE PROPÓSITO
 * Não dá veredito. Divergência entre a referência e o registro tem causas
 * banais: periódico abreviado de um jeito que a comparação não reconhece, ano
 * de publicação online diferente do ano do fascículo, autoria corporativa,
 * transliteração de nome. Por isso cada campo sai com um dos três estados
 * abaixo, e "não achei" é diferente de "não bate":
 *
 *   "confere"  — o dado do registro está na referência escrita;
 *   "diverge"  — a referência diz outra coisa, e dá para afirmar isso;
 *   "ausente"  — não há o que comparar, então nada é afirmado.
 *
 * Só o ano chega a "diverge", porque só nele a comparação é segura: ano é
 * número de quatro dígitos e ou bate ou não bate. Para autor e periódico, o que
 * a ferramenta sabe dizer é se achou ou não achou — e não achar um periódico
 * numa referência abreviada é falha da comparação, não da referência.
 */

(function (raiz) {
"use strict";

/* ─────────────────────────── Normalização de texto ── */

/* Tira acento, baixa a caixa e reduz qualquer pontuação a espaço. É o que
 * permite casar "Ciência & Saúde Coletiva" com "ciencia e saude coletiva" e
 * "SILVA, J." com "silva j". */
function planificar(v) {
  return String(v == null ? "" : v)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function palavras(v) {
  const p = planificar(v);
  return p ? p.split(" ") : [];
}

/* Palavras que não ajudam a reconhecer o nome de um periódico. Ficam de fora da
 * comparação por abreviatura: "The Journal of Clinical Investigation" e
 * "J Clin Invest" só casam se "of" e "the" não contarem. */
const VAZIAS = new Set([
  "the", "of", "and", "a", "an", "for", "in", "on", "to",
  "de", "da", "do", "das", "dos", "e", "em", "para", "a", "o", "os", "as",
  "la", "el", "los", "las", "y", "del",
  "der", "die", "das", "und", "fur", "zur",
  "du", "les", "des", "et",
]);

/* ─────────────────────────── Ano ── */

const ANO_MIN = 1500;

/* Anos citáveis que aparecem no texto. O identificador é tirado antes, porque
 * DOI de preprint carrega a data no caminho (10.1101/2020.03.22.20040758) e
 * viraria um ano falso. Intervalo de páginas também não entra: "2019;45:2012-20"
 * tem um 2012 que é página, não ano, e por isso só conta número de quatro
 * dígitos que não esteja grudado em hífen de intervalo. */
function anosNoTexto(texto, identificador) {
  let t = String(texto || "");
  if (identificador) {
    const alvo = String(identificador);
    let i = t.toLowerCase().indexOf(alvo.toLowerCase());
    while (i >= 0) {
      t = t.slice(0, i) + " ".repeat(alvo.length) + t.slice(i + alvo.length);
      i = t.toLowerCase().indexOf(alvo.toLowerCase());
    }
  }
  /* Qualquer sequência longa de dígitos e pontos no formato de DOI sai junto */
  t = t.replace(/\b10\.\d{4,9}\/\S+/g, " ");

  const limite = new Date().getFullYear() + 1;
  const achados = [];
  const re = /(^|[^0-9.\-\u2010-\u2015])((?:1[5-9]|20)\d{2})(?![0-9.\-\u2010-\u2015]*\d)/g;
  let m;
  while ((m = re.exec(t)) !== null) {
    const n = parseInt(m[2], 10);
    if (n >= ANO_MIN && n <= limite) achados.push(n);
  }
  return achados;
}

/* Diferença de um ano é comum e não é erro: artigo publicado online em dezembro
 * sai no fascículo de janeiro, e cada base registra um dos dois. */
const FOLGA_ANO = 1;

function conferirAno(texto, registro, identificador) {
  const anoReg = registro && registro.ano ? parseInt(registro.ano, 10) : null;
  if (!anoReg) return { estado: "ausente", motivo: "o registro não traz ano" };

  const achados = anosNoTexto(texto, identificador);
  if (!achados.length) return { estado: "ausente", noRegistro: anoReg };

  let maisProximo = achados[0];
  for (const a of achados) {
    if (Math.abs(a - anoReg) < Math.abs(maisProximo - anoReg)) maisProximo = a;
  }
  const dif = Math.abs(maisProximo - anoReg);
  if (dif === 0) return { estado: "confere", naReferencia: maisProximo, noRegistro: anoReg };
  if (dif <= FOLGA_ANO) {
    return { estado: "confere", naReferencia: maisProximo, noRegistro: anoReg, aproximado: true };
  }
  return { estado: "diverge", naReferencia: maisProximo, noRegistro: anoReg };
}

/* ─────────────────────────── Autor ── */

/* Sobrenome curto demais não serve para comparar: "Li", "Wu" e "Ma" casariam
 * dentro de outra palavra qualquer. */
const SOBRENOME_MINIMO = 3;

/* Referência curta demais não tem onde esconder um sobrenome; dizer que ele
 * está ausente seria conclusão tirada de nada. */
const TEXTO_MINIMO = 40;

function sobrenomesDe(registro) {
  const r = registro || {};
  if (Array.isArray(r.sobrenomes) && r.sobrenomes.length) return r.sobrenomes;
  /* Sem a lista separada, o último pedaço do nome montado é o palpite possível */
  return (r.autores || []).map(n => {
    const p = String(n).trim().split(/\s+/);
    return p[p.length - 1] || "";
  }).filter(Boolean);
}

function temPalavra(planificado, alvo) {
  const a = planificar(alvo);
  if (!a) return false;
  return new RegExp("(^| )" + a.replace(/ /g, " ") + "( |$)").test(planificado);
}

function conferirAutor(texto, registro) {
  const lista = sobrenomesDe(registro).filter(s => planificar(s).length >= SOBRENOME_MINIMO);
  if (!lista.length) return { estado: "ausente", motivo: "o registro não traz autoria comparável" };

  const t = String(texto || "");
  if (t.trim().length < TEXTO_MINIMO) {
    return { estado: "ausente", motivo: "a referência escrita é curta demais para comparar" };
  }

  const plano = planificar(t);
  const achados = lista.filter(s => temPalavra(plano, s));
  if (achados.length) {
    return {
      estado: "confere",
      naReferencia: achados[0],
      quantos: achados.length,
      deQuantos: lista.length,
    };
  }
  return { estado: "ausente", noRegistro: lista[0], deQuantos: lista.length };
}

/* ─────────────────────────── Periódico ── */

/* Casa o nome do periódico com a forma abreviada. "J Clin Invest" tem, em
 * ordem, palavras que começam por "journal", "clinical" e "investigation" —
 * então basta exigir que cada palavra significativa do registro apareça na
 * referência como palavra que começa por ela, ou que comece por ela, na ordem.
 * Três letras bastam: "Proc" para "Proceedings", "Natl" não casa com "National"
 * e por isso a comparação aceita também o prefixo ao contrário. */
function casaAbreviatura(planoTexto, nomeRegistro) {
  const sig = palavras(nomeRegistro).filter(w => !VAZIAS.has(w) && w.length > 1);
  if (!sig.length) return false;

  const doTexto = planoTexto ? planoTexto.split(" ") : [];

  /* Abreviatura de periódico é um bloco colado: "J Clin Invest", "Proc Natl
   * Acad Sci", "Rev Bras Epidemiol". Exigir que os pedaços fiquem lado a lado
   * é o que permite aceitar a inicial solta — o "J" de "Journal" — sem que um
   * "v." de volume case com "Vaccine" por acaso, em algum ponto perdido da
   * referência. */
  for (let inicio = 0; inicio + sig.length <= doTexto.length; inicio++) {
    let casou = true;
    let forte = false;
    for (let j = 0; j < sig.length; j++) {
      const p = doTexto[inicio + j];
      const w = sig[j];
      const n = Math.min(3, Math.min(p.length, w.length));
      if (!(w.startsWith(p.slice(0, n)) || p.startsWith(w.slice(0, n)))) {
        casou = false;
        break;
      }
      if (n >= 3) forte = true;
    }
    /* Só iniciais não bastam: "A B C" casaria com qualquer nome de três
     * palavras que comece com essas letras. Pelo menos um pedaço tem de ser
     * uma abreviatura de verdade, de três letras ou mais. */
    if (casou && forte) return true;
  }
  return false;
}

function conferirOnde(texto, registro) {
  const onde = (registro && registro.onde) || "";
  if (!planificar(onde)) return { estado: "ausente", motivo: "o registro não diz onde saiu" };

  const t = String(texto || "");
  if (t.trim().length < TEXTO_MINIMO) {
    return { estado: "ausente", motivo: "a referência escrita é curta demais para comparar" };
  }

  const plano = planificar(t);
  const inteiro = planificar(onde);
  if (plano.includes(inteiro)) {
    return { estado: "confere", naReferencia: onde, forma: "inteiro" };
  }
  if (casaAbreviatura(plano, onde)) {
    return { estado: "confere", naReferencia: onde, forma: "abreviado" };
  }
  return { estado: "ausente", noRegistro: onde };
}

/* ─────────────────────────── Conferência completa ── */

/* `texto` é a referência como está escrita na página; `registro` é o que a
 * agência devolveu; `identificador` é o DOI ou PMID, que sai do texto antes de
 * procurar ano.
 *
 * `alerta` resume para quem só quer um sinal, e é conservador de propósito: só
 * acende quando o ano diverge de mais de um, ou quando nenhum autor do registro
 * aparece numa referência longa o bastante para conter um. Periódico não acende
 * alerta sozinho — abreviatura de periódico é um poço sem fundo e um "não
 * achei" ali diz mais sobre a comparação do que sobre a referência. */
function conferir(texto, registro, identificador) {
  const r = registro || {};
  if (!texto || !String(texto).trim()) {
    return { comparavel: false, motivo: "não há texto de referência nesta página" };
  }
  if (r.estado && r.estado !== "ok") {
    return { comparavel: false, motivo: "o registro não foi encontrado, não há com o que comparar" };
  }

  const ano = conferirAno(texto, r, identificador);
  const autor = conferirAutor(texto, r);
  const onde = conferirOnde(texto, r);

  const divergencias = [];
  if (ano.estado === "diverge") divergencias.push("ano");
  if (autor.estado === "ausente" && autor.noRegistro) divergencias.push("autor");

  return {
    comparavel: true,
    ano,
    autor,
    onde,
    divergencias,
    alerta: divergencias.length ? "diverge" : "",
    confere: ["ano", "autor", "onde"].filter(k => ({ ano, autor, onde })[k].estado === "confere"),
  };
}

raiz.CONFERENCIA = {
  conferir,
  conferirAno,
  conferirAutor,
  conferirOnde,
  anosNoTexto,
  casaAbreviatura,
  planificar,
  SOBRENOME_MINIMO,
  TEXTO_MINIMO,
  FOLGA_ANO,
};

})(typeof globalThis !== "undefined" ? (globalThis.VDOI = globalThis.VDOI || {}) : this);

if (typeof module !== "undefined" && module.exports) module.exports = globalThis.VDOI.CONFERENCIA;
