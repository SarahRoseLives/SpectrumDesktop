package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"forgedesktop/api/internal/catalog"
	"forgedesktop/api/internal/changelog"
)

func main() {
	if len(os.Args) < 3 || os.Args[1] != "publish" {
		usage()
		os.Exit(1)
	}
	fs := flag.NewFlagSet("publish", flag.ExitOnError)
	visibility := fs.String("visibility", "admin", "admin or all")
	rollout := fs.Int("rollout", 0, "rollout percentage for non-admin users")
	_ = fs.Parse(os.Args[3:])
	dir := os.Args[2]

	databaseURL := os.Getenv("FORGE_DATABASE_URL")
	if databaseURL == "" {
		databaseURL = "postgres://forge:forge@127.0.0.1:5432/forge?sslmode=disable"
	}
	appsDir := os.Getenv("FORGE_APPS_DIR")
	if appsDir == "" {
		appsDir = "./data/apps"
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		fail("connect: %v", err)
	}
	defer pool.Close()
	if err := pool.Ping(ctx); err != nil {
		fail("ping: %v", err)
	}

	service := catalog.New(pool, appsDir, "")
	service.SetChangelog(changelog.New(pool))
	manifest, err := service.Publish(ctx, dir, *visibility, *rollout)
	if err != nil {
		fail("publish: %v", err)
	}
	fmt.Printf("published %s %s (visibility=%s rollout=%d%%)\n", manifest.ID, manifest.Version, *visibility, *rollout)
}

func usage() {
	fmt.Fprintln(os.Stderr, "usage: forge-app publish <directory> [--visibility admin|all] [--rollout 0-100]")
	fmt.Fprintln(os.Stderr, "environment: FORGE_DATABASE_URL, FORGE_APPS_DIR")
}

func fail(format string, args ...any) {
	fmt.Fprintf(os.Stderr, format+"\n", args...)
	os.Exit(1)
}
