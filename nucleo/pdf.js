/* pdf.js — extrator puro-JS de texto com camada OCR / texto selecionável de
 * arquivos PDF (%PDF-1.x), sem dependências externas.
 *
 * Para quê:
 *   O visualizador nativo de PDF do Chrome (PDFium) roda dentro de um
 *   processo isolado (`chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai`)
 *   onde o Chrome proíbe injetar scripts de conteúdo. Quando o usuário está
 *   numa aba `.pdf` (ou quando escolhe um PDF local no painel lateral),
 *   lemos os bytes do PDF localmente, descomprimimos os streams `FlateDecode`
 *   com `DecompressionStream("deflate")` nativo do navegador, decodificamos
 *   as matrizes de texto (`BT ... ET`, `Tj`, `TJ`, `'`, `"`) e eventuais
 *   mapas `ToUnicode` (`beginbfchar` / `beginbfrange`), extraindo o texto
 *   página por página para abrir numa visualização interativa onde cada DOI
 *   recebe marca e tooltip!
 *
 * SEM REDE: opera exclusivamente sobre um `ArrayBuffer` já em memória.
 */

"use strict";

(function (raiz) {

function bytesParaLatin1(u8, ini, fim) {
  let s = "";
  const limite = Math.min(u8.length, fim);
  for (let i = ini; i < limite; i += 8192) {
    const fatia = u8.subarray(i, Math.min(limite, i + 8192));
    s += String.fromCharCode.apply(null, fatia);
  }
  return s;
}

async function inflarZlib(dados) {
  if (typeof DecompressionStream === "undefined") return null;
  for (const formato of ["deflate", "deflate-raw"]) {
    try {
      const ds = new DecompressionStream(formato);
      const entrada = formato === "deflate-raw" && dados.length > 2 &&
        (dados[0] & 0x0F) === 8
        ? dados.subarray(2)
        : dados;
      const fluxo = new Blob([entrada]).stream().pipeThrough(ds);
      const buf = await new Response(fluxo).arrayBuffer();
      return new Uint8Array(buf);
    } catch (e) { /* tenta o próximo formato */ }
  }
  return null;
}

/* Decodifica literais de string PDF `(...)` respeitando escapes octais e
 * parênteses aninhados. */
function decodificarLiteralPdf(bruto) {
  let out = "";
  for (let i = 0; i < bruto.length; i++) {
    const c = bruto[i];
    if (c !== "\\") {
      out += c;
      continue;
    }
    i++;
    if (i >= bruto.length) break;
    const n = bruto[i];
    if (n === "n") out += "\n";
    else if (n === "r") out += "\r";
    else if (n === "t") out += "\t";
    else if (n === "b") out += "\b";
    else if (n === "f") out += "\f";
    else if (n === "(" || n === ")" || n === "\\") out += n;
    else if (n >= "0" && n <= "7") {
      let oct = n;
      if (i + 1 < bruto.length && bruto[i + 1] >= "0" && bruto[i + 1] <= "7") oct += bruto[++i];
      if (i + 1 < bruto.length && bruto[i + 1] >= "0" && bruto[i + 1] <= "7") oct += bruto[++i];
      out += String.fromCharCode(parseInt(oct, 8));
    } else if (n === "\r" || n === "\n") {
      if (n === "\r" && bruto[i + 1] === "\n") i++;
    } else {
      out += n;
    }
  }
  return out;
}

function hexParaUnicode(hexStr, mapaCmap) {
  const limpo = hexStr.replace(/\s+/g, "");
  if (!limpo) return "";
  /* UTF-16BE explícito com BOM FEFF */
  if (/^feff/i.test(limpo) && limpo.length % 4 === 0) {
    let s = "";
    for (let i = 4; i < limpo.length; i += 4) {
      s += String.fromCharCode(parseInt(limpo.slice(i, i + 4), 16));
    }
    return s;
  }
  /* Tenta casar chaves de 4 dígitos hex (2 bytes) ou 2 dígitos hex (1 byte) no CMap */
  if (mapaCmap && mapaCmap.size > 0) {
    if (limpo.length % 4 === 0) {
      let tudoCasou = true;
      let s4 = "";
      for (let i = 0; i < limpo.length; i += 4) {
        const k = limpo.slice(i, i + 4).toUpperCase();
        if (mapaCmap.has(k)) s4 += mapaCmap.get(k);
        else { tudoCasou = false; break; }
      }
      if (tudoCasou && s4) return s4;
    }
    let s2 = "";
    for (let i = 0; i < limpo.length; i += 2) {
      const k = limpo.slice(i, i + 2).toUpperCase();
      if (mapaCmap.has(k)) s2 += mapaCmap.get(k);
      else {
        const cod = parseInt(k, 16);
        if (Number.isFinite(cod)) s2 += String.fromCharCode(cod);
      }
    }
    return s2;
  }
  let s = "";
  for (let i = 0; i < limpo.length; i += 2) {
    const cod = parseInt(limpo.slice(i, i + 2), 16);
    if (Number.isFinite(cod) && cod >= 32) s += String.fromCharCode(cod);
  }
  return s;
}

function extrairCmap(textoStream, mapaGlobal) {
  if (textoStream.indexOf("beginbfchar") < 0 && textoStream.indexOf("beginbfrange") < 0) {
    return;
  }
  const hexDec = (h) => {
    const s = h.replace(/\s+/g, "");
    let r = "";
    for (let i = 0; i < s.length; i += 4) {
      const cp = parseInt(s.slice(i, i + 4), 16);
      if (Number.isFinite(cp)) r += String.fromCodePoint(cp);
    }
    return r || String.fromCharCode(parseInt(s, 16) || 32);
  };

  const reChar = /beginbfchar([\s\S]*?)endbfchar/g;
  let m;
  while ((m = reChar.exec(textoStream))) {
    const rePar = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
    let mp;
    while ((mp = rePar.exec(m[1]))) {
      mapaGlobal.set(mp[1].toUpperCase(), hexDec(mp[2]));
    }
  }

  const reRange = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = reRange.exec(textoStream))) {
    const reTri = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
    let mt;
    while ((mt = reTri.exec(m[1]))) {
      const largura = mt[1].length;
      const ini = parseInt(mt[1], 16);
      const fim = parseInt(mt[2], 16);
      let dest = parseInt(mt[3], 16);
      if (!Number.isFinite(ini) || !Number.isFinite(fim) || fim - ini > 1024) continue;
      for (let k = ini; k <= fim; k++, dest++) {
        const chHex = k.toString(16).toUpperCase().padStart(largura, "0");
        mapaGlobal.set(chHex, String.fromCodePoint(dest));
      }
    }
  }
}

/* Extrai os segmentos textuais de um content stream de página PDF. */
function extrairTextoDeContentStream(s, mapaCmap) {
  if (s.indexOf("BT") < 0 && s.indexOf("/URI") < 0) return "";
  const blocos = [];

  /* 1. Anotações de link `/URI (...)` com DOI ou PubMed */
  const reUri = /\/URI\s*\(([^)\\]*(?:\\.[^)\\]*)*)\)/g;
  let mu;
  while ((mu = reUri.exec(s))) {
    const u = decodificarLiteralPdf(mu[1]);
    if (/10\.\d{4,9}\/|pubmed\.ncbi\.nlm\.nih\.gov|ncbi\.nlm\.nih\.gov\/pubmed/i.test(u)) {
      blocos.push(u);
    }
  }

  /* 2. Blocos de texto BT ... ET (texto nativo e camadas invisíveis de OCR) */
  const reBt = /\bBT\b([\s\S]*?)\bET\b/g;
  let mb;
  while ((mb = reBt.exec(s))) {
    const corpo = mb[1];
    let linha = "";
    let i = 0;
    const n = corpo.length;

    const lerParenteses = () => {
      i++; /* pula '(' */
      let prof = 1;
      let buf = "";
      while (i < n && prof > 0) {
        const ch = corpo[i];
        if (ch === "\\") {
          buf += ch + (corpo[i + 1] || "");
          i += 2;
          continue;
        }
        if (ch === "(") prof++;
        else if (ch === ")") {
          prof--;
          if (prof === 0) { i++; break; }
        }
        buf += ch;
        i++;
      }
      const bruto = decodificarLiteralPdf(buf);
      if (mapaCmap && mapaCmap.size > 0) {
        let conv = "";
        for (let c = 0; c < bruto.length; c++) {
          const h2 = bruto.charCodeAt(c).toString(16).toUpperCase().padStart(2, "0");
          conv += mapaCmap.get(h2) || bruto[c];
        }
        return conv;
      }
      return bruto;
    };

    const lerHex = () => {
      const fim = corpo.indexOf(">", i + 1);
      if (fim < 0) { i = n; return ""; }
      const fatia = corpo.slice(i + 1, fim);
      i = fim + 1;
      return hexParaUnicode(fatia, mapaCmap);
    };

    while (i < n) {
      const ch = corpo[i];
      if (ch === "%") {
        while (i < n && corpo[i] !== "\n" && corpo[i] !== "\r") i++;
      } else if (ch === "(") {
        linha += lerParenteses();
      } else if (ch === "<" && corpo[i + 1] !== "<") {
        linha += lerHex();
      } else if (ch === "[") {
        i++;
        while (i < n && corpo[i] !== "]") {
          if (corpo[i] === "(") {
            linha += lerParenteses();
          } else if (corpo[i] === "<" && corpo[i + 1] !== "<") {
            linha += lerHex();
          } else if (corpo[i] === "-" || (corpo[i] >= "0" && corpo[i] <= "9")) {
            /* Kerning em TJ: valores negativos grandes (< -120) representam espaço entre palavras */
            let numStr = "";
            while (i < n && /[-0-9.]/.test(corpo[i])) numStr += corpo[i++];
            const val = parseFloat(numStr);
            if (val < -120 && linha && !/\s$/.test(linha)) linha += " ";
          } else {
            i++;
          }
        }
        if (i < n && corpo[i] === "]") i++;
      } else if (/[A-Za-z*']/.test(ch)) {
        let op = "";
        while (i < n && /[A-Za-z0-9*'_"]/.test(corpo[i])) op += corpo[i++];
        if (op === "T*" || op === "TD" || op === "Td" || op === "'" || op === '"') {
          if (linha && !/\n$/.test(linha)) linha += "\n";
        } else if (op === "Tm") {
          if (linha && !/\s$/.test(linha)) linha += " ";
        }
      } else {
        i++;
      }
    }
    if (linha.trim()) blocos.push(linha.trim());
  }

  return blocos.join("\n");
}

async function extrairTextoPdf(arrayBuffer) {
  const u8 = new Uint8Array(arrayBuffer);
  const cab = bytesParaLatin1(u8, 0, Math.min(64, u8.length));
  if (cab.indexOf("%PDF-") < 0) {
    throw new Error("O arquivo não parece um PDF válido.");
  }

  const completo = bytesParaLatin1(u8, 0, u8.length);
  const streamsDecodificados = [];
  const mapaCmap = new Map();

  /* 1. Captura URIs explícitas não comprimidas em dicionários de anotação `/URI (...)` */
  const urisSoltas = [];
  const reUriGlobal = /\/URI\s*\(([^)\\]*(?:\\.[^)\\]*)*)\)/g;
  let mg;
  while ((mg = reUriGlobal.exec(completo))) {
    const u = decodificarLiteralPdf(mg[1]);
    if (/10\.\d{4,9}\/|pubmed\.ncbi\.nlm\.nih\.gov|ncbi\.nlm\.nih\.gov\/pubmed/i.test(u)) {
      urisSoltas.push(u);
    }
  }

  /* 2. Percorre todos os objetos `stream ... endstream` */
  const reStream = /<<([\s\S]*?)>>\s*stream(?:\r\n|\n|\r)/g;
  let ms;
  while ((ms = reStream.exec(completo))) {
    const dict = ms[1];
    /* Ignora imagens, fontes binárias puras e metadados XMP de imagem */
    if (/\/Subtype\s*\/Image\b/.test(dict) || /\/Length1\b/.test(dict)) continue;

    const iniDados = ms.index + ms[0].length;
    const fimStream = completo.indexOf("endstream", iniDados);
    if (fimStream < 0) break;

    let fimDados = fimStream;
    if (u8[fimDados - 1] === 0x0A) fimDados--;
    if (u8[fimDados - 1] === 0x0D) fimDados--;
    if (fimDados <= iniDados) continue;

    const fatia = u8.subarray(iniDados, fimDados);
    let textoStream = null;

    if (/\/FlateDecode\b|\/Fl\b/.test(dict)) {
      if (!/\/ASCII85Decode\b|\/LZWDecode\b|\/DCTDecode\b|\/JPXDecode\b/.test(dict)) {
        const inflado = await inflarZlib(fatia);
        if (inflado) textoStream = bytesParaLatin1(inflado, 0, inflado.length);
      }
    } else if (!/\/Filter\b/.test(dict)) {
      textoStream = bytesParaLatin1(fatia, 0, fatia.length);
    }

    if (textoStream) {
      extrairCmap(textoStream, mapaCmap);
      streamsDecodificados.push(textoStream);
    }
  }

  /* 3. Segunda passada: extrai o texto usando os ToUnicode CMaps coletados */
  const pedacos = [];
  for (const st of streamsDecodificados) {
    const tx = extrairTextoDeContentStream(st, mapaCmap);
    if (tx) pedacos.push(tx);
  }
  if (urisSoltas.length) {
    pedacos.push("Links embutidos no PDF:\n" + Array.from(new Set(urisSoltas)).join("\n"));
  }

  const textoFinal = pedacos
    .join("\n\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return {
    texto: textoFinal,
    temTexto: textoFinal.replace(/\s+/g, "").length > 0,
  };
}

raiz.PDF = { extrairTextoPdf };

})(typeof globalThis !== "undefined" ? (globalThis.VDOI = globalThis.VDOI || {}) : this);

if (typeof module !== "undefined" && module.exports) module.exports = globalThis.VDOI.PDF;
