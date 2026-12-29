# Validador de DOI — Extensão para Google Chrome & Suplemento para Microsoft Word

Ferramenta aberta e auditável para localizar, normalizar e verificar
identificadores **DOI (Digital Object Identifier)** diretamente onde você lê,
escreve ou revisa textos científicos — no **Google Chrome** e no **Microsoft
Word** (Desktop Windows, Desktop macOS e Word Online).

Parte do projeto **IA para Pesquisa Acadêmica** (`@ia_para_pesquisa`).

---

## Sumário

1. [Por que esta ferramenta existe](#1-por-que-esta-ferramenta-existe)
2. [Funcionalidades principais](#2-funcionalidades-principais)
3. [Arquitetura de fonte única](#3-arquitetura-de-fonte-única)
4. [Instalação e uso — Extensão do Google Chrome](#4-instalação-e-uso--extensão-do-google-chrome)
5. [Instalação e uso — Suplemento do Microsoft Word](#5-instalação-e-uso--suplemento-do-microsoft-word)
6. [Privacidade e conformidade normativa (CNPq / CAPES)](#6-privacidade-e-conformidade-normativa-cnpq--capes)
7. [Testes automatizados e build](#7-testes-automatizados-e-build)
8. [CI/CD (GitHub Actions, Chrome Web Store e GitHub Pages)](#8-cicd-github-actions-chrome-web-store-e-github-pages)
9. [Limitações metodológicas importantes](#9-limitações-metodológicas-importantes)
10. [Licença](#10-licença)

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
- **Consulta 5+ agências oficiais de registro DOI**:
  1. **Crossref** (consulta rápida em lotes de até 20 DOIs + reconferência individual);
  2. **DataCite** (`api.datacite.org` — repositórios como Zenodo, Figshare, Dryad, datasets, softwares e teses);
  3. **mEDRA**, **JaLC**, **KISTI** e demais agências da International DOI Foundation (via `doi.org/doiRA` e negociação de conteúdo `CSL-JSON`).
- **Exibe título, autores, veículo e ano** diretamente sobre o DOI (tooltip no
  Chrome ou balão de comentário nativo no Word) para que o pesquisador compare
  se a obra apontada pelo registro é realmente a obra citada no texto.

---

## 2. Funcionalidades principais

| Recurso | Extensão Chrome (MV3) | Suplemento Word (`Office.js`) |
| --- | --- | --- |
| **Painel lateral persistente** | `sidePanel` (mantém estado ao trocar de aba) | Taskpane na guia *Revisão → Validador de DOI* |
| **Onde marca e exibe metadados** | Sites/periódicos (texto e links `<a href>`), Google Docs (`<canvas>`), Word Online, `<textarea>` e PDFs com texto/OCR | Corpo do documento `.docx`, notas de rodapé e notas de fim |
| **Destaque visual** | Sublinhado + cor + símbolo (`?`, `✓`, `✗`, `—`) + tooltip | Realce **amarelo** (`Yellow` = encontrado) e **vermelho** (`Red` = não encontrado) + **balão de comentário nativo** |
| **Unpaywall (Acesso Aberto)** | Botão por referência (exibe link verde de PDF aberto sem abrir aba sozinho) | Botão por referência (exibe link verde de PDF aberto) |
| **Exportação de planilha `.xlsx`** | Sim (via ferramenta web / núcleo `exportar.js`) | Botão **Baixar .xlsx** direto no painel (linhas amarelas/vermelhas + notas de célula) |
| **Idiomas (`i18n`)** | Português (`PT`), Inglês (`EN`) e Espanhol (`ES`) | Português (`PT`), Inglês (`EN`) e Espanhol (`ES`) |
| **FAQ integrado (`i`)** | Sim | Sim |
| **Ícone adaptativo** | Fundo transparente: cinza escuro no modo claro e cinza claro no modo noturno | Ícones transparentes de alta definição na faixa do Word |

---

## 3. Arquitetura de fonte única

A extensão do Chrome e o suplemento do Word **não mantêm cópias divergentes**
da lógica de extração nem do cliente das agências DOI. Tudo nasce de `nucleo/`:

```text
.
├── nucleo/
│   ├── doi.js           # Regex ISO 26324, equilíbrio de parênteses SICI, limpeza de URLs/GET
│   ├── crossref.js      # Cliente único de rede: Crossref + doiRA + DataCite + CSL-JSON (mEDRA/JaLC/KISTI)
│   ├── docx.js          # Leitor OOXML (.docx) puro em JS (ZIP + DecompressionStream)
│   ├── exportar.js      # Gerador OOXML (.xlsx e .docx) com destaques amarelo/vermelho e comentários
│   ├── pdf.js           # Extrator local de texto/OCR e links /URI em arquivos PDF (FlateDecode + ToUnicode)
│   └── i18n.js          # Dicionário PT / EN / ES compartilhado (interface, FAQ e relatórios)
├── src/
│   ├── chrome/          # Manifest V3, service worker (fundo.js), content scripts (marcar.js, dica.js), leitor PDF e painel
│   └── word/            # Manifesto Office.js, ponte Word.run (word-doc.js) e painel lateral do Word
├── word/                # Build estático pronto do suplemento do Word (para GitHub Pages HTTPS)
├── icones/              # Ícones PNG transparentes (claro e escuro)
├── scripts/             # Scripts de build e servidor HTTPS local para desenvolvimento no Word
└── testes/              # 38 testes unitários 100% offline (node --test)
```

---

## 4. Instalação e uso — Extensão do Google Chrome

### Carregar localmente (modo desenvolvedor)

```sh
make build-chrome
```

1. Abra `chrome://extensions` no Google Chrome.
2. Ative a chave **Modo do desenvolvedor** no canto superior direito.
3. Clique em **Carregar sem compactação** (*Load unpacked*) e selecione a pasta gerada `chrome-unpacked/`.
4. *(Opcional, para PDFs locais `file:///`)*: clique em *Detalhes* da extensão e ative **Permitir acesso a URLs de arquivo** — ou use diretamente o botão **Abrir PDF** dentro do painel lateral.

Para gerar o pacote `.zip` pronto para submissão na Chrome Web Store:

```sh
make zip
# Gera dist/extensao-chrome-doi.zip e dist/extensao-word-doi.zip
```

---

## 5. Instalação e uso — Suplemento do Microsoft Word

Suplementos modernos do Microsoft Word (`Office.js`) funcionam em Windows,
macOS e Word Online a partir de um arquivo `manifest.xml` que aponta para os
arquivos estáticos servidos via **HTTPS**.

### Opção A — Usando o GitHub Pages deste repositório (sem servidor local)

1. Ative o **GitHub Pages** nas configurações deste repositório (`Settings → Pages → Deploy from a branch → main / root`).
2. Baixe o arquivo [`word/manifest.xml`](word/manifest.xml).
3. Carregue o manifesto no Word:
   - **Word Online (`office.com`):** abra um documento → **Inserir → Suplementos → Mais Suplementos → Meus Suplementos → Carregar Meu Suplemento** → envie `word/manifest.xml`.
   - **Word no macOS:** copie `word/manifest.xml` para `~/Library/Containers/com.microsoft.Word/Data/Documents/wef/validador-doi.xml` e reinicie o Word (o botão **Validador de DOI** aparecerá na guia **Revisão** e em *Inserir → Meus Suplementos*).
   - **Word no Windows:** compartilhe uma pasta com `word/manifest.xml` e adicione-a em *Arquivo → Opções → Central de Confiabilidade → Configurações da Central de Confiabilidade → Catálogos de Suplementos Confiáveis* (ou use `npx office-addin-debugging start word/manifest.xml`).

### Opção B — Desenvolvimento local com HTTPS (`https://localhost:3443`)

```sh
# No macOS (faz o sideload na pasta wef/ e inicia o servidor HTTPS local):
make word-mac

# Em qualquer sistema (apenas inicia o servidor HTTPS local em https://localhost:3443):
make word-serve
```

---

## 6. Privacidade e conformidade normativa (CNPq / CAPES)

- **Zero servidor intermediário:** o texto do documento ou página jamais sai da
  sua máquina.
- **Conformidade com sigilo acadêmico:** atende ao **art. 7º da Portaria CNPq
  nº 3.004/2026** e ao **art. 18 da Portaria CAPES nº 494/2026**, que vedam
  submeter projetos, relatórios ou manuscritos sob avaliação a plataformas
  externas de terceiros.
- Leia os detalhes completos em [`PRIVACY.md`](PRIVACY.md).

---

## 7. Testes automatizados e build

Requer apenas **Node.js 18+** (sem `npm install`, zero pacotes externos):

```sh
make test          # Roda os 38 testes unitários offline
make build         # Monta chrome-unpacked/ e word/
make zip           # Gera dist/extensao-chrome-doi.zip e dist/extensao-word-doi.zip
```

---

## 8. CI/CD (GitHub Actions, Chrome Web Store e GitHub Pages)

O workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) executa
automaticamente a cada *push* ou *Pull Request*:
1. Roda os 38 testes offline em Node.js e valida os manifestos JSON e XML;
2. Empacota `extensao-chrome-doi.zip` e `extensao-word-doi.zip` como artefatos do build;
3. Quando uma tag `v*` é enviada (ex.: `git tag v0.3.1 && git push --tags`):
   - Cria uma **GitHub Release** anexando os dois arquivos `.zip` e o `manifest.xml` do Word;
   - Se os *Secrets* da **Chrome Web Store API v2** estiverem configurados no repositório (`CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, `CWS_REFRESH_TOKEN`, `CWS_PUBLISHER_ID`, `CWS_EXTENSION_ID`), faz o upload e publica a nova versão automaticamente na Chrome Web Store.

---

## 9. Limitações metodológicas importantes

- **Existência do DOI ≠ exatidão da citação:** um DOI válido prova que o
  identificador existe no registro oficial, mas cabe ao pesquisador conferir no
  tooltip/comentário se o título, os autores e o ano correspondem à obra citada.
- **DOI ausente ≠ prova de uso de IA:** erros de digitação ou falhas de
  formatação produzem o mesmo erro `404`. Em conformidade com o **art. 17 da
  Portaria CAPES nº 494/2026**, nenhuma triagem automatizada substitui a
  verificação documental humana.

---

## 10. Licença

- **Código-fonte:** [MIT](LICENSE) — © 2026 Frederico Schmitt Kremer.
- **Textos da interface, FAQ e documentação:** [CC BY 4.0](LICENSE-CONTENT).
