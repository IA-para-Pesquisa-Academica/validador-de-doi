//go:build windows
// +build windows

/* instalador_win.go — Instalador gráfico nativo (.exe) para Windows (x86_64)
 * do Suplemento "Validador de DOI" para Microsoft Word.
 *
 * Compilado por compilação cruzada (cross-compilation) diretamente no macOS/Linux:
 *   GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -ldflags="-s -w -H=windowsgui"
 *
 * Zero dependências externas: usa exclusivamente a biblioteca padrão do Go +
 * chamadas diretas à Win32 API (`user32.dll` para caixas de diálogo nativas do
 * Windows e `advapi32.dll` para gravar em `HKEY_CURRENT_USER\Software\Microsoft\Office\16.0\WEF\TrustedCatalogs`)
 * e embute o `manifest.xml` dentro do próprio binário `.exe` via `//go:embed`.
 *
 * Uso pelo usuário final no Windows:
 *   - Duplo-clique em `Instalar-Validador-de-DOI-Word.exe`: pergunta se deseja
 *     instalar (ou atualizar/remover, caso já esteja instalado), grava o
 *     manifesto em `%LOCALAPPDATA%\IA-para-Pesquisa-Academica\ValidadorDOI`,
 *     configura o catálogo confiável do Word e exibe confirmação visual!
 *   - Linha de comando silenciosa (para TI / laboratórios):
 *       Instalar-Validador-de-DOI-Word.exe /S           (instalação silenciosa)
 *       Instalar-Validador-de-DOI-Word.exe /uninstall   (desinstalação)
 */

package main

import (
	_ "embed"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

//go:embed validador-doi.xml
var manifestoBytes []byte

const (
	guidCatalogo = "{8B4F7C2A-3D91-4E65-A1B2-9C0E5F214870}"
	chaveRaizWef = `Software\Microsoft\Office\16.0\WEF\TrustedCatalogs\` + guidCatalogo
	nomeShare    = "ValidadorDOICatalog"

	hkeyCurrentUser = 0x80000001
	keyAllAccess    = 0xF003F
	regSz           = 1
	regDword        = 4

	mbOk              = 0x00000000
	mbYesNo           = 0x00000004
	mbYesNoCancel     = 0x00000003
	mbIconInformation = 0x00000040
	mbIconQuestion    = 0x00000020
	mbIconError       = 0x00000010
	idYes             = 6
	idNo              = 7
)

var (
	user32            = syscall.NewLazyDLL("user32.dll")
	procMessageBoxW   = user32.NewProc("MessageBoxW")
	advapi32          = syscall.NewLazyDLL("advapi32.dll")
	procRegCreateKeyW = advapi32.NewProc("RegCreateKeyExW")
	procRegSetValueW  = advapi32.NewProc("RegSetValueExW")
	procRegDeleteKeyW = advapi32.NewProc("RegDeleteKeyW")
	procRegOpenKeyW   = advapi32.NewProc("RegOpenKeyExW")
	procRegCloseKey   = advapi32.NewProc("RegCloseKey")
)

func utf16Ptr(s string) *uint16 {
	p, _ := syscall.UTF16PtrFromString(s)
	return p
}

func msgBox(titulo, texto string, estilo uintptr) int {
	ret, _, _ := procMessageBoxW.Call(
		0,
		uintptr(unsafe.Pointer(utf16Ptr(texto))),
		uintptr(unsafe.Pointer(utf16Ptr(titulo))),
		estilo,
	)
	return int(ret)
}

func jaInstalado() bool {
	var hKey uintptr
	ret, _, _ := procRegOpenKeyW.Call(
		hkeyCurrentUser,
		uintptr(unsafe.Pointer(utf16Ptr(chaveRaizWef))),
		0,
		0x20019, // KEY_READ
		uintptr(unsafe.Pointer(&hKey)),
	)
	if ret == 0 {
		procRegCloseKey.Call(hKey)
		return true
	}
	return false
}

func regGravarString(hKey uintptr, nome, valor string) error {
	u, err := syscall.UTF16FromString(valor)
	if err != nil {
		return err
	}
	r, _, _ := procRegSetValueW.Call(
		hKey,
		uintptr(unsafe.Pointer(utf16Ptr(nome))),
		0,
		regSz,
		uintptr(unsafe.Pointer(&u[0])),
		uintptr(len(u)*2),
	)
	if r != 0 {
		return fmt.Errorf("RegSetValueExW(%s) código %d", nome, r)
	}
	return nil
}

func regGravarDword(hKey uintptr, nome string, valor uint32) error {
	v := valor
	r, _, _ := procRegSetValueW.Call(
		hKey,
		uintptr(unsafe.Pointer(utf16Ptr(nome))),
		0,
		regDword,
		uintptr(unsafe.Pointer(&v)),
		4,
	)
	if r != 0 {
		return fmt.Errorf("RegSetValueExW(%s) código %d", nome, r)
	}
	return nil
}

func pastaDestino() string {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		home, _ := os.UserHomeDir()
		base = filepath.Join(home, "AppData", "Local")
	}
	return filepath.Join(base, "IA-para-Pesquisa-Academica", "ValidadorDOI")
}

func tentarCriarShareSmb(pasta string) string {
	usuario := os.Getenv("USERNAME")
	if usuario == "" {
		return ""
	}
	/* Tenta criar um compartilhamento SMB restrito ao próprio usuário sem pedir UAC,
	 * caso tenha privilégio; se falhar, cai silenciosamente no UNC administrativo loopback. */
	cmd := exec.Command("net", "share", fmt.Sprintf("%s=%s", nomeShare, pasta), fmt.Sprintf("/GRANT:%s,FULL", usuario))
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	if err := cmd.Run(); err == nil {
		return `\\localhost\` + nomeShare
	}
	/* Se o share já existia de uma instalação anterior, reutiliza */
	chk := exec.Command("net", "share", nomeShare)
	chk.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	if err := chk.Run(); err == nil {
		return `\\localhost\` + nomeShare
	}
	return ""
}

func instalar() (string, error) {
	pasta := pastaDestino()
	if err := os.MkdirAll(pasta, 0755); err != nil {
		return "", fmt.Errorf("não foi possível criar pasta %s: %w", pasta, err)
	}

	arqXml := filepath.Join(pasta, "validador-doi.xml")
	if err := os.WriteFile(arqXml, manifestoBytes, 0644); err != nil {
		return "", fmt.Errorf("não foi possível gravar manifesto: %w", err)
	}

	unc := tentarCriarShareSmb(pasta)
	if unc == "" && len(pasta) >= 3 && pasta[1] == ':' {
		letra := strings.ToLower(string(pasta[0]))
		unc = `\\localhost\` + letra + `$` + pasta[2:]
	}

	var hKey uintptr
	var disp uint32
	ret, _, _ := procRegCreateKeyW.Call(
		hkeyCurrentUser,
		uintptr(unsafe.Pointer(utf16Ptr(chaveRaizWef))),
		0,
		0,
		0,
		keyAllAccess,
		0,
		uintptr(unsafe.Pointer(&hKey)),
		uintptr(unsafe.Pointer(&disp)),
	)
	if ret != 0 {
		return "", fmt.Errorf("não foi possível abrir o Registro do Windows (código %d)", ret)
	}
	defer procRegCloseKey.Call(hKey)

	if err := regGravarString(hKey, "Id", guidCatalogo); err != nil {
		return "", err
	}
	if err := regGravarString(hKey, "Url", unc); err != nil {
		return "", err
	}
	if err := regGravarDword(hKey, "Flags", 1); err != nil {
		return "", err
	}

	return unc, nil
}

func desinstalar() error {
	procRegDeleteKeyW.Call(
		hkeyCurrentUser,
		uintptr(unsafe.Pointer(utf16Ptr(chaveRaizWef))),
	)
	cmd := exec.Command("net", "share", nomeShare, "/DELETE", "/Y")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	_ = cmd.Run()

	_ = os.RemoveAll(pastaDestino())
	return nil
}

func main() {
	titulo := "Validador de DOI — Microsoft Word (IA para Pesquisa Acadêmica)"
	silencioso := false
	modoRemover := false

	for _, arg := range os.Args[1:] {
		a := strings.ToLower(strings.TrimSpace(arg))
		if a == "/s" || a == "-s" || a == "--silent" || a == "/quiet" {
			silencioso = true
		}
		if a == "/uninstall" || a == "--uninstall" || a == "/u" || a == "/remove" {
			modoRemover = true
		}
	}

	if modoRemover {
		_ = desinstalar()
		if !silencioso {
			msgBox(titulo, "O suplemento Validador de DOI foi removido do Microsoft Word.", mbOk|mbIconInformation)
		}
		return
	}

	if !silencioso {
		if jaInstalado() {
			resp := msgBox(
				titulo,
				"O Validador de DOI já está registrado neste Windows.\n\n"+
					"• Clique em [Sim] para reinstalar / atualizar o suplemento.\n"+
					"• Clique em [Não] para desinstalar o suplemento.\n"+
					"• Clique em [Cancelar] para sair.",
				mbYesNoCancel|mbIconQuestion,
			)
			if resp == idNo {
				_ = desinstalar()
				msgBox(titulo, "O suplemento Validador de DOI foi desinstalado com sucesso.", mbOk|mbIconInformation)
				return
			}
			if resp != idYes {
				return
			}
		} else {
			resp := msgBox(
				titulo,
				"Deseja instalar o suplemento Validador de DOI no Microsoft Word?\n\n"+
					"• Verifica DOIs no Crossref, DataCite, mEDRA, JaLC e KISTI;\n"+
					"• Destaca em amarelo/vermelho e insere comentários nativos;\n"+
					"• Não envia o texto do seu documento para servidores externos.",
				mbYesNo|mbIconQuestion,
			)
			if resp != idYes {
				return
			}
		}
	}

	unc, err := instalar()
	if err != nil {
		if !silencioso {
			msgBox(titulo, "Falha na instalação:\n"+err.Error(), mbOk|mbIconError)
		}
		os.Exit(1)
	}

	if !silencioso {
		msgBox(
			titulo,
			"Validador de DOI instalado com sucesso!\n\n"+
				"Catálogo registrado: "+unc+"\n\n"+
				"Como ativar no Microsoft Word:\n"+
				"1. Feche e abra novamente o Word (caso esteja aberto).\n"+
				"2. Vá em Inserir > Suplementos > Meus Suplementos > Pasta Compartilhada\n"+
				"   e selecione 'Validador de DOI' (ele ficará disponível na guia Revisão!).",
			mbOk|mbIconInformation,
		)
	}
}
