#!/bin/sh
# Monta o suplemento Office.js do Microsoft Word em word/ (pronto para GitHub Pages HTTPS ou localhost).
set -eu

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
SAIDA="$RAIZ/word"
URL_LOCAL="${WORD_LOCAL_URL:-https://localhost:3443}"
URL_PROD="${WORD_URL:-https://ia-para-pesquisa-academica.github.io/validador-de-doi/word}"

mkdir -p "$SAIDA/nucleo" "$SAIDA/painel" "$SAIDA/icones"

cp "$RAIZ/src/word/painel/"* "$SAIDA/painel/"
for F in doi.js crossref.js conferencia.js exportar.js i18n.js; do
  cp "$RAIZ/nucleo/$F" "$SAIDA/nucleo/$F"
done
cp "$RAIZ/icones"/icone-*.png "$SAIDA/icones/"

python3 - "$RAIZ/src/word/manifest.template.xml" "$SAIDA" "$URL_LOCAL" "$URL_PROD" <<'FIM_PY'
import io, os, re, sys, xml.etree.ElementTree as ET

tpl_path, saida, url_local, url_prod = sys.argv[1:5]
tpl = io.open(tpl_path, encoding="utf-8").read()

for nome, base in (("manifest-local.xml", url_local.rstrip("/")),
                   ("manifest.xml", url_prod.rstrip("/"))):
    xml_txt = tpl.replace("__BASE_URL__", base)
    ET.fromstring(xml_txt.encode("utf-8"))
    with io.open(os.path.join(saida, nome), "w", encoding="utf-8") as f:
        f.write(xml_txt)

painel_html = io.open(os.path.join(saida, "painel", "painel.html"), encoding="utf-8").read()
for src in re.findall(r'(?:src|href)="([^"]+)"', painel_html):
    if src.startswith(("http://", "https://", "#")):
        continue
    alvo = os.path.normpath(os.path.join(saida, "painel", src))
    if not os.path.isfile(alvo):
        sys.exit("ERRO: painel.html referencia arquivo ausente: " + src)
FIM_PY

echo "Suplemento Word montado em word/ (produção: $URL_PROD)."
