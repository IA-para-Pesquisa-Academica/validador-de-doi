/* i18n.js — dicionário de internacionalização (pt_BR, en, es) do Validador de DOI.
 *
 * Permite alternar o idioma na hora pelo seletor do painel lateral (salvando
 * em chrome.storage) ou detectar automaticamente pelo idioma do navegador.
 */

"use strict";

(function (raiz) {

const TEXTOS = {
  pt: {
    titulo: "Validador de DOI",
    sub: "Acha os DOIs em sites, Google Docs, Word Online, campos de texto e PDFs (com OCR/texto), e confere cada um no Crossref, DataCite, mEDRA, JaLC e KISTI.",
    privacidade: "Só os DOIs saem daqui, e só quando você clica. O texto da página ou do PDF não é enviado, não é guardado e não sai do navegador.",
    btnFaqTitulo: "Perguntas frequentes (FAQ) e o que a extensão faz",
    faqTitulo: "Perguntas frequentes (FAQ)",
    faqFechar: "Fechar",
    faqItens: [
      [
        "Um DOI válido garante que a citação está certa?",
        "Não. Significa que o DOI existe no registro oficial e aponta para a obra mostrada no tooltip. Compare sempre título, autores e ano com o texto citado: um DOI real colado na referência errada continua sendo um erro de citação."
      ],
      [
        "Um DOI não encontrado prova uso de IA ou fraude?",
        "Não. Modelos de linguagem costumam alucinar DOIs plausíveis, mas erros de digitação, quebras de linha de PDF e exportações de gerenciadores produzem o mesmo resultado. Use apenas como triagem técnica."
      ],
      [
        "Quais agências de DOI são consultadas?",
        "Primeiro o lote no Crossref; quando não consta lá, o identificador é verificado no serviço global doi.org/doiRA, na API do DataCite e via CSL-JSON para mEDRA, JaLC, KISTI e demais agências."
      ],
      [
        "Por que o Unpaywall pede um e-mail?",
        "A API pública v2 do Unpaywall exige um parâmetro de e-mail para controle de uso justo e busca legal de PDFs em acesso aberto. Quando encontra o link, a extensão mostra o botão verde e só abre a aba se você clicar."
      ],
      [
        "Como funciona em PDFs, Google Docs e Word Online?",
        "Em sites, Word Online, Google Docs e campos de texto, os tooltips aparecem direto sobre a página. Em PDFs bloqueados pelo visualizador interno do Chrome, use “Abrir PDF” (ou ative o acesso a URLs de arquivo em chrome://extensions) para abrir a visão com tooltips."
      ],
      [
        "Algum texto do meu manuscrito é enviado para servidores?",
        "Não. O documento é lido localmente no navegador. Apenas a lista de códigos DOI sai para as APIs públicas quando você clica em Conferir."
      ]
    ],
    configResumo: "Configurações do usuário",
    semEmail: "sem e-mail",
    configAjuda: "Seu e-mail é usado no polite pool do Crossref (fila mais rápida) e é obrigatório para buscar cópias abertas na API do Unpaywall. Fica salvo no seu navegador.",
    emailPlaceholder: "seu.email@instituicao.edu.br",
    btnSalvar: "Salvar",
    emailInvalido: "Digite um e-mail válido (ex.: nome@universidade.br) ou deixe em branco.",
    emailSalvo: "E-mail salvo para Crossref e Unpaywall.",
    emailRemovido: "E-mail removido.",
    unpaywallExigeEmail: "A API do Unpaywall exige um e-mail. Preencha acima e clique em Salvar.",
    unpaywallConfigTopo: "Configure seu e-mail no topo do painel para buscar no Unpaywall.",
    btnVarrer: "Achar os DOIs",
    btnLimpar: "Tirar as marcas",
    btnAbrirPdf: "Abrir PDF",
    btnAbrirPdfTitulo: "Abrir um arquivo PDF local com camada de texto/OCR e ver tooltips nos DOIs",
    estadoInicial: "Clique em “Achar os DOIs” para analisar esta aba.",
    btnLerDocs: "Ler documento completo do Google Docs",
    btnVisaoPdf: "Abrir visão com tooltips do PDF",
    btnConferir: "Conferir DOIs (Crossref + DataCite + mEDRA/JaLC/KISTI)",
    btnCopiar: "Copiar relatório",
    relatorioCopiado: "Relatório copiado.",
    marcasRetiradas: "Marcas retiradas.",
    nenhumDoi: "Nenhum DOI nesta página. Referência sem DOI é comum e não é defeito.",
    procurandoDois: "Procurando DOIs na página / PDF…",
    extraindoPdf: "Extraindo texto/OCR de ",
    lendoDocs: "Lendo todas as páginas do Google Docs…",
    semPermissaoDocs: "Sem a permissão não é possível ler o documento completo.",
    buscandoRefs: "Buscando referências",
    consultandoOutrasRa: " · consultando DataCite / mEDRA / JaLC / KISTI",
    doiDistinto: "DOI distinto",
    doisDistintos: "DOIs distintos",
    marcaAtiva: "marca ativa",
    marcasAtivas: "marcas ativas",
    nadaConsultado: ". Nada foi consultado ainda.",
    confereUm: "confere",
    conferemMuitos: "conferem",
    naoEncontradoSuf: "não encontrado(s)",
    semRespostaSuf: "sem resposta",
    semTitulo: "(registro sem título)",
    btnBuscarUnpaywall: "Buscar no Unpaywall",
    btnBuscarUnpaywallTit: "Procurar versão em acesso aberto (PDF / repositório) via Unpaywall",
    buscandoUnpaywall: "Buscando no Unpaywall…",
    abrirPdfUnpaywall: "Abrir PDF aberto (Unpaywall)",
    abrirOaUnpaywall: "Abrir acesso aberto (Unpaywall)",
    semOaUnpaywall: "Unpaywall: sem cópia aberta registrada",
    semRespUnpaywall: "Sem resposta do Unpaywall.",
    docsAvisoPadrao: "Os DOIs visíveis na tela já recebem tooltip! Para varrer todas as páginas do documento de uma vez, clique abaixo:",
    rodapeFontes: "Integra Crossref, DataCite, mEDRA, JaLC e KISTI (via doi.org), além de busca de PDF aberto no Unpaywall.",
    projetoAutor: "Projeto IA para Pesquisa Acadêmica · Frederico Schmitt Kremer",
    estPendente: "ainda não conferido",
    estOk: "confere com o registro",
    estInexistente: "nenhuma agência DOI reconhece este identificador",
    estErro: "não foi possível consultar",
    relCabecalho: "CONFERÊNCIA DE DOI",
    relAgencias: "Agências consultadas: Crossref, DataCite, mEDRA, JaLC, KISTI (via doi.org).",
    relObra: "obra",
    relQuem: "quem",
    relMotivo: "motivo",
    relOa: "acesso aberto (Unpaywall)",
    relAbrir: "abrir",
  },

  en: {
    titulo: "DOI Validator",
    sub: "Finds DOIs across websites, Google Docs, Word Online, text fields and PDFs (with OCR/text), verifying each one on Crossref, DataCite, mEDRA, JaLC and KISTI.",
    privacidade: "Only DOIs leave this browser, and only when you click. Page or PDF text is never uploaded, stored, or sent anywhere.",
    btnFaqTitulo: "Frequently Asked Questions (FAQ) & how it works",
    faqTitulo: "Frequently Asked Questions (FAQ)",
    faqFechar: "Close",
    faqItens: [
      [
        "Does a valid DOI guarantee the citation is accurate?",
        "No. It proves the DOI exists in an official registry and resolves to the work shown in the tooltip. Always compare title, authors, and year against the cited reference — a real DOI pasted onto the wrong reference still passes."
      ],
      [
        "Does a missing DOI prove AI use or misconduct?",
        "No. Language models often hallucinate plausible DOIs, but typos, broken PDF line wraps, and reference manager glitches cause the same result. Treat it strictly as a verification aid."
      ],
      [
        "Which DOI Registration Agencies are queried?",
        "First Crossref in batches; if absent, it checks the global doi.org/doiRA service, the DataCite REST API, and CSL-JSON content negotiation for mEDRA, JaLC, KISTI, and other agencies."
      ],
      [
        "Why does Unpaywall require an email address?",
        "Unpaywall's public v2 API requires an email parameter to locate legal open-access PDFs. Once found, the extension displays a green link button and only opens a new tab if you click it."
      ],
      [
        "How does it work on PDFs, Google Docs, and Word Online?",
        "On web pages, Word Online, Google Docs, and textareas, tooltips appear directly over the page. For PDFs inside Chrome's restricted viewer, click “Open PDF” (or enable file URL access in chrome://extensions) to open the interactive tooltip view."
      ],
      [
        "Is any part of my manuscript sent to external servers?",
        "No. Everything is parsed locally in your browser. Only the extracted DOI strings are queried when you click Verify."
      ]
    ],
    configResumo: "User settings",
    semEmail: "no email",
    configAjuda: "Your email is used for Crossref's polite pool (faster queue) and is required by the Unpaywall API to find open-access copies. Saved locally in your browser.",
    emailPlaceholder: "your.email@university.edu",
    btnSalvar: "Save",
    emailInvalido: "Enter a valid email address (e.g. name@university.edu) or leave blank.",
    emailSalvo: "Email saved for Crossref and Unpaywall.",
    emailRemovido: "Email removed.",
    unpaywallExigeEmail: "Unpaywall requires an email address. Enter it above and click Save.",
    unpaywallConfigTopo: "Set your email in User settings above to search Unpaywall.",
    btnVarrer: "Find DOIs",
    btnLimpar: "Clear highlights",
    btnAbrirPdf: "Open PDF",
    btnAbrirPdfTitulo: "Open a local PDF file with text/OCR layer and view DOI tooltips",
    estadoInicial: "Click “Find DOIs” to scan this tab.",
    btnLerDocs: "Read full Google Docs document",
    btnVisaoPdf: "Open PDF tooltip view",
    btnConferir: "Verify DOIs (Crossref + DataCite + mEDRA/JaLC/KISTI)",
    btnCopiar: "Copy report",
    relatorioCopiado: "Report copied to clipboard.",
    marcasRetiradas: "Highlights cleared.",
    nenhumDoi: "No DOIs found on this page. References without a DOI are common and normal.",
    procurandoDois: "Scanning page / PDF for DOIs…",
    extraindoPdf: "Extracting text/OCR from ",
    lendoDocs: "Reading all pages from Google Docs…",
    semPermissaoDocs: "Permission is required to read the full Google Docs document.",
    buscandoRefs: "Verifying references",
    consultandoOutrasRa: " · checking DataCite / mEDRA / JaLC / KISTI",
    doiDistinto: "unique DOI",
    doisDistintos: "unique DOIs",
    marcaAtiva: "active highlight",
    marcasAtivas: "active highlights",
    nadaConsultado: ". Nothing queried yet.",
    confereUm: "verified",
    conferemMuitos: "verified",
    naoEncontradoSuf: "not found",
    semRespostaSuf: "no response",
    semTitulo: "(untitled record)",
    btnBuscarUnpaywall: "Search Unpaywall",
    btnBuscarUnpaywallTit: "Find legal open-access version (PDF / repository) via Unpaywall",
    buscandoUnpaywall: "Searching Unpaywall…",
    abrirPdfUnpaywall: "Open OA PDF (Unpaywall)",
    abrirOaUnpaywall: "Open OA copy (Unpaywall)",
    semOaUnpaywall: "Unpaywall: no open-access copy found",
    semRespUnpaywall: "No response from Unpaywall.",
    docsAvisoPadrao: "Visible DOIs already have tooltips! To scan all pages of the document at once, click below:",
    rodapeFontes: "Integrates Crossref, DataCite, mEDRA, JaLC and KISTI (via doi.org), plus open-access lookup via Unpaywall.",
    projetoAutor: "IA para Pesquisa Acadêmica Project · Frederico Schmitt Kremer",
    estPendente: "not verified yet",
    estOk: "verified in registry",
    estInexistente: "not recognized by any DOI agency",
    estErro: "could not query registry",
    relCabecalho: "DOI VERIFICATION REPORT",
    relAgencias: "Queried agencies: Crossref, DataCite, mEDRA, JaLC, KISTI (via doi.org).",
    relObra: "title",
    relQuem: "source",
    relMotivo: "reason",
    relOa: "open access (Unpaywall)",
    relAbrir: "url",
  },

  es: {
    titulo: "Validador de DOI",
    sub: "Encuentra los DOI en sitios web, Google Docs, Word Online, campos de texto y PDF (con OCR/texto), y verifica cada uno en Crossref, DataCite, mEDRA, JaLC y KISTI.",
    privacidade: "Solo salen los DOI, y solo cuando haces clic. El texto de la página o del PDF no se envía, no se guarda y no sale de tu navegador.",
    btnFaqTitulo: "Preguntas frecuentes (FAQ) y funcionamiento",
    faqTitulo: "Preguntas frecuentes (FAQ)",
    faqFechar: "Cerrar",
    faqItens: [
      [
        "¿Un DOI válido garantiza que la cita sea correcta?",
        "No. Indica que el DOI existe en el registro oficial y apunta a la obra mostrada en la descripción emergente. Compara siempre título, autores y año con tu texto: un DOI real pegado en la referencia equivocada sigue siendo un error."
      ],
      [
        "¿Un DOI no encontrado prueba el uso de IA o fraude?",
        "No. Los modelos de lenguaje suelen inventar DOI plausibles, pero errores tipográficos, saltos de línea en PDF o fallos de gestores bibliográficos producen el mismo resultado."
      ],
      [
        "¿Qué agencias de registro DOI se consultan?",
        "Primero Crossref en lote; si no aparece allí, se verifica en el servicio global doi.org/doiRA, en la API de DataCite y mediante CSL-JSON para mEDRA, JaLC, KISTI y demás agencias."
      ],
      [
        "¿Por qué Unpaywall solicita un correo electrónico?",
        "La API pública v2 de Unpaywall exige un correo para localizar copias legales en acceso abierto (PDF). Cuando halla un enlace, muestra el botón verde y solo abre otra pestaña si haces clic en él."
      ],
      [
        "¿Cómo funciona en PDF, Google Docs y Word Online?",
        "En sitios web, Word Online, Google Docs y áreas de texto, las descripciones emergentes aparecen sobre la página. En PDF bloqueados por el visor interno de Chrome, usa “Abrir PDF” para abrir la vista interactiva."
      ],
      [
        "¿Se envía algún texto de mi manuscrito a servidores externos?",
        "No. El documento se procesa localmente en el navegador. Únicamente se envían los identificadores DOI al hacer clic en Verificar."
      ]
    ],
    configResumo: "Configuración del usuario",
    semEmail: "sin correo",
    configAjuda: "Tu correo se usa en el polite pool de Crossref (cola rápida) y es obligatorio para buscar copias abiertas en la API de Unpaywall. Se guarda en tu navegador.",
    emailPlaceholder: "tu.correo@universidad.edu",
    btnSalvar: "Guardar",
    emailInvalido: "Introduce un correo válido (ej.: nombre@universidad.edu) o déjalo vacío.",
    emailSalvo: "Correo guardado para Crossref y Unpaywall.",
    emailRemovido: "Correo eliminado.",
    unpaywallExigeEmail: "La API de Unpaywall requiere un correo. Ingrésalo arriba y haz clic en Guardar.",
    unpaywallConfigTopo: "Configura tu correo arriba para buscar en Unpaywall.",
    btnVarrer: "Buscar DOI",
    btnLimpar: "Quitar marcas",
    btnAbrirPdf: "Abrir PDF",
    btnAbrirPdfTitulo: "Abrir un archivo PDF local con texto/OCR y ver tooltips en los DOI",
    estadoInicial: "Haz clic en “Buscar DOI” para analizar esta pestaña.",
    btnLerDocs: "Leer documento completo de Google Docs",
    btnVisaoPdf: "Abrir vista con tooltips del PDF",
    btnConferir: "Verificar DOI (Crossref + DataCite + mEDRA/JaLC/KISTI)",
    btnCopiar: "Copiar informe",
    relatorioCopiado: "Informe copiado.",
    marcasRetiradas: "Marcas quitadas.",
    nenhumDoi: "Ningún DOI en esta página. Las referencias sin DOI son frecuentes y normales.",
    procurandoDois: "Buscando DOI en la página / PDF…",
    extraindoPdf: "Extrayendo texto/OCR de ",
    lendoDocs: "Leyendo todas las páginas de Google Docs…",
    semPermissaoDocs: "Sin el permiso no es posible leer el documento completo.",
    buscandoRefs: "Verificando referencias",
    consultandoOutrasRa: " · consultando DataCite / mEDRA / JaLC / KISTI",
    doiDistinto: "DOI distinto",
    doisDistintos: "DOI distintos",
    marcaAtiva: "marca activa",
    marcasAtivas: "marcas activas",
    nadaConsultado: ". Aún no se ha consultado nada.",
    confereUm: "verificado",
    conferemMuitos: "verificados",
    naoEncontradoSuf: "no encontrado(s)",
    semRespostaSuf: "sin respuesta",
    semTitulo: "(registro sin título)",
    btnBuscarUnpaywall: "Buscar en Unpaywall",
    btnBuscarUnpaywallTit: "Buscar versión en acceso abierto (PDF / repositorio) vía Unpaywall",
    buscandoUnpaywall: "Buscando en Unpaywall…",
    abrirPdfUnpaywall: "Abrir PDF abierto (Unpaywall)",
    abrirOaUnpaywall: "Abrir acceso abierto (Unpaywall)",
    semOaUnpaywall: "Unpaywall: sin copia abierta registrada",
    semRespUnpaywall: "Sin respuesta de Unpaywall.",
    docsAvisoPadrao: "¡Los DOI visibles ya tienen tooltip! Para analizar todas las páginas del documento a la vez, haz clic abajo:",
    rodapeFontes: "Integra Crossref, DataCite, mEDRA, JaLC y KISTI (vía doi.org), además de búsqueda abierta en Unpaywall.",
    projetoAutor: "Proyecto IA para Pesquisa Acadêmica · Frederico Schmitt Kremer",
    estPendente: "aún no verificado",
    estOk: "coincide con el registro",
    estInexistente: "ninguna agencia DOI reconoce este identificador",
    estErro: "no se pudo consultar",
    relCabecalho: "VERIFICACIÓN DE DOI",
    relAgencias: "Agencias consultadas: Crossref, DataCite, mEDRA, JaLC, KISTI (vía doi.org).",
    relObra: "obra",
    relQuem: "fuente",
    relMotivo: "motivo",
    relOa: "acceso abierto (Unpaywall)",
    relAbrir: "enlace",
  }
};

function normalizarCodigoIdioma(cod) {
  const s = String(cod || "").toLowerCase();
  if (s.startsWith("en")) return "en";
  if (s.startsWith("es")) return "es";
  return "pt";
}

function idiomaPadraoNavegador() {
  const nav = (typeof chrome !== "undefined" && chrome.i18n && chrome.i18n.getUILanguage)
    ? chrome.i18n.getUILanguage()
    : (typeof navigator !== "undefined" ? navigator.language : "pt-BR");
  return normalizarCodigoIdioma(nav);
}

raiz.I18N = {
  TEXTOS,
  normalizarCodigoIdioma,
  idiomaPadraoNavegador,
  obter(idioma) {
    return TEXTOS[normalizarCodigoIdioma(idioma)] || TEXTOS.pt;
  }
};

})(typeof globalThis !== "undefined" ? (globalThis.VDOI = globalThis.VDOI || {}) : this);
