package ratelimit

import (
	"testing"
	"time"
)

func TestLimiterWindow(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	limiter := New(2, time.Minute)
	limiter.now = func() time.Time { return now }

	if !limiter.Allow("ip") || !limiter.Allow("ip") {
		t.Fatal("expected first two requests to pass")
	}
	if limiter.Allow("ip") {
		t.Fatal("expected third request to be limited")
	}

	now = now.Add(time.Minute + time.Second)
	if !limiter.Allow("ip") {
		t.Fatal("expected request after window to pass")
	}
}
