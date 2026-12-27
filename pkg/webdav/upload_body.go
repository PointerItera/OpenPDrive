package webdav

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"strconv"

	"github.com/cloudreve/Cloudreve/v4/pkg/filemanager/fs"
	"github.com/cloudreve/Cloudreve/v4/pkg/serializer"
)

var (
	errInvalidDAVBody = errors.New("invalid WebDAV upload body")
	errDAVTempSpace   = errors.New("WebDAV temporary storage unavailable")
)

// A chunked PUT has no size to reserve. Measure it before creating an entity
// rather than handing the storage driver a zero-length reader.
func spoolDAVBody(r *http.Request, dir string, available int64) (*os.File, int64, func(), error) {
	expected := int64(-1)
	if hint := r.Header.Get("X-Expected-Entity-Length"); hint != "" {
		n, err := strconv.ParseInt(hint, 10, 64)
		if err != nil || n < 0 {
			return nil, 0, nil, errInvalidDAVBody
		}
		if n > available {
			return nil, 0, nil, fs.ErrInsufficientCapacity
		}
		expected = n
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, 0, nil, errDAVTempSpace
	}
	f, err := os.CreateTemp(dir, "dav-put-*")
	if err != nil {
		return nil, 0, nil, errDAVTempSpace
	}
	cleanup := func() {
		_ = f.Close()
		_ = os.Remove(f.Name())
	}
	n, err := io.Copy(&davTempWriter{File: f}, http.MaxBytesReader(nil, r.Body, available))
	if err != nil {
		cleanup()
		var tooBig *http.MaxBytesError
		var fileErr *os.PathError
		switch {
		case errors.As(err, &tooBig):
			return nil, 0, nil, fs.ErrInsufficientCapacity
		case errors.Is(err, errDAVTempSpace), errors.As(err, &fileErr):
			return nil, 0, nil, errDAVTempSpace
		default:
			return nil, 0, nil, errInvalidDAVBody
		}
	}
	if expected >= 0 && n != expected {
		cleanup()
		return nil, 0, nil, errInvalidDAVBody
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		cleanup()
		return nil, 0, nil, errDAVTempSpace
	}
	return f, n, cleanup, nil
}

// Check the shared scratch volume as the stream grows, including concurrent PUTs.
type davTempWriter struct {
	File       *os.File
	untilCheck int
}

func (w *davTempWriter) Write(p []byte) (int, error) {
	if w.untilCheck < len(p) {
		if !davTempSpaceAvailable(w.File) {
			return 0, errDAVTempSpace
		}
		w.untilCheck = 8 << 20
	}
	w.untilCheck -= len(p)
	return w.File.Write(p)
}

// Keep user paths, upstream URLs and authorization parameters out of logs.
func davFailure(err error) string {
	var network net.Error
	var upstream interface{ StatusCode() int }
	var app serializer.AppError
	var storage interface{ Code() string }
	switch {
	case errors.Is(err, context.Canceled):
		return "client_disconnected"
	case errors.Is(err, io.ErrUnexpectedEOF):
		return "short_body"
	case errors.As(err, &network) && network.Timeout():
		return "timeout"
	case errors.As(err, &upstream):
		return fmt.Sprintf("upstream_%d", upstream.StatusCode())
	case errors.As(err, &storage):
		switch code := storage.Code(); code {
		case "RequestCanceled", "RequestError", "MultipartUpload", "RequestTimeout", "SlowDown":
			return code
		}
		return "storage_error"
	case errors.As(err, &app):
		return fmt.Sprintf("application_%d", app.Code)
	default:
		return fmt.Sprintf("%T", err)
	}
}
