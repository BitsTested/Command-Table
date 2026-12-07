// Command Table's Windows launcher serves its bundled game only on loopback.
package main

import (
	"embed"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"
)

//go:embed all:web
var files embed.FS

const address = "127.0.0.1:47683"
const url = "http://" + address + "/"
const identity = "org.bitstested.commandtable.windows"

func openGame() error {
	for _, root := range []string{"ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"} {
		dir := os.Getenv(root)
		if dir == "" {
			continue
		}
		for _, browser := range []string{"Microsoft/Edge/Application/msedge.exe", "Google/Chrome/Application/chrome.exe"} {
			path := filepath.Join(dir, browser)
			if _, err := os.Stat(path); err == nil {
				return exec.Command(path, "--app="+url).Start()
			}
		}
	}
	return exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", url).Start()
}

func run() error {
	listener, err := net.Listen("tcp4", address)
	if err != nil {
		client := http.Client{Timeout: 2 * time.Second}
		r, probe := client.Get(url + "launcher-id")
		if probe == nil {
			defer r.Body.Close()
			body, _ := io.ReadAll(io.LimitReader(r.Body, 128))
			if string(body) == identity && runtime.GOOS == "windows" {
				return openGame()
			}
		}
		return fmt.Errorf("cannot use the saved-game address %s: %w", address, err)
	}
	defer listener.Close()
	root, err := fs.Sub(files, "web")
	if err != nil {
		return err
	}
	assets := http.FileServer(http.FS(root))
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != address {
			http.Error(w, "Invalid host", 400)
			return
		}
		if r.Method != "GET" && r.Method != "HEAD" {
			http.Error(w, "Method unavailable", 405)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		if r.URL.Path == "/launcher-id" {
			fmt.Fprint(w, identity)
			return
		}
		assets.ServeHTTP(w, r)
	})
	if runtime.GOOS == "windows" {
		if err := openGame(); err != nil {
			fmt.Println("Open this address in your browser:", url)
		}
	}
	fmt.Println("Command Table is running at", url, "— keep this window open while playing.")
	server := http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	return server.Serve(listener)
}
func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
