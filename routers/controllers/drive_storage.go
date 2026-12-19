package controllers

import (
	"context"
	"github.com/cloudreve/Cloudreve/v4/application/dependency"
	"github.com/cloudreve/Cloudreve/v4/inventory"
	"github.com/cloudreve/Cloudreve/v4/inventory/operations"
	"github.com/cloudreve/Cloudreve/v4/inventory/types"
	"github.com/cloudreve/Cloudreve/v4/pkg/filemanager/fs"
	"github.com/cloudreve/Cloudreve/v4/pkg/filemanager/fs/dbfs"
	"github.com/cloudreve/Cloudreve/v4/pkg/filemanager/manager"
	"github.com/cloudreve/Cloudreve/v4/pkg/hashid"
	"github.com/gin-gonic/gin"
)

func DriveStorage(admin bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		s := opsStore(c)
		u := inventory.UserFromContext(c)
		group := u.GroupUsers
		groups := []gin.H{}
		if admin {
			gs, e := s.DB.Group.Query().All(c)
			if e != nil {
				driveResult(c, nil, e)
				return
			}
			for _, g := range gs {
				p, e := s.Pool(c, g.ID)
				if e != nil {
					driveResult(c, nil, e)
					return
				}
				groups = append(groups, gin.H{"id": g.ID, "name": g.Name, "pool": p})
			}
		}
		pool, e := s.Pool(c, group)
		if e != nil {
			driveResult(c, nil, e)
			return
		}
		all, e := s.DB.StoragePolicy.Query().All(c)
		if e != nil {
			driveResult(c, nil, e)
			return
		}
		policies := []gin.H{}
		allowed := map[int]bool{}
		for _, p := range all {
			ok := admin
			for _, w := range pool {
				if w.ID == p.ID && w.Weight > 0 {
					ok = true
				}
			}
			if ok {
				policies = append(policies, gin.H{"name": p.Name, "id": p.ID, "type": p.Type})
				allowed[p.ID] = true
			}
		}
		if c.Request.Method == "GET" {
			pins, e := s.Pins(c, u.ID)
			driveResult(c, gin.H{"groups": groups, "policies": policies, "pins": pins}, e)
			return
		}
		if admin {
			var x struct {
				Group int
				Pool  []operations.Weight
			}
			if !opsInput(c, &x) {
				return
			}
			if _, e = s.DB.Group.Get(c, x.Group); e != nil {
				driveFail(c, "用户组不存在")
				return
			}
			for _, w := range x.Pool {
				if !allowed[w.ID] || w.Weight < 1 || w.Weight > 1000 {
					driveFail(c, "请选择有效的策略和 1 至 1000 的权重")
					return
				}
				delete(allowed, w.ID)
			}
			driveResult(c, nil, s.SetPool(c, x.Group, x.Pool))
			return
		}
		var v operations.Location
		if !opsInput(c, &v) {
			return
		}
		if v.Policy == 0 {
			driveResult(c, nil, s.Pin(c, u.ID, v))
			return
		}
		if !allowed[v.Policy] {
			driveFail(c, "当前组未开放该策略")
			return
		}
		uri, e := myPath(v.Path)
		if e != nil {
			driveResult(c, nil, e)
			return
		}
		m := manager.NewFileManager(dependency.FromContext(c), u)
		defer m.Recycle()
		f, e := checked(c, m, uri, u.ID)
		if c.Query("move") == "1" {
			if e != nil || f.Type() != types.FileTypeFile || f.PrimaryEntityID() == 0 {
				driveFail(c, "请指定要迁移的已有文件")
				return
			}
			src, err := m.GetEntitySource(c, f.PrimaryEntityID())
			if err != nil {
				driveFail(c, "无法读取文件")
				return
			}
			defer src.Close()
			if src.Entity().PolicyID() == v.Policy {
				driveFail(c, "文件已在这个存储位置")
				return
			}
			ctx := context.WithValue(c, dbfs.DriveTarget{}, v.Policy)
			old := hashid.EncodeEntityID(dependency.FromContext(c).HashIDEncoder(), f.PrimaryEntityID())
			_, err = m.Update(ctx, &fs.UploadRequest{File: src, Props: &fs.UploadProps{Uri: uri, Size: f.Size(), PreviousVersion: old}})
			driveResult(c, nil, err)
			return
		}
		if e != nil || f.Type() != types.FileTypeFolder {
			driveFail(c, "请指定现有文件夹")
			return
		}
		v.Path = uri.Path()
		v.ID = f.ID()
		driveResult(c, nil, s.Pin(c, u.ID, v))
	}
}
