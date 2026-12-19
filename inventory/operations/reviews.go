package operations

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"
)

type ReviewItem struct {
	ID, Parent, Entity, Owner int
	Size                      int64
	Name                      string
	Folder                    bool
}
type Review struct {
	Root, Owner, Actor, Count   int
	Name, State, Reason, Digest string
	Revision                    int64
	Size                        int64
	Files                       []ReviewItem `json:",omitempty"`
}

// Review a snapshot of the published root, shared by all links to that root.
// Changes to descendants invalidate an approval without relying on parent timestamps.
func (s Store) Snapshot(ctx context.Context, root int, detail bool) (Review, error) {
	var v Review
	r, e := s.Rows(ctx, `WITH RECURSIVE tree AS (
 SELECT id,file_children,primary_entity,owner_id,name,size,type,is_symbolic FROM files WHERE id=?
 UNION ALL
 SELECT f.id,f.file_children,f.primary_entity,f.owner_id,f.name,f.size,f.type,f.is_symbolic FROM files f JOIN tree t ON f.file_children=t.id
 ) SELECT id,COALESCE(file_children,0),COALESCE(primary_entity,0),owner_id,name,size,type,is_symbolic FROM tree ORDER BY id`, root)
	if e != nil {
		return v, e
	}
	defer r.Close()
	h := sha256.New()
	var invalid bool
	for r.Next() {
		var f ReviewItem
		var kind int
		var symbolic bool
		if e = r.Scan(&f.ID, &f.Parent, &f.Entity, &f.Owner, &f.Name, &f.Size, &kind, &symbolic); e != nil {
			return v, e
		}
		f.Folder = kind != 0
		if v.Count == 0 {
			v.Owner = f.Owner
		}
		if symbolic || f.Owner != v.Owner || (!f.Folder && f.Entity <= 0) || f.Parent == 0 {
			invalid = true
		}
		if f.ID == root {
			v.Name = f.Name
			v.Root = root
		}
		if !f.Folder {
			v.Size += f.Size
		}
		v.Count++
		fmt.Fprintf(h, "%d/%d/%d/%d/%d/%d/%q\n", f.ID, f.Parent, f.Entity, f.Owner, f.Size, kind, f.Name)
		if detail {
			v.Files = append(v.Files, f)
		}
	}
	if e = r.Err(); e != nil {
		return v, e
	}
	if v.Root == 0 {
		return v, ErrConflict
	}
	v.Digest = fmt.Sprintf("%x", h.Sum(nil))
	var old string
	e = s.One(ctx, "SELECT digest,decision,reason,actor,revision FROM opd_reviews WHERE root_id=?", []any{root}, &old, &v.State, &v.Reason, &v.Actor, &v.Revision)
	if e != nil && !errors.Is(e, sql.ErrNoRows) {
		return v, e
	}
	if old != v.Digest {
		v.State = "pending"
		v.Reason = ""
		v.Actor = 0
	}
	if invalid {
		v.State = "blocked"
		v.Reason = "含未上传完成的文件、跨账号文件或符号链接"
		v.Files = nil
	}
	return v, nil
}

func (s Store) Approved(ctx context.Context, root, owner int) bool {
	v, e := s.Snapshot(ctx, root, false)
	return e == nil && v.Owner == owner && v.State == "approved"
}

// Only current published roots are inspectable in the moderation UI.
const publications = `SELECT DISTINCT f.id FROM files f JOIN (
 SELECT file_shares AS fid FROM shares WHERE deleted_at IS NULL AND (expires IS NULL OR expires>?) AND (remain_downloads IS NULL OR remain_downloads>0)
 UNION ALL SELECT file_id FROM direct_links WHERE deleted_at IS NULL
 UNION ALL SELECT root_id FROM opd_rooms WHERE member_id=0 AND access_mode='read' AND active=1 AND expires>?
 ) published ON f.id=published.fid WHERE f.file_children IS NOT NULL`

func (s Store) Published(ctx context.Context, root int) (Review, error) {
	now := time.Now()
	var id int
	e := s.One(ctx, publications+" AND f.id=?", []any{now, now.UnixMilli(), root}, &id)
	if e != nil {
		return Review{}, e
	}
	return s.Snapshot(ctx, id, true)
}

func (s Store) ReviewQueue(ctx context.Context, page int) ([]Review, error) {
	now := time.Now()
	q := publications
	args := []any{now, now.UnixMilli()}

	rows, e := s.Rows(ctx, q+" ORDER BY f.id DESC LIMIT 21 OFFSET ?", append(args, page*20)...)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	var ids []int
	for rows.Next() {
		var id int
		if e = rows.Scan(&id); e != nil {
			return nil, e
		}
		ids = append(ids, id)
	}
	if e = rows.Err(); e != nil {
		return nil, e
	}
	list := []Review{}
	for _, id := range ids {
		v, err := s.Snapshot(ctx, id, false)
		if errors.Is(err, ErrConflict) {
			continue
		}
		if err != nil {
			return nil, err
		}
		list = append(list, v)
	}
	return list, nil
}

func (s Store) Decide(ctx context.Context, actor int, input Review) error {
	reason := strings.TrimSpace(input.Reason)
	if actor <= 0 || input.Root <= 0 || (input.State != "approved" && input.State != "rejected" && input.State != "pending") || (input.State == "rejected" && reason == "") || utf8.RuneCountInString(reason) > 160 {
		return ErrConflict
	}
	if input.State != "rejected" {
		reason = ""
	}
	return s.Txn(ctx, func(t Store) error {
		v, e := t.Published(ctx, input.Root)
		if e != nil {
			return e
		}
		if v.Digest != input.Digest || v.Revision != input.Revision || v.State == "blocked" {
			return ErrConflict
		}
		if v.Revision == 0 {
			return t.exec(ctx, "INSERT INTO opd_reviews(root_id,digest,decision,reason,actor,revision) VALUES(?,?,?,?,?,1)", v.Root, v.Digest, input.State, reason, actor)
		}
		return t.exec(ctx, "UPDATE opd_reviews SET digest=?,decision=?,reason=?,actor=?,revision=revision+1 WHERE root_id=? AND revision=?", v.Digest, input.State, reason, actor, v.Root, v.Revision)
	})
}
