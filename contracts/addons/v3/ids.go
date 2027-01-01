package addonv3

import (
	"path"
	"strings"
	"unicode"
)

// MaxAddonIDLength is the manifest schema's limit for an add-on ID, in bytes.
const MaxAddonIDLength = 80

// ValidAddonID reports whether value is an add-on ID the manifest schema
// accepts: lowercase letters and digits in words joined by single hyphens,
// starting with a letter, at most MaxAddonIDLength bytes.
func ValidAddonID(value string) bool {
	if len(value) == 0 || len(value) > MaxAddonIDLength || value[0] < 'a' || value[0] > 'z' {
		return false
	}
	hyphen := false
	for index := 1; index < len(value); index++ {
		character := value[index]
		switch {
		case character >= 'a' && character <= 'z' || character >= '0' && character <= '9':
			hyphen = false
		case character == '-' && !hyphen:
			hyphen = true
		default:
			return false
		}
	}
	return !hyphen
}

// ValidSHA256 reports whether value is a lowercase hexadecimal SHA-256 digest,
// the form of generation IDs, review fingerprints and content addresses.
func ValidSHA256(value string) bool {
	if len(value) != 64 {
		return false
	}
	for _, character := range []byte(value) {
		if (character < '0' || character > '9') && (character < 'a' || character > 'f') {
			return false
		}
	}
	return true
}

// ValidPackagePath reports whether value names a file inside a package: a
// clean relative path with forward slashes, no drive letter and no control
// characters, at most 500 bytes.
func ValidPackagePath(value string) bool {
	if value == "" || len(value) > 500 || strings.Contains(value, "\\") || strings.HasPrefix(value, "/") ||
		strings.ContainsFunc(value, unicode.IsControl) || path.Clean(value) != value {
		return false
	}
	first, _, _ := strings.Cut(value, "/")
	return !strings.Contains(first, ":") && value != "." && value != ".." && !strings.HasPrefix(value, "../")
}
