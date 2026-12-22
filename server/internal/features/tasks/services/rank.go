package services

import (
	"context"
	"errors"
	"fmt"

	"github.com/jmoiron/sqlx"
	"github.com/marlonnienaber/Factum/server/internal/features/tasks/stores"
	"github.com/marlonnienaber/Factum/server/internal/features/tasks/types/transport"
	"github.com/marlonnienaber/Factum/server/internal/features/tasks/utils"
	"github.com/marlonnienaber/Factum/server/internal/shared"
	"roci.dev/fracdex"
)

type RankService struct {
	taskStore *stores.TaskStore
}

func NewRankService(taskStore *stores.TaskStore) *RankService {
	return &RankService{taskStore: taskStore}
}

func (service RankService) GetPrependUndatedUntrashedOpenRank(ctx context.Context, transaction *sqlx.Tx, userId int64) (string, error) {
	errorTraceMessage := "getting rank for prepending to undated, untrashed open task partition failed"

	lowestRank, err := service.taskStore.GetLowestUndatedUntrashedOpenTaskRank(ctx, transaction, userId)
	if err != nil {
		return "", fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	rank, err := calculatePrependRank(lowestRank)
	if err != nil {
		return "", fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return rank, nil
}

func (service RankService) GetPrependDatedUntrashedOpenRank(ctx context.Context, transaction *sqlx.Tx, userId int64, date *shared.Date) (string, error) {
	errorTraceMessage := "getting rank for prepending to dated, untrashed open task partition failed"

	lowestRank, err := service.taskStore.GetLowestDatedUntrashedOpenTaskRank(ctx, transaction, userId, date)
	if err != nil {
		return "", fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	rank, err := calculatePrependRank(lowestRank)
	if err != nil {
		return "", fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return rank, nil
}

func (service RankService) GetPrependDatedUntrashedDoneRank(ctx context.Context, transaction *sqlx.Tx, userId int64, date *shared.Date) (string, error) {
	errorTraceMessage := "getting rank for prepending to dated, untrashed done task partition failed"

	lowestRank, err := service.taskStore.GetLowestDatedUntrashedDoneTaskRank(ctx, transaction, userId, date)
	if err != nil {
		return "", fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	rank, err := calculatePrependRank(lowestRank)
	if err != nil {
		return "", fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return rank, nil
}

func (service RankService) GetAppendDatedUntrashedDoneRank(ctx context.Context, transaction *sqlx.Tx, userId int64, date *shared.Date) (string, error) {
	errorTraceMessage := "getting rank for appending to dated, untrashed done task partition failed"

	highestRank, err := service.taskStore.GetHighestDatedUntrashedDoneTaskRank(ctx, transaction, userId, date)
	if err != nil {
		return "", fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	rank, err := calculateAppendRank(highestRank)
	if err != nil {
		return "", fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return rank, nil
}

func (service RankService) GetPrependTrashedRank(ctx context.Context, transaction *sqlx.Tx, userId int64) (string, error) {
	errorTraceMessage := "getting rank for prepending to trashed task partition failed"

	lowestRank, err := service.taskStore.GetLowestTrashedTaskRank(ctx, transaction, userId)
	if err != nil {
		return "", fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	rank, err := calculatePrependRank(lowestRank)
	if err != nil {
		return "", fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return rank, nil
}

func (service RankService) GetPrependTrashedRanks(ctx context.Context, transaction *sqlx.Tx, userId int64, count int) ([]string, error) {
	errorTraceMessage := "getting ranks for prepending to trashed task partition failed"

	lowestRank, err := service.taskStore.GetLowestTrashedTaskRank(ctx, transaction, userId)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	ranks, err := calculatePrependRanks(lowestRank, count)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	return ranks, nil
}

func (service RankService) GetBatchToggleDoneRanks(
	ctx context.Context,
	transaction *sqlx.Tx,
	userId int64,
	countsByDate map[shared.Date]int,
	done bool,
) (map[shared.Date][]string, error) {
	errorTraceMessage := "getting ranks for batch toggle done failed"

	dates := make([]shared.Date, 0, len(countsByDate))
	for date := range countsByDate {
		dates = append(dates, date)
	}
	var boundaryRanksByDate map[shared.Date]*string
	var err error
	if done {
		boundaryRanksByDate, err = service.taskStore.GetHighestUntrashedTaskRanksByDate(ctx, transaction, userId, dates)
	} else {
		boundaryRanksByDate, err = service.taskStore.GetLowestUntrashedTaskRanksByDate(ctx, transaction, userId, dates)
	}
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	ranksByDate := make(map[shared.Date][]string, len(countsByDate))
	for date, count := range countsByDate {
		boundaryRank := boundaryRanksByDate[date]
		var ranks []string
		if done {
			ranks, err = calculateAppendRanks(boundaryRank, count)
		} else {
			ranks, err = calculatePrependRanks(boundaryRank, count)
		}
		if err != nil {
			return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
		}
		ranksByDate[date] = ranks
	}
	return ranksByDate, nil
}

func (service RankService) GetDragAndDropRank(
	ctx context.Context,
	transaction *sqlx.Tx,
	userId int64,
	taskId int64,
	request transport.TaskDragAndDropRequest,
) (string, error) {
	errorTraceMessage := "getting rank for drag and drop failed"

	previousTaskRank, err := service.getPreviousTaskRankForDragAndDrop(ctx, transaction, userId, taskId, request)
	if err != nil {
		return "", err
	}
	successorTaskRank, err := service.taskStore.GetSuccessorTaskRankForDragAndDrop(
		ctx,
		transaction,
		userId,
		taskId,
		request.Date,
		request.Done,
		request.Trashed,
		previousTaskRank,
	)
	if err != nil {
		return "", fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	rank, err := fracdex.KeyBetween(previousTaskRank, successorTaskRank)
	if err != nil {
		return "", fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return rank, nil
}

func calculateAppendRanks(highestRank *string, count int) ([]string, error) {
	errorTraceMessage := "calculating appending ranks failed"

	lowerBoundary := ""
	if highestRank != nil {
		lowerBoundary = *highestRank
	}

	ranks := make([]string, count)
	for index := range ranks {
		rank, err := fracdex.KeyBetween(lowerBoundary, "")
		if err != nil {
			return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
		}
		ranks[index] = rank
		lowerBoundary = rank
	}
	return ranks, nil
}

func calculateAppendRank(highestRank *string) (string, error) {
	errorTraceMessage := "calculating appending rank failed"

	lowerBoundary := ""
	if highestRank != nil {
		lowerBoundary = *highestRank
	}

	rank, err := fracdex.KeyBetween(lowerBoundary, "")
	if err != nil {
		return "", fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return rank, nil
}

func calculatePrependRanks(lowestRank *string, count int) ([]string, error) {
	errorTraceMessage := "calculating prepending ranks failed"

	upperBoundary := ""
	if lowestRank != nil {
		upperBoundary = *lowestRank
	}

	ranks := make([]string, count)
	for index := len(ranks) - 1; index >= 0; index-- {
		rank, err := fracdex.KeyBetween("", upperBoundary)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
		}
		ranks[index] = rank
		upperBoundary = rank
	}
	return ranks, nil
}

func calculatePrependRank(lowestRank *string) (string, error) {
	errorTraceMessage := "calculating prepending rank failed"

	upperBoundary := ""
	if lowestRank != nil {
		upperBoundary = *lowestRank
	}

	rank, err := fracdex.KeyBetween("", upperBoundary)
	if err != nil {
		return "", fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return rank, nil
}

func (service RankService) getPreviousTaskRankForDragAndDrop(
	ctx context.Context,
	transaction *sqlx.Tx,
	userId int64,
	taskId int64,
	request transport.TaskDragAndDropRequest,
) (string, error) {
	errorTraceMessage := "getting previous rank for drag and drop failed"

	if request.PreviousTaskId == nil {
		return "", nil
	}
	if *request.PreviousTaskId == taskId {
		return "", ErrRequestDataRepresentInvalidDragAndDropGesture
	}

	previousTask, err := service.taskStore.GetTaskByIdForUser(ctx, transaction, *request.PreviousTaskId, userId)
	if err != nil {
		if errors.Is(err, stores.ErrTaskNotFound) {
			return "", ErrPreviousTaskNotFound
		}
		return "", fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	previousTaskIsInTargetPartition := previousTask.Trashed == request.Trashed &&
		(request.Trashed || utils.DatesAreEqual(previousTask.Date, request.Date) && previousTask.Done == request.Done)
	if !previousTaskIsInTargetPartition {
		return "", ErrRequestDataRepresentInvalidDragAndDropGesture
	}

	return previousTask.Rank, nil
}
