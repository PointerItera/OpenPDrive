package operations

import (
	"context"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// Paid traffic has a matching fulfillment record in opd_traffic_orders. Only
// count its settlement. A points purchase in disk_orders has zero cents.
const paidSources = `
 SELECT uid,cents FROM opd_charge WHERE plan NOT LIKE 'speed:%:shop' AND trade IS NOT NULL AND trade<>'' AND cents>0
 UNION ALL
 SELECT buyer AS uid,cents FROM disk_orders WHERE state='paid' AND cents>0`
const sponsorAutoKey = "sponsors.include_payments"

type Sponsor struct {
	Rank  int    `json:"rank"`
	Name  string `json:"name"`
	Cents int64  `json:"cents"`
	Me    bool   `json:"me,omitempty"`
}
type SponsorBoard struct {
	Items []Sponsor `json:"items"`
	Mine  *Sponsor  `json:"mine,omitempty"`
	Count int       `json:"count"`
	Total int64     `json:"total"`
	Auto  bool      `json:"auto"`
	Named bool      `json:"named"`
}

func (s Store) SponsorAuto(ctx context.Context) (bool, error) {
	v, e := s.Lookup(ctx, sponsorAutoKey)
	return v != "false", e
}
func (s Store) SetSponsorAuto(ctx context.Context, enabled bool) error {
	return s.Put(ctx, sponsorAutoKey, strconv.FormatBool(enabled))
}
func (s Store) SetSponsorName(ctx context.Context, uid int, named bool) error {
	return s.Txn(ctx, func(t Store) error {
		if _, e := t.DB.ExecContext(ctx, t.bind("DELETE FROM opd_sponsor_names WHERE uid=?"), uid); e != nil {
			return e
		}
		if named {
			return t.exec(ctx, "INSERT INTO opd_sponsor_names(uid) VALUES(?)", uid)
		}
		return nil
	})
}

func sponsorName(name string, named bool) string {
	name = strings.TrimSpace(name)
	if name == "" || strings.Contains(name, "@") {
		return "匿名赞助者"
	}
	if named {
		return name
	}
	initial, size := utf8.DecodeRuneInString(name)
	if size == len(name) {
		return "匿名赞助者"
	}
	return string(initial) + "***"
}

func (s Store) Sponsors(ctx context.Context, viewer, page int) (SponsorBoard, error) {
	board := SponsorBoard{Items: []Sponsor{}}
	var selected int
	var e error
	board.Auto, e = s.SponsorAuto(ctx)
	if e != nil {
		return board, e
	}
	if e = s.One(ctx, "SELECT COUNT(*) FROM opd_sponsor_names WHERE uid=?", []any{viewer}, &selected); e != nil {
		return board, e
	}
	board.Named = selected > 0
	sources := "SELECT uid,cents FROM opd_sponsor_manual WHERE revoked_ms=0 AND cents>0"
	if board.Auto {
		sources += " UNION ALL " + paidSources
	}
	rows, e := s.Rows(ctx, `SELECT u.id,u.nick,a.amount,COALESCE(n.uid,0)
 FROM (SELECT uid,SUM(cents) AS amount FROM (`+sources+`) AS payments GROUP BY uid) AS a
 JOIN users u ON u.id=a.uid AND u.deleted_at IS NULL AND u.status='active'
 LEFT JOIN opd_sponsor_names n ON n.uid=u.id ORDER BY a.amount DESC,u.id ASC`)
	if e != nil {
		return board, e
	}
	defer rows.Close()
	var rank int
	var last int64
	for rows.Next() {
		var uid, named int
		var name string
		var cents int64
		if e = rows.Scan(&uid, &name, &cents, &named); e != nil {
			return board, e
		}
		board.Count++
		board.Total += cents
		if last != cents {
			rank = board.Count
			last = cents
		}
		item := Sponsor{Rank: rank, Name: sponsorName(name, named != 0), Cents: cents, Me: uid == viewer}
		if item.Me {
			board.Mine = &item
		}
		if (board.Count-1)/20 == page-1 {
			board.Items = append(board.Items, item)
		}
	}
	return board, rows.Err()
}

type SponsorUser struct {
	UID    int    `json:"uid"`
	Nick   string `json:"nick"`
	Email  string `json:"email"`
	Paid   int64  `json:"paid"`
	Manual int64  `json:"manual"`
}

func (s Store) SponsorSearch(ctx context.Context, term string) ([]SponsorUser, error) {
	term = strings.TrimSpace(term)
	if term == "" {
		return []SponsorUser{}, nil
	}
	uid, _ := strconv.Atoi(term)
	pattern := "%" + strings.ToLower(term) + "%"
	r, e := s.Rows(ctx, `SELECT u.id,u.nick,u.email,
 COALESCE((SELECT SUM(p.cents) FROM (`+paidSources+`) AS p WHERE p.uid=u.id),0),
 COALESCE((SELECT SUM(m.cents) FROM opd_sponsor_manual m WHERE m.uid=u.id AND m.revoked_ms=0),0)
 FROM users u WHERE u.deleted_at IS NULL AND u.status='active'
 AND (u.id=? OR LOWER(u.nick) LIKE ? OR LOWER(u.email) LIKE ?)
 ORDER BY CASE WHEN u.id=? OR LOWER(u.email)=? THEN 0 ELSE 1 END,u.id LIMIT 15`, uid, pattern, pattern, uid, strings.ToLower(term))
	if e != nil {
		return nil, e
	}
	defer r.Close()
	result := []SponsorUser{}
	for r.Next() {
		var user SponsorUser
		if e = r.Scan(&user.UID, &user.Nick, &user.Email, &user.Paid, &user.Manual); e != nil {
			return nil, e
		}
		result = append(result, user)
	}
	return result, r.Err()
}

func (s Store) AddSponsor(ctx context.Context, actor, uid int, cents int64, ref string) error {
	if actor <= 0 || uid <= 0 || cents < 1 || cents > 999999999 || !validSponsorRef(ref) {
		return ErrConflict
	}
	return s.exec(ctx, `INSERT INTO opd_sponsor_manual(uid,cents,actor,request_ref,created_ms)
 SELECT id,?,?,?,? FROM users WHERE id=? AND deleted_at IS NULL AND status='active'`, cents, actor, ref, time.Now().UnixMilli(), uid)
}
func validSponsorRef(ref string) bool {
	return len(ref) >= 16 && len(ref) <= 64 && strings.Trim(ref, "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_") == ""
}
func (s Store) RevokeSponsor(ctx context.Context, actor int, id int64) error {
	if actor < 1 || id < 1 {
		return ErrConflict
	}
	return s.exec(ctx, "UPDATE opd_sponsor_manual SET revoked_ms=?,revoked_by=? WHERE id=? AND revoked_ms=0", time.Now().UnixMilli(), actor, id)
}

type ManualSponsor struct {
	ID        int64  `json:"id"`
	Nick      string `json:"nick"`
	UID       int    `json:"uid"`
	Cents     int64  `json:"cents"`
	Created   int64  `json:"created"`
	Revoked   int64  `json:"revoked"`
	Actor     int    `json:"actor"`
	RevokedBy int    `json:"revoked_by"`
}
type SponsorAdmin struct {
	Auto  bool            `json:"auto"`
	Items []ManualSponsor `json:"items"`
	Count int             `json:"count"`
}

func (s Store) ManualSponsors(ctx context.Context, page int) (SponsorAdmin, error) {
	a := SponsorAdmin{Items: []ManualSponsor{}}
	var e error
	if a.Auto, e = s.SponsorAuto(ctx); e != nil {
		return a, e
	}
	if e = s.One(ctx, "SELECT COUNT(*) FROM opd_sponsor_manual", nil, &a.Count); e != nil {
		return a, e
	}
	r, e := s.Rows(ctx, `SELECT m.id,m.uid,COALESCE(u.nick,''),m.cents,m.created_ms,m.revoked_ms,m.actor,m.revoked_by
 FROM opd_sponsor_manual m LEFT JOIN users u ON u.id=m.uid ORDER BY m.id DESC LIMIT 20 OFFSET ?`, (page-1)*20)
	if e != nil {
		return a, e
	}
	defer r.Close()
	for r.Next() {
		var item ManualSponsor
		if e = r.Scan(&item.ID, &item.UID, &item.Nick, &item.Cents, &item.Created, &item.Revoked, &item.Actor, &item.RevokedBy); e != nil {
			return a, e
		}
		a.Items = append(a.Items, item)
	}
	return a, r.Err()
}
