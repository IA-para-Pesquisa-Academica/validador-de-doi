/* leitor-pdf.js — exibe o texto extraído de um PDF aberto numa aba do navegador
 * e aplica `VDOI.MARCAR.varrer()` para que todos os DOIs recebam sublinhado
 * colorido e o tooltip interativo ao passar o cursor, sincronizado com o
 * painel lateral da extensão (incluindo modo diurno / noturno / automático). */

"use strict";

(function () {

const I = globalThis.VDOI;
const $ = (id) => document.getElementById(id);

function aplicarTema(modo) {
  if (modo === "diurno" || modo === "noturno") {
    document.documentElement.setAttribute("data-tema", modo);
  } else {
    document.documentElement.removeAttribute("data-tema");
  }
}

if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
  chrome.storage.local.get("modoTema", (g) => {
    if (g && g.modoTema) aplicarTema(g.modoTema);
  });
  if (chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((m) => {
      if (m.modoTema) aplicarTema(m.modoTema.newValue);
    });
  }
}

function renderizarTexto(titulo, texto, resultadosIniciais) {
  $("titulo-doc").textContent = titulo || "Texto extraído do PDF";
  const corpo = $("corpo-texto");
  corpo.textContent = texto || "(Nenhum texto extraível encontrado neste PDF. Verifique se o PDF aberto na aba possui camada de texto ou OCR.)";

  const varredura = I.MARCAR.varrer();
  for (const r of resultadosIniciais || []) {
    I.MARCAR.aplicar(r);
  }

  $("resumo-doc").textContent = varredura.dois.length
    ? varredura.dois.length + " DOI(s) distinto(s) marcado(s) neste PDF. Passe o cursor sobre cada DOI para ver o tooltip."
    : "Nenhum DOI encontrado na camada de texto deste PDF.";

  chrome.runtime.sendMessage({
    tipo: "registrar-sessao-leitor",
    n: varredura.n,
    dois: varredura.dois,
    resultados: resultadosIniciais || [],
  }).catch(() => {});
}

async function iniciar() {
  const params = new URLSearchParams(location.search);
  const chave = params.get("id");

  if (!chave) {
    $("corpo-texto").textContent = "Abra um PDF em uma aba do Chrome e clique em “Validar DOIs” no painel lateral.";
    return;
  }

  const resp = await chrome.runtime.sendMessage({ tipo: "obter-texto-leitor", id: chave }).catch(() => null);
  if (!resp || !resp.ok) {
    $("corpo-texto").textContent = (resp && resp.erro) ||
      "Sessão expirada. Volte à aba do PDF e clique em “Validar DOIs” no painel lateral.";
    return;
  }
  renderizarTexto(resp.titulo, resp.texto, resp.resultados || []);
}

iniciar();

})();
