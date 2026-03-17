package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
)

type config struct {
	addr          string
	publicDir     string
	uploadSubdir  string
	maxUploadMB   int64
	maxUploadSize int64
}

type listedFile struct {
	Name    string `json:"name"`
	Size    int64  `json:"size"`
	ModTime string `json:"modTime"`
	URL     string `json:"url"`
}

type uploadResponse struct {
	Uploaded []listedFile `json:"uploaded"`
}

type deleteResponse struct {
	Deleted string `json:"deleted"`
}

func main() {
	var cfg config
	flag.StringVar(&cfg.addr, "addr", ":8080", "listen address, e.g. :8080 or 0.0.0.0:8080")
	flag.StringVar(&cfg.publicDir, "public", "./public", "static directory to serve")
	flag.StringVar(&cfg.uploadSubdir, "uploads", "uploads", "upload directory under -public")
	flag.Int64Var(&cfg.maxUploadMB, "max-upload-mb", 2048, "max upload size (MB) per request")
	flag.Parse()

	cfg.maxUploadSize = cfg.maxUploadMB * 1024 * 1024

	if err := validateUploadSubdir(cfg.uploadSubdir); err != nil {
		log.Fatalf("invalid -uploads: %v", err)
	}

	uploadDir := filepath.Join(cfg.publicDir, cfg.uploadSubdir)
	if err := os.MkdirAll(uploadDir, 0o755); err != nil {
		log.Fatalf("create upload dir: %v", err)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		_, _ = w.Write([]byte("ok\n"))
	})
	mux.HandleFunc("GET /api/list", func(w http.ResponseWriter, _ *http.Request) {
		files, err := listFiles(uploadDir, cfg.uploadSubdir)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, files)
	})
	mux.HandleFunc("POST /api/upload", func(w http.ResponseWriter, r *http.Request) {
		uploaded, err := handleUpload(w, r, uploadDir, cfg.uploadSubdir, cfg.maxUploadSize)
		if err != nil {
			var statusErr httpStatusError
			if errors.As(err, &statusErr) {
				http.Error(w, statusErr.Error(), statusErr.StatusCode)
				return
			}
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, uploadResponse{Uploaded: uploaded})
	})
	mux.HandleFunc("DELETE /api/file/{name}", func(w http.ResponseWriter, r *http.Request) {
		name, err := validateRequestedFilename(r.PathValue("name"))
		if err != nil {
			var statusErr httpStatusError
			if errors.As(err, &statusErr) {
				http.Error(w, statusErr.Error(), statusErr.StatusCode)
				return
			}
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}

		fullPath := filepath.Join(uploadDir, name)
		info, statErr := os.Stat(fullPath)
		if errors.Is(statErr, os.ErrNotExist) {
			http.Error(w, "file not found", http.StatusNotFound)
			return
		}
		if statErr != nil {
			http.Error(w, statErr.Error(), http.StatusInternalServerError)
			return
		}
		if info.IsDir() {
			http.Error(w, "cannot delete directory", http.StatusBadRequest)
			return
		}
		if err := os.Remove(fullPath); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}

		writeJSON(w, deleteResponse{Deleted: name})
	})

	fileServer := http.FileServer(http.Dir(cfg.publicDir))
	mux.Handle("/", fileServer)

	server := &http.Server{
		Addr:    cfg.addr,
		Handler: withAccessLog(mux),
	}

	log.Printf("LAN Share listening on http://%s", cfg.addr)
	log.Printf("Upload dir: %s", uploadDir)
	log.Fatal(server.ListenAndServe())
}

type httpStatusError struct {
	StatusCode int
	Message    string
}

func (e httpStatusError) Error() string {
	if e.Message == "" {
		return http.StatusText(e.StatusCode)
	}
	return e.Message
}

func withAccessLog(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		next.ServeHTTP(w, r)
		log.Printf("%s %s %s (%s)", r.RemoteAddr, r.Method, r.URL.Path, time.Since(start).Truncate(time.Millisecond))
	})
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	_ = enc.Encode(v)
}

func validateUploadSubdir(subdir string) error {
	if subdir == "" || subdir == "." {
		return fmt.Errorf("must be a non-empty relative folder name")
	}
	if strings.HasPrefix(subdir, "/") || strings.Contains(subdir, "\\") {
		return fmt.Errorf("must be a relative path without leading slash")
	}
	clean := path.Clean("/" + subdir)
	if clean == "/" || strings.HasPrefix(clean, "/../") {
		return fmt.Errorf("path traversal not allowed")
	}
	if strings.Contains(subdir, "\x00") {
		return fmt.Errorf("invalid character")
	}
	return nil
}

func listFiles(uploadDir, uploadSubdir string) ([]listedFile, error) {
	entries, err := os.ReadDir(uploadDir)
	if err != nil {
		return nil, err
	}

	files := make([]listedFile, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			return nil, err
		}
		name := entry.Name()
		files = append(files, listedFile{
			Name:    name,
			Size:    info.Size(),
			ModTime: info.ModTime().UTC().Format(time.RFC3339),
			URL:     "/" + path.Join(uploadSubdir, url.PathEscape(name)),
		})
	}

	sort.Slice(files, func(i, j int) bool {
		if files[i].ModTime == files[j].ModTime {
			return files[i].Name < files[j].Name
		}
		return files[i].ModTime > files[j].ModTime
	})
	return files, nil
}

func handleUpload(w http.ResponseWriter, r *http.Request, uploadDir, uploadSubdir string, maxBytes int64) ([]listedFile, error) {
	if ct := r.Header.Get("Content-Type"); !strings.HasPrefix(ct, "multipart/form-data") {
		return nil, httpStatusError{StatusCode: http.StatusBadRequest, Message: "Content-Type must be multipart/form-data"}
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxBytes)
	mr, err := r.MultipartReader()
	if err != nil {
		return nil, httpStatusError{StatusCode: http.StatusBadRequest, Message: "invalid multipart request"}
	}

	var uploaded []listedFile
	for {
		part, err := mr.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, err
		}

		filename := part.FileName()
		if filename == "" {
			_, _ = io.Copy(io.Discard, part)
			_ = part.Close()
			continue
		}

		safeName := sanitizeFilename(filename)
		finalName, finalPath, err := nextAvailablePath(uploadDir, safeName)
		if err != nil {
			_ = part.Close()
			return nil, err
		}

		tmpFile, err := os.CreateTemp(uploadDir, ".upload-*")
		if err != nil {
			_ = part.Close()
			return nil, err
		}

		n, copyErr := io.Copy(tmpFile, part)
		closeErr := tmpFile.Close()
		_ = part.Close()

		if copyErr != nil {
			_ = os.Remove(tmpFile.Name())
			var maxErr *http.MaxBytesError
			if errors.As(copyErr, &maxErr) {
				return nil, httpStatusError{StatusCode: http.StatusRequestEntityTooLarge, Message: "upload too large"}
			}
			return nil, copyErr
		}
		if closeErr != nil {
			_ = os.Remove(tmpFile.Name())
			return nil, closeErr
		}

		if err := os.Rename(tmpFile.Name(), finalPath); err != nil {
			_ = os.Remove(tmpFile.Name())
			return nil, err
		}
		_ = os.Chmod(finalPath, 0o644)

		uploaded = append(uploaded, listedFile{
			Name:    finalName,
			Size:    n,
			ModTime: time.Now().UTC().Format(time.RFC3339),
			URL:     "/" + path.Join(uploadSubdir, url.PathEscape(finalName)),
		})
	}

	if len(uploaded) == 0 {
		return nil, httpStatusError{StatusCode: http.StatusBadRequest, Message: "no files uploaded"}
	}
	return uploaded, nil
}

func sanitizeFilename(name string) string {
	name = strings.TrimSpace(name)
	name = strings.ReplaceAll(name, "\\", "/")
	name = path.Base(name)
	name = strings.Map(func(r rune) rune {
		switch {
		case r == 0:
			return -1
		case r < 32 || r == 127:
			return -1
		case r == '/':
			return -1
		default:
			return r
		}
	}, name)
	name = strings.Trim(name, " .")
	if name == "" || name == "." {
		return "file"
	}
	name = truncateUTF8Bytes(name, 255)
	return name
}

func validateRequestedFilename(requested string) (string, error) {
	if requested == "" {
		return "", httpStatusError{StatusCode: http.StatusBadRequest, Message: "missing file name"}
	}
	if strings.Contains(requested, "\x00") {
		return "", httpStatusError{StatusCode: http.StatusBadRequest, Message: "invalid file name"}
	}
	safe := sanitizeFilename(requested)
	if safe != requested {
		return "", httpStatusError{StatusCode: http.StatusBadRequest, Message: "invalid file name"}
	}
	return requested, nil
}

func truncateUTF8Bytes(s string, maxBytes int) string {
	if len(s) <= maxBytes {
		return s
	}
	cut := 0
	for cut < len(s) {
		_, size := utf8.DecodeRuneInString(s[cut:])
		if size <= 0 {
			break
		}
		if cut+size > maxBytes {
			break
		}
		cut += size
	}
	if cut == 0 {
		return ""
	}
	return s[:cut]
}

func nextAvailablePath(dir, desiredName string) (finalName string, finalPath string, err error) {
	ext := filepath.Ext(desiredName)
	base := strings.TrimSuffix(desiredName, ext)
	if base == "" {
		base = "file"
	}

	for i := 0; i < 10_000; i++ {
		name := desiredName
		if i > 0 {
			name = fmt.Sprintf("%s_%d%s", base, i, ext)
		}
		p := filepath.Join(dir, name)
		_, statErr := os.Stat(p)
		if errors.Is(statErr, os.ErrNotExist) {
			return name, p, nil
		}
		if statErr != nil {
			return "", "", statErr
		}
	}
	return "", "", fmt.Errorf("too many name collisions for %q", desiredName)
}
