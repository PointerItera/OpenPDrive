package operations

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"time"
)

const checkInSlot = "checkin.v1"

var (
	checkInZone     = time.FixedZone("UTC+8", 8*3600)
	ErrCheckInRules = errors.New("签到积分须为 1 至 100000 的整数，最低积分不能高于最高积分")
)

type CheckInRules struct {
	Enabled bool  `json:"enabled"`
	Min     int64 `json:"min_points"`
	Max     int64 `json:"max_points"`
}

func (r CheckInRules) Valid() bool {
	return r.Min >= 1 && r.Min <= r.Max && r.Max <= 100000
}

func (s Store) CheckInRules(ctx context.Context) (CheckInRules, error) {
	raw, err := s.Lookup(ctx, checkInSlot)
	if err != nil {
		return CheckInRules{}, err
	}
	if raw == "" {
		return CheckInRules{Enabled: true, Min: 1, Max: 5}, nil
	}
	var rules CheckInRules
	if err := json.Unmarshal([]byte(raw), &rules); err != nil {
		return CheckInRules{}, err
	}
	if !rules.Valid() {
		return CheckInRules{}, ErrCheckInRules
	}
	return rules, nil
}

func (s Store) SaveCheckInRules(ctx context.Context, rules CheckInRules) error {
	if !rules.Valid() {
		return ErrCheckInRules
	}
	b, err := json.Marshal(rules)
	if err != nil {
		return err
	}
	return s.Put(ctx, checkInSlot, string(b))
}

type CheckInStatus struct {
	Rules     CheckInRules `json:"rules"`
	Points    int64        `json:"points"`  // Zero until the first successful claim today.
	Awarded   bool         `json:"awarded"` // True only for the request that credited the wallet.
	ResetInMS int64        `json:"reset_in_ms"`
}

// CheckIn uses the same ledger reference for every attempt by a user on a given day.
// Credit commits the unique entry and wallet balance together, even across processes.
func (s Store) CheckIn(ctx context.Context, uid int, now time.Time, claim bool) (CheckInStatus, error) {
	if uid <= 0 {
		return CheckInStatus{}, ErrConflict
	}
	local := now.In(checkInZone)
	next := time.Date(local.Year(), local.Month(), local.Day()+1, 0, 0, 0, 0, checkInZone)
	rules, err := s.CheckInRules(ctx)
	status := CheckInStatus{Rules: rules, ResetInMS: next.UnixMilli() - now.UnixMilli()}
	if err != nil || !rules.Enabled {
		return status, err
	}
	ref := fmt.Sprintf("checkin/%d/%s", uid, local.Format(time.DateOnly))
	read := func() error {
		return s.One(ctx, "SELECT delta FROM opd_ledger WHERE ref=? AND uid=?", []any{ref, uid}, &status.Points)
	}
	if err = read(); !errors.Is(err, sql.ErrNoRows) {
		return status, err
	}
	if !claim {
		return status, nil
	}
	offset, err := rand.Int(rand.Reader, big.NewInt(rules.Max-rules.Min+1))
	if err != nil {
		return status, err
	}
	points := rules.Min + offset.Int64()
	if err = s.Credit(ctx, uid, ref, "每日签到", points, false); err != nil {
		// A concurrent claim may have committed between the read and insert.
		if read() == nil {
			return status, nil
		}
		return status, err
	}
	status.Points, status.Awarded = points, true
	return status, nil
}
