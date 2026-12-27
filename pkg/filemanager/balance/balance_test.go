package balance

import (
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/cloudreve/Cloudreve/v4/ent"
	"github.com/cloudreve/Cloudreve/v4/ent/node"
	"github.com/cloudreve/Cloudreve/v4/inventory/types"
	"github.com/stretchr/testify/require"
)

func pool(t *testing.T) *Balancer {
	t.Helper()
	b, err := New(`{"groups":[1,4,8,9,10],"policies":[3,4]}`)
	require.NoError(t, err)
	return b
}

func TestOptInAndFailure(t *testing.T) {
	var disabled *Balancer
	id, err := disabled.Pick(1, 3, 0)
	require.NoError(t, err)
	require.Zero(t, id)
	for _, cfg := range []string{"{", `{"groups":[4],"policies":[3,3]}`, `{"groups":[],"policies":[3,4]}`, `{"groups":[4],"policies":[1]}`} {
		_, err = New(cfg)
		require.Error(t, err)
	}
	b := pool(t)
	for _, pair := range [][2]int{{2, 1}, {5, 2}, {6, 2}, {7, 2}, {7, 3}, {4, 2}} {
		id, err = b.Pick(pair[0], pair[1], 1024)
		require.NoError(t, err)
		require.Zero(t, id)
	}
	_, err = b.Pick(4, 3, 100)
	require.ErrorIs(t, err, ErrUnavailable)
	b.Probe(3, 10*time.Millisecond, true)
	b.Probe(4, 50*time.Millisecond, false)
	for _, g := range []int{1, 4, 8, 9, 10} {
		id, err = b.Pick(g, 3, 1024)
		require.NoError(t, err)
		require.Equal(t, 3, id)
	}
	b.Probe(4, time.Millisecond, true)
	b.Probe(3, 0, false)
	id, err = b.Pick(8, 3, 0)
	require.NoError(t, err)
	require.Equal(t, 4, id)
	b.stats[4].checked = time.Now().Add(-time.Minute)
	_, err = b.Pick(4, 3, 100)
	require.ErrorIs(t, err, ErrUnavailable)
	b.Probe(3, time.Millisecond, true)
	id, err = b.Pick(10, 3, 1024)
	require.NoError(t, err)
	require.Equal(t, 3, id)
}

func TestLatencyThroughputAndContention(t *testing.T) {
	b := pool(t)
	b.Probe(3, 30*time.Millisecond, true)
	b.Probe(4, 90*time.Millisecond, true)
	count := func(size int64) int {
		n := 0
		for range 100 {
			id, err := b.Pick(8, 3, size)
			require.NoError(t, err)
			if id == 3 {
				n++
			}
		}
		return n
	}
	require.Equal(t, 75, count(0))
	b.stats[3].rate = 1 << 20
	b.stats[4].rate = 9 << 20
	b.stats[3].measured = time.Now()
	b.stats[4].measured = time.Now()
	require.InDelta(t, 10, count(128<<20), 1)
	require.InDelta(t, 75, count(1024), 2)
	done := b.Begin(3)
	require.InDelta(t, 60, count(0), 1)
	done(0, errors.New("slave unavailable"))
	require.Equal(t, 0, b.stats[3].running)
	b.Probe(3, time.Millisecond, true)
	require.Zero(t, count(0))
	b.stats[3].retryAt = time.Now().Add(-time.Second)
	require.Positive(t, count(0))
}

func TestObserveConcurrentUploads(t *testing.T) {
	b := pool(t)
	b.Probe(3, time.Millisecond, true)
	b.Probe(4, time.Millisecond, true)
	var wg sync.WaitGroup
	for i := range 100 {
		wg.Go(func() {
			id, err := b.Pick(4, 3, 1<<20)
			if err != nil {
				t.Error(err)
				return
			}
			done := b.Begin(id)
			b.Probe(3+i%2, 5*time.Millisecond, true)
			done(1<<20, nil)
		})
	}
	wg.Wait()
	for _, s := range b.stats {
		require.Zero(t, s.running)
		require.Positive(t, s.rate)
	}
}

func TestOnlyActiveEncryptedRelays(t *testing.T) {
	n := &ent.Node{Status: node.StatusActive, Type: node.TypeSlave, Server: "http://localhost", SlaveKey: "test"}
	p := &ent.StoragePolicy{Type: types.PolicyTypeRemote, Settings: &types.PolicySetting{Relay: true, InternalProxy: true, Encryption: true}, Edges: ent.StoragePolicyEdges{Node: n}}
	require.True(t, Eligible(p))
	n.Status = node.StatusSuspended
	require.False(t, Eligible(p))
	n.Status = node.StatusActive
	p.Settings.Encryption = false
	require.False(t, Eligible(p))
	p.Settings.Encryption = true
	p.Settings.Relay = false
	require.False(t, Eligible(p))
	p.Settings.Relay = true
	p.Settings.InternalProxy = false
	require.False(t, Eligible(p))
}
