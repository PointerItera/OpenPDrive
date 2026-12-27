package manager

import (
	"archive/zip"
	"bytes"
	"context"
	"testing"

	"github.com/cloudreve/Cloudreve/v4/pkg/util"
	"github.com/mholt/archives"
)

func TestArchiveWindowsDirectoryMarkers(t *testing.T) {
	entries := []struct {
		name, contents, normalized string
		dir                        bool
	}{
		{`server\src\`, "", "server/src", true},
		{`server\src\main\`, "", "server/src/main", true},
		{`server\src\main\说明.txt`, "data", "server/src/main/说明.txt", false},
		{`server\src\空 文件夹\`, "", "server/src/空 文件夹", true},
		{`server\empty.txt`, "", "server/empty.txt", false},
		{"docs/", "", "docs", true},
		{"docs/note.txt", "hello", "docs/note.txt", false},
		{`data\`, "not empty", "data", false},
	}
	var buf bytes.Buffer
	w := zip.NewWriter(&buf)
	for _, e := range entries {
		entry, err := w.Create(e.name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = entry.Write([]byte(e.contents)); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	list, err := getZipFileList(ctx, bytes.NewReader(buf.Bytes()), int64(buf.Len()), nil)
	if err != nil || len(list) != len(entries) {
		t.Fatalf("preview: got %d entries, err %v", len(list), err)
	}
	i := 0
	err = (archives.Zip{}).Extract(ctx, bytes.NewReader(buf.Bytes()), func(_ context.Context, f archives.FileInfo) error {
		want, preview := entries[i], list[i]
		dir := IsArchiveDirectory(f.NameInArchive, f.FileInfo)
		if preview.Name != want.normalized || preview.IsDirectory != want.dir ||
			util.FormSlash(f.NameInArchive) != want.normalized || dir != want.dir {
			t.Errorf("%q: preview=%+v, extraction dir=%t, want %q dir=%t", want.name, preview, dir, want.normalized, want.dir)
		}
		i++
		return nil
	})
	if err != nil || i != len(entries) {
		t.Fatalf("extract: got %d entries, err %v", i, err)
	}
}
