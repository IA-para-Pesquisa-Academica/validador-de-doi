# Validador de DOI — Branch word (Suplemento Microsoft Word + Extensão Chrome)

WORD_URL ?= https://ia-para-pesquisa-academica.github.io/validador-de-doi/word

.DEFAULT_GOAL := help
.PHONY: help test build build-chrome build-word installers zip word-serve word-mac clean

help:
	@echo "Alvos disponíveis (branch word):"
	@echo "  make test         — roda a suíte de 40 testes unitários offline (Node.js)"
	@echo "  make build        — monta chrome-unpacked/ e o suplemento do Word (word/)"
	@echo "  make installers   — gera instaladores automáticos do Word (.pkg macOS e .exe/.ps1 Windows)"
	@echo "  make zip          — gera dist/*.zip + instaladores do Word em dist/"
	@echo "  make word-serve   — sobe servidor HTTPS local (https://localhost:3443) p/ testar no Word"
	@echo "  make word-mac     — instala manifest-local.xml no Word do macOS e sobe servidor HTTPS"
	@echo "  make clean        — remove dist/ e chrome-unpacked/"

test:
	@node --test testes/testes.js

build: test build-chrome build-word

build-chrome:
	@sh scripts/build_chrome.sh

build-word:
	@WORD_URL="$(WORD_URL)" sh scripts/build_word.sh

installers: build-word
	@WORD_URL="$(WORD_URL)" sh scripts/build_installers_word.sh

zip: build installers
	@mkdir -p dist
	@cd chrome-unpacked && zip -qr ../dist/extensao-chrome-doi.zip . -x '*.DS_Store'
	@cd word && zip -qr ../dist/extensao-word-doi.zip . -x '*.DS_Store' '.cert/*'
	@cp word/manifest.xml dist/validador-doi-word-manifest.xml
	@ls -lh dist/

word-serve: build-word
	@sh scripts/servir_word.sh

word-mac: build-word
	@sh scripts/servir_word.sh --instalar-mac

clean:
	@rm -rf dist chrome-unpacked word/.cert
