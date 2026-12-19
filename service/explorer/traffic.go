package explorer

import (
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/cloudreve/Cloudreve/v4/inventory/operations"
	"github.com/cloudreve/Cloudreve/v4/pkg/filemanager/manager/entitysource"
	"github.com/gin-gonic/gin"
)

// ServeContent has resolved preconditions and range length before WriteHeader.
// Keep the underlying writer private so io.Copy cannot skip accounting via ReadFrom.
type trafficWriter struct {
	http.ResponseWriter
	ctx               context.Context
	store             operations.Store
	uid               int
	reserved, written int64
	denied, started   bool
}

// Do not open a remote object after a denied reservation.
type meteredReader struct {
	io.ReadSeeker
	writer *trafficWriter
}

func (r meteredReader) Read(p []byte) (int, error) {
	if r.writer.denied {
		return 0, io.ErrClosedPipe
	}
	return r.ReadSeeker.Read(p)
}

func (w *trafficWriter) WriteHeader(code int) {
	if w.started {
		return
	}
	w.started = true
	if code == 200 || code == 206 {
		n, err := strconv.ParseInt(w.Header().Get("Content-Length"), 10, 64)
		if err == nil && n > 0 {
			err = w.store.ReserveTraffic(w.ctx, w.uid, n)
		}
		if err != nil || n < 0 {
			w.denied = true
			for _, k := range []string{"Content-Length", "Content-Range", "Content-Disposition", "Content-Type", "Etag", "Accept-Ranges"} {
				w.Header().Del(k)
			}
			if errors.Is(err, operations.ErrConflict) {
				http.Error(w.ResponseWriter, "发布者直链流量不足", http.StatusPaymentRequired)
			} else {
				http.Error(w.ResponseWriter, "流量服务暂不可用", 503)
			}
			return
		}
		w.reserved = n
	}
	w.ResponseWriter.WriteHeader(code)
}
func (w *trafficWriter) Write(p []byte) (int, error) {
	if !w.started {
		w.WriteHeader(200)
	}
	if w.denied {
		return 0, io.ErrClosedPipe
	}
	n, e := w.ResponseWriter.Write(p)
	w.written += int64(n)
	return n, e
}
func (w *trafficWriter) settle() error {
	if w.reserved <= w.written {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return w.store.ReleaseTraffic(ctx, w.uid, w.reserved-w.written)
}

func ServePublished(c *gin.Context, s operations.Store, uid int, src entitysource.EntitySource, name string, download, meter bool) {
	h := c.Writer.Header()
	h.Set("Cache-Control", "private, no-store")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "sandbox; default-src 'none'")
	h.Set("ETag", fmt.Sprintf("\"opd-%d\"", src.Entity().ID()))
	if download {
		h.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	}
	typ := mime.TypeByExtension(filepath.Ext(name))
	if typ == "" || download {
		typ = "application/octet-stream"
	}
	h.Set("Content-Type", typ)
	if strings.Contains(c.GetHeader("Range"), ",") {
		c.AbortWithStatus(416)
		return
	}
	var dst http.ResponseWriter = c.Writer
	var content io.ReadSeeker = src
	if meter && c.Request.Method != http.MethodHead {
		w := &trafficWriter{ResponseWriter: dst, store: s, uid: uid, ctx: c.Request.Context()}
		defer func() {
			if err := w.settle(); err != nil {
				_ = c.Error(fmt.Errorf("release traffic uid=%d bytes=%d: %w", uid, w.reserved-w.written, err))
			}
		}()
		dst = w
		content = meteredReader{ReadSeeker: src, writer: w}
	}
	http.ServeContent(dst, c.Request, name, time.Time{}, content)
}
