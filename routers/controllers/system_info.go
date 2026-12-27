package controllers

import (
	"github.com/cloudreve/Cloudreve/v4/application/constants"
	"github.com/cloudreve/Cloudreve/v4/application/dependency"
	"github.com/cloudreve/Cloudreve/v4/pkg/util"
	"github.com/gin-gonic/gin"
	"os"
	"runtime"
)

func SystemInfo(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	db := dependency.FromContext(c).ConfigProvider().Database().Type
	var outstanding int
	err := opsStore(c).One(c, "SELECT COUNT(*) FROM disk_orders WHERE state IN ('pending','awaiting','review')", []any{}, &outstanding)
	if err != nil {
		opsResult(c, nil, err)
		return
	}
	_, container := os.Stat("/.dockerenv")
	opsResult(c, gin.H{"version": constants.ProductRelease, "backend": constants.BackendVersion, "os": runtime.GOOS, "arch": runtime.GOARCH, "database": db, "custom": util.Exists(util.DataPath("statics")), "container": container == nil, "outstanding": outstanding}, nil)
}
