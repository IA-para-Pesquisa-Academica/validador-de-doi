# <img src="icones/logo.svg" width="34" height="34" alt="Validador de DOI" align="top"> Validador de DOI & PMID — Extensão para Google Chrome

Extensão aberta e auditável (Manifest V3) para localizar, normalizar e
verificar identificadores **DOI (Digital Object Identifier)** e **PubMed ID
(PMID)** em **um único passo** diretamente onde você lê, escreve ou revisa
textos científicos no navegador — em sites, portais de periódicos, **Google
Docs**, **Word Online**, campos `<textarea>` e **PDFs abertos em abas do
Chrome**.

➡️ **Página oficial (GitHub Pages):** <https://ia-para-pesquisa-academica.github.io/validador-de-doi/>

Parte do projeto **IA para Pesquisa Acadêmica** (`@ia_para_pesquisa`).

> **Nota sobre a versão para Microsoft Word Desktop (`Office.js`):** o
> suplemento nativo para Microsoft Word e seus instaladores (`.pkg`, `.exe`,
> `.msi`) são mantidos separadamente na branch [`word`](../../tree/word). A
> branch `main` é dedicada exclusivamente à extensão do Google Chrome.

---

## Sumário

1. [Por que esta ferramenta existe](#1-por-que-esta-ferramenta-existe)
2. [Funcionalidades principais](#2-funcionalidades-principais)
3. [Arquitetura do repositório](#3-arquitetura-do-repositório)
4. [Instalação e uso no Google Chrome](#4-instalação-e-uso-no-google-chrome)
5. [Privacidade e conformidade normativa (CNPq / CAPES)](#5-privacidade-e-conformidade-normativa-cnpq--capes)
6. [Testes automatizados e build](#6-testes-automatizados-e-build)
7. [CI/CD (GitHub Actions e Chrome Web Store)](#7-cicd-github-actions-e-chrome-web-store)
8. [Limitações metodológicas importantes](#8-limitações-metodológicas-importantes)
9. [Licença](#9-licença)

---

## 1. Por que esta ferramenta existe

Modelos de linguagem frequentemente fabricam referências bibliográficas com
DOIs sintaticamente perfeitos que não existem — ou colam o DOI real de um
artigo em outro completamente diferente. Ao mesmo tempo, erros humanos de
digitação, quebras de linha copiadas de PDFs e parâmetros `GET` adicionados por
portais acadêmicos produzem falhas legítimas de resolução.

O **Validador de DOI** automatiza a verificação documental sem violar o sigilo
de manuscritos inéditos:
- **Extrai os DOIs localmente**, aparando pontuação final da frase, parênteses
  externos (preservando parênteses internos de DOIs antigos da era SICI, como
  `10.1002/(sici)1099-1697(199803/04)7:2<111::aid-jsc318>3.0.co;2-q`), quebras
  de linha, caminhos `/pdf` de editoras e parâmetros `GET` (`?domain=...`, `&hl=...`).
- **Executa tudo em um único passo:** ao clicar em **Validar DOIs**, acha os
  DOIs na página ou no PDF aberto na aba, consulta todas as bases de referência
  habilitadas e (se ativado) busca cópias abertas no Unpaywall.
- **Exibe título, autores, veículo e ano em tooltips diretamente sobre o DOI**
  para que o pesquisador compare se a obra apontada pelo registro é realmente a
  obra citada no texto.

---

## 2. Funcionalidades principais

- **Validação unificada em 1 clique:** extrai DOIs e PubMed IDs (`PMID`),
  consulta as bases de referência selecionadas e consulta o Unpaywall de uma só vez.
- **Check verde e alerta vermelho (DOIs e PMIDs):** identificadores confirmados
  recebem `✓` em tom de verde; identificadores não verificados/inexistentes
  recebem `✗` em vermelho.
- **Botão de olho (mostrar / ocultar marcações):** alterna a visibilidade das
  marcas na página sem perder os resultados conferidos.
- **Aba de Configurações (ícone de engrenagem `⚙` ao lado do `i` de FAQ):**
  - Campo de **e-mail do usuário** (usado na fila rápida *polite pool* do
    Crossref/NCBI e obrigatório ao habilitar o Unpaywall);
  - **Toggles individuais** para ligar/desligar cada ferramenta:
    - **Crossref** *(habilitado por padrão)*
    - **PubMed (PMID)** *(habilitado por padrão — via NCBI Entrez E-Summary)*
    - **DataCite** *(habilitado por padrão)*
    - **mEDRA** *(habilitado por padrão)*
    - **JaLC** *(habilitado por padrão)*
    - **KISTI** *(habilitado por padrão)*
    - **Unpaywall** *(desabilitado por padrão; exige informar e-mail válido para ativar e exibe botão verde de PDF aberto sem abrir abas sozinho)*
- **Extração direta de PDFs abertos em abas:** basta estar com um PDF aberto
  numa aba do navegador (`https://` ou `file://` com acesso a URLs de arquivo
  permitido) e clicar em **Validar DOIs e PMIDs**.
- **Modo Diurno / Noturno / Auto:** seletor no topo do painel lateral com
  padrão **Auto** (acompanha o tema do sistema/navegador) ou escolha manual
  entre **Diurno** e **Noturno**, além de ícone da barra de ferramentas com
  fundo transparente adaptativo.
- **Internacionalização com bandeiras (`🇧🇷 PT`, `🇺🇸 EN`, `🇪🇸 ES`) e FAQ integrado (`i`).**

---

## 3. Arquitetura do repositório

```text
.
├── nucleo/
│   ├── doi.js           # Regex ISO 26324, equilíbrio de parênteses SICI, limpeza de URLs/GET
│   ├── crossref.js      # Cliente único de rede das agências DOI, avisos de retratação e rastreio de preprint
│   ├── conferencia.js   # Compara a referência escrita (ano, autoria, periódico) com o registro — sem rede
│   ├── docx.js          # Leitor OOXML (.docx) puro em JS (usado pelo núcleo compartilhado e testes)
│   ├── exportar.js      # Gerador OOXML (.xlsx e .docx) do núcleo compartilhado
│   ├── pdf.js           # Extrator local de texto/OCR e links /URI de PDFs abertos em aba
│   └── i18n.js          # Dicionário PT / EN / ES (interface, configurações, FAQ e relatórios)
├── src/
│   └── chrome/          # Manifest V3, service worker (fundo.js), content scripts (marcar.js, dica.js), leitor PDF e painel
├── icones/              # Ícones PNG transparentes (modo claro e modo escuro: 16, 32, 48, 128 px)
├── scripts/
│   └── build_chrome.sh  # Monta e audita chrome-unpacked/
└── testes/              # Suíte de 39 testes unitários 100% offline (node --test)
```

---

## 4. Instalação e uso no Google Chrome

### Carregar localmente (modo desenvolvedor)

```sh
make build
```

1. Abra `chrome://extensions` no Google Chrome.
2. Ative a chave **Modo do desenvolvedor** no canto superior direito.
3. Clique em **Carregar sem compactação** (*Load unpacked*) e selecione a pasta gerada `chrome-unpacked/`.
4. *(Recomendado para PDFs locais `file:///`) *: clique em **Detalhes** da extensão e ative **Permitir acesso a URLs de arquivo** para que a extensão também extraia DOIs de PDFs do seu computador abertos em abas do Chrome.

Para gerar o pacote `.zip` pronto para a Chrome Web Store:

```sh
make zip
# Gera dist/extensao-chrome-doi.zip
```

---

## 5. Privacidade e conformidade normativa (CNPq / CAPES)

- **Zero servidor intermediário:** o texto da página ou do PDF aberto na aba
  jamais sai da sua máquina.
- **Conformidade com sigilo acadêmico:** atende ao **art. 7º da Portaria CNPq
  nº 3.004/2026** e ao **art. 18 da Portaria CAPES nº 494/2026**.
- Leia os detalhes completos em [`PRIVACY.md`](PRIVACY.md).

---

## 6. Testes automatizados e build

Requer apenas **Node.js 18+** (sem `npm install`, zero pacotes externos):

```sh
make test          # Roda os testes unitários offline
make build         # Roda os testes e monta chrome-unpacked/
make zip           # Gera dist/extensao-chrome-doi.zip
```

---

## 7. CI/CD (GitHub Actions e Chrome Web Store)

O workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) executa
automaticamente a cada *push* ou *Pull Request*:
1. Roda todos os testes offline em Node.js e valida o manifesto Manifest V3 e a política de zero recursos remotos;
2. Empacota `dist/extensao-chrome-doi.zip` como artefato do build;
3. Quando uma tag `v*` é enviada (ex.: `git tag v0.3.1 && git push origin v0.3.1`):
   - Cria uma **GitHub Release** anexando `extensao-chrome-doi.zip`;
   - Se os *Secrets* da **Chrome Web Store API v2** estiverem configurados (`CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, `CWS_REFRESH_TOKEN`, `CWS_PUBLISHER_ID`, `CWS_EXTENSION_ID`), publica automaticamente na Chrome Web Store.

---

## 8. Limitações metodológicas importantes

- **Existência do DOI ≠ exatidão da citação:** um DOI válido prova que o
  identificador existe no registro oficial, mas cabe ao pesquisador conferir no
  tooltip se o título, os autores e o ano correspondem à obra citada.
- **DOI ausente ≠ prova de uso de IA:** erros de digitação ou falhas de
  formatação produzem o mesmo erro `404`. Em conformidade com o **art. 17 da
  Portaria CAPES nº 494/2026**, nenhuma triagem automatizada substitui a
  verificação documental humana.

---

## 9. Licença

- **Código-fonte:** [MIT](LICENSE) — © 2026 Frederico Schmitt Kremer.
- **Textos da interface, FAQ e documentação:** [CC BY 4.0](LICENSE-CONTENT).
