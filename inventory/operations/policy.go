package operations

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/cloudreve/Cloudreve/v4/ent"
	"math/rand/v2"
)

type Weight struct{ ID, Weight int }
type Location struct {
	Path       string
	ID, Policy int
}

func poolKey(group int) string { return fmt.Sprintf("pool/%d", group) }
func pinKey(uid int) string    { return fmt.Sprintf("pins/%d", uid) }
func (s Store) Pool(ctx context.Context, group int) ([]Weight, error) {
	a := []Weight{}
	b, e := s.Lookup(ctx, poolKey(group))
	if e == nil && b != "" {
		e = json.Unmarshal([]byte(b), &a)
	}
	return a, e
}
func (s Store) SetPool(ctx context.Context, group int, a []Weight) error {
	b, e := json.Marshal(a)
	if e != nil {
		return e
	}
	return s.Put(ctx, poolKey(group), string(b))
}
func (s Store) Pins(ctx context.Context, uid int) ([]Location, error) {
	a := []Location{}
	b, e := s.Lookup(ctx, pinKey(uid))
	if e == nil && b != "" {
		e = json.Unmarshal([]byte(b), &a)
	}
	return a, e
}
func (s Store) Pin(ctx context.Context, uid int, v Location) error {
	a, e := s.Pins(ctx, uid)
	if e != nil {
		return e
	}
	out := []Location{}
	for _, p := range a {
		if p.ID != v.ID && p.Path != v.Path {
			out = append(out, p)
		}
	}
	if v.Policy > 0 {
		out = append(out, v)
	}
	if len(out) > 100 {
		return ErrConflict
	}
	b, e := json.Marshal(out)
	if e != nil {
		return e
	}
	return s.Put(ctx, pinKey(uid), string(b))
}
func choose(pool []Weight, pins []Location, ancestors []int, pick int) int {
	for _, id := range ancestors {
		for _, p := range pins {
			if p.ID == id {
				for _, w := range pool {
					if p.Policy == w.ID && w.Weight > 0 {
						return w.ID
					}
				}
			}
		}
	}
	for _, w := range pool {
		pick -= w.Weight
		if pick < 0 {
			return w.ID
		}
	}
	return 0
}
func Preferred(ctx context.Context, db *ent.Client, group, uid int, ancestors []int) (int, error) {
	// Keys are derived exclusively from integer entity IDs. Works for transaction clients of all dialects.
	r, e := db.QueryContext(ctx, fmt.Sprintf("SELECT slot,payload FROM opd_prefs WHERE slot IN ('%s','%s')", poolKey(group), pinKey(uid)))
	if e != nil {
		return 0, e
	}
	defer r.Close()
	var pool []Weight
	var pins []Location
	for r.Next() {
		var k, v string
		if e = r.Scan(&k, &v); e != nil {
			return 0, e
		}
		if k == poolKey(group) {
			e = json.Unmarshal([]byte(v), &pool)
		} else {
			e = json.Unmarshal([]byte(v), &pins)
		}
		if e != nil {
			return 0, e
		}
	}
	if e = r.Err(); e != nil {
		return 0, e
	}
	total := 0
	for _, w := range pool {
		total += w.Weight
	}
	if total == 0 {
		return 0, nil
	}
	return choose(pool, pins, ancestors, rand.IntN(total)), nil
}
