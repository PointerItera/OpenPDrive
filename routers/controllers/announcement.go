package controllers

import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/cloudreve/Cloudreve/v4/application/dependency"
	"github.com/cloudreve/Cloudreve/v4/inventory"
	"github.com/cloudreve/Cloudreve/v4/pkg/serializer"
	"github.com/cloudreve/Cloudreve/v4/service/announcement"
	"github.com/gin-gonic/gin"
)

type Announcements struct {
	mu    sync.Mutex
	store *announcement.Store
}

// One store per master router. A failed first migration can be retried.
func (a *Announcements) Init(c *gin.Context) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.store != nil {
		return
	}
	dep := dependency.FromContext(c)
	store, err := announcement.New(c, dep.DBClient(), dep.ConfigProvider().Database().Type)
	if err != nil {
		c.AbortWithStatusJSON(200, serializer.DBErr(c, "Failed to initialize announcements", err))
		return
	}
	a.store = store
}

func respondAnnouncement(c *gin.Context, data any, err error) {
	if c.Request.Context().Err() != nil {
		return
	}
	switch {
	case errors.Is(err, sql.ErrNoRows):
		c.JSON(200, serializer.ErrWithDetails(c, serializer.CodeNotFound, "Announcement not found", nil))
	case err != nil:
		c.JSON(200, serializer.DBErr(c, "Announcement operation failed", err))
	default:
		c.JSON(200, serializer.Response{Data: data})
	}
}

func (a *Announcements) Watch(c *gin.Context) {
	result, err := a.store.Watch(c.Request.Context(), inventory.UserFromContext(c).ID, c.Query("since"))
	respondAnnouncement(c, result, err)
}

func (a *Announcements) List(c *gin.Context) {
	page, err := strconv.Atoi(c.DefaultQuery("page", "1"))
	if err != nil || page < 1 || page > 1000000 {
		c.JSON(200, serializer.ParamErr(c, "Invalid page", nil))
		return
	}
	items, err := a.store.List(c, inventory.UserFromContext(c).ID, page)
	respondAnnouncement(c, gin.H{"items": items, "page_size": announcement.PageSize}, err)
}

func (a *Announcements) Publish(c *gin.Context) {
	var input struct {
		Title string `json:"title"`
		Body  string `json:"body"`
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 256<<10)
	err := c.ShouldBindJSON(&input)
	title, body := strings.TrimSpace(input.Title), strings.TrimSpace(input.Body)
	if err != nil || title == "" || body == "" || strings.ContainsAny(title, "\r\n\x00") || strings.ContainsRune(body, 0) || utf8.RuneCountInString(title) > 120 || utf8.RuneCountInString(body) > 20000 {
		c.JSON(200, serializer.ParamErr(c, "Invalid announcement title or content", nil))
		return
	}
	respondAnnouncement(c, nil, a.store.Publish(c, inventory.UserFromContext(c).ID, title, body))
}

func announcementID(c *gin.Context) (int64, bool) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		c.JSON(200, serializer.ParamErr(c, "Invalid announcement ID", nil))
		return 0, false
	}
	return id, true
}

func (a *Announcements) Detail(c *gin.Context) {
	if id, ok := announcementID(c); ok {
		result, err := a.store.Detail(c, id)
		respondAnnouncement(c, result, err)
	}
}
func (a *Announcements) Read(c *gin.Context) {
	if id, ok := announcementID(c); ok {
		respondAnnouncement(c, nil, a.store.MarkRead(c, inventory.UserFromContext(c).ID, id))
	}
}
func (a *Announcements) Withdraw(c *gin.Context) {
	if id, ok := announcementID(c); ok {
		respondAnnouncement(c, nil, a.store.Withdraw(c, id))
	}
}
