// Package vaultfolder reads the notes and pictures of an Obsidian vault kept
// beside the host. It never writes, and never reads outside the folder.
package vaultfolder

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"strings"
)

const (
	maximumFiles           = 20_000
	maximumPropertiesBytes = 16 << 10
	maximumListingBytes    = 8 << 20
	maximumNoteBytes       = 2 << 20
	maximumPictureBytes    = 20 << 20
)

var (
	// ErrUnavailable means the folder cannot be read at all.
	ErrUnavailable = errors.New("vault folder is unavailable")
	ErrNotFound    = errors.New("vault file was not found")
	ErrTooLarge    = errors.New("vault exceeds the supported size")
)

// File is one note or picture. Properties is a note's YAML block, without its
// fences, so a client can recognise notes without fetching each one.
type File struct {
	Path       string `json:"path"`
	Size       int64  `json:"size"`
	Properties string `json:"properties,omitempty"`
}

// Folder is a vault's directory. It is opened for each request, so it may
// appear, move or be synchronized while the host runs.
type Folder struct{ Directory string }

// List returns the vault's notes and pictures in path order. Hidden folders
// (Obsidian's own settings and trash) and links are left out.
func (folder Folder) List(ctx context.Context) ([]File, error) {
	root, err := folder.open()
	if err != nil {
		return nil, err
	}
	defer root.Close()
	files := []File{}
	listed := 0
	err = fs.WalkDir(root.FS(), ".", func(name string, entry fs.DirEntry, walkErr error) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if walkErr != nil {
			// A synchronized folder changes while it is read.
			if name != "." && errors.Is(walkErr, fs.ErrNotExist) {
				return nil
			}
			return walkErr
		}
		if name != "." && strings.HasPrefix(entry.Name(), ".") {
			if entry.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		limit := sizeLimit(name)
		if !entry.Type().IsRegular() || limit == 0 {
			return nil
		}
		info, err := entry.Info()
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		if err != nil {
			return err
		}
		if info.Size() > limit {
			return nil
		}
		file := File{Path: name, Size: info.Size()}
		if isNote(name) {
			if file.Properties, err = readProperties(root, name); errors.Is(err, fs.ErrNotExist) {
				return nil
			} else if err != nil {
				return err
			}
		}
		listed += len(file.Path) + len(file.Properties)
		if len(files) >= maximumFiles || listed > maximumListingBytes {
			return ErrTooLarge
		}
		files = append(files, file)
		return nil
	})
	if err != nil {
		if errors.Is(err, ErrTooLarge) || ctx.Err() != nil {
			return nil, err
		}
		return nil, fmt.Errorf("%w: %w", ErrUnavailable, err)
	}
	return files, nil
}

// Read returns one listed file's content.
func (folder Folder) Read(name string) ([]byte, error) {
	limit := sizeLimit(name)
	if limit == 0 || !fs.ValidPath(name) || strings.ContainsAny(name, "\\:\x00") {
		return nil, ErrNotFound
	}
	for part := range strings.SplitSeq(name, "/") {
		if strings.HasPrefix(part, ".") {
			return nil, ErrNotFound
		}
	}
	root, err := folder.open()
	if err != nil {
		return nil, err
	}
	defer root.Close()
	info, err := root.Lstat(name)
	if err != nil || !info.Mode().IsRegular() {
		return nil, ErrNotFound
	}
	file, err := root.Open(name)
	if err != nil {
		return nil, ErrNotFound
	}
	defer file.Close()
	body, err := io.ReadAll(io.LimitReader(file, limit+1))
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrUnavailable, err)
	}
	if int64(len(body)) > limit {
		return nil, ErrTooLarge
	}
	return body, nil
}

func (folder Folder) open() (*os.Root, error) {
	root, err := os.OpenRoot(folder.Directory)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrUnavailable, err)
	}
	return root, nil
}

func isNote(name string) bool { return strings.EqualFold(path.Ext(name), ".md") }

// sizeLimit is zero for a file type the site has no use for.
func sizeLimit(name string) int64 {
	switch strings.ToLower(path.Ext(name)) {
	case ".md":
		return maximumNoteBytes
	case ".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg":
		return maximumPictureBytes
	}
	return 0
}

func readProperties(root *os.Root, name string) (string, error) {
	file, err := root.Open(name)
	if err != nil {
		return "", err
	}
	defer file.Close()
	head, err := io.ReadAll(io.LimitReader(file, maximumPropertiesBytes))
	if err != nil {
		return "", err
	}
	return properties(head), nil
}

func properties(head []byte) string {
	head = bytes.ReplaceAll(bytes.TrimPrefix(head, []byte("\ufeff")), []byte("\r\n"), []byte("\n"))
	block, opened := bytes.CutPrefix(head, []byte("---\n"))
	if !opened {
		return ""
	}
	end := bytes.Index(append([]byte("\n"), block...), []byte("\n---"))
	if end < 0 {
		return ""
	}
	return strings.ToValidUTF8(string(block[:max(end-1, 0)]), "\ufffd")
}
