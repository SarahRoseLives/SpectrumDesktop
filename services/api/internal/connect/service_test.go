package connect

import (
	"testing"
	"time"
)

func TestNormalizeCallsign(t *testing.T) {
	value, normalized, err := normalizeCallsign(" ab1cd/2 ")
	if err != nil || value != "AB1CD/2" || normalized != "AB1CD/2" {
		t.Fatalf("unexpected callsign normalization: %q %q %v", value, normalized, err)
	}
	if _, _, err := normalizeCallsign("bad callsign"); err == nil {
		t.Fatal("expected invalid callsign")
	}
	if value, normalized, err := normalizeCallsign(""); err != nil || value != "" || normalized != "" {
		t.Fatalf("empty callsign should clear: %q %q %v", value, normalized, err)
	}
}

func TestNormalizeGrid(t *testing.T) {
	for _, grid := range []string{"JO65", "jo65aa", "JO65AA12"} {
		if _, err := normalizeGrid(grid); err != nil {
			t.Fatalf("expected valid grid %q: %v", grid, err)
		}
	}
	for _, grid := range []string{"J", "JO6X", "JO65AAA", "ZZ99"} {
		if _, err := normalizeGrid(grid); err == nil {
			t.Fatalf("expected invalid grid %q", grid)
		}
	}
}

func TestSlugify(t *testing.T) {
	if got := slugify("  APRS & Packet Radio  "); got != "aprs-packet-radio" {
		t.Fatalf("unexpected slug: %q", got)
	}
	if got := slugify("***"); got != "group" {
		t.Fatalf("unexpected fallback slug: %q", got)
	}
}

func TestActivityThrottleBuckets(t *testing.T) {
	now := time.Date(2026, 11, 27, 12, 34, 0, 0, time.UTC)
	if activityBucket("app.launched", now) != 30*time.Minute {
		t.Fatal("unexpected app activity bucket")
	}
	if activityBucket("satellite.tracked", now) != 24*time.Hour {
		t.Fatal("unexpected satellite tracking bucket")
	}
	if activityBucket("satellite.pass_completed", now) != 3*time.Hour {
		t.Fatal("unexpected pass activity bucket")
	}
}
