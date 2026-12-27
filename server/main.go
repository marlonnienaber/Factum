package main

import (
	"context"
	"log/slog"
	"os"
	"os/signal"
	"syscall"

	"github.com/marlonnienaber/Factum/server/internal/application"
	"github.com/marlonnienaber/Factum/server/internal/injections"
)

func main() {
	errorTraceMessage := "running server failed"

	env, err := injections.LoadEnvironment()
	if err != nil {
		slog.Error(errorTraceMessage, "error", err)
		os.Exit(1)
	}

	db, err := injections.NewDatabase(env.DatabaseUrl)
	if err != nil {
		slog.Error(errorTraceMessage, "error", err)
		os.Exit(1)
	}

	app, err := application.NewApplication(env, db)
	if err != nil {
		slog.Error(errorTraceMessage, "error", err)
		os.Exit(1)
	}

	ctx, stopListeningForSignals := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	context.AfterFunc(ctx, stopListeningForSignals)

	if err := app.Run(ctx, ":"+env.ServerPort); err != nil {
		slog.Error(errorTraceMessage, "error", err)
		os.Exit(1)
	}
}
