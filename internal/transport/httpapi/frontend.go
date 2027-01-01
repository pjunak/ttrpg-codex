package httpapi

import (
	"bytes"
	"fmt"
	"io/fs"
	"net/http"
	"strings"
	"time"
)

func newFrontendHandler(files fs.FS) (http.Handler, error) {
	if files == nil {
		return nil, nil
	}
	index, err := fs.ReadFile(files, "index.html")
	if err != nil {
		return nil, fmt.Errorf("read frontend index: %w", err)
	}
	compressed, err := compressFrontendAssets(files)
	if err != nil {
		return nil, fmt.Errorf("prepare frontend assets: %w", err)
	}
	assets := http.FileServerFS(files)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasPrefix(r.URL.Path, "/api/"):
			// API requests that matched no route, such as a GET to a POST-only
			// endpoint, stay errors instead of receiving the app.
			http.NotFound(w, r)
		case strings.HasPrefix(r.URL.Path, "/assets/"):
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			if asset, exists := compressed[r.URL.Path]; exists {
				w.Header().Add("Vary", "Accept-Encoding")
				// Byte ranges continue to address the original asset representation.
				useGzip, acceptable := negotiateGzip(r, r.Header.Get("Range") == "")
				if !acceptable {
					w.Header().Set("Cache-Control", "no-store")
					http.Error(w, "no acceptable asset encoding", http.StatusNotAcceptable)
					return
				}
				if useGzip {
					asset.serve(w, r)
					return
				}
			}
			assets.ServeHTTP(w, r)
		case r.URL.Path == "/logo.svg" || strings.HasPrefix(r.URL.Path, "/icons-defaults/"):
			name := strings.TrimPrefix(r.URL.Path, "/")
			info, err := fs.Stat(files, name)
			if !strings.HasSuffix(name, ".svg") || err != nil || !info.Mode().IsRegular() {
				http.NotFound(w, r)
				return
			}
			// The default logo and marker filenames are stable across builds,
			// unlike hashed assets, so favicons and catalogs can link them.
			w.Header().Set("Cache-Control", "no-cache")
			assets.ServeHTTP(w, r)
		case r.URL.Path == "/ATTRIBUTIONS.md":
			// Browsers show plain text but download Markdown.
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			w.Header().Set("Cache-Control", "no-cache")
			assets.ServeHTTP(w, r)
		default:
			// Every other path is a page of the browser app, which routes it.
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Header().Set("Cache-Control", "no-cache")
			http.ServeContent(w, r, "index.html", time.Time{}, bytes.NewReader(index))
		}
	}), nil
}
