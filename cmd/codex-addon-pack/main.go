// Command codex-addon-pack builds an add-on's package: it compiles the native
// worker for every platform the manifest names, collects the listed files with
// their checksums into dist/<id>-<version>.zip and inspects the result the way
// the host does. The same sources always give the same archive.
package main

import (
	"archive/zip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/pjunak/ttrpg-codex/contracts/addons/v3"
	"github.com/pjunak/ttrpg-codex/internal/addons/packageinspect"
)

const usage = `usage: codex-addon-pack [-root <add-on directory>] [-worker <package>] <file or directory>...

addon.json is always included. Build browser files before packing.`

func main() {
	os.Exit(run(context.Background(), os.Args[1:], os.Stdout, os.Stderr))
}

func run(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	flags := flag.NewFlagSet("codex-addon-pack", flag.ContinueOnError)
	flags.SetOutput(stderr)
	root := flags.String("root", ".", "the add-on's directory, which holds addon.json")
	worker := flags.String("worker", "./cmd/worker", "Go package of the native worker")
	if err := flags.Parse(args); err != nil {
		return 2
	}
	if flags.NArg() == 0 {
		fmt.Fprintln(stderr, usage)
		return 2
	}
	archive, err := pack(ctx, *root, *worker, flags.Args(), stderr)
	if err != nil {
		fmt.Fprintln(stderr, err)
		return 1
	}
	fmt.Fprintln(stdout, filepath.ToSlash(archive))
	return 0
}

type manifest struct {
	ID      string `json:"id"`
	Version string `json:"version"`
	Runtime struct {
		Worker struct {
			Entrypoints map[string]string `json:"entrypoints"`
		} `json:"worker"`
	} `json:"runtime"`
}

// pack returns the archive's path relative to root.
func pack(ctx context.Context, root, worker string, entries []string, log io.Writer) (string, error) {
	body, err := os.ReadFile(filepath.Join(root, "addon.json"))
	if err != nil {
		return "", err
	}
	var identity manifest
	if err := json.Unmarshal(body, &identity); err != nil {
		return "", fmt.Errorf("read addon.json: %w", err)
	}
	if !addonv3.ValidAddonID(identity.ID) || identity.Version == "" || !filepath.IsLocal(identity.Version) {
		return "", errors.New("addon.json needs a valid id and version")
	}
	archive := filepath.Join("dist", identity.ID+"-"+identity.Version+".zip")
	staging := filepath.Join(root, "dist", "package")
	if err := os.RemoveAll(staging); err != nil {
		return "", err
	}
	if err := os.MkdirAll(staging, 0o755); err != nil {
		return "", err
	}
	for _, entry := range append([]string{"addon.json"}, entries...) {
		if !filepath.IsLocal(entry) {
			return "", fmt.Errorf("%s is outside the add-on", entry)
		}
		if err := copyEntry(filepath.Join(root, entry), filepath.Join(staging, entry)); err != nil {
			return "", err
		}
	}
	executables := map[string]bool{}
	for platform, entrypoint := range identity.Runtime.Worker.Entrypoints {
		goos, goarch, ok := strings.Cut(platform, "-")
		if !ok || !filepath.IsLocal(entrypoint) {
			return "", fmt.Errorf("worker entry point %s is invalid", platform)
		}
		if err := buildWorker(ctx, root, worker, goos, goarch, filepath.Join(staging, entrypoint), log); err != nil {
			return "", err
		}
		executables[entrypoint] = goos != "windows"
	}
	if err := writeArchive(staging, filepath.Join(root, archive), executables); err != nil {
		return "", err
	}
	return archive, inspect(ctx, filepath.Join(root, archive))
}

func copyEntry(source, target string) error {
	return filepath.WalkDir(source, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		relative, err := filepath.Rel(source, path)
		if err != nil {
			return err
		}
		destination := filepath.Join(target, relative)
		if entry.IsDir() {
			return os.MkdirAll(destination, 0o755)
		}
		if !entry.Type().IsRegular() {
			return fmt.Errorf("%s is not a regular file", path)
		}
		body, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		if err := os.MkdirAll(filepath.Dir(destination), 0o755); err != nil {
			return err
		}
		return os.WriteFile(destination, body, 0o644)
	})
}

func buildWorker(ctx context.Context, root, worker, goos, goarch, output string, log io.Writer) error {
	absolute, err := filepath.Abs(output)
	if err != nil {
		return err
	}
	command := exec.CommandContext(ctx, "go", "build", "-trimpath", "-buildvcs=false", "-ldflags=-s -w -buildid=", "-o", absolute, worker)
	command.Dir = root
	// The last value of a repeated variable counts. `go tool -modfile` passes
	// its module file on, but the worker builds from the add-on's own go.mod.
	command.Env = append(os.Environ(), "CGO_ENABLED=0", "GOOS="+goos, "GOARCH="+goarch, "GOFLAGS=")
	command.Stdout, command.Stderr = log, log
	if err := command.Run(); err != nil {
		return fmt.Errorf("build the worker for %s-%s: %w", goos, goarch, err)
	}
	return nil
}

// writeArchive adds checksums.json for the staged files and zips them in name
// order with fixed times, so the archive depends on nothing but its content.
func writeArchive(staging, archive string, executables map[string]bool) error {
	files := map[string][]byte{}
	checksums := map[string]string{}
	err := filepath.WalkDir(staging, func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		relative, err := filepath.Rel(staging, path)
		if err != nil {
			return err
		}
		body, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		name, digest := filepath.ToSlash(relative), sha256.Sum256(body)
		files[name], checksums[name] = body, hex.EncodeToString(digest[:])
		return nil
	})
	if err != nil {
		return err
	}
	inventory, err := json.MarshalIndent(map[string]any{"algorithm": "sha256", "files": checksums}, "", "  ")
	if err != nil {
		return err
	}
	files["checksums.json"] = append(inventory, '\n')
	names := make([]string, 0, len(files))
	for name := range files {
		names = append(names, name)
	}
	slices.Sort(names)

	output, err := os.Create(archive)
	if err != nil {
		return err
	}
	defer output.Close()
	writer := zip.NewWriter(output)
	for _, name := range names {
		header := &zip.FileHeader{Name: name, Method: zip.Deflate, Modified: time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)}
		header.SetMode(0o644)
		if executables[name] {
			header.SetMode(0o755)
		}
		entry, err := writer.CreateHeader(header)
		if err != nil {
			return err
		}
		if _, err := entry.Write(files[name]); err != nil {
			return err
		}
	}
	if err := writer.Close(); err != nil {
		return err
	}
	return output.Close()
}

func inspect(ctx context.Context, archive string) error {
	inspector, err := packageinspect.New(packageinspect.DefaultLimits)
	if err != nil {
		return err
	}
	report, err := inspector.InspectFile(ctx, archive)
	if err != nil {
		return fmt.Errorf("the host would refuse this package: %w", err)
	}
	var issues []error
	for _, catalog := range report.Locales {
		for _, issue := range catalog.Issues {
			issues = append(issues, fmt.Errorf("message catalog %s: %s", catalog.Locale, issue))
		}
	}
	return errors.Join(issues...)
}
