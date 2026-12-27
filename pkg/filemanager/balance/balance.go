// Package balance selects a relay when a new upload session is created.
// The session and its resulting entity keep their selected policy for life.
package balance

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"slices"
	"sync"
	"time"

	"github.com/cloudreve/Cloudreve/v4/ent"
	"github.com/cloudreve/Cloudreve/v4/ent/node"
	"github.com/cloudreve/Cloudreve/v4/inventory/types"
)

const (
	ProbeInterval = 15 * time.Second
	ProbeTimeout  = 5 * time.Second
)

var ErrUnavailable = errors.New("存储节点暂时不可用，请稍后重试")

// Uploads is configured once on master startup, before accepting requests.
var Uploads *Balancer

func Eligible(p *ent.StoragePolicy) bool {
	return p != nil && p.DeletedAt == nil && p.Type == types.PolicyTypeRemote &&
		p.Settings != nil && p.Settings.Relay && p.Settings.InternalProxy && p.Settings.Encryption &&
		p.Edges.Node != nil && p.Edges.Node.DeletedAt == nil && p.Edges.Node.Type == node.TypeSlave &&
		p.Edges.Node.Status == node.StatusActive && p.Edges.Node.Server != "" && p.Edges.Node.SlaveKey != ""
}

type Balancer struct {
	groups   []int
	policies []int
	mu       sync.Mutex
	stats    map[int]*sample
}

type sample struct {
	checked, measured, retryAt    time.Time
	healthy                       bool
	latency, rate, credit, weight float64
	running                       int
}

// New returns a disabled balancer when the installation has not opted in.
func New(raw string) (*Balancer, error) {
	if raw == "" {
		return nil, nil
	}
	var cfg struct {
		Groups   []int `json:"groups"`
		Policies []int `json:"policies"`
	}
	if err := json.Unmarshal([]byte(raw), &cfg); err != nil {
		return nil, err
	}
	if len(cfg.Groups) == 0 || len(cfg.Policies) < 2 || len(cfg.Policies) > 16 {
		return nil, fmt.Errorf("expected at least one group and 2 to 16 storage policies")
	}
	b := &Balancer{groups: cfg.Groups, policies: cfg.Policies, stats: make(map[int]*sample)}
	for _, g := range cfg.Groups {
		if g <= 0 {
			return nil, errors.New("invalid group ID")
		}
	}
	for _, id := range cfg.Policies {
		if id <= 0 || b.stats[id] != nil {
			return nil, errors.New("invalid or repeated storage policy ID")
		}
		b.stats[id] = &sample{}
	}
	return b, nil
}

func (b *Balancer) Policies() []int { return slices.Clone(b.policies) }

// Probe updates the rolling latency and returns whether availability changed.
func (b *Balancer) Probe(id int, elapsed time.Duration, healthy bool) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	s := b.stats[id]
	if s == nil {
		return false
	}
	changed := s.checked.IsZero() || s.healthy != healthy
	s.checked = time.Now()
	s.healthy = healthy
	if !healthy {
		s.credit = 0
		return changed
	}
	value := max(elapsed.Seconds(), 0.001)
	if changed {
		s.latency = value
	} else {
		s.latency = 0.75*s.latency + 0.25*value
	}
	return changed
}

// Pick uses smooth weighted round robin with inverse estimated transfer time.
// Probing stays off the upload path, including while the caller holds a file lock.
func (b *Balancer) Pick(group, base int, size int64) (int, error) {
	if b == nil || !slices.Contains(b.groups, group) || !slices.Contains(b.policies, base) {
		return 0, nil
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	now := time.Now()
	winner := 0
	best, total := math.Inf(-1), 0.0
	for _, id := range b.policies {
		s := b.stats[id]
		if !s.healthy || now.Sub(s.checked) > 3*ProbeInterval || now.Before(s.retryAt) {
			s.credit, s.weight = 0, 0
			continue
		}
		rate := s.rate
		if rate == 0 || now.Sub(s.measured) > 10*time.Minute {
			rate = 5 << 20
		}
		cost := (s.latency + float64(size)/rate) * float64(1+s.running)
		s.weight = 1 / max(0.005, cost)
		total += s.weight
	}
	if total == 0 {
		return 0, ErrUnavailable
	}
	for _, id := range b.policies {
		s := b.stats[id]
		if s.weight == 0 {
			continue
		}
		s.credit += s.weight / total
		if s.credit > best {
			winner, best = id, s.credit
		}
	}
	b.stats[winner].credit--
	return winner, nil
}

// Begin counts active relay transfers, not idle or abandoned upload sessions.
func (b *Balancer) Begin(id int) func(int64, error) {
	if b == nil || b.stats[id] == nil {
		return func(int64, error) {}
	}
	b.mu.Lock()
	s := b.stats[id]
	s.running++
	b.mu.Unlock()
	start := time.Now()
	return func(size int64, err error) {
		b.mu.Lock()
		defer b.mu.Unlock()
		s.running--
		if err != nil {
			s.retryAt = time.Now().Add(2 * ProbeInterval)
			s.credit = 0
			return
		}
		// Small files are dominated by connection setup and do not estimate bandwidth.
		if size < 256<<10 {
			return
		}
		speed := float64(size) / max(0.001, time.Since(start).Seconds())
		if s.rate == 0 || time.Since(s.measured) > 10*time.Minute {
			s.rate = speed
		} else {
			s.rate = 0.7*s.rate + 0.3*speed
		}
		s.measured = time.Now()
	}
}
