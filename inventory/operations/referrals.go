package operations

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base32"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

const referralSlot = "referrals.v1"

var ErrReferral = errors.New("邀请码无效或活动已暂停，请检查邀请码，或清空后直接注册")

type ReferralRules struct {
	Enabled       bool  `json:"enabled"`
	InviterPoints int64 `json:"inviter_points"`
	WelcomePoints int64 `json:"welcome_points"`
	MonthlyLimit  int   `json:"monthly_limit"`
}

func (r ReferralRules) Valid() bool {
	return r.InviterPoints >= 1 && r.InviterPoints <= 100000 && r.WelcomePoints >= 0 && r.WelcomePoints <= 100000 && r.MonthlyLimit >= 1 && r.MonthlyLimit <= 1000
}

func (s Store) ReferralRules(ctx context.Context) (ReferralRules, error) {
	raw, err := s.Lookup(ctx, referralSlot)
	if raw == "" || err != nil {
		return ReferralRules{InviterPoints: 50, WelcomePoints: 20, MonthlyLimit: 10}, err
	}
	var r ReferralRules
	if err = json.Unmarshal([]byte(raw), &r); err != nil {
		return ReferralRules{}, err
	}
	if !r.Valid() {
		return ReferralRules{}, ErrReferral
	}
	return r, nil
}

func (s Store) SaveReferralRules(ctx context.Context, r ReferralRules) error {
	if !r.Valid() {
		return ErrReferral
	}
	data, err := json.Marshal(r)
	if err != nil {
		return err
	}
	return s.Put(ctx, referralSlot, string(data))
}

func referralMonth(now time.Time) int {
	local := now.In(time.FixedZone("UTC+8", 8*3600))
	return local.Year()*100 + int(local.Month())
}

type ReferralStats struct {
	Rules     ReferralRules `json:"rules"`
	Code      string        `json:"code,omitempty"`
	ThisMonth int           `json:"this_month"`
	Pending   int           `json:"pending"`
	Rewarded  int           `json:"rewarded"`
	Earned    int64         `json:"earned"`
}

func (s Store) ReferralStats(ctx context.Context, uid int, ready bool) (ReferralStats, error) {
	var stats ReferralStats
	rules, err := s.ReferralRules(ctx)
	if err != nil {
		return stats, err
	}
	rules.Enabled = rules.Enabled && ready
	stats.Rules = rules
	var month int
	getCode := func() error {
		return s.One(ctx, "SELECT code, award_month, awards FROM opd_referral_codes WHERE uid=?", []any{uid}, &stats.Code, &month, &stats.ThisMonth)
	}
	err = getCode()
	if errors.Is(err, sql.ErrNoRows) {
		if !rules.Enabled {
			return stats, nil
		}
		var raw [8]byte
		if _, err = rand.Read(raw[:]); err != nil {
			return stats, err
		}
		code := base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(raw[:])
		err = s.exec(ctx, "INSERT INTO opd_referral_codes(uid,code) VALUES(?,?)", uid, code)
		if err != nil && !errors.Is(err, ErrConflict) {
			return stats, err
		}
		err = getCode()
	}
	if err != nil {
		return stats, err
	}
	if month != referralMonth(time.Now()) {
		stats.ThisMonth = 0
	}
	if !rules.Enabled {
		stats.Code = ""
	}
	err = s.One(ctx, `SELECT COUNT(CASE WHEN state='pending' THEN 1 END),
 COUNT(CASE WHEN state='paid' THEN 1 END),COALESCE(SUM(CASE WHEN state='paid' THEN inviter_points ELSE 0 END),0)
 FROM opd_referrals WHERE inviter=?`, []any{uid}, &stats.Pending, &stats.Rewarded, &stats.Earned)
	return stats, err
}

// BindReferralTx runs only on the initial creation of an email-pending account.
// Password resends never change the attributed inviter.
func (s Store) BindReferralTx(ctx context.Context, uid int, code string) error {
	code = strings.ToUpper(strings.TrimSpace(code))
	if uid <= 0 || len(code) != 13 {
		return ErrReferral
	}
	r, err := s.ReferralRules(ctx)
	if err != nil {
		return err
	}
	if !r.Enabled {
		return ErrReferral
	}
	var inviter int
	err = s.One(ctx, `SELECT c.uid FROM opd_referral_codes c JOIN users u ON u.id=c.uid
 WHERE c.code=? AND u.status='active' AND u.deleted_at IS NULL`, []any{code}, &inviter)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrReferral
	}
	if err != nil {
		return err
	}
	if inviter == uid {
		return ErrReferral
	}
	return s.exec(ctx, `INSERT INTO opd_referrals(new_uid,inviter,inviter_points,welcome_points,state,created_ms)
 VALUES(?,?,?,?,'pending',?)`, uid, inviter, r.InviterPoints, r.WelcomePoints, time.Now().UnixMilli())
}

// SettleReferralTx shares the account activation transaction with both ledger
// entries. The conditional counter update serializes the last available slot.
func (s Store) SettleReferralTx(ctx context.Context, uid int, now time.Time) error {
	var inviter int
	var reward, welcome int64
	err := s.One(ctx, "SELECT inviter,inviter_points,welcome_points FROM opd_referrals WHERE new_uid=? AND state='pending'", []any{uid}, &inviter, &reward, &welcome)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	rules, err := s.ReferralRules(ctx)
	if err != nil {
		return err
	}
	state := "paused"
	if rules.Enabled && inviter != uid {
		month := referralMonth(now)
		result, e := s.DB.ExecContext(ctx, s.bind(`UPDATE opd_referral_codes
 SET awards=CASE WHEN award_month=? THEN awards+1 ELSE 1 END,award_month=?
 WHERE uid=? AND (award_month<>? OR awards<?)
 AND EXISTS(SELECT 1 FROM users WHERE id=? AND status='active' AND deleted_at IS NULL)`),
			month, month, inviter, month, rules.MonthlyLimit, inviter)
		if e != nil {
			return e
		}
		n, e := result.RowsAffected()
		if e != nil {
			return e
		}
		state = "ineligible"
		if n == 1 {
			state = "paid"
		}
	}
	if err = s.exec(ctx, "UPDATE opd_referrals SET state=?,settled_ms=? WHERE new_uid=? AND state='pending'", state, now.UnixMilli(), uid); err != nil {
		return err
	}
	if state != "paid" {
		return nil
	}
	if err = s.post(ctx, inviter, fmt.Sprintf("referral/invite/%d", uid), "邀请好友 · 邮箱已激活", reward, 0); err != nil {
		return err
	}
	if welcome > 0 {
		return s.post(ctx, uid, fmt.Sprintf("referral/welcome/%d", uid), "受邀注册 · 新人奖励", welcome, 0)
	}
	return nil
}
