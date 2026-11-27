package ratelimit

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type DatabaseLimiter struct {
	pool   *pgxpool.Pool
	name   string
	limit  int
	window time.Duration
	now    func() time.Time
}

func NewDatabase(pool *pgxpool.Pool, name string, limit int, window time.Duration) *DatabaseLimiter {
	return &DatabaseLimiter{
		pool:   pool,
		name:   name,
		limit:  limit,
		window: window,
		now:    time.Now,
	}
}

func (l *DatabaseLimiter) Allow(key string) bool {
	if l == nil || l.pool == nil || l.limit <= 0 || l.window <= 0 {
		return true
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	sum := sha256.Sum256([]byte(key))
	keyHash := hex.EncodeToString(sum[:])
	windowStart := l.now().UTC().Truncate(l.window)
	var count int
	err := l.pool.QueryRow(ctx, `
		INSERT INTO rate_limits (bucket, window_start, count)
		VALUES ($1, $2, 1)
		ON CONFLICT (bucket, window_start)
		DO UPDATE SET count = rate_limits.count + 1
		RETURNING count
	`, l.name+":"+keyHash, windowStart).Scan(&count)
	if err != nil {
		return false
	}
	return count <= l.limit
}
