#!/bin/sh
# Monta a extensão do Google Chrome em chrome-unpacked/ a partir de src/chrome/, nucleo/ e icones/.
set -eu

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
SAIDA="$RAIZ/chrome-unpacked"

rm -rf "$SAIDA"
mkdir -p "$SAIDA/nucleo" "$SAIDA/icones"

# Os .md ficam de fora do pacote: o que vai no .zip é lido por qualquer
# pessoa que o descompacte, e documentação de repositório não é lugar dele.
# O CHANGELOG vive na raiz deste repositório, ao lado do README.
(cd "$RAIZ/src/chrome" && find . -type f ! -name ".DS_Store" ! -name "*.md" \
   -exec sh -c 'mkdir -p "$2/$(dirname "$1")" && cp "$1" "$2/$1"' _ {} "$SAIDA" \;)

cp "$RAIZ/nucleo/doi.js"      "$SAIDA/nucleo/doi.js"
cp "$RAIZ/nucleo/crossref.js" "$SAIDA/nucleo/crossref.js"
cp "$RAIZ/nucleo/conferencia.js" "$SAIDA/nucleo/conferencia.js"
cp "$RAIZ/nucleo/exportar.js" "$SAIDA/nucleo/exportar.js"
cp "$RAIZ/nucleo/pdf.js"      "$SAIDA/pdf.js"
cp "$RAIZ/nucleo/i18n.js"     "$SAIDA/i18n.js"
cp "$RAIZ/icones"/claro-*.png  "$SAIDA/icones/"
cp "$RAIZ/icones"/escuro-*.png "$SAIDA/icones/"
cp "$RAIZ/icones"/logo-*.png   "$SAIDA/icones/"
cp "$RAIZ/icones/logo.svg"     "$SAIDA/icones/logo.svg"

python3 - "$SAIDA" <<'FIM_PY'
import io, json, os, re, sys

saida = sys.argv[1]
man = json.load(io.open(os.path.join(saida, "manifest.json"), encoding="utf-8"))
problemas = []

def confere(c, onde):
    if not os.path.exists(os.path.join(saida, c)):
        problemas.append(f"{onde} cita {c}, ausente no pacote")

for _, v in (man.get("icons") or {}).items():
    confere(v, "manifest/icons")
if man.get("background", {}).get("service_worker"):
    confere(man["background"]["service_worker"], "manifest/background")
if man.get("side_panel", {}).get("default_path"):
    confere(man["side_panel"]["default_path"], "manifest/side_panel")

for html_rel in (man.get("side_panel", {}).get("default_path"), "leitor/leitor-pdf.html", "tema-icone.html"):
    if not html_rel:
        continue
    confere(html_rel, "html")
    html = io.open(os.path.join(saida, html_rel), encoding="utf-8").read()
    base = os.path.dirname(html_rel)
    for tag in re.findall(r'<(?:script|link|img|iframe)\b[^>]*>', html, flags=re.I):
        for src in re.findall(r'(?:src|href)=["\']([^"\']+)["\']', tag, flags=re.I):
            if src.startswith(("http:", "https:")):
                problemas.append(f"{html_rel} carrega recurso externo: {src}")
            elif not src.startswith(("data:", "#")):
                confere(os.path.normpath(os.path.join(base, src)), html_rel)

if problemas:
    for p in problemas:
        print("ERRO:", p, file=sys.stderr)
    sys.exit(1)
FIM_PY

echo "Extensão Chrome montada em chrome-unpacked/."
