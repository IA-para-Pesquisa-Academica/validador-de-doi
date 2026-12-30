/* i18n.js — dicionário de internacionalização (pt_BR, en, es) do Validador de DOI & PMID.
 *
 * Permite alternar o idioma na hora pelo seletor do painel lateral (salvando
 * em chrome.storage) ou detectar automaticamente pelo idioma do navegador.
 */

"use strict";

(function (raiz) {

const TEXTOS = {
  pt: {
    titulo: "Validador de DOI",
    sub: "Acha DOIs e PubMed IDs (PMID) em sites, Google Docs, Word Online, campos de texto e PDFs abertos em aba, conferindo tudo em um só passo.",
    privacidade: "Só os DOIs e PMIDs saem daqui, e só quando você clica. O texto da página ou do PDF aberto na aba não é enviado, não é guardado e não sai do navegador.",
    btnConfigTitulo: "Configurações (e-mail, fontes de busca e Unpaywall)",
    configTitulo: "Configurações",
    configFechar: "Fechar",
    temaRotulo: "Tema visual",
    temaAuto: "Auto",
    temaDiurno: "Diurno",
    temaNoturno: "Noturno",
    btnFaqTitulo: "Perguntas frequentes (FAQ) e o que a extensão faz",
    faqTitulo: "Perguntas frequentes (FAQ)",
    faqFechar: "Fechar",
    faqItens: [
      [
        "Um DOI ou PMID encontrado (verde ✓) garante que a citação está certa?",
        "Não. Significa que o DOI ou PubMed ID existe no registro oficial e aponta para a obra mostrada no tooltip. Compare sempre título, autores e ano com o texto citado: um identificador real colado na referência errada continua sendo um erro de citação."
      ],
      [
        "Um identificador em vermelho prova uso de IA ou fraude?",
        "Não. Modelos de linguagem costumam alucinar DOIs e PMIDs plausíveis, mas erros de digitação, quebras de linha de PDF e exportações de gerenciadores produzem o mesmo resultado. Use apenas como triagem técnica."
      ],
      [
        "Quais fontes são consultadas e como ativar/desativar cada uma?",
        "No ícone de engrenagem (ao lado do botão “i”), você escolhe individualmente quais fontes consultar: Crossref, PubMed (PMID), DataCite, mEDRA, JaLC, KISTI e Unpaywall. Ao clicar no botão principal, a extensão acha DOIs e PMIDs e consulta todas as ferramentas habilitadas em um único passo."
      ],
      [
        "Por que o Unpaywall vem desabilitado por padrão e exige e-mail?",
        "A API pública v2 do Unpaywall exige um parâmetro de e-mail para localizar cópias legais em acesso aberto (PDF). Ao habilitar o Unpaywall na engrenagem de configurações, informe um e-mail válido. Quando um link aberto é encontrado, a extensão exibe o botão verde e só abre outra aba se você clicar."
      ],
      [
        "Para que serve o botão de olho ao lado de Validar?",
        "Permite ocultar temporariamente ou voltar a mostrar as marcações coloridas na página (olho aberto = ocultar marcações; olho fechado = mostrar marcações) sem perder os resultados já conferidos."
      ],
      [
        "Como funciona em PDFs, Google Docs e Word Online?",
        "Em sites, Word Online, Google Docs e campos de texto, os tooltips aparecem direto sobre a página. Para PDFs, basta abrir o PDF em uma aba do navegador e clicar no botão principal (para PDFs locais file://, ative “Permitir acesso a URLs de arquivo” nos detalhes da extensão em chrome://extensions)."
      ]
    ],
    configResumo: "Configurações do usuário",
    semEmail: "sem e-mail",
    configEmailRotulo: "E-mail do usuário",
    configAjuda: "Usado na fila rápida (polite pool) do Crossref/NCBI e obrigatório para habilitar o Unpaywall. Fica salvo localmente no seu navegador.",
    emailPlaceholder: "seu.email@instituicao.edu.br",
    btnSalvar: "Salvar",
    emailInvalido: "Digite um e-mail válido (ex.: nome@universidade.br).",
    emailSalvo: "Configurações e e-mail salvos.",
    emailRemovido: "E-mail removido (Unpaywall desabilitado).",
    configFontesTitulo: "Fontes de referência e acesso aberto",
    configFontesAjuda: "Escolha quais bases serão consultadas automaticamente ao validar a aba:",
    fonteCrossrefDesc: "Artigos, livros e anais (lote rápido)",
    fontePubmedDesc: "PubMed ID (PMID) via NCBI Entrez E-Summary",
    fonteDataciteDesc: "Datasets, Zenodo, Figshare, softwares e teses",
    fonteMedraDesc: "Agência europeia / multilíngue (via doi.org)",
    fonteJalcDesc: "Japan Link Center (periódicos e dados do Japão)",
    fonteKistiDesc: "Korea Institute of Science and Technology Info.",
    fonteUnpaywallDesc: "Busca PDF legal em acesso aberto (exige e-mail)",
    nenhumaFonteAviso: "Habilite pelo menos uma fonte de referência nas configurações (engrenagem).",
    unpaywallExigeEmail: "Para habilitar o Unpaywall, informe e salve um e-mail válido acima.",
    unpaywallConfigTopo: "Informe seu e-mail nas configurações (engrenagem) para usar o Unpaywall.",
    btnValidarTudo: "Validar DOIs e PMIDs",
    btnVarrer: "Validar DOIs e PMIDs",
    mostrarMarcacoes: "mostrar marcações",
    ocultarMarcacoes: "ocultar marcações",
    marcasOcultadasEstado: "Marcações ocultas na página (clique no olho para mostrar novamente).",
    marcasExibidasEstado: "Marcações visíveis na página.",
    estadoInicial: "Clique em “Validar DOIs e PMIDs” para analisar esta aba em um passo.",
    btnLerDocs: "Ler e validar documento completo do Google Docs",
    btnVisaoPdf: "Ver texto do PDF com tooltips nos DOIs e PMIDs",
    btnConferir: "Revalidar",
    btnCopiar: "Copiar relatório",
    relatorioCopiado: "Relatório copiado.",
    nenhumDoi: "Nenhum DOI ou PMID nesta aba. Referência sem identificador é comum e não é defeito.",
    procurandoDois: "Achando DOIs/PMIDs e consultando fontes habilitadas…",
    extraindoPdf: "Lendo PDF aberto na aba…",
    pdfLidoResumo: "PDF da aba analisado ({n} identificador(es) na camada de texto/OCR).",
    pdfSemTexto: "Este PDF aberto na aba parece conter apenas imagens sem camada de texto/OCR.",
    pdfFileBloqueado: "Este PDF está aberto via arquivo local (file://). Para a extensão lê-lo direto na aba, ative “Permitir acesso a URLs de arquivo” nos detalhes do Validador de DOI em chrome://extensions e clique novamente.",
    lendoDocs: "Lendo todas as páginas do Google Docs…",
    semPermissaoDocs: "Sem a permissão não é possível ler o documento completo.",
    buscandoRefs: "Consultando fontes habilitadas",
    buscandoUnpaywallLote: "Consultando Unpaywall",
    consultandoOutrasRa: " · verificando agências habilitadas",
    doiDistinto: "identificador distinto",
    doisDistintos: "identificadores distintos",
    marcaAtiva: "marca ativa",
    marcasAtivas: "marcas ativas",
    nadaConsultado: ".",
    confereUm: "confere",
    conferemMuitos: "conferem",
    naoEncontradoSuf: "não encontrado(s)",
    semRespostaSuf: "não verificado(s)",
    oaEncontradoSuf: "com PDF aberto (Unpaywall)",
    semTitulo: "(registro sem título)",
    btnBuscarUnpaywall: "Buscar no Unpaywall",
    btnBuscarUnpaywallTit: "Procurar versão em acesso aberto (PDF / repositório) via Unpaywall",
    buscandoUnpaywall: "Buscando no Unpaywall…",
    abrirPdfUnpaywall: "Abrir PDF aberto (Unpaywall)",
    abrirOaUnpaywall: "Abrir acesso aberto (Unpaywall)",
    semOaUnpaywall: "Unpaywall: sem cópia aberta registrada",
    semRespUnpaywall: "Sem resposta do Unpaywall.",
    docsAvisoPadrao: "Os DOIs e PMIDs visíveis na tela já foram validados! Para varrer todas as páginas do documento de uma vez, clique abaixo:",
    rodapeFontes: "Integra Crossref, PubMed (PMID), DataCite, mEDRA, JaLC, KISTI e Unpaywall conforme suas configurações.",
    projetoAutor: "Projeto IA para Pesquisa Acadêmica · Frederico Schmitt Kremer",
    estPendente: "ainda não verificado",
    estOk: "confere com o registro",
    estInexistente: "não encontrado nas fontes habilitadas",
    estErro: "não foi possível verificar",
    relCabecalho: "CONFERÊNCIA DE DOI & PMID",
    relAgencias: "Fontes consultadas: ",
    relObra: "obra",
    relQuem: "quem",
    relMotivo: "motivo",
    relOa: "acesso aberto (Unpaywall)",
    relAbrir: "abrir",
  },

  en: {
    titulo: "DOI Validator",
    sub: "Finds DOIs and PubMed IDs (PMID) across websites, Google Docs, Word Online, text fields and open PDF tabs, verifying everything in one step.",
    privacidade: "Only DOIs and PMIDs leave this browser, and only when you click. Page or open PDF tab text is never uploaded, stored, or sent anywhere.",
    btnConfigTitulo: "Settings (email, lookup sources & Unpaywall)",
    configTitulo: "Settings",
    configFechar: "Close",
    temaRotulo: "Color theme",
    temaAuto: "Auto",
    temaDiurno: "Light",
    temaNoturno: "Dark",
    btnFaqTitulo: "Frequently Asked Questions (FAQ) & how it works",
    faqTitulo: "Frequently Asked Questions (FAQ)",
    faqFechar: "Close",
    faqItens: [
      [
        "Does a verified DOI or PMID (green ✓) guarantee the citation is accurate?",
        "No. It proves the DOI or PubMed ID exists in an official registry and resolves to the work shown in the tooltip. Always compare title, authors, and year against the cited reference."
      ],
      [
        "Does a red unverified identifier prove AI use or misconduct?",
        "No. Language models often hallucinate plausible DOIs and PMIDs, but typos, broken PDF line wraps, and reference manager glitches cause the same result. Treat it strictly as a verification aid."
      ],
      [
        "Which sources are queried and how do I toggle them?",
        "Click the gear icon (next to the “i” button) to enable or disable Crossref, PubMed (PMID), DataCite, mEDRA, JaLC, KISTI, and Unpaywall individually. Clicking the main button extracts DOIs and PMIDs and queries all enabled tools in one step."
      ],
      [
        "Why is Unpaywall disabled by default and why does it require an email?",
        "Unpaywall's public v2 API requires an email parameter to locate legal open-access PDFs. To enable Unpaywall in Settings, enter a valid email address first. When an OA link is found, a green link button appears and only opens a tab if you click it."
      ],
      [
        "What does the eye button next to Validate do?",
        "It toggles page highlights on and off (hide highlights / show highlights) without clearing your verified results."
      ],
      [
        "How does it work on PDFs, Google Docs, and Word Online?",
        "On web pages, Word Online, Google Docs, and textareas, tooltips appear directly over the page. For PDFs, simply open the PDF in a Chrome browser tab and click Validate (for local file:// PDFs, enable “Allow access to file URLs” in chrome://extensions)."
      ]
    ],
    configResumo: "User settings",
    semEmail: "no email",
    configEmailRotulo: "User email",
    configAjuda: "Used for Crossref/NCBI polite pool and required to enable Unpaywall. Saved locally in your browser.",
    emailPlaceholder: "your.email@university.edu",
    btnSalvar: "Save",
    emailInvalido: "Enter a valid email address (e.g. name@university.edu).",
    emailSalvo: "Settings and email saved.",
    emailRemovido: "Email removed (Unpaywall disabled).",
    configFontesTitulo: "Reference databases & Open Access",
    configFontesAjuda: "Choose which tools run automatically in a single step:",
    fonteCrossrefDesc: "Journal articles, books & proceedings (batch)",
    fontePubmedDesc: "PubMed ID (PMID) via NCBI Entrez E-Summary",
    fonteDataciteDesc: "Datasets, Zenodo, Figshare, software & theses",
    fonteMedraDesc: "Multilingual European DOI Registration Agency",
    fonteJalcDesc: "Japan Link Center (Japanese journals & data)",
    fonteKistiDesc: "Korea Institute of Science and Technology Info.",
    fonteUnpaywallDesc: "Legal Open-Access PDF lookup (requires email)",
    nenhumaFonteAviso: "Enable at least one reference database in Settings (gear icon).",
    unpaywallExigeEmail: "To enable Unpaywall, please enter and save a valid email address above.",
    unpaywallConfigTopo: "Set your email in Settings (gear icon) to use Unpaywall.",
    btnValidarTudo: "Validate DOIs & PMIDs",
    btnVarrer: "Validate DOIs & PMIDs",
    mostrarMarcacoes: "show highlights",
    ocultarMarcacoes: "hide highlights",
    marcasOcultadasEstado: "Highlights hidden on page (click the eye icon to show).",
    marcasExibidasEstado: "Highlights visible on page.",
    estadoInicial: "Click “Validate DOIs & PMIDs” to scan and verify this tab in one step.",
    btnLerDocs: "Read & validate full Google Docs document",
    btnVisaoPdf: "View PDF text with interactive DOI & PMID tooltips",
    btnConferir: "Revalidate",
    btnCopiar: "Copy report",
    relatorioCopiado: "Report copied to clipboard.",
    nenhumDoi: "No DOIs or PMIDs found in this tab. References without identifiers are common.",
    procurandoDois: "Finding DOIs/PMIDs and querying enabled sources…",
    extraindoPdf: "Reading PDF open in active tab…",
    pdfLidoResumo: "Open PDF tab analyzed ({n} identifier(s) in text/OCR layer).",
    pdfSemTexto: "This open PDF appears to contain scanned images without a text/OCR layer.",
    pdfFileBloqueado: "This PDF is opened via a local file:// URL. Enable “Allow access to file URLs” in DOI Validator's details at chrome://extensions and click Validate again.",
    lendoDocs: "Reading all pages from Google Docs…",
    semPermissaoDocs: "Permission is required to read the full Google Docs document.",
    buscandoRefs: "Querying enabled databases",
    buscandoUnpaywallLote: "Querying Unpaywall",
    consultandoOutrasRa: " · checking enabled agencies",
    doiDistinto: "unique identifier",
    doisDistintos: "unique identifiers",
    marcaAtiva: "active highlight",
    marcasAtivas: "active highlights",
    nadaConsultado: ".",
    confereUm: "verified",
    conferemMuitos: "verified",
    naoEncontradoSuf: "not found",
    semRespostaSuf: "unverified",
    oaEncontradoSuf: "open-access (Unpaywall)",
    semTitulo: "(untitled record)",
    btnBuscarUnpaywall: "Search Unpaywall",
    btnBuscarUnpaywallTit: "Find legal open-access version (PDF / repository) via Unpaywall",
    buscandoUnpaywall: "Searching Unpaywall…",
    abrirPdfUnpaywall: "Open OA PDF (Unpaywall)",
    abrirOaUnpaywall: "Open OA copy (Unpaywall)",
    semOaUnpaywall: "Unpaywall: no open-access copy found",
    semRespUnpaywall: "No response from Unpaywall.",
    docsAvisoPadrao: "Visible DOIs & PMIDs were validated! To scan all pages of the document at once, click below:",
    rodapeFontes: "Integrates Crossref, PubMed (PMID), DataCite, mEDRA, JaLC, KISTI and Unpaywall based on your settings.",
    projetoAutor: "IA para Pesquisa Acadêmica Project · Frederico Schmitt Kremer",
    estPendente: "not verified yet",
    estOk: "verified in registry",
    estInexistente: "not found in enabled sources",
    estErro: "could not verify",
    relCabecalho: "DOI & PMID VERIFICATION REPORT",
    relAgencias: "Queried sources: ",
    relObra: "title",
    relQuem: "source",
    relMotivo: "reason",
    relOa: "open access (Unpaywall)",
    relAbrir: "url",
  },

  es: {
    titulo: "Validador de DOI",
    sub: "Encuentra los DOI e identificadores PubMed (PMID) en sitios web, Google Docs, Word Online, campos de texto y PDF abiertos en pestañas, en un solo paso.",
    privacidade: "Solo salen los DOI y PMID, y solo cuando haces clic. El texto de la página o del PDF abierto en la pestaña no se envía, no se guarda y no sale de tu navegador.",
    btnConfigTitulo: "Configuración (correo, fuentes de búsqueda y Unpaywall)",
    configTitulo: "Configuración",
    configFechar: "Cerrar",
    temaRotulo: "Tema visual",
    temaAuto: "Auto",
    temaDiurno: "Diurno",
    temaNoturno: "Nocturno",
    btnFaqTitulo: "Preguntas frecuentes (FAQ) y funcionamiento",
    faqTitulo: "Preguntas frecuentes (FAQ)",
    faqFechar: "Cerrar",
    faqItens: [
      [
        "¿Un DOI o PMID encontrado (verde ✓) garantiza que la cita sea correcta?",
        "No. Indica que el DOI o PubMed ID existe en el registro oficial y apunta a la obra mostrada en el tooltip. Compara siempre título, autores y año con tu texto."
      ],
      [
        "¿Un identificador en rojo prueba el uso de IA o fraude?",
        "No. Los modelos de lenguaje suelen inventar DOI y PMID plausibles, pero errores tipográficos, saltos de línea en PDF o fallos de gestores bibliográficos producen el mismo resultado."
      ],
      [
        "¿Qué fuentes se consultan y cómo activarlas o desactivarlas?",
        "En el icono de engranaje (junto al botón “i”) puedes habilitar o deshabilitar Crossref, PubMed (PMID), DataCite, mEDRA, JaLC, KISTI y Unpaywall. Al pulsar el botón principal, la extensión extrae los DOI y PMID y consulta todas las herramientas activas en un único paso."
      ],
      [
        "¿Por qué Unpaywall viene deshabilitado por defecto y exige correo?",
        "La API pública v2 de Unpaywall exige un correo electrónico para localizar copias legales en acceso abierto (PDF). Al habilitar Unpaywall en Configuración, debes indicar un correo válido. Cuando halla un enlace, muestra el botón verde y solo abre otra pestaña si haces clic."
      ],
      [
        "¿Para qué sirve el botón del ojo junto a Validar?",
        "Permite ocultar o mostrar las marcas en la página (ocultar marcas / mostrar marcas) sin perder los resultados ya verificados."
      ],
      [
        "¿Cómo funciona en PDF, Google Docs y Word Online?",
        "En sitios web, Word Online, Google Docs y áreas de texto, las descripciones emergentes aparecen sobre la página. Para archivos PDF, simplemente abre el PDF en una pestaña del navegador y haz clic en Validar (para archivos locales file://, activa “Permitir acceso a URL de archivo” en chrome://extensions)."
      ]
    ],
    configResumo: "Configuración del usuario",
    semEmail: "sin correo",
    configEmailRotulo: "Correo electrónico",
    configAjuda: "Se usa en la cola rápida (polite pool) de Crossref/NCBI y es obligatorio para habilitar Unpaywall. Se guarda localmente en tu navegador.",
    emailPlaceholder: "tu.correo@universidad.edu",
    btnSalvar: "Guardar",
    emailInvalido: "Introduce un correo válido (ej.: nombre@universidad.edu).",
    emailSalvo: "Configuración y correo guardados.",
    emailRemovido: "Correo eliminado (Unpaywall deshabilitado).",
    configFontesTitulo: "Bases de referencia y acceso abierto",
    configFontesAjuda: "Elige qué herramientas se consultarán automáticamente en un solo paso:",
    fonteCrossrefDesc: "Artículos, libros y actas (consulta en lote)",
    fontePubmedDesc: "PubMed ID (PMID) vía NCBI Entrez E-Summary",
    fonteDataciteDesc: "Datasets, Zenodo, Figshare, software y tesis",
    fonteMedraDesc: "Agencia europea multilingüe (vía doi.org)",
    fonteJalcDesc: "Japan Link Center (revistas y datos de Japón)",
    fonteKistiDesc: "Korea Institute of Science and Technology Info.",
    fonteUnpaywallDesc: "Busca PDF legal en acceso abierto (exige correo)",
    nenhumaFonteAviso: "Habilita al menos una base de referencia en Configuración (engranaje).",
    unpaywallExigeEmail: "Para habilitar Unpaywall, introduce y guarda un correo válido arriba.",
    unpaywallConfigTopo: "Configura tu correo en el engranaje para usar Unpaywall.",
    btnValidarTudo: "Validar DOI y PMID",
    btnVarrer: "Validar DOI y PMID",
    mostrarMarcacoes: "mostrar marcas",
    ocultarMarcacoes: "ocultar marcas",
    marcasOcultadasEstado: "Marcas ocultas en la página (haz clic en el ojo para mostrarlas).",
    marcasExibidasEstado: "Marcas visibles en la página.",
    estadoInicial: "Haz clic en “Validar DOI y PMID” para analizar esta pestaña en un solo paso.",
    btnLerDocs: "Leer y validar documento completo de Google Docs",
    btnVisaoPdf: "Ver texto del PDF con tooltips en los DOI y PMID",
    btnConferir: "Revalidar",
    btnCopiar: "Copiar informe",
    relatorioCopiado: "Informe copiado.",
    nenhumDoi: "Ningún DOI o PMID en esta pestaña. Las referencias sin identificador son frecuentes.",
    procurandoDois: "Buscando DOI/PMID y consultando fuentes habilitadas…",
    extraindoPdf: "Leyendo PDF abierto en la pestaña…",
    pdfLidoResumo: "PDF de la pestaña analizado ({n} identificador(es) en capa de texto/OCR).",
    pdfSemTexto: "Este PDF abierto parece contener solo imágenes sin capa de texto/OCR.",
    pdfFileBloqueado: "Este PDF está abierto como archivo local (file://). Activa “Permitir acceso a URL de archivo” en los detalles de Validador de DOI en chrome://extensions e inténtalo de nuevo.",
    lendoDocs: "Leyendo todas las páginas de Google Docs…",
    semPermissaoDocs: "Sin el permiso no es posible leer el documento completo.",
    buscandoRefs: "Consultando bases habilitadas",
    buscandoUnpaywallLote: "Consultando Unpaywall",
    consultandoOutrasRa: " · verificando agencias habilitadas",
    doiDistinto: "identificador distinto",
    doisDistintos: "identificadores distintos",
    marcaAtiva: "marca activa",
    marcasAtivas: "marcas activas",
    nadaConsultado: ".",
    confereUm: "verificado",
    conferemMuitos: "verificados",
    naoEncontradoSuf: "no encontrado(s)",
    semRespostaSuf: "sin verificar",
    oaEncontradoSuf: "acceso abierto (Unpaywall)",
    semTitulo: "(registro sin título)",
    btnBuscarUnpaywall: "Buscar en Unpaywall",
    btnBuscarUnpaywallTit: "Buscar versión en acceso abierto (PDF / repositorio) vía Unpaywall",
    buscandoUnpaywall: "Buscando en Unpaywall…",
    abrirPdfUnpaywall: "Abrir PDF abierto (Unpaywall)",
    abrirOaUnpaywall: "Abrir acceso abierto (Unpaywall)",
    semOaUnpaywall: "Unpaywall: sin copia abierta registrada",
    semRespUnpaywall: "Sin respuesta de Unpaywall.",
    docsAvisoPadrao: "¡Los DOI y PMID visibles ya fueron validados! Para analizar todas las páginas del documento a la vez, haz clic abajo:",
    rodapeFontes: "Integra Crossref, PubMed (PMID), DataCite, mEDRA, JaLC, KISTI y Unpaywall según tu configuración.",
    projetoAutor: "Proyecto IA para Pesquisa Acadêmica · Frederico Schmitt Kremer",
    estPendente: "aún no verificado",
    estOk: "coincide con el registro",
    estInexistente: "no encontrado en las fuentes habilitadas",
    estErro: "no se pudo verificar",
    relCabecalho: "VERIFICACIÓN DE DOI Y PMID",
    relAgencias: "Fuentes consultadas: ",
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

if (typeof module !== "undefined" && module.exports) module.exports = globalThis.VDOI.I18N;
