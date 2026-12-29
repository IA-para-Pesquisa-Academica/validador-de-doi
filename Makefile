# Validador de DOI — Google Chrome Extension (Manifest V3)
# Zero dependências externas de npm: requer apenas Node.js (>= 18), Python 3 e zip.

.DEFAULT_GOAL := help
.PHONY: help test build build-chrome zip clean

help:
	@echo "Alvos disponíveis:"
	@echo "  make test         — roda a suíte de testes unitários offline (Node.js)"
	@echo "  make build        — testa e monta a extensão do Chrome em chrome-unpacked/"
	@echo "  make zip          — gera dist/extensao-chrome-doi.zip pronto p/ Chrome Web Store"
	@echo "  make clean        — remove dist/ e chrome-unpacked/"

test:
	@node --test testes/testes.js

build: test build-chrome

build-chrome:
	@sh scripts/build_chrome.sh

zip: build
	@mkdir -p dist
	@cd chrome-unpacked && zip -qr ../dist/extensao-chrome-doi.zip . -x '*.DS_Store'
	@ls -lh dist/

clean:
	@rm -rf dist chrome-unpacked
