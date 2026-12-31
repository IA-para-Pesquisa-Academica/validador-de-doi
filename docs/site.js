/* site.js — controlador da página GitHub Pages do Validador de DOI & PMID.
 *
 *   - 100% local, zero chamadas de rede ou trackers;
 *   - Internacionalização completa em Português (🇧🇷), Inglês (🇺🇸) e Espanhol (🇪🇸);
 *   - Seletor de tema visual (Auto / Diurno / Noturno);
 *   - Animação sequencial de caneta marca-texto amarela ("yellow marker")
 *     seguida da validação real (✓ verde) e detecção de alucinação (✗ vermelho)
 *     para DOIs e PMIDs;
 *   - Botão de olho aberto/fechado interativo ("ocultar marcações" / "mostrar marcações");
 *   - Parallax suave guiado por requestAnimationFrame.
 */

"use strict";

(function () {

const $ = (id) => document.getElementById(id);

const EXEMPLOS_DEMO = [
  {
    id: "10.1038/nature12373",
    ok: true,
    agencia: "Crossref",
    titulo: "Nanometre-scale thermometry in a living cell",
    /* obra = autores · onde · ano, como obraEmUmaLinha() monta na dica real */
    obra: "G. Kucsko; P. C. Maurer; N. Y. Yao et al. · Nature · 2013",
    /* extra = o que detalheEmUmaLinha() acrescenta depois do registro.
     * Os valores são os do registro real no Crossref, menos a contagem
     * de citações, que muda a cada semana e envelheceria aqui. */
    extra: "v. 500 · n. 7460 · p. 54-58 · journal-article · Springer Science and Business Media LLC · ISSN 0028-0836",
    nota: {
      pt: "✓ DOI real verificado no Crossref. Título, autores e ano batem com a referência citada.",
      en: "✓ Real DOI verified on Crossref. Title, authors, and year match the cited reference.",
      es: "✓ DOI real verificado en Crossref. Título, autores y año coinciden con la referencia citada.",
    },
  },
  {
    id: "10.1016/j.jcmeta.2025.11.094",
    ok: false,
    nota: {
      pt: "✗ Típico DOI alucinado por LLM (prefixo real da Elsevier 10.1016 combinado com periódico e sufixo inexistentes).",
      en: "✗ Classic LLM-hallucinated DOI (real Elsevier prefix 10.1016 paired with a nonexistent journal and suffix).",
      es: "✗ Típico DOI alucinado por LLM (prefijo real de Elsevier 10.1016 combinado con revista y sufijo inexistentes).",
    },
  },
  {
    id: "PMID: 34265844",
    ok: true,
    agencia: "PubMed",
    titulo: "Highly accurate protein structure prediction with AlphaFold",
    /* O PubMed devolve a autoria no formato dele, "Sobrenome I" */
    obra: "Jumper J; Evans R; Pritzel A et al. · Nature · 2021",
    extra: "DOI: 10.1038/s41586-021-03819-2 · v. 596 · n. 7873 · p. 583-589 · Journal Article · NCBI PubMed · ISSN 0028-0836",
    nota: {
      pt: "✓ PubMed ID verificado no NCBI Entrez E-Summary, com resolução automática do DOI associado.",
      en: "✓ PubMed ID verified via NCBI Entrez E-Summary, automatically resolving its associated DOI.",
      es: "✓ PubMed ID verificado en NCBI Entrez E-Summary, con resolución automática del DOI asociado.",
    },
  },
  {
    id: "PMID: 999888777",
    ok: false,
    nota: {
      pt: "✗ Número de PMID fabricado ou com erro de digitação — sinalizado imediatamente em vermelho.",
      en: "✗ Fabricated or mistyped PMID — flagged immediately in red.",
      es: "✗ Número de PMID inventado o con error tipográfico — señalado de inmediato en rojo.",
    },
  },
];

const I18N_SITE = {
  pt: {
    docTitle: "Validador de DOI & PMID — Extensão para Google Chrome · IA para Pesquisa Acadêmica",
    pular: "Pular para o conteúdo principal",
    navTitulo: "Validador de DOI",
    navProjeto: "IA para Pesquisa Acadêmica",
    optAuto: "Auto",
    optDiurno: "Diurno",
    optNoturno: "Noturno",
    heroEtiqueta: "Extensão Manifest V3 · 100% Local & Auditável",
    heroTitulo: "Detecte DOIs e PubMed IDs falsos ou trocados onde você lê e revisa.",
    heroSub: "Em um único clique, varre páginas de periódicos, Google Docs, Word Online, campos de texto e PDFs abertos em abas do Chrome — conferindo cada referência no Crossref, PubMed (PMID), DataCite, mEDRA, JaLC, KISTI e Unpaywall sem enviar uma linha do seu manuscrito.",
    ctaStore: "Instalar na Chrome Web Store",
    ctaBreve: "Em breve",
    ctaStoreAviso: "A publicação na Chrome Web Store está em preparação (link placeholder). Enquanto isso, você já pode baixar o pacote .zip pronto na página de Releases do GitHub ao lado!",
    ctaZip: "Baixar pacote .zip (GitHub Release)",
    pilar1: "✓ Verde para encontrados, ✗ vermelho para não verificados (DOIs e PMIDs)",
    pilar2: "Zero servidor intermediário (conformidade CNPq / CAPES)",
    pilar3: "Código aberto MIT · 🇧🇷 PT / 🇺🇸 EN / 🇪🇸 ES",
    demoReplay: "Validar DOIs e PMIDs",
    miniSub: "Acha DOIs e PubMed IDs (PMID) em sites, Google Docs, Word Online, campos de texto e PDFs abertos em aba, conferindo tudo em um só passo.",
    miniPrivacidade: "Só os DOIs e PMIDs saem daqui, e só quando você clica. O texto da página ou do PDF aberto na aba não é enviado, não é guardado e não sai do navegador.",
    demoEstadoInicial: "Clique em “Validar DOIs e PMIDs” para analisar esta aba em um passo.",
    demoEstadoFinal: "4 identificadores distintos, 4 marcas ativas.",
    mostrarMarcas: "mostrar marcações",
    ocultarMarcas: "ocultar marcações",
    demoSecao: "Referências sob revisão",
    demoVarrendo: "Achando DOIs/PMIDs e consultando fontes habilitadas…",
    demoResumoFinal: "2 conferem; 2 não encontrado(s).",
    demoLegenda: "Passe o mouse ou clique sobre qualquer DOI ou PMID destacado acima para inspecionar o retorno real vs. alucinado.",
    estInexistente: "não encontrado nas fontes habilitadas",
    miniIdioma: "🇧🇷 PT",
    dicaRegistro: "Registro",
    dicaOkConfira: "O identificador existe ({ag}). Falta a pergunta que só você responde: é esta a obra que a referência cita?",
    dicaInexTitulo: "Identificador não encontrado nas bases habilitadas",
    dicaInexGrave: "Confira a digitação na fonte original.",
    dicaInexConfira: "Conferido nas bases habilitadas (Crossref, PubMed, DataCite, mEDRA, JaLC, KISTI). Isto indica DOI/PMID inexistente ou erro de digitação, mas não prova autoria por IA.",
    socialChamada: "Acompanhe o projeto IA para Pesquisa Acadêmica (@ia_para_pesquisa):",
    fluxoSobre: "Fluxo unificado",
    fluxoTitulo: "Extração, conferência multibase e acesso aberto em um único passo",
    fluxoSub: "Sem copiar e colar parágrafos para sites externos: o painel lateral permanece aberto enquanto você alterna entre abas, artigos e PDFs.",
    rec1Tit: "Sites, Editores Online e PDFs em Aba",
    rec1Txt: "Funciona em portais acadêmicos (texto corrido e links), Google Docs, Word Online, campos de formulário e diretamente em PDFs abertos em abas do navegador (com texto selecionável ou OCR).",
    rec2Tit: "7 Fontes Configuráveis na Engrenagem",
    rec2Txt: "Habilite ou desabilite individualmente Crossref, PubMed (PMID), DataCite, mEDRA, JaLC, KISTI e Unpaywall (busca legal de PDFs em acesso aberto mediante seu e-mail).",
    rec3Tit: "Marca-texto, Olho Visível/Oculto e Temas",
    rec3Txt: "Destaques em verde (✓ encontrado) e vermelho (✗ não verificado), botão de olho para ocultar ou mostrar marcações na página, e seletor entre Auto, Diurno e Noturno.",
    casosSobre: "Por que validar importa",
    casosTitulo: "Três armadilhas que parecem citações perfeitas a olho nu",
    caso1Tag: "✓ Identificador real e complexo",
    caso1Txt: "DOIs antigos da era SICI contêm parênteses, sinais < > e ponto-e-vírgula que quebram validadores comuns, além de links com parâmetros ?domain=.... O núcleo ISO 26324 limpa a URL e confirma a obra exata.",
    caso2Tag: "✗ DOI ou PMID fabricado (404)",
    caso2Txt: "Modelos de linguagem geram prefixos reais de grandes editoras (10.1016, 10.1038) combinados com sufixos plausíveis que não existem em nenhuma agência DOI nem no NCBI PubMed.",
    caso3Tag: "⚠ DOI real colado na obra errada",
    caso3Txt: "Às vezes o código existe (recebe ✓ verde), mas aponta para outro artigo completamente distinto. Por isso o tooltip mostra título, autores, periódico e ano sobre o próprio texto.",
    privSobre: "Sigilo científico",
    privTitulo: "Seu manuscrito nunca sai do navegador",
    privP1: "Projetado em conformidade com o art. 7º da Portaria CNPq nº 3.004/2026 e o art. 18 da Portaria CAPES nº 494/2026, que vedam submeter textos inéditos ou pareceres sob sigilo a servidores de terceiros.",
    privP2: "A extensão não possui servidor intermediário, telemetria nem scripts externos: toda a extração do DOM e de PDFs roda localmente em memória. Somente os códigos DOI e PMID saem para as APIs oficiais quando você clica.",
    instTitulo: "Testar agora pelo GitHub (Modo do desenvolvedor)",
    inst1: "Baixe extensao-chrome-doi.zip na página de Releases do GitHub e descompacte a pasta (ou rode make build no repositório).",
    inst2: "Abra chrome://extensions no Google Chrome e ative Modo do desenvolvedor.",
    inst3: "Clique em Carregar sem compactação e selecione a pasta descompactada.",
    inst4: "Opcional para PDFs locais (file://): nos detalhes da extensão, ative Permitir acesso a URLs de arquivo.",
    rodapeAutor: "Projeto IA para Pesquisa Acadêmica · Frederico Schmitt Kremer",
    rodapePrivacidade: "Privacidade",
    videoSobre: "Em 13 segundos",
    videoTitulo: "Veja a extensão em movimento",
    videoSub: "Um clique, os identificadores achados na aba e a conferência nas bases oficiais.",
    videoLegenda: "Vídeo de apresentação, com imagens geradas por IA. A interface real aparece nas capturas desta página e na ficha da Chrome Web Store.",
    rodapeLicencaHtml: 'Código-fonte sob licença <a href="https://github.com/IA-para-Pesquisa-Academica/validador-de-doi/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">MIT</a>; textos e documentação sob <a href="https://creativecommons.org/licenses/by/4.0/deed.pt-br" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>.',
  },

  en: {
    docTitle: "DOI & PMID Validator — Google Chrome Extension · IA para Pesquisa Acadêmica",
    pular: "Skip to main content",
    navTitulo: "DOI Validator",
    navProjeto: "IA para Pesquisa Acadêmica",
    optAuto: "Auto",
    optDiurno: "Light",
    optNoturno: "Dark",
    heroEtiqueta: "Manifest V3 Extension · 100% Local & Auditable",
    heroTitulo: "Catch hallucinated or mismatched DOIs and PubMed IDs right where you read.",
    heroSub: "In a single click, scan journal pages, Google Docs, Word Online, text fields, and open PDF tabs in Chrome — verifying every reference across Crossref, PubMed (PMID), DataCite, mEDRA, JaLC, KISTI, and Unpaywall without uploading a single line of your manuscript.",
    ctaStore: "Install from Chrome Web Store",
    ctaBreve: "Coming soon",
    ctaStoreAviso: "The Chrome Web Store listing is currently pending review (placeholder link). You can already download and load the ready-to-use .zip package from GitHub Releases!",
    ctaZip: "Download .zip package (GitHub Release)",
    pilar1: "✓ Green for verified records, ✗ red for unverified DOIs & PMIDs",
    pilar2: "Zero intermediary servers — full manuscript confidentiality",
    pilar3: "MIT Open Source · 🇧🇷 PT / 🇺🇸 EN / 🇪🇸 ES",
    demoReplay: "Validate DOIs & PMIDs",
    miniSub: "Finds DOIs and PubMed IDs (PMID) on websites, Google Docs, Word Online, text fields and PDFs open in a tab, checking everything in one step.",
    miniPrivacidade: "Only DOIs and PMIDs leave this browser, and only when you click. Page or open PDF tab text is never uploaded, stored, or sent anywhere.",
    demoEstadoInicial: "Click “Validate DOIs & PMIDs” to scan and verify this tab in one step.",
    demoEstadoFinal: "4 unique identifiers, 4 active highlights.",
    mostrarMarcas: "show highlights",
    ocultarMarcas: "hide highlights",
    demoSecao: "References under review",
    demoVarrendo: "Finding DOIs/PMIDs and querying enabled sources…",
    demoResumoFinal: "2 verified; 2 not found.",
    demoLegenda: "Hover or click any highlighted DOI or PMID above to inspect real vs. hallucinated metadata.",
    estInexistente: "not found in enabled sources",
    miniIdioma: "🇺🇸 EN",
    dicaRegistro: "Registry",
    dicaOkConfira: "This identifier exists ({ag}). Now check what only a human reader can verify: is this the work actually cited?",
    dicaInexTitulo: "Identifier not found in enabled databases",
    dicaInexGrave: "Check for typos against the original source.",
    dicaInexConfira: "Checked against enabled databases (Crossref, PubMed, DataCite, mEDRA, JaLC, KISTI). A missing DOI/PMID may indicate a typo or hallucination, never standalone proof of AI use.",
    socialChamada: "Follow the IA para Pesquisa Acadêmica project (@ia_para_pesquisa):",
    fluxoSobre: "Unified workflow",
    fluxoTitulo: "Extraction, multi-registry verification, and Open Access in one step",
    fluxoSub: "No copying and pasting paragraphs into third-party websites: the persistent side panel stays open as you switch across tabs, papers, and PDFs.",
    rec1Tit: "Websites, Online Editors & Open PDF Tabs",
    rec1Txt: "Works on academic publishers (inline text and links), Google Docs, Word Online, form textareas, and directly on PDFs opened in browser tabs (with text or OCR layers).",
    rec2Tit: "7 Configurable Sources in Settings",
    rec2Txt: "Individually toggle Crossref, PubMed (PMID), DataCite, mEDRA, JaLC, KISTI, and Unpaywall (legal Open-Access PDF lookup using your email).",
    rec3Tit: "Highlighter Sweep, Eye Toggle & Themes",
    rec3Txt: "Clear green (✓ verified) and red (✗ unverified) indicators, an eye button to hide or show highlights on the page, plus Auto, Light, and Dark modes.",
    casosSobre: "Why verification matters",
    casosTitulo: "Three citation traps that look flawless at first glance",
    caso1Tag: "✓ Complex real identifier",
    caso1Txt: "Legacy SICI-era DOIs contain parentheses, < > angle brackets, and semicolons that break naive regexes, alongside publisher ?domain=... parameters. Our ISO 26324 core cleans URLs and resolves the exact work.",
    caso2Tag: "✗ Fabricated DOI or PMID (404)",
    caso2Txt: "Language models combine real publisher prefixes (10.1016, 10.1038) with plausible suffixes that do not exist in any DOI Registration Agency or NCBI PubMed.",
    caso3Tag: "⚠ Real DOI pasted on the wrong paper",
    caso3Txt: "Sometimes an identifier exists (green ✓) but resolves to an unrelated article. Inline tooltips display title, authors, journal, and year right over the text for instant human verification.",
    privSobre: "Manuscript confidentiality",
    privTitulo: "Your manuscript never leaves your browser",
    privP1: "Built to comply with strict academic confidentiality rules (CNPq Ordinance 3.004/2026 Art. 7 and CAPES Ordinance 494/2026 Art. 18), which prohibit uploading unpublished manuscripts or peer-review files to third-party servers.",
    privP2: "Zero backend servers, zero telemetry, and zero external scripts: DOM and PDF text extraction happen entirely in local memory. Only extracted DOI and PMID codes are queried when you click Validate.",
    instTitulo: "Try it today from GitHub (Developer Mode)",
    inst1: "Download extensao-chrome-doi.zip from GitHub Releases and unzip it (or run make build locally).",
    inst2: "Open chrome://extensions in Google Chrome and enable Developer mode.",
    inst3: "Click Load unpacked and select the extracted folder.",
    inst4: "Optional for local PDFs (file://): open extension details and enable Allow access to file URLs.",
    rodapeAutor: "IA para Pesquisa Acadêmica Project · Frederico Schmitt Kremer",
    rodapePrivacidade: "Privacy",
    videoSobre: "In 13 seconds",
    videoTitulo: "See the extension in motion",
    videoSub: "One click, the identifiers found in the tab and the check against the official registries.",
    videoLegenda: "Presentation video, with AI-generated imagery. The real interface is in the screenshots on this page and in the Chrome Web Store listing.",
    rodapeLicencaHtml: 'Source code licensed under <a href="https://github.com/IA-para-Pesquisa-Academica/validador-de-doi/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">MIT</a>; text and documentation under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>.',
  },

  es: {
    docTitle: "Validador de DOI y PMID — Extensión para Google Chrome · IA para Pesquisa Acadêmica",
    pular: "Saltar al contenido principal",
    navTitulo: "Validador de DOI",
    navProjeto: "IA para Pesquisa Acadêmica",
    optAuto: "Auto",
    optDiurno: "Diurno",
    optNoturno: "Nocturno",
    heroEtiqueta: "Extensión Manifest V3 · 100% Local y Auditable",
    heroTitulo: "Detecta DOI y PubMed ID falsos o intercambiados donde lees y revisas.",
    heroSub: "Con un solo clic, analiza páginas de revistas, Google Docs, Word Online, campos de texto y archivos PDF abiertos en pestañas de Chrome — verificando cada referencia en Crossref, PubMed (PMID), DataCite, mEDRA, JaLC, KISTI y Unpaywall sin enviar ni una línea de tu manuscrito.",
    ctaStore: "Instalar en Chrome Web Store",
    ctaBreve: "Próximamente",
    ctaStoreAviso: "La publicación en Chrome Web Store está en preparación (enlace provisional). Mientras tanto, ya puedes descargar el paquete .zip listo en GitHub Releases.",
    ctaZip: "Descargar paquete .zip (GitHub Release)",
    pilar1: "✓ Verde para encontrados, ✗ rojo para no verificados (DOI y PMID)",
    pilar2: "Cero servidores intermediarios — confidencialidad total",
    pilar3: "Código abierto MIT · 🇧🇷 PT / 🇺🇸 EN / 🇪🇸 ES",
    demoReplay: "Validar DOI y PMID",
    miniSub: "Encuentra DOI y PubMed ID (PMID) en sitios, Google Docs, Word Online, campos de texto y PDF abiertos en pestaña, comprobando todo en un solo paso.",
    miniPrivacidade: "Solo salen los DOI y PMID, y solo cuando haces clic. El texto de la página o del PDF abierto en la pestaña no se envía, no se guarda y no sale de tu navegador.",
    demoEstadoInicial: "Haz clic en “Validar DOI y PMID” para analizar esta pestaña en un solo paso.",
    demoEstadoFinal: "4 identificadores distintos, 4 marcas activas.",
    mostrarMarcas: "mostrar marcas",
    ocultarMarcas: "ocultar marcas",
    demoSecao: "Referencias en revisión",
    demoVarrendo: "Buscando DOI/PMID y consultando fuentes habilitadas…",
    demoResumoFinal: "2 verificados; 2 no encontrados.",
    demoLegenda: "Pasa el cursor o haz clic sobre cualquier DOI o PMID resaltado arriba para inspeccionar metadatos reales vs. alucinados.",
    estInexistente: "no encontrado en las fuentes habilitadas",
    miniIdioma: "🇪🇸 ES",
    dicaRegistro: "Registro",
    dicaOkConfira: "El identificador existe ({ag}). Falta la pregunta que solo tú respondes: ¿es esta la obra que cita la referencia?",
    dicaInexTitulo: "Identificador no encontrado en las bases habilitadas",
    dicaInexGrave: "Revisa la escritura en la fuente original.",
    dicaInexConfira: "Verificado en las bases habilitadas (Crossref, PubMed, DataCite, mEDRA, JaLC, KISTI). Indica DOI/PMID inexistente o error tipográfico, pero no prueba uso de IA.",
    socialChamada: "Sigue el proyecto IA para Pesquisa Acadêmica (@ia_para_pesquisa):",
    fluxoSobre: "Flujo unificado",
    fluxoTitulo: "Extracción, verificación multibase y acceso abierto en un solo paso",
    fluxoSub: "Sin copiar ni pegar párrafos en sitios externos: el panel lateral permanece abierto mientras cambias entre pestañas, artículos y PDF.",
    rec1Tit: "Sitios Web, Editores Online y PDF en Pestaña",
    rec1Txt: "Funciona en portales académicos (texto y enlaces), Google Docs, Word Online, áreas de texto y directamente en archivos PDF abiertos en pestañas del navegador (con texto u OCR).",
    rec2Tit: "7 Fuentes Configurables en el Engranaje",
    rec2Txt: "Habilita o deshabilita individualmente Crossref, PubMed (PMID), DataCite, mEDRA, JaLC, KISTI y Unpaywall (búsqueda legal de PDF en acceso abierto con tu correo).",
    rec3Tit: "Marcador, Ojo Visible/Oculto y Temas",
    rec3Txt: "Indicadores claros en verde (✓ encontrado) y rojo (✗ no verificado), botón de ojo para ocultar o mostrar marcas en la página, y selector entre Auto, Diurno y Nocturno.",
    casosSobre: "Por qué importa validar",
    casosTitulo: "Tres trampas bibliográficas que parecen citas perfectas a simple vista",
    caso1Tag: "✓ Identificador real complejo",
    caso1Txt: "Los DOI antiguos de la era SICI contienen paréntesis, signos < > y punto y coma que rompen expresiones regulares simples, además de parámetros ?domain=.... Nuestro núcleo ISO 26324 limpia la URL y confirma la obra exacta.",
    caso2Tag: "✗ DOI o PMID inventado (404)",
    caso2Txt: "Los modelos de lenguaje combinan prefijos reales de editoriales (10.1016, 10.1038) con sufijos plausibles que no existen en ninguna agencia DOI ni en NCBI PubMed.",
    caso3Tag: "⚠ DOI real pegado en la obra equivocada",
    caso3Txt: "A veces el identificador existe (recibe ✓ verde), pero apunta a otro artículo distinto. Por eso el tooltip muestra título, autores, revista y año sobre el propio texto.",
    privSobre: "Confidencialidad científica",
    privTitulo: "Tu manuscrito nunca sale del navegador",
    privP1: "Diseñado en conformidad con el art. 7º de la Portaria CNPq nº 3.004/2026 y el art. 18 de la Portaria CAPES nº 494/2026, que prohíben enviar manuscritos inéditos o dictámenes confidenciales a servidores externos.",
    privP2: "Sin servidor propio, sin telemetría ni scripts externos: toda la lectura del DOM y de PDF ocurre en la memoria local. Solo se consultan los códigos DOI y PMID al hacer clic en validar.",
    instTitulo: "Probar ahora desde GitHub (Modo de desarrollador)",
    inst1: "Descarga extensao-chrome-doi.zip desde GitHub Releases y descomprime la carpeta (o ejecuta make build).",
    inst2: "Abre chrome://extensions en Google Chrome y activa el Modo de desarrollador.",
    inst3: "Haz clic en Cargar descomprimida y selecciona la carpeta extraída.",
    inst4: "Opcional para PDF locales (file://): en los detalles de la extensión, activa Permitir acceso a URL de archivo.",
    rodapeAutor: "Proyecto IA para Pesquisa Acadêmica · Frederico Schmitt Kremer",
    rodapePrivacidade: "Privacidad",
    videoSobre: "En 13 segundos",
    videoTitulo: "Mira la extensión en movimiento",
    videoSub: "Un clic, los identificadores encontrados en la pestaña y la comprobación en los registros oficiales.",
    videoLegenda: "Vídeo de presentación, con imágenes generadas por IA. La interfaz real está en las capturas de esta página y en la ficha de la Chrome Web Store.",
    rodapeLicencaHtml: 'Código fuente bajo licencia <a href="https://github.com/IA-para-Pesquisa-Academica/validador-de-doi/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">MIT</a>; textos y documentación bajo <a href="https://creativecommons.org/licenses/by/4.0/deed.es" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>.',
  },
};

let idioma = "pt";
let indiceSelecionado = 0;
let marcasOcultasDemo = false;
let timersDemo = [];

function detectarIdiomaInicial() {
  try {
    const salvo = localStorage.getItem("vdoi_site_idioma");
    if (salvo && I18N_SITE[salvo]) return salvo;
  } catch (e) {}
  const nav = String((navigator && navigator.language) || "pt-BR").toLowerCase();
  if (nav.startsWith("en")) return "en";
  if (nav.startsWith("es")) return "es";
  return "pt";
}

function T() {
  return I18N_SITE[idioma] || I18N_SITE.pt;
}

function textoDe(campo) {
  if (campo && typeof campo === "object") return campo[idioma] || campo.pt || "";
  return String(campo || "");
}

/* ───────────────────────── Tema Visual (Auto / Diurno / Noturno) ── */

function aplicarTema(modo) {
  const m = modo === "diurno" || modo === "noturno" ? modo : "auto";
  $("site-tema").value = m;
  if (m === "auto") document.documentElement.removeAttribute("data-tema");
  else document.documentElement.setAttribute("data-tema", m);
  try { localStorage.setItem("vdoi_site_tema", m); } catch (e) {}
}

/* ───────────────────────── Tradução da Página ── */

function atualizarBotaoOlhoDemo() {
  const t = T();
  const btn = $("btn-olho-demo");
  const rotulo = marcasOcultasDemo ? t.mostrarMarcas : t.ocultarMarcas;
  btn.classList.toggle("esta-oculto", !!marcasOcultasDemo);
  btn.setAttribute("aria-pressed", String(!!marcasOcultasDemo));
  btn.setAttribute("title", rotulo);
  btn.setAttribute("aria-label", rotulo);
  $("demo-palco").classList.toggle("marcas-ocultas", marcasOcultasDemo);
}

function aplicarIdioma(novo) {
  idioma = I18N_SITE[novo] ? novo : "pt";
  $("site-idioma").value = idioma;
  try { localStorage.setItem("vdoi_site_idioma", idioma); } catch (e) {}

  const t = T();
  document.documentElement.lang = idioma === "en" ? "en" : (idioma === "es" ? "es" : "pt-BR");
  document.title = t.docTitle;

  const mapaTexto = {
    "t-pular": t.pular,
    "t-nav-titulo": t.navTitulo,
    "t-nav-projeto": t.navProjeto,
    "t-opt-auto": t.optAuto,
    "t-opt-diurno": t.optDiurno,
    "t-opt-noturno": t.optNoturno,
    "t-hero-etiqueta": t.heroEtiqueta,
    "t-hero-titulo": t.heroTitulo,
    "t-hero-sub": t.heroSub,
    "t-cta-store": t.ctaStore,
    "t-cta-breve": t.ctaBreve,
    "t-cta-zip": t.ctaZip,
    "t-pilar-1": t.pilar1,
    "t-pilar-2": t.pilar2,
    "t-pilar-3": t.pilar3,
    "t-demo-replay": t.demoReplay,
    "t-demo-secao": t.demoSecao,
    "t-mini-titulo": t.navTitulo,
    "t-mini-idioma": t.miniIdioma,
    "t-mini-sub": t.miniSub,
    "t-mini-privacidade": t.miniPrivacidade,
    "t-demo-legenda": t.demoLegenda,
    "t-social-chamada": t.socialChamada,
    "t-fluxo-sobre": t.fluxoSobre,
    "t-fluxo-titulo": t.fluxoTitulo,
    "t-fluxo-sub": t.fluxoSub,
    "t-rec1-tit": t.rec1Tit,
    "t-rec1-txt": t.rec1Txt,
    "t-rec2-tit": t.rec2Tit,
    "t-rec2-txt": t.rec2Txt,
    "t-rec3-tit": t.rec3Tit,
    "t-rec3-txt": t.rec3Txt,
    "t-casos-sobre": t.casosSobre,
    "t-casos-titulo": t.casosTitulo,
    "t-caso1-tag": t.caso1Tag,
    "t-caso1-txt": t.caso1Txt,
    "t-caso2-tag": t.caso2Tag,
    "t-caso2-txt": t.caso2Txt,
    "t-caso3-tag": t.caso3Tag,
    "t-caso3-txt": t.caso3Txt,
    "t-priv-sobre": t.privSobre,
    "t-priv-titulo": t.privTitulo,
    "t-priv-p1": t.privP1,
    "t-priv-p2": t.privP2,
    "t-inst-titulo": t.instTitulo,
    "t-inst-1": t.inst1,
    "t-inst-2": t.inst2,
    "t-inst-3": t.inst3,
    "t-inst-4": t.inst4,
    "t-rodape-autor": t.rodapeAutor,
    "t-rodape-privacidade": t.rodapePrivacidade,
    "t-video-sobre": t.videoSobre,
    "t-video-titulo": t.videoTitulo,
    "t-video-sub": t.videoSub,
    "t-video-legenda": t.videoLegenda,
  };

  for (const [id, valor] of Object.entries(mapaTexto)) {
    const el = $(id);
    if (el) el.textContent = valor;
  }
  const lic = $("t-rodape-licenca");
  if (lic) lic.innerHTML = t.rodapeLicencaHtml;

  const avisoStore = $("aviso-store-placeholder");
  if (avisoStore && !avisoStore.hidden) {
    avisoStore.textContent = t.ctaStoreAviso;
  }

  atualizarBotaoOlhoDemo();
  selecionarExemploDemo(indiceSelecionado);
  renderizarMiniLista("final");
  $("demo-mini-estado").textContent = t.demoEstadoFinal;
  $("demo-mini-status").textContent = t.demoResumoFinal;
}

/* ───────────────────────── Palco Interativo & Animação de Marca-texto ── */

function selecionarExemploDemo(idx) {
  indiceSelecionado = idx;
  const ex = EXEMPLOS_DEMO[idx] || EXEMPLOS_DEMO[0];
  const t = T();
  const tt = $("demo-tooltip");

  /* Montada na mesma ordem de montar() em conteudo/dica.js: título, o
   * identificador em monoespaçada, a obra em uma linha, o detalhe, e
   * depois de um fio a ressalva. No vermelho não há obra nem detalhe —
   * há o aviso de digitação e a ressalva de que isto não prova nada. */
  tt.classList.toggle("tt-erro", !ex.ok);
  $("demo-tt-id").textContent = ex.id;

  if (ex.ok) {
    const detalhe = [t.dicaRegistro + ": " + ex.agencia];
    if (ex.extra) detalhe.push(ex.extra);
    $("demo-tt-titulo").textContent = textoDe(ex.titulo);
    $("demo-tt-obra").textContent = ex.obra;
    $("demo-tt-obra").hidden = false;
    $("demo-tt-meta").textContent = detalhe.join(" · ");
    $("demo-tt-meta").hidden = false;
    $("demo-tt-grave").hidden = true;
    $("demo-tt-nota").textContent = t.dicaOkConfira.replace("{ag}", ex.agencia);
  } else {
    $("demo-tt-titulo").textContent = t.dicaInexTitulo;
    $("demo-tt-obra").hidden = true;
    $("demo-tt-meta").hidden = true;
    $("demo-tt-grave").textContent = t.dicaInexGrave;
    $("demo-tt-grave").hidden = false;
    $("demo-tt-nota").textContent = t.dicaInexConfira;
  }

  /* A leitura de cada caso — o que o site ensina e a extensão não diz —
   * fica fora da dica, na legenda, para a dica continuar sendo cópia fiel. */
  $("demo-legenda-nota").textContent = textoDe(ex.nota);

  document.querySelectorAll(".marca-demo").forEach((b) => {
    b.classList.toggle("ativa", Number(b.dataset.idx) === idx);
  });
  document.querySelectorAll(".mini-item").forEach((b) => {
    b.classList.toggle("ativa", Number(b.dataset.idx) === idx);
  });
}

function renderizarMiniLista(modo, ateIndice) {
  const t = T();
  const lista = $("demo-mini-lista");
  lista.textContent = "";
  EXEMPLOS_DEMO.forEach((ex, i) => {
    if (modo === "parcial" && i > ateIndice) return;
    const resolvido = modo === "final" || i < ateIndice;

    /* Mesma anatomia do cartão do painel: sinal na primeira coluna e, na
     * segunda, o identificador em monoespaçada e o que o estado permite.
     * Em verde: título da obra e a linha autores · onde · ano. Em vermelho:
     * o rótulo do estado, sem título — o painel não inventa um. Pendente:
     * só o "?" e o identificador, como lá. */
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mini-item " + (resolvido ? (ex.ok ? "ok" : "erro") : "pendente");
    btn.dataset.idx = String(i);

    const sinal = document.createElement("span");
    sinal.className = "mini-sinal";
    sinal.textContent = resolvido ? (ex.ok ? "✓" : "✗") : "?";
    btn.appendChild(sinal);

    const doi = document.createElement("span");
    doi.className = "mini-doi";
    doi.textContent = ex.id;
    btn.appendChild(doi);

    if (resolvido && ex.ok) {
      const obra = document.createElement("span");
      obra.className = "mini-obra";
      obra.textContent = textoDe(ex.titulo);
      btn.appendChild(obra);

      const meta = document.createElement("span");
      meta.className = "mini-meta";
      meta.textContent = ex.obra;
      btn.appendChild(meta);
    } else if (resolvido) {
      const motivo = document.createElement("span");
      motivo.className = "mini-meta";
      motivo.textContent = t.estInexistente;
      btn.appendChild(motivo);
    }

    btn.addEventListener("click", () => selecionarExemploDemo(i));
    lista.appendChild(btn);
  });
  const ativo = lista.querySelector('.mini-item[data-idx="' + indiceSelecionado + '"]');
  if (ativo) ativo.classList.add("ativa");
}

function limparTimersDemo() {
  for (const id of timersDemo) clearTimeout(id);
  timersDemo = [];
}

function rodarAnimacaoVarredura() {
  limparTimersDemo();
  marcasOcultasDemo = false;
  atualizarBotaoOlhoDemo();

  const botoes = Array.from(document.querySelectorAll(".marca-demo"));
  botoes.forEach((b) => {
    b.classList.remove("est-marcando", "est-ok", "est-erro", "ativa");
  });

  $("demo-mini-estado").textContent = T().demoEstadoInicial;
  $("demo-mini-status").textContent = T().demoVarrendo;
  $("demo-mini-lista").textContent = "";

  /* Passo a passo:
   *  1) Caneta marca-texto amarela passa sobre cada DOI/PMID;
   *  2) A resposta da base chega e transforma em verde (✓) ou vermelho (✗). */
  EXEMPLOS_DEMO.forEach((ex, i) => {
    const tMarca = 180 + i * 420;
    const tRes = tMarca + 360;

    timersDemo.push(setTimeout(() => {
      const b = botoes[i];
      if (b) b.classList.add("est-marcando");
      renderizarMiniLista("parcial", i);
    }, tMarca));

    timersDemo.push(setTimeout(() => {
      const b = botoes[i];
      if (b) {
        b.classList.remove("est-marcando");
        b.classList.add(ex.ok ? "est-ok" : "est-erro");
      }
      selecionarExemploDemo(i);
      if (i === EXEMPLOS_DEMO.length - 1) {
        renderizarMiniLista("final");
        $("demo-mini-estado").textContent = T().demoEstadoFinal;
        $("demo-mini-status").textContent = T().demoResumoFinal;
        /* Deixa o exemplo alucinado (índice 1) em destaque ao concluir para evidenciar o contraste */
        timersDemo.push(setTimeout(() => selecionarExemploDemo(1), 650));
      } else {
        renderizarMiniLista("parcial", i + 1);
      }
    }, tRes));
  });
}

/* ───────────────────────── Parallax Suave & Scroll Reveal ── */

function iniciarParallaxEReveal() {
  const reduzido = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const camadas = Array.from(document.querySelectorAll("[data-parallax]"));

  if (!reduzido && camadas.length) {
    let agendado = false;
    const atualizar = () => {
      agendado = false;
      const y = window.scrollY || 0;
      if (y > 1100) return;
      for (const el of camadas) {
        const fator = parseFloat(el.getAttribute("data-parallax") || "0");
        el.style.setProperty("--py", Math.round(y * fator) + "px");
      }
    };
    window.addEventListener("scroll", () => {
      if (!agendado) {
        agendado = true;
        requestAnimationFrame(atualizar);
      }
    }, { passive: true });
    atualizar();
  }

  const revelaveis = Array.from(document.querySelectorAll(".revelar"));
  if ("IntersectionObserver" in window && !reduzido) {
    const obs = new IntersectionObserver((entradas) => {
      for (const e of entradas) {
        if (e.isIntersecting) {
          e.target.classList.add("visivel");
          obs.unobserve(e.target);
        }
      }
    }, { threshold: 0.12 });
    revelaveis.forEach((el) => obs.observe(el));
  } else {
    revelaveis.forEach((el) => el.classList.add("visivel"));
  }
}

/* ───────────────────────── Inicialização ── */

function iniciar() {
  let temaSalvo = "auto";
  try { temaSalvo = localStorage.getItem("vdoi_site_tema") || "auto"; } catch (e) {}
  aplicarTema(temaSalvo);
  aplicarIdioma(detectarIdiomaInicial());

  $("site-tema").addEventListener("change", (ev) => aplicarTema(ev.target.value));
  $("site-idioma").addEventListener("change", (ev) => aplicarIdioma(ev.target.value));

  $("btn-chrome-store").addEventListener("click", (ev) => {
    const href = $("btn-chrome-store").getAttribute("href") || "";
    if (href.startsWith("#")) {
      ev.preventDefault();
      const aviso = $("aviso-store-placeholder");
      aviso.textContent = T().ctaStoreAviso;
      aviso.hidden = false;
    }
  });

  $("btn-replay-demo").addEventListener("click", rodarAnimacaoVarredura);
  $("btn-olho-demo").addEventListener("click", () => {
    marcasOcultasDemo = !marcasOcultasDemo;
    atualizarBotaoOlhoDemo();
  });

  document.querySelectorAll(".marca-demo").forEach((b) => {
    const idx = Number(b.dataset.idx);
    b.addEventListener("mouseenter", () => selecionarExemploDemo(idx));
    b.addEventListener("focus", () => selecionarExemploDemo(idx));
    b.addEventListener("click", () => selecionarExemploDemo(idx));
  });

  iniciarParallaxEReveal();
  rodarAnimacaoVarredura();
}

iniciar();

})();
