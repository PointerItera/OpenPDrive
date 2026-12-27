//go:build !linux

package webdav

import "os"

// On other platforms quota checks and write errors still apply.
func davTempSpaceAvailable(*os.File) bool { return true }
