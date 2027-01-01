package httpapi

import (
	"net/http"
)

func (s *server) packageStorage(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.URL.RawQuery != "" {
		writeAPIError(w, 400, "INVALID_REQUEST", "query parameters are not supported")
		return
	}
	result, err := s.addonLifecycle.PackageStorage(r.Context())
	if err != nil {
		s.writeLifecycleError(w, r, err)
		return
	}
	writeJSON(w, 200, result)
}
