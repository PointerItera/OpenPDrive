package application

import (
	"context"
	"sync"
	"time"

	"github.com/cloudreve/Cloudreve/v4/inventory"
	"github.com/cloudreve/Cloudreve/v4/pkg/filemanager/balance"
	"github.com/cloudreve/Cloudreve/v4/service/admin"
)

func (s *server) monitorUploads(ctx context.Context, b *balance.Balancer) {
	ticker := time.NewTicker(balance.ProbeInterval)
	defer ticker.Stop()
	policies := b.Policies()
	for round := 0; ; round++ {
		var wg sync.WaitGroup
		for _, id := range policies {
			wg.Go(func() {
				probe, cancel := context.WithTimeout(ctx, balance.ProbeTimeout)
				defer cancel()
				policy, err := s.dep.StoragePolicyClient().GetPolicyByID(context.WithValue(probe, inventory.SkipStoragePolicyCache{}, true), id)
				start := time.Now()
				ok := err == nil && balance.Eligible(policy) && admin.PingStorageNode(probe, s.dep, policy.Edges.Node) == nil
				elapsed := time.Since(start)
				if b.Probe(id, elapsed, ok) || round%20 == 0 {
					s.logger.Info("Upload balance policy=%d healthy=%t probe_ms=%d", id, ok, elapsed.Milliseconds())
				}
			})
		}
		wg.Wait()
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
