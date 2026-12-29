# Política de Privacidade — Validador de DOI (Chrome & Microsoft Word)

*Última atualização: dezembro de 2026.*

O **Validador de DOI** (extensão para Google Chrome e suplemento `Office.js`
para Microsoft Word), desenvolvido pelo projeto **IA para Pesquisa Acadêmica**,
foi projetado sob o princípio de **privacidade desde a concepção** e em estrita
conformidade com a proteção de sigilo de manuscritos e projetos científicos não
publicados (como o art. 7º da Portaria CNPq nº 3.004/2026 e o art. 18 da
Portaria CAPES nº 494/2026).

---

## 1. Nenhum texto do seu documento ou página é coletado ou enviado a servidores próprios

- **Não possuímos servidor próprio, banco de dados, telemetria, analytics nem cookies de rastreamento.**
- Toda a leitura de páginas web, campos de formulário, parágrafos do Microsoft
  Word, arquivos `.docx` e camadas de texto/OCR de arquivos `.pdf` ocorre
  **exclusivamente na memória local do seu dispositivo**.
- Nenhum trecho do texto do seu artigo, projeto, parecer, tese ou dissertação é
  transmitido para fora do navegador ou do Microsoft Word.

## 2. O que sai da sua máquina — e somente mediante clique explícito

A extensão permanece inerte até que você clique nos botões de ação:

1. **Conferência de DOIs:** ao clicar em **Conferir DOIs**, apenas os códigos
   identificadores extraídos (por exemplo, `10.1038/nature12373`) são
   consultados nas APIs públicas oficiais do ecossistema DOI, sem cookies
   (`credentials: "omit"`) e sem cabeçalho `Referer` (`referrerPolicy: "no-referrer"`):
   - **Crossref REST API** (`https://api.crossref.org/works`)
   - **International DOI Foundation — RA Lookup & Content Negotiation** (`https://doi.org/doiRA/` e `https://doi.org/`) para **mEDRA**, **JaLC**, **KISTI** e demais agências
   - **DataCite REST API** (`https://api.datacite.org/dois/`)
2. **Busca de acesso aberto no Unpaywall (opcional):** somente quando você
   clica em **Buscar no Unpaywall** em um item específico, a extensão consulta
   `https://api.unpaywall.org/v2/{doi}?email={seu_email}` usando o endereço de
   e-mail que você optou por salvar nas configurações.
3. **Leitura opcional de Google Docs (somente na extensão do Chrome):** em
   documentos abertos em `docs.google.com`, caso você clique em *Ler documento
   completo do Google Docs*, o navegador busca o texto simples da sua própria
   sessão (`docs.google.com/document/d/{id}/export?format=txt`), extrai os DOIs
   em memória e descarta o texto imediatamente.

## 3. Armazenamento local (`storage`)

As únicas informações salvas localmente no navegador (`chrome.storage` na
extensão do Chrome ou `localStorage` no WebView do Microsoft Word) são:
- o **e-mail opcional** informado por você em *Configurações do usuário* (para
  o *polite pool* do Crossref e para a API v2 do Unpaywall);
- a **preferência de idioma** (`PT`, `EN` ou `ES`) e preferências visuais de
  marcação.

Você pode apagar o e-mail a qualquer momento limpando o campo em *Configurações
do usuário* e clicando em **Salvar**, ou removendo a extensão.

## 4. Auditoria de código aberto

Todo o código-fonte é público, auditável e distribuído sem ofuscação nem
dependências externas de CDN (com exceção do runtime obrigatório `office.js` da
própria Microsoft dentro do suplemento do Word).

Contato do responsável: **Frederico Schmitt Kremer** — organização
[IA para Pesquisa Acadêmica](https://github.com/IA-para-Pesquisa-Academica).
