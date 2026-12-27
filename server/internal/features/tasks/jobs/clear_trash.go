package jobs

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/marlonnienaber/Factum/server/internal/features/tasks/stores"
	"github.com/marlonnienaber/Factum/server/internal/shared"
)

type ClearTrashJob struct {
	taskStore *stores.TaskStore
	clock     shared.Clock
}

func NewClearTrashJob(taskStore *stores.TaskStore, clock shared.Clock) *ClearTrashJob {
	return &ClearTrashJob{
		taskStore: taskStore,
		clock:     clock,
	}
}

func (job *ClearTrashJob) Run(ctx context.Context) {
	for {
		now := job.clock.Now()
		nextMidnight := time.Date(now.Year(), now.Month(), now.Day()+1, 0, 0, 0, 0, now.Location())
		timer := time.NewTimer(nextMidnight.Sub(now))

		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
			if err := job.clearTrash(ctx); err != nil {
				slog.Error("running clear trash job failed", "error", err)
			}
		}
	}
}

func (job *ClearTrashJob) clearTrash(ctx context.Context) error {
	errorTraceMessage := "clearing trash failed"

	deletedTaskCount, err := job.taskStore.DeleteAllTrashedTasks(ctx)
	if err != nil {
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	slog.Info("running clear trash job succeeded", "deletedTaskCount", deletedTaskCount)
	return nil
}
