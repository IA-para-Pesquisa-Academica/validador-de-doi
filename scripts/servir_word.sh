#!/bin/sh
# Servidor HTTPS local (https://localhost:3443) + sideload opcional no Word do macOS.
set -eu

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
PASTA="$RAIZ/word"
PORTA="${PORTA:-3443}"

sh "$RAIZ/scripts/build_word.sh"

CERT_DIR="$PASTA/.cert"
mkdir -p "$CERT_DIR"
CERT="$CERT_DIR/localhost.pem"
KEY="$CERT_DIR/localhost-key.pem"

if [ ! -f "$CERT" ] || [ ! -f "$KEY" ]; then
  if command -v mkcert >/dev/null 2>&1; then
    mkcert -cert-file "$CERT" -key-file "$KEY" localhost 127.0.0.1
  else
    openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 365       -keyout "$KEY" -out "$CERT"       -subj "/CN=localhost"       -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" 2>/dev/null
  fi
fi

if [ "${1:-}" = "--instalar-mac" ]; then
  WEF="$HOME/Library/Containers/com.microsoft.Word/Data/Documents/wef"
  mkdir -p "$WEF"
  cp "$PASTA/manifest-local.xml" "$WEF/validador-doi-word.xml"
  echo "Manifesto instalado no Word (macOS): $WEF/validador-doi-word.xml"
fi

echo "Servindo suplemento do Word em https://localhost:$PORTA/painel/painel.html (Ctrl+C para parar)..."
python3 - "$PASTA" "$PORTA" "$CERT" "$KEY" <<'FIM_PY'
import http.server, os, ssl, sys
pasta, porta, cert, key = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4]
os.chdir(pasta)
class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()
httpd = http.server.HTTPServer(("127.0.0.1", porta), Handler)
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
ctx.load_cert_chain(certfile=cert, keyfile=key)
httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)
httpd.serve_forever()
FIM_PY
