package operations

import (
	"context"
	"fmt"
	"time"
)

type Room struct {
	ReviewState, ReviewReason      string
	Code, Title, Folder, Mode      string
	Owner, Member, Root, Remaining int
	Price, Expires                 int64
	Pinned                         bool
}

const roomFields = "code,title,folder,access_mode,owner_id,member_id,root_id,remaining,price,expires"

func (r *Room) columns() []any {
	return []any{&r.Code, &r.Title, &r.Folder, &r.Mode, &r.Owner, &r.Member, &r.Root, &r.Remaining, &r.Price, &r.Expires}
}
func (s Store) NewRoom(ctx context.Context, v Room) error {
	return s.exec(ctx, "INSERT INTO opd_rooms("+roomFields+",active,created_ms) VALUES(?,?,?,?,?,?,?,?,?,?,1,?)", v.Code, v.Title, v.Folder, v.Mode, v.Owner, v.Member, v.Root, v.Remaining, v.Price, v.Expires, time.Now().UnixMilli())
}
func (s Store) Rooms(ctx context.Context, uid int) ([]Room, error) {
	rows, e := s.Rows(ctx, "SELECT "+roomFields+", CASE WHEN code IN (SELECT payload FROM opd_prefs WHERE slot='featured') AND member_id=0 AND access_mode='read' AND price=0 THEN 1 ELSE 0 END AS pinned FROM opd_rooms WHERE active=1 AND (owner_id=? OR member_id=? OR code IN (SELECT code FROM opd_passes WHERE uid=?) OR (member_id=0 AND access_mode='read' AND price=0 AND expires>? AND code IN (SELECT payload FROM opd_prefs WHERE slot='featured'))) ORDER BY pinned DESC,created_ms DESC LIMIT 200", uid, uid, uid, time.Now().UnixMilli())
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	all := []Room{}
	for rows.Next() {
		var v Room
		if e = rows.Scan(append(v.columns(), &v.Pinned)...); e != nil {
			return nil, e
		}
		if v.Owner != uid {
			v.Folder = ""
		}
		all = append(all, v)
	}
	return all, rows.Err()
}
func (s Store) Room(ctx context.Context, code string) (Room, error) {
	var v Room
	e := s.One(ctx, "SELECT "+roomFields+" FROM opd_rooms WHERE code=? AND active=1 AND expires>?", []any{code, time.Now().UnixMilli()}, v.columns()...)
	return v, e
}
func (s Store) CloseRoom(ctx context.Context, code string, uid int) error {
	return s.exec(ctx, "UPDATE opd_rooms SET active=0 WHERE code=? AND owner_id=? AND active=1", code, uid)
}
func (s Store) Slot(ctx context.Context, code string, restore bool) error {
	if restore {
		return s.exec(ctx, "UPDATE opd_rooms SET remaining=remaining+1 WHERE code=?", code)
	}
	return s.exec(ctx, "UPDATE opd_rooms SET remaining=remaining-1 WHERE code=? AND remaining>0 AND active=1 AND expires>?", code, time.Now().UnixMilli())
}
func (s Store) Unlocked(ctx context.Context, r Room, uid int) bool {
	if r.Owner == uid {
		return true
	}
	if r.Member > 0 && r.Member != uid {
		return false
	}
	if r.Price == 0 {
		return true
	}
	if uid <= 0 {
		return false
	}
	var ok int
	return s.One(ctx, "SELECT uid FROM opd_passes WHERE code=? AND uid=?", []any{r.Code, uid}, &ok) == nil
}
func (s Store) Buy(ctx context.Context, r Room, uid int) error {
	if uid <= 0 || r.Price <= 0 || uid == r.Owner || r.Member > 0 && r.Member != uid {
		return ErrConflict
	}
	return s.Txn(ctx, func(t Store) error {
		if e := t.exec(ctx, "INSERT INTO opd_passes(code,uid) SELECT code,? FROM opd_rooms WHERE code=? AND active=1 AND expires>? AND price=? AND owner_id=?", uid, r.Code, time.Now().UnixMilli(), r.Price, r.Owner); e != nil {
			return e
		}
		ref := fmt.Sprintf("%s/%d", r.Code, uid)
		if e := t.post(ctx, uid, "buy/"+ref, "解锁分享 · "+r.Title, -r.Price, 0); e != nil {
			return e
		}
		return t.post(ctx, r.Owner, "sell/"+ref, "分享收入 · "+r.Title, r.Price, 0)
	})
}
