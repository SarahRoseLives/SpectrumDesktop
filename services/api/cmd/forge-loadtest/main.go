package main

import (
	"bytes"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"os"
	"sort"
	"strings"
	"sync"
	"time"

	"forgedesktop/api/internal/auth"

	"github.com/jackc/pgx/v5/pgxpool"
)

const defaultDatabaseURL = "postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable"

type requestResult struct {
	name     string
	status   int
	duration time.Duration
	err      error
}

func main() {
	base := flag.String("base", "http://127.0.0.1:8080", "local API base URL")
	databaseURL := flag.String("db", os.Getenv("FORGE_DATABASE_URL"), "local Postgres URL; defaults to the dev database")
	users := flag.Int("users", 16, "number of seeded users (keep at or below the login rate limit)")
	concurrency := flag.Int("concurrency", 8, "concurrent requests")
	polls := flag.Int("polls", 200, "authenticated catalog requests after login")
	password := flag.String("password", "spectrum-loadtest-password", "password for seeded users")
	prefix := flag.String("prefix", "spectrum-loadtest", "email prefix for seeded users")
	keep := flag.Bool("keep", false, "keep seeded users after the run")
	resetLimits := flag.Bool("reset-rate-limits", true, "clear local login/signup rate limit buckets before the run")
	flag.Parse()

	if err := run(*base, *databaseURL, *users, *concurrency, *polls, *password, *prefix, *keep, *resetLimits); err != nil {
		fmt.Fprintln(os.Stderr, "loadtest:", err)
		os.Exit(1)
	}
}

func run(base, databaseURL string, users, concurrency, polls int, password, prefix string, keep, resetLimits bool) error {
	if users < 1 || concurrency < 1 || polls < 0 {
		return fmt.Errorf("users/concurrency must be positive and polls cannot be negative")
	}
	if err := requireLoopbackURL(base, "API"); err != nil {
		return err
	}
	if databaseURL == "" {
		databaseURL = defaultDatabaseURL
	}
	if err := requireLoopbackURL(databaseURL, "database"); err != nil {
		return err
	}
	base = strings.TrimRight(base, "/")

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		return fmt.Errorf("connect database: %w", err)
	}
	defer pool.Close()
	if err := pool.Ping(ctx); err != nil {
		return fmt.Errorf("ping database: %w", err)
	}

	runPrefix := fmt.Sprintf("%s-%d", prefix, time.Now().UnixNano())
	emailPattern := runPrefix + "-%d@spectrumdesktop.test"
	cleanup := func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE email LIKE $1`, runPrefix+"-%")
	}
	if !keep {
		defer cleanup()
	}
	cleanup()
	if resetLimits {
		if _, err := pool.Exec(ctx, `DELETE FROM rate_limits WHERE bucket LIKE 'login:%' OR bucket LIKE 'signup:%'`); err != nil {
			return fmt.Errorf("reset local rate limits: %w", err)
		}
	}

	hash, err := auth.NewPasswordHasher().HashContext(ctx, password)
	if err != nil {
		return fmt.Errorf("hash loadtest password: %w", err)
	}
	emails := make([]string, 0, users)
	for index := 0; index < users; index++ {
		email := fmt.Sprintf(emailPattern, index)
		if _, err := pool.Exec(ctx, `
			INSERT INTO users (email, name, password_hash)
			VALUES ($1, $2, $3)
		`, email, fmt.Sprintf("Loadtest %d", index), hash); err != nil {
			return fmt.Errorf("seed user %d: %w", index, err)
		}
		emails = append(emails, email)
	}
	fmt.Printf("seeded %d local users with prefix %s\n", users, runPrefix)

	clients := make([]*http.Client, users)
	loginResults := make(chan requestResult, users)
	var loginWG sync.WaitGroup
	loginSem := make(chan struct{}, concurrency)
	for index, email := range emails {
		loginWG.Add(1)
		go func(index int, email string) {
			defer loginWG.Done()
			loginSem <- struct{}{}
			defer func() { <-loginSem }()
			myPrefix := fmt.Sprintf("%s-%d", runPrefix, index)
			jar, _ := cookiejar.New(nil)
			client := &http.Client{Jar: jar, Timeout: 20 * time.Second}
			payload, _ := json.Marshal(map[string]string{
				"email":    email,
				"password": password,
			})
			started := time.Now()
			response, err := client.Post(base+"/api/v1/auth/login", "application/json", bytes.NewReader(payload))
			result := requestResult{name: myPrefix, duration: time.Since(started), err: err}
			if err == nil {
				result.status = response.StatusCode
				_, _ = io.Copy(io.Discard, response.Body)
				_ = response.Body.Close()
				if response.StatusCode != http.StatusOK {
					result.err = fmt.Errorf("login status %d", response.StatusCode)
				}
			}
			clients[index] = client
			loginResults <- result
		}(index, email)
	}
	loginWG.Wait()
	close(loginResults)
	loginFailures := report("login", drain(loginResults))

	var pollWG sync.WaitGroup
	pollResults := make(chan requestResult, polls)
	pollSem := make(chan struct{}, concurrency)
	for index := 0; index < polls; index++ {
		pollWG.Add(1)
		go func(index int) {
			defer pollWG.Done()
			pollSem <- struct{}{}
			defer func() { <-pollSem }()
			client := clients[index%len(clients)]
			if client == nil {
				pollResults <- requestResult{name: fmt.Sprintf("poll-%d", index), err: fmt.Errorf("login client unavailable")}
				return
			}
			started := time.Now()
			response, err := client.Get(base + "/api/v1/catalog")
			result := requestResult{name: fmt.Sprintf("poll-%d", index), duration: time.Since(started), err: err}
			if err == nil {
				result.status = response.StatusCode
				_, _ = io.Copy(io.Discard, response.Body)
				_ = response.Body.Close()
				if response.StatusCode != http.StatusOK {
					result.err = fmt.Errorf("catalog status %d", response.StatusCode)
				}
			}
			pollResults <- result
		}(index)
	}
	pollWG.Wait()
	close(pollResults)
	pollFailures := report("catalog poll", drain(pollResults))
	if loginFailures+pollFailures > 0 {
		return fmt.Errorf("%d login and %d poll request(s) failed", loginFailures, pollFailures)
	}
	return nil
}

func drain(results <-chan requestResult) []requestResult {
	all := make([]requestResult, 0, cap(results))
	for result := range results {
		all = append(all, result)
	}
	return all
}

func report(name string, results []requestResult) int {
	if len(results) == 0 {
		fmt.Printf("%s: no requests\n", name)
		return 0
	}
	durations := make([]time.Duration, 0, len(results))
	ok := 0
	failures := 0
	for _, result := range results {
		if result.err == nil {
			ok += 1
			durations = append(durations, result.duration)
		} else {
			failures += 1
			if failures <= 5 {
				fmt.Printf("  %s: status=%d error=%v\n", result.name, result.status, result.err)
			}
		}
	}
	sort.Slice(durations, func(i, j int) bool { return durations[i] < durations[j] })
	p50 := percentile(durations, 0.50)
	p95 := percentile(durations, 0.95)
	max := time.Duration(0)
	if len(durations) > 0 {
		max = durations[len(durations)-1]
	}
	fmt.Printf("%s: n=%d ok=%d failed=%d p50=%s p95=%s max=%s\n", name, len(results), ok, failures, p50, p95, max)
	if failures > 0 {
		fmt.Printf("%s: FAILED\n", name)
	}
	return failures
}

func percentile(values []time.Duration, fraction float64) time.Duration {
	if len(values) == 0 {
		return 0
	}
	index := int(float64(len(values)-1) * fraction)
	return values[index]
}

func requireLoopbackURL(raw, label string) error {
	parsed, err := url.Parse(raw)
	if err != nil {
		return fmt.Errorf("parse %s URL: %w", label, err)
	}
	host := parsed.Hostname()
	if host == "localhost" || host == "127.0.0.1" || host == "::1" {
		return nil
	}
	return fmt.Errorf("%s URL %q is not local; this loadtest refuses to run against non-dev targets", label, raw)
}
