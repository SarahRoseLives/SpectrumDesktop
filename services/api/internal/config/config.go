package config

import (
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"log/slog"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	Addr                        string
	DatabaseURL                 string
	SessionSecret               []byte
	SecureCookies               bool
	TrustProxy                  bool
	BootstrapAdminEmail         string
	AllowedOrigins              []string
	AppsDir                     string
	MediaDir                    string
	AppOrigin                   string
	PublicOrigin                string
	ArgonConcurrency            int
	PremiumTrialDays            int
	PremiumTrialExcludeDomains  []string
	PremiumTrialExcludePrefixes []string
}

func Load() (Config, error) {
	addr := getenv("FORGE_API_ADDR", "127.0.0.1:8080")
	secret, generated, err := loadSecret()
	if err != nil {
		return Config{}, err
	}
	if generated {
		slog.Warn("FORGE_SESSION_SECRET is unset; generated an ephemeral development secret")
	}

	return Config{
		Addr:                        addr,
		DatabaseURL:                 getenv("FORGE_DATABASE_URL", "postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable"),
		SessionSecret:               secret,
		SecureCookies:               getenv("FORGE_SECURE_COOKIES", "0") == "1",
		ArgonConcurrency:            getenvInt("FORGE_ARGON2_CONCURRENCY", 2, 1, 8),
		PremiumTrialDays:            getenvInt("FORGE_PREMIUM_TRIAL_DAYS", 0, 0, 30),
		PremiumTrialExcludeDomains:  splitCSV(getenv("FORGE_PREMIUM_TRIAL_EXCLUDE_DOMAINS", "")),
		PremiumTrialExcludePrefixes: splitCSV(getenv("FORGE_PREMIUM_TRIAL_EXCLUDE_PREFIXES", "")),
		TrustProxy:                  getenv("FORGE_TRUST_PROXY", "0") == "1",
		BootstrapAdminEmail:         getenv("FORGE_BOOTSTRAP_ADMIN_EMAIL", ""),
		AppsDir:                     getenv("FORGE_APPS_DIR", "./data/apps"),
		MediaDir:                    getenv("FORGE_MEDIA_DIR", "./data/media"),
		AppOrigin:                   strings.TrimRight(getenv("FORGE_APP_ORIGIN", "http://127.0.0.1:8080"), "/"),
		PublicOrigin:                strings.TrimRight(getenv("FORGE_PUBLIC_ORIGIN", "http://127.0.0.1:5173"), "/"),
		AllowedOrigins: splitCSV(getenv(
			"FORGE_ALLOWED_ORIGINS",
			"http://localhost:5173,http://127.0.0.1:5173,http://localhost:8088,http://127.0.0.1:8088",
		)),
	}, nil
}

func loadSecret() ([]byte, bool, error) {
	if raw := os.Getenv("FORGE_SESSION_SECRET"); raw != "" {
		decoded, err := base64.RawURLEncoding.DecodeString(raw)
		if err == nil && len(decoded) >= 32 {
			return decoded, false, nil
		}
		if len(raw) >= 32 {
			return []byte(raw), false, nil
		}
		return nil, false, fmt.Errorf("FORGE_SESSION_SECRET must be at least 32 bytes or base64url-encoded 32 bytes")
	}

	secret := make([]byte, 32)
	if _, err := rand.Read(secret); err != nil {
		return nil, false, fmt.Errorf("generate development session secret: %w", err)
	}
	return secret, true, nil
}

func getenv(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func getenvInt(key string, fallback, min, max int) int {
	value := strings.TrimSpace(os.Getenv(key))
	if value == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(value)
	if err != nil || parsed < min || parsed > max {
		slog.Warn("invalid integer environment value; using fallback", "key", key, "value", value, "fallback", fallback)
		return fallback
	}
	return parsed
}

func splitCSV(value string) []string {
	parts := strings.Split(value, ",")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		if trimmed := strings.TrimSpace(part); trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}
