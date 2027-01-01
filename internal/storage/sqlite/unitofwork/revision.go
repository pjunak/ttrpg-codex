package unitofwork

import (
	"database/sql"
	"errors"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Version is the revision a store keeps for a record even after it is deleted,
// so that a deleted ID never restarts at the first revision.
type Version struct {
	Revision int64
	Deleted  bool
	Known    bool
}

// ErrInvalidVersion reports a stored version no store could have written.
var ErrInvalidVersion = errors.New("stored record version is invalid")

// ScanVersion reads a version from a row of its revision and deleted columns;
// no row means the record never existed.
func ScanVersion(row *sql.Row) (Version, error) {
	version, deleted := Version{Known: true}, 0
	err := row.Scan(&version.Revision, &deleted)
	if errors.Is(err, sql.ErrNoRows) {
		return Version{}, nil
	}
	if err != nil {
		return Version{}, err
	}
	if version.Revision < 1 || deleted != 0 && deleted != 1 {
		return Version{}, ErrInvalidVersion
	}
	version.Deleted = deleted == 1
	return version, nil
}

// Agrees reports whether the stored record matches its version: an existing
// record has a live version with the same revision, a missing one has none or
// a deleted one.
func (version Version) Agrees(found bool, revision int64) bool {
	if found {
		return version.Known && !version.Deleted && version.Revision == revision
	}
	return !version.Known || version.Deleted
}

// ValidActorID reports whether value can be recorded as the author of a commit.
func ValidActorID(value string) bool {
	return value != "" && len(value) <= 200 && utf8.ValidString(value) &&
		strings.TrimSpace(value) == value && !strings.ContainsFunc(value, unicode.IsControl)
}
