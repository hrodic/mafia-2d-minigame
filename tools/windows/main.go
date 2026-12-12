// Hrodic's Mafia 2D — standalone Windows launcher.
//
// Serves the embedded GitHub Pages artifact (the generated docs/ payload) over
// http://127.0.0.1:<port>/ so the game runs exactly like the published site:
// native ES modules need an http(s) origin and the loopback address is a secure
// context, which keeps WebRTC/Trystero multiplayer working.
//
// Build with tools/package-windows.ps1; the payload directory is generated at
// build time and the version is injected with -ldflags -X main.buildVersion.
package main

import (
	"bytes"
	"embed"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// all: also embeds dotfiles such as docs/.nojekyll.
//
//go:embed all:payload
var payloadFS embed.FS

// Injected by tools/package-windows.ps1 via -ldflags "-X main.buildVersion=...".
var (
	buildVersion = "0.0.0-dev"
	buildTime    = ""
)

func buildStamp() time.Time {
	if t, err := time.Parse(time.RFC3339, buildTime); err == nil {
		return t
	}
	return time.Time{}
}

func init() {
	// Go's built-in MIME table covers html/css/js/mjs/json/png/svg; add the rest.
	for ext, typ := range map[string]string{
		".ico":  "image/x-icon",
		".mp3":  "audio/mpeg",
		".ogg":  "audio/ogg",
		".wav":  "audio/wav",
		".m4a":  "audio/mp4",
		".flac": "audio/flac",
		".txt":  "text/plain; charset=utf-8",
		".md":   "text/plain; charset=utf-8",
		".webmanifest": "application/manifest+json",
	} {
		_ = mime.AddExtensionType(ext, typ)
	}
}

type buildInfo struct {
	Version string `json:"version"`
	Built   string `json:"built"`
	Go      string `json:"go"`
	GOOS    string `json:"os"`
	GOARCH  string `json:"arch"`
	Files   int    `json:"payloadFiles"`
	Bytes   int64  `json:"payloadBytes"`
}

type staticHandler struct {
	root  fs.FS
	built time.Time
	info  buildInfo
}

func (h *staticHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	if r.URL.Path == "/_build.json" {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_ = json.NewEncoder(w).Encode(h.info)
		return
	}

	// path.Clean on a rooted path removes any "..", so the embedded FS cannot
	// be walked out of even though it is read-only anyway.
	name := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
	if name == "" || name == "." {
		name = "index.html"
	} else if strings.HasSuffix(r.URL.Path, "/") {
		name = path.Join(name, "index.html")
	}

	info, err := fs.Stat(h.root, name)
	if err == nil && info.IsDir() {
		name = path.Join(name, "index.html")
		info, err = fs.Stat(h.root, name)
	}
	if err != nil || info.IsDir() {
		http.NotFound(w, r)
		return
	}

	f, err := h.root.Open(name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()

	var body io.ReadSeeker
	if seeker, ok := f.(io.ReadSeeker); ok {
		body = seeker
	} else {
		data, readErr := io.ReadAll(f)
		if readErr != nil {
			http.Error(w, "read error", http.StatusInternalServerError)
			return
		}
		body = bytes.NewReader(data)
	}

	// Every response revalidates against the build stamp, so a newer exe never
	// serves stale modules while a running session keeps 304s for music.
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	http.ServeContent(w, r, info.Name(), h.built, body)
}

func listen(preferred int) (net.Listener, string, error) {
	var lastErr error
	for port := preferred; port < preferred+20; port++ {
		ln, err := net.Listen("tcp4", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)))
		if err == nil {
			return ln, ln.Addr().String(), nil
		}
		lastErr = err
	}
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return nil, "", fmt.Errorf("no free port: %v (last: %v)", err, lastErr)
	}
	return ln, ln.Addr().String(), nil
}

func measure(root fs.FS) (int, int64) {
	files, total := 0, int64(0)
	_ = fs.WalkDir(root, ".", func(_ string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		if info, statErr := d.Info(); statErr == nil {
			files++
			total += info.Size()
		}
		return nil
	})
	return files, total
}

func candidateBrowsers() []string {
	var out []string
	for _, base := range []string{os.Getenv("ProgramFiles"), os.Getenv("ProgramFiles(x86)"), os.Getenv("LOCALAPPDATA")} {
		if base == "" {
			continue
		}
		out = append(out,
			filepath.Join(base, `Microsoft\Edge\Application\msedge.exe`),
			filepath.Join(base, `Google\Chrome\Application\chrome.exe`),
		)
	}
	return out
}

func openBrowser(mode, url string) error {
	switch strings.ToLower(mode) {
	case "none":
		return nil
	case "default":
		return exec.Command("cmd", "/c", "start", "", url).Start()
	}
	for _, exe := range candidateBrowsers() {
		if _, err := os.Stat(exe); err != nil {
			continue
		}
		cmd := exec.Command(exe, "--app="+url, "--window-size=1680,940")
		if err := cmd.Start(); err == nil {
			return nil
		}
	}
	return exec.Command("cmd", "/c", "start", "", url).Start()
}

func main() {
	port := flag.Int("port", 8123, "preferred local port (falls back to the next free one)")
	browser := flag.String("browser", "app", "how to open the game: app (Edge/Chrome window) | default | none")
	showVersion := flag.Bool("version", false, "print the build version and exit")
	flag.Parse()

	if *showVersion {
		fmt.Printf("Hrodic's Mafia 2D %s (built %s, %s %s/%s)\n",
			buildVersion, buildTime, runtime.Version(), runtime.GOOS, runtime.GOARCH)
		return
	}

	root, err := fs.Sub(payloadFS, "payload")
	if err != nil {
		log.Fatalf("embedded payload missing: %v", err)
	}
	files, bytesTotal := measure(root)

	ln, addr, err := listen(*port)
	if err != nil {
		log.Fatalf("%v", err)
	}

	url := "http://" + addr + "/"
	handler := &staticHandler{root: root, built: buildStamp(), info: buildInfo{
		Version: buildVersion,
		Built:   buildTime,
		Go:      runtime.Version(),
		GOOS:    runtime.GOOS,
		GOARCH:  runtime.GOARCH,
		Files:   files,
		Bytes:   bytesTotal,
	}}

	fmt.Println()
	fmt.Printf("  Hrodic's Mafia 2D  %s\n", buildVersion)
	fmt.Printf("  built %s\n", buildTime)
	fmt.Printf("  %d embedded files, %.1f MB\n\n", files, float64(bytesTotal)/(1024*1024))
	fmt.Printf("  Playing at %s\n", url)
	fmt.Printf("  Close this window (or press Ctrl+C) to quit.\n\n")

	if err := openBrowser(*browser, url); err != nil {
		fmt.Printf("  Could not open a browser automatically: %v\n", err)
		fmt.Printf("  Open %s manually.\n", url)
	}

	srv := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt)
	go func() {
		<-stop
		fmt.Println("\n  Shutting down.")
		_ = srv.Close()
	}()

	if err := srv.Serve(ln); err != nil && err != http.ErrServerClosed {
		log.Fatalf("server error: %v", err)
	}
}
