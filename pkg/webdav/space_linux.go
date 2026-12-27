package webdav

import (
	"golang.org/x/sys/unix"
	"os"
)

func davTempSpaceAvailable(f *os.File) bool {
	var stat unix.Statfs_t
	// Leave room for the live database, logs and unrelated uploads.
	return unix.Fstatfs(int(f.Fd()), &stat) == nil && stat.Bavail*uint64(stat.Bsize) > 512<<20
}
