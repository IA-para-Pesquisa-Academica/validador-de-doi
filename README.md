# Validador de DOI — Branch `word` (Suplemento Microsoft Word & Instaladores)

> **Esta é a branch `word`**, dedicada ao suplemento `Office.js` para
> **Microsoft Word** (Windows, macOS e Word Online) e aos seus instaladores
> automatizados (`.pkg` para macOS e `.exe` / `.msi` para Windows).
> Para a extensão oficial do **Google Chrome** isolada, acesse a branch
> [`main`](../../tree/main).

Parte do projeto **IA para Pesquisa Acadêmica** (`@ia_para_pesquisa`).

---

## Como compilar e testar o suplemento do Word

```sh
make test          # Roda os 40 testes unitários offline (incluindo word-doc.js)
make build         # Monta chrome-unpacked/ e word/
make installers    # Compila instaladores nativos (.pkg no macOS e .exe Windows cross-compiled)
make word-serve    # Sobe servidor HTTPS local em https://localhost:3443
```

No GitHub Actions (`.github/workflows/ci.yml` desta branch `word`), os runners
nativos `macos-latest` e `windows-latest` compilam e executam a validação real
de instalação e desinstalação dos pacotes `.pkg`, `.exe`, `.msi` e `.ps1`.

- **Código-fonte:** [MIT](LICENSE) — © 2026 Frederico Schmitt Kremer.
- **Textos e documentação:** [CC BY 4.0](LICENSE-CONTENT).
