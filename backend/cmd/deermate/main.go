package main

import (
	"context"
	"fmt"
	"github.com/mzydmer/deermate/backend/internal/controlplane"
	"github.com/mzydmer/deermate/backend/internal/observability"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

func env(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
func main() {
	if len(os.Args) == 2 && os.Args[1] == "capabilities" {
		fmt.Println(`{"capabilities":["restore-quarantine-v1"]}`)
		return
	}
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		client := &http.Client{Timeout: 4 * time.Second}
		resp, err := client.Get("http://127.0.0.1:8080/health/ready")
		if err != nil {
			os.Exit(1)
		}
		resp.Body.Close()
		if resp.StatusCode != 200 {
			os.Exit(1)
		}
		return
	}
	if err := run(); err != nil {
		slog.Error("control plane stopped", "error", err)
		os.Exit(1)
	}
}
func run() error {
	shutdownTelemetry := observability.Setup(context.Background())
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = shutdownTelemetry(ctx)
	}()
	runtimeURL := env("DEERMATE_RUNTIME_URL", "http://127.0.0.1:8001")
	// Runtime owns its initial SQLAlchemy schema; wait until its migration has completed.
	client := &http.Client{Timeout: 2 * time.Second}
	deadline := time.Now().Add(120 * time.Second)
	for {
		r, e := client.Get(runtimeURL + "/health/ready")
		if e == nil {
			r.Body.Close()
			if r.StatusCode == 200 {
				break
			}
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("runtime did not become ready before control-plane startup")
		}
		time.Sleep(time.Second)
	}
	databasePath := env("DEERMATE_DATABASE_PATH", "./data/deerflow.db")
	store, err := controlplane.OpenStore(databasePath)
	if err != nil {
		return err
	}
	defer store.DB.Close()
	handler, err := controlplane.NewServer(store, controlplane.Config{RuntimeURL: runtimeURL, Deployment: os.Getenv("DEERMATE_DEPLOYMENT"), Origin: env("DEERMATE_ORIGIN", "http://localhost:2026"), AllowedHosts: strings.Split(env("DEERMATE_ALLOWED_HOSTS", "localhost:2026,127.0.0.1:2026,127.0.0.1:8080,control:8080"), ","), JWTSecret: os.Getenv("AUTH_JWT_SECRET"), ContinuousEnabled: env("DEERMATE_CONTINUOUS_ENABLED", "true") == "true", RestoreQuarantine: env("DEERMATE_RESTORE_QUARANTINE", "false") == "true", GitHubRepository: os.Getenv("DEERMATE_GITHUB_REPOSITORY"), GitHubSecretHome: os.Getenv("DEERMATE_GITHUB_SECRET_HOME"), AuthorizationHome: env("DEERMATE_AUTHORIZATION_HOME", filepath.Join(filepath.Dir(filepath.Dir(databasePath)), "agent-authorizations"))})
	if err != nil {
		return err
	}
	server := &http.Server{Addr: env("DEERMATE_LISTEN", ":8080"), Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 32 << 10}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer stop()
	go handler.RunMemoryQueue(ctx)
	go handler.RunMemoryExtractionQueue(ctx)
	go handler.RunMemoryHistoryQueue(ctx)
	go handler.RunMemoryConsolidationQueue(ctx)
	go handler.RunContinuousQueue(ctx)
	go handler.RunTriggerQueue(ctx)
	go handler.RunDelegationQueue(ctx)
	done := make(chan struct{})
	go func() {
		defer close(done)
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdown)
	}()
	slog.Info("Go control plane ready", "listen", server.Addr)
	err = server.ListenAndServe()
	stop()
	<-done
	if err == http.ErrServerClosed {
		return nil
	}
	return err
}
