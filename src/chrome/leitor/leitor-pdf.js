/* leitor-pdf.js — exibe o texto extraído de um PDF (ou Google Docs) e
 * aplica `VDOI.MARCAR.varrer()` para que todos os DOIs recebam sublinhado
 * colorido e o tooltip interativo ao passar o cursor, sincronizado com o
 * painel lateral da extensão. */

"use strict";

(function () {

const I = globalThis.VDOI;
const $ = (id) => document.getElementById(id);

function renderizarTexto(titulo, texto, resultadosIniciais) {
  $("titulo-doc").textContent = titulo || "Texto extraído do PDF";
  const corpo = $("corpo-texto");
  corpo.textContent = texto || "(Nenhum texto extraível encontrado neste PDF. Verifique se o PDF possui camada de texto ou OCR.)";

  const varredura = I.MARCAR.varrer();
  for (const r of resultadosIniciais || []) {
    I.MARCAR.aplicar(r);
  }

  $("resumo-doc").textContent = varredura.dois.length
    ? varredura.dois.length + " DOI(s) distinto(s) marcado(s) neste documento. Passe o cursor sobre cada DOI para ver o tooltip ou confira no painel lateral."
    : "Nenhum DOI encontrado na camada de texto deste PDF.";

  /* Informa o service worker que esta aba agora tem uma sessão pronta */
  chrome.runtime.sendMessage({
    tipo: "registrar-sessao-leitor",
    n: varredura.n,
    dois: varredura.dois,
  }).catch(() => {});
}

async function iniciar() {
  const params = new URLSearchParams(location.search);
  const chave = params.get("id");

  $("abrir-pdf").addEventListener("change", async (ev) => {
    const arq = ev.target.files && ev.target.files[0];
    if (!arq) return;
    $("corpo-texto").textContent = "Extraindo camada de texto / OCR de " + arq.name + "…";
    try {
      const buf = await arq.arrayBuffer();
      const extraido = await I.PDF.extrairTextoPdf(buf);
      renderizarTexto(arq.name, extraido.texto, []);
    } catch (e) {
      $("corpo-texto").textContent = "Não foi possível ler o PDF: " +
        (e && e.message ? e.message : String(e));
    }
  });

  if (!chave) {
    $("corpo-texto").textContent = "Escolha um arquivo PDF no botão acima para extrair o texto e marcar os DOIs com tooltip.";
    return;
  }

  const resp = await chrome.runtime.sendMessage({ tipo: "obter-texto-leitor", id: chave }).catch(() => null);
  if (!resp || !resp.ok) {
    $("corpo-texto").textContent = (resp && resp.erro) ||
      "Sessão expirada. Escolha o PDF no botão “Abrir outro PDF” acima.";
    return;
  }
  renderizarTexto(resp.titulo, resp.texto, resp.resultados || []);
}

iniciar();

})();
