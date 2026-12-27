package handlers

import (
	"log/slog"
	"net/http"

	"github.com/marlonnienaber/Factum/server/internal/features/tasks/stores"
	"github.com/marlonnienaber/Factum/server/internal/shared"
)

func NewGetDatedUntrashedDoneTodayTasksHandler(taskStore *stores.TaskStore, clock shared.Clock) shared.AuthenticatedHandlerFunc {
	return func(c *shared.AuthenticatedContext) {
		rank, rankErr := shared.GetOptionalRankQueryParameter(c, "rank")

		if rankErr != nil {
			c.JSON(http.StatusBadRequest, shared.InvalidQueryParameterErrorResponse)
			return
		}

		today := shared.NewDate(clock.Now())
		response, err := taskStore.GetDatedUntrashedDoneTodayTasks(c.Request.Context(), c.UserId, today, rank)
		if err != nil {
			slog.Error("handling get dated untrashed done today tasks failed", "error", err)
			c.JSON(http.StatusInternalServerError, shared.UnexpectedErrorResponse)
			return
		}

		c.JSON(http.StatusOK, response)
	}
}
