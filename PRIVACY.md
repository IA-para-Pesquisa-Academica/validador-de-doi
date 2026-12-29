# Política de Privacidade — Validador de DOI (Extensão para Google Chrome)

*Última atualização: dezembro de 2026.*

O **Validador de DOI** (extensão Manifest V3 para Google Chrome), desenvolvido
pelo projeto **IA para Pesquisa Acadêmica**, foi projetado sob o princípio de
**privacidade desde a concepção** e em estrita conformidade com a proteção de
sigilo de manuscritos e projetos científicos não publicados (art. 7º da
Portaria CNPq nº 3.004/2026 e art. 18 da Portaria CAPES nº 494/2026).

---

## 1. Nenhum texto da sua página ou PDF é coletado ou enviado a servidores próprios

- **Não possuímos servidor próprio, banco de dados, telemetria, analytics nem cookies de rastreamento.**
- Toda a leitura de páginas web, editores online, campos de formulário e
  camadas de texto/OCR de arquivos `.pdf` abertos em abas do navegador ocorre
  **exclusivamente na memória local do seu navegador**.
- Nenhum trecho do texto do seu artigo, projeto, parecer, tese ou dissertação é
  transmitido para fora do Chrome.

## 2. O que sai da sua máquina — e somente mediante clique explícito

A extensão permanece inerte (zero `content_scripts` automáticos) até que você
clique em **Validar DOIs**:

1. **Conferência nas fontes de referência habilitadas por você:** apenas os
   códigos identificadores extraídos (por exemplo, `10.1038/nature12373`) são
   consultados nas APIs públicas oficiais habilitadas nas suas *Configurações*
   (ícone de engrenagem), sem cookies (`credentials: "omit"`) e sem cabeçalho
   `Referer` (`referrerPolicy: "no-referrer"`):
   - **Crossref REST API** (`https://api.crossref.org/works`)
   - **DataCite REST API** (`https://api.datacite.org/dois/`)
   - **International DOI Foundation — RA Lookup & Content Negotiation** (`https://doi.org/doiRA/` e `https://doi.org/`) para **mEDRA**, **JaLC**, **KISTI** e demais agências habilitadas.
2. **Busca de acesso aberto no Unpaywall (desabilitada por padrão):** somente
   quando você habilita o **Unpaywall** nas *Configurações* (informando um
   e-mail válido), a extensão consulta
   `https://api.unpaywall.org/v2/{doi}?email={seu_email}` para localizar PDFs
   legais em acesso aberto.
3. **Leitura opcional de Google Docs:** em documentos abertos em
   `docs.google.com`, caso você clique em *Ler e validar documento completo do
   Google Docs*, o navegador busca o texto simples da sua própria sessão
   (`docs.google.com/document/d/{id}/export?format=txt`), extrai os DOIs em
   memória e descarta o texto imediatamente.

## 3. Armazenamento local (`chrome.storage`)

As únicas informações salvas localmente no navegador são:
- o **e-mail** informado por você em *Configurações* (usado no *polite pool* do
  Crossref e obrigatório caso ative o Unpaywall);
- os **toggles** das ferramentas habilitadas (`Crossref`, `DataCite`, `mEDRA`,
  `JaLC`, `KISTI` e `Unpaywall`);
- a preferência de **tema visual** (`Auto`, `Diurno` ou `Noturno`) e de
  **idioma** (`PT`, `EN` ou `ES`).

## 4. Auditoria de código aberto

Todo o código-fonte é público, auditável e distribuído sem ofuscação nem
dependências externas de CDN.

Contato do responsável: **Frederico Schmitt Kremer** — organização
[IA para Pesquisa Acadêmica](https://github.com/IA-para-Pesquisa-Academica).
