package webdav

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
)

func TestUnknownSizePut(t *testing.T) {
	for _, tt := range []struct {
		name, hint, content string
		quota               int64
		status              int
	}{
		{"chunked", "", "abc", 3, 0},
		{"empty", "", "", 0, 0},
		{"quota", "", "abcd", 3, 507},
		{"expected", "3", "abc", 4, 0},
		{"short", "4", "abc", 5, 400},
		{"truncated hint", "2", "abc", 5, 400},
		{"bad hint", "-1", "abc", 5, 400},
	} {
		t.Run(tt.name, func(t *testing.T) {
			dir := t.TempDir()
			r := httptest.NewRequest(http.MethodPut, "/dav/abc", bytes.NewBufferString(tt.content))
			r.ContentLength = -1
			r.Header.Set("X-Expected-Entity-Length", tt.hint)
			file, size, cleanup, err := spoolDAVBody(r, dir, tt.quota)
			if tt.status != 0 {
				if err == nil || purposeStatusCodeFromError(err) != tt.status {
					t.Fatalf("error=%v", err)
				}
			} else {
				if err != nil {
					t.Fatal(err)
				}
				data, err := io.ReadAll(file)
				cleanup()
				if err != nil || string(data) != tt.content || size != int64(len(data)) {
					t.Fatalf("size=%v, content=%q, err=%v", size, data, err)
				}
			}
			if left, err := os.ReadDir(dir); err != nil || len(left) != 0 {
				t.Fatal("temporary file leaked", err)
			}
		})
	}
}
