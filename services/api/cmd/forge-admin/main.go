package main

import (
	"context"
	"fmt"
	"os"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"forgedesktop/api/internal/auth"
	"forgedesktop/api/internal/changelog"
)

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(1)
	}
	databaseURL := os.Getenv("FORGE_DATABASE_URL")
	if databaseURL == "" {
		databaseURL = "postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable"
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		fail("connect: %v", err)
	}
	defer pool.Close()
	if err := pool.Ping(ctx); err != nil {
		fail("ping: %v", err)
	}

	switch os.Args[1] {
	case "list":
		list(ctx, pool)
	case "passwd":
		if len(os.Args) != 3 {
			usage()
			os.Exit(1)
		}
		passwd(ctx, pool, os.Args[2])
	case "promote":
		if len(os.Args) != 3 {
			usage()
			os.Exit(1)
		}
		setRole(ctx, pool, os.Args[2], "admin")
	case "demote":
		if len(os.Args) != 3 {
			usage()
			os.Exit(1)
		}
		setRole(ctx, pool, os.Args[2], "member")
	case "release":
		version := ""
		if len(os.Args) > 2 {
			version = os.Args[2]
		}
		publishRelease(ctx, pool, version)
	default:
		usage()
		os.Exit(1)
	}
}

func usage() {
	fmt.Fprintln(os.Stderr, "usage: forge-admin <list|passwd|promote|demote> [email]")
	fmt.Fprintln(os.Stderr, "       forge-admin release [version]")
	fmt.Fprintln(os.Stderr, "passwd reads the new password from FORGE_NEW_PASSWORD")
}

func fail(format string, args ...any) {
	fmt.Fprintf(os.Stderr, format+"\n", args...)
	os.Exit(1)
}

func list(ctx context.Context, pool *pgxpool.Pool) {
	rows, err := pool.Query(ctx, `SELECT email, name, role, created_at FROM users ORDER BY created_at`)
	if err != nil {
		fail("list users: %v", err)
	}
	defer rows.Close()
	for rows.Next() {
		var email, name, role string
		var created time.Time
		if err := rows.Scan(&email, &name, &role, &created); err != nil {
			fail("scan user: %v", err)
		}
		fmt.Printf("%-8s %-36s %-20s %s\n", role, email, name, created.UTC().Format(time.RFC3339))
	}
}

func passwd(ctx context.Context, pool *pgxpool.Pool, email string) {
	password := os.Getenv("FORGE_NEW_PASSWORD")
	if len(password) < 8 {
		fail("FORGE_NEW_PASSWORD must be at least 8 characters")
	}
	hash, err := auth.NewPasswordHasher().Hash(password)
	if err != nil {
		fail("hash password: %v", err)
	}
	var userID string
	if err := pool.QueryRow(ctx, `SELECT id::text FROM users WHERE lower(email) = lower($1)`, email).Scan(&userID); err != nil {
		fail("user not found: %s", email)
	}
	if _, err := pool.Exec(ctx, `
		UPDATE users SET password_hash = $1, updated_at = now()
		WHERE id = $2::uuid
	`, hash, userID); err != nil {
		fail("update password: %v", err)
	}
	if _, err := pool.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1::uuid`, userID); err != nil {
		fail("revoke sessions: %v", err)
	}
	fmt.Printf("password updated for %s; existing sessions revoked\n", email)
}

func setRole(ctx context.Context, pool *pgxpool.Pool, email, role string) {
	tag, err := pool.Exec(ctx, `UPDATE users SET role = $1, updated_at = now() WHERE lower(email) = lower($2)`, role, email)
	if err != nil {
		fail("update role: %v", err)
	}
	if tag.RowsAffected() == 0 {
		fail("user not found: %s", email)
	}
	fmt.Printf("%s is now %s\n", email, role)
}

func publishRelease(ctx context.Context, pool *pgxpool.Pool, version string) {
	if version == "" {
		version = time.Now().UTC().Format("20060102-150405")
	}
	var updated time.Time
	err := pool.QueryRow(ctx, `
		INSERT INTO system_settings (key, value, updated_at)
		VALUES ('release_version', $1, now())
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
		RETURNING updated_at
	`, version).Scan(&updated)
	if err != nil {
		fail("publish release: %v", err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO audit_log (action, subject) VALUES ('admin.release', $1)`, version); err != nil {
		fail("record release audit: %v", err)
	}
	if err := changelog.New(pool).RecordShellRelease(ctx, version); err != nil {
		fmt.Fprintf(os.Stderr, "warning: record changelog: %v\n", err)
	}
	fmt.Printf("release notice set to %s at %s\n", version, updated.UTC().Format(time.RFC3339))
}
