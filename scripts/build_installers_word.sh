#!/bin/sh
# Compila os instaladores automáticos (1-clique / duplo-clique) do Suplemento
# "Validador de DOI" para Microsoft Word:
#
#   1. build/instaladores-word/Validador-de-DOI-Word-macOS.pkg
#      Instalador nativo do macOS (via `pkgbuild` da Apple): ao dar duplo-clique,
#      instala `validador-doi.xml` diretamente no container do Microsoft Word do
#      usuário logado (`~/Library/Containers/com.microsoft.Word/Data/Documents/wef/`).
#
#   2. build/instaladores-word/Instalar-Validador-DOI-macOS.command
#      Alternativa leve de duplo-clique para macOS (sem pedir senha de admin),
#      mais `Desinstalar-Validador-DOI-macOS.command`.
#
#   3. build/instaladores-word/Validador-de-DOI-Word-Windows.zip
#      Pacote para Windows contendo `Instalar-Validador-DOI.bat` (duplo-clique),
#      `instalar.ps1`, `Desinstalar-Validador-DOI.bat` e `manifest.xml` — cria o
#      catálogo local em `%LOCALAPPDATA%\IA-para-Pesquisa-Academica\ValidadorDOI`,
#      compartilha/mapeia no registro `HKCU:\Software\Microsoft\Office\16.0\WEF\TrustedCatalogs`
#      com `Flags=1` (Mostrar no Menu) para aparecer automaticamente no Word!
#
# Importante: os instaladores usam o `manifest.xml` de PRODUÇÃO (apontando para
# o GitHub Pages HTTPS, onde o HTML/JS/CSS do suplemento fica hospedado 24/7),
# de modo que o usuário final NÃO precisa rodar servidor local nem terminal!
set -eu

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
WORD_BUILD="$RAIZ/word"
OUT="$RAIZ/dist"
URL_PROD="${WORD_URL:-https://ia-para-pesquisa-academica.github.io/Validador-de-DOI/word}"

# 1. Garante que build/extensao-word/manifest.xml está atualizado com a URL HTTPS de produção
WORD_URL="$URL_PROD" sh "$RAIZ/scripts/build_word.sh" >/dev/null

MANIFEST="$WORD_BUILD/manifest.xml"
[ -f "$MANIFEST" ] || { echo "ERRO: $MANIFEST não encontrado" >&2; exit 1; }

mkdir -p "$OUT"

# ===========================================================================
# A. macOS: scripts .command (duplo-clique sem sudo)
# ===========================================================================
MAC_CMD_DIR="$OUT/macOS-duplo-clique"
mkdir -p "$MAC_CMD_DIR"
cp "$MANIFEST" "$MAC_CMD_DIR/validador-doi.xml"

cat > "$MAC_CMD_DIR/Instalar-Validador-DOI-macOS.command" <<'EOF_MAC_INST'
#!/bin/sh
set -eu
PASTA_ATUAL="$(cd "$(dirname "$0")" && pwd)"
DESTINO="$HOME/Library/Containers/com.microsoft.Word/Data/Documents/wef"

mkdir -p "$DESTINO"
cp "$PASTA_ATUAL/validador-doi.xml" "$DESTINO/validador-doi.xml"

echo "=================================================================="
echo " Validador de DOI instalado com sucesso no Microsoft Word (macOS)!"
echo "=================================================================="
echo ""
echo "Arquivo instalado em:"
echo "  $DESTINO/validador-doi.xml"
echo ""
echo "Como abrir no Word:"
echo "  1. Feche e abra novamente o Microsoft Word (caso esteja aberto)."
echo "  2. Vá na guia 'Inserir' -> 'Suplementos' -> 'Meus Suplementos'"
echo "     (ou na guia 'Revisão' -> 'Validador de DOI')."
echo ""
if command -v osascript >/dev/null 2>&1; then
  osascript -e 'display notification "Reinicie o Microsoft Word e acesse Inserir > Meus Suplementos." with title "Validador de DOI instalado"' 2>/dev/null || true
fi
EOF_MAC_INST
chmod +x "$MAC_CMD_DIR/Instalar-Validador-DOI-macOS.command"

cat > "$MAC_CMD_DIR/Desinstalar-Validador-DOI-macOS.command" <<'EOF_MAC_UNINST'
#!/bin/sh
set -eu
ARQ="$HOME/Library/Containers/com.microsoft.Word/Data/Documents/wef/validador-doi.xml"
rm -f "$ARQ"
echo "Validador de DOI removido do Microsoft Word ($ARQ)."
EOF_MAC_UNINST
chmod +x "$MAC_CMD_DIR/Desinstalar-Validador-DOI-macOS.command"

(cd "$MAC_CMD_DIR" && zip -qr "$OUT/Validador-de-DOI-Word-macOS-script.zip" .)

# ===========================================================================
# B. macOS: Instalador nativo Apple (.pkg) via pkgbuild
# ===========================================================================
if command -v pkgbuild >/dev/null 2>&1; then
  PKG_TMP="$OUT/.pkg-work"
  mkdir -p "$PKG_TMP/root/Library/Application Support/IA-para-Pesquisa-Academica/ValidadorDOI"
  mkdir -p "$PKG_TMP/scripts"

  cp "$MANIFEST" "$PKG_TMP/root/Library/Application Support/IA-para-Pesquisa-Academica/ValidadorDOI/validador-doi.xml"

  cat > "$PKG_TMP/scripts/postinstall" <<'EOF_POSTINSTALL'
#!/bin/bash
set -e

FONTE="/Library/Application Support/IA-para-Pesquisa-Academica/ValidadorDOI/validador-doi.xml"
USUARIO_CONSOLE="$(stat -f "%Su" /dev/console 2>/dev/null || true)"

instalar_para_usuario() {
  local usr="$1"
  [ -n "$usr" ] && [ "$usr" != "root" ] || return 0
  local home_dir
  home_dir="$(dscl . -read "/Users/$usr" NFSHomeDirectory 2>/dev/null | awk '{print $2}')"
  [ -n "$home_dir" ] && [ -d "$home_dir" ] || return 0

  local wef_dir="$home_dir/Library/Containers/com.microsoft.Word/Data/Documents/wef"
  mkdir -p "$wef_dir"
  cp "$FONTE" "$wef_dir/validador-doi.xml"
  chown -R "$usr" "$home_dir/Library/Containers/com.microsoft.Word" 2>/dev/null || chown "$usr" "$wef_dir/validador-doi.xml" || true
}

if [ -n "$USUARIO_CONSOLE" ] && [ "$USUARIO_CONSOLE" != "root" ]; then
  instalar_para_usuario "$USUARIO_CONSOLE"
elif [ -n "${USER:-}" ] && [ "$USER" != "root" ]; then
  instalar_para_usuario "$USER"
fi

exit 0
EOF_POSTINSTALL
  chmod +x "$PKG_TMP/scripts/postinstall"

  pkgbuild \
    --root "$PKG_TMP/root" \
    --scripts "$PKG_TMP/scripts" \
    --identifier "org.iaparapesquisa.validador-doi-word" \
    --version "0.3.1" \
    --install-location "/" \
    "$OUT/Validador-de-DOI-Word-macOS.pkg" >/dev/null

  rm -rf "$PKG_TMP"
fi

# ===========================================================================
# C. Windows: Instalador automático (.bat + PowerShell) empacotado em .zip
# ===========================================================================
WIN_DIR="$OUT/windows-work"
mkdir -p "$WIN_DIR"
cp "$MANIFEST" "$WIN_DIR/validador-doi.xml"

cat > "$WIN_DIR/instalar.ps1" <<'EOF_PS1'
$ErrorActionPreference = "Stop"

$Origem = Join-Path $PSScriptRoot "validador-doi.xml"
$PastaCatalogo = Join-Path $env:LOCALAPPDATA "IA-para-Pesquisa-Academica\ValidadorDOI"
New-Item -ItemType Directory -Force -Path $PastaCatalogo | Out-Null

$DestinoXml = Join-Path $PastaCatalogo "validador-doi.xml"
Copy-Item -Path $Origem -Destination $DestinoXml -Force

# Tenta criar ou reutilizar um compartilhamento local de usuario (ValidadorDOICatalog)
# ou usa caminho UNC loopback (\\localhost\c$\...) exigido pela Central de Confiabilidade do Office
$NomeShare = "ValidadorDOICatalog"
$UncUrl = $null

try {
    $ShareExistente = Get-SmbShare -Name $NomeShare -ErrorAction SilentlyContinue
    if (-not $ShareExistente) {
        New-SmbShare -Name $NomeShare -Path $PastaCatalogo -FullAccess $env:USERNAME -ErrorAction Stop | Out-Null
    }
    $UncUrl = "\\localhost\$NomeShare"
} catch {
    $Letra = $PastaCatalogo.Substring(0, 1)
    $Resto = $PastaCatalogo.Substring(2)
    $UncUrl = "\\localhost\$Letra`$$Resto"
}

$GuidCatalogo = "{8B4F7C2A-3D91-4E65-A1B2-9C0E5F214870}"
$ChaveRaiz = "HKCU:\Software\Microsoft\Office\16.0\WEF\TrustedCatalogs"
$ChaveAlvo = Join-Path $ChaveRaiz $GuidCatalogo

if (-not (Test-Path $ChaveAlvo)) {
    New-Item -Path $ChaveAlvo -Force | Out-Null
}

Set-ItemProperty -Path $ChaveAlvo -Name "Id" -Value $GuidCatalogo
Set-ItemProperty -Path $ChaveAlvo -Name "Url" -Value $UncUrl
Set-ItemProperty -Path $ChaveAlvo -Name "Flags" -Value 1 -Type DWord

Write-Host ""
Write-Host "=================================================================" -ForegroundColor Green
Write-Host " Validador de DOI instalado com sucesso no Microsoft Word!" -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Green
Write-Host "Catalogo registrado: $UncUrl"
Write-Host ""
Write-Host "Proximo passo:"
Write-Host "  1. Reinicie o Microsoft Word (caso esteja aberto)."
Write-Host "  2. Acesse Inserir -> Suplementos -> Meus Suplementos -> Pasta Compartilhada"
Write-Host "     e clique em 'Validador de DOI' (depois ele fica fixo na guia Revisao!)."
Write-Host ""
EOF_PS1

cat > "$WIN_DIR/desinstalar.ps1" <<'EOF_UNPS1'
$ErrorActionPreference = "SilentlyContinue"
$GuidCatalogo = "{8B4F7C2A-3D91-4E65-A1B2-9C0E5F214870}"
$ChaveAlvo = "HKCU:\Software\Microsoft\Office\16.0\WEF\TrustedCatalogs\$GuidCatalogo"
if (Test-Path $ChaveAlvo) { Remove-Item -Path $ChaveAlvo -Recurse -Force }
Remove-SmbShare -Name "ValidadorDOICatalog" -Force -ErrorAction SilentlyContinue
$PastaCatalogo = Join-Path $env:LOCALAPPDATA "IA-para-Pesquisa-Academica\ValidadorDOI"
if (Test-Path $PastaCatalogo) { Remove-Item -Path $PastaCatalogo -Recurse -Force }
Write-Host "Validador de DOI removido do Microsoft Word." -ForegroundColor Yellow
EOF_UNPS1

cat > "$WIN_DIR/Instalar-Validador-DOI.bat" <<'EOF_BAT'
@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar.ps1"
pause
EOF_BAT

cat > "$WIN_DIR/Desinstalar-Validador-DOI.bat" <<'EOF_UNBAT'
@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0desinstalar.ps1"
pause
EOF_UNBAT

(cd "$WIN_DIR" && zip -qr "$OUT/Validador-de-DOI-Word-Windows.zip" .)
rm -rf "$WIN_DIR" "$MAC_CMD_DIR"
cp "$MANIFEST" "$OUT/validador-doi-manifest.xml"

# ===========================================================================
# D. Windows: Compilação cruzada (cross-compilation) de binário GUI nativo .exe
# ===========================================================================
GO_BIN="$(command -v go || true)"
if [ -z "$GO_BIN" ] && [ -x "/usr/local/go/bin/go" ]; then
  GO_BIN="/usr/local/go/bin/go"
fi

WIN_SRC="$RAIZ/extensao-word/instalador-win"
if [ ! -d "$WIN_SRC" ] && [ -d "$RAIZ/src/word/instalador-win" ]; then
  WIN_SRC="$RAIZ/src/word/instalador-win"
fi

if [ -n "$GO_BIN" ] && [ -d "$WIN_SRC" ]; then
  GO_TMP="$OUT/.go-win-work"
  mkdir -p "$GO_TMP"
  cp "$WIN_SRC/main.go" "$WIN_SRC/go.mod" "$GO_TMP/"
  cp "$MANIFEST" "$GO_TMP/validador-doi.xml"

  (cd "$GO_TMP" && \
    GOOS=windows GOARCH=amd64 CGO_ENABLED=0 \
    "$GO_BIN" build -trimpath -ldflags="-s -w -H=windowsgui" \
    -o "$OUT/Instalar-Validador-de-DOI-Word-Windows-x64.exe" .)

  (cd "$GO_TMP" && \
    GOOS=windows GOARCH=arm64 CGO_ENABLED=0 \
    "$GO_BIN" build -trimpath -ldflags="-s -w -H=windowsgui" \
    -o "$OUT/Instalar-Validador-de-DOI-Word-Windows-arm64.exe" .)

  rm -rf "$GO_TMP"
fi

# ===========================================================================
# E. Windows: Instalador .msi (via WiX no Windows ou wixl/msitools no Mac/Linux)
# ===========================================================================
if [ -d "$WIN_SRC" ] && [ -f "$WIN_SRC/validador-doi.wxs" ]; then
  MSI_TMP="$OUT/.msi-work"
  mkdir -p "$MSI_TMP"
  cp "$WIN_SRC/validador-doi.wxs" "$MSI_TMP/"
  cp "$MANIFEST" "$MSI_TMP/validador-doi.xml"

  if command -v candle.exe >/dev/null 2>&1 && command -v light.exe >/dev/null 2>&1; then
    (cd "$MSI_TMP" && \
      candle.exe -nologo validador-doi.wxs && \
      light.exe -nologo -sw1076 -out "$OUT/Validador-de-DOI-Word-Windows-x64.msi" validador-doi.wixobj)
  elif command -v wixl >/dev/null 2>&1; then
    (cd "$MSI_TMP" && \
      wixl -a x64 -o "$OUT/Validador-de-DOI-Word-Windows-x64.msi" validador-doi.wxs)
  fi
  rm -rf "$MSI_TMP"
fi

echo "Instaladores do Word compilados em $OUT:"
ls -lh "$OUT"
