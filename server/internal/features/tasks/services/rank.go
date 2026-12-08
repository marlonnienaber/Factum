package services

import (
	"context"

	"github.com/jmoiron/sqlx"
	"github.com/marlonnienaber/Factum/server/internal/features/tasks/stores"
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
	wrapUnexpectedError := shared.GetWrapUnexpectedErrorHelper("getting rank for prepending to undated, untrashed open task partition failed")

	lowestRank, err := service.taskStore.GetLowestUndatedUntrashedOpenTaskRank(ctx, transaction, userId)
	if err != nil {
		return "", wrapUnexpectedError(err)
	}

	rank, err := calculatePrependRank(lowestRank)
	if err != nil {
		return "", wrapUnexpectedError(err)
	}

	return rank, nil
}

func (service RankService) GetPrependDatedUntrashedOpenRank(ctx context.Context, transaction *sqlx.Tx, userId int64, date *shared.Date) (string, error) {
	wrapUnexpectedError := shared.GetWrapUnexpectedErrorHelper("getting rank for prepending to dated, untrashed open task partition failed")

	lowestRank, err := service.taskStore.GetLowestDatedUntrashedOpenTaskRank(ctx, transaction, userId, date)
	if err != nil {
		return "", wrapUnexpectedError(err)
	}

	rank, err := calculatePrependRank(lowestRank)
	if err != nil {
		return "", wrapUnexpectedError(err)
	}

	return rank, nil
}

func (service RankService) GetPrependDatedUntrashedDoneRank(ctx context.Context, transaction *sqlx.Tx, userId int64, date *shared.Date) (string, error) {
	wrapUnexpectedError := shared.GetWrapUnexpectedErrorHelper("getting rank for prepending to dated, untrashed done task partition failed")

	lowestRank, err := service.taskStore.GetLowestDatedUntrashedDoneTaskRank(ctx, transaction, userId, date)
	if err != nil {
		return "", wrapUnexpectedError(err)
	}

	rank, err := calculatePrependRank(lowestRank)
	if err != nil {
		return "", wrapUnexpectedError(err)
	}

	return rank, nil
}

func (service RankService) GetPrependTrashedRank(ctx context.Context, transaction *sqlx.Tx, userId int64) (string, error) {
	wrapUnexpectedError := shared.GetWrapUnexpectedErrorHelper("getting rank for prepending to trashed task partition failed")

	lowestRank, err := service.taskStore.GetLowestTrashedTaskRank(ctx, transaction, userId)
	if err != nil {
		return "", wrapUnexpectedError(err)
	}

	rank, err := calculatePrependRank(lowestRank)
	if err != nil {
		return "", wrapUnexpectedError(err)
	}

	return rank, nil
}

func (service RankService) GetPrependTrashedRanks(ctx context.Context, transaction *sqlx.Tx, userId int64, count int) ([]string, error) {
	wrapUnexpectedError := shared.GetWrapUnexpectedErrorHelper("getting ranks for prepending to trashed task partition failed")

	lowestRank, err := service.taskStore.GetLowestTrashedTaskRank(ctx, transaction, userId)
	if err != nil {
		return nil, wrapUnexpectedError(err)
	}

	ranks := make([]string, count)
	for index := len(ranks) - 1; index >= 0; index-- {
		rank, err := calculatePrependRank(lowestRank)
		if err != nil {
			return nil, wrapUnexpectedError(err)
		}
		ranks[index] = rank
		lowestRank = &rank
	}
	return ranks, nil
}

func calculatePrependRank(lowestRank *string) (string, error) {
	wrapUnexpectedError := shared.GetWrapUnexpectedErrorHelper("calculating prepending rank failed")

	upperBoundary := ""
	if lowestRank != nil {
		upperBoundary = *lowestRank
	}

	rank, err := fracdex.KeyBetween("", upperBoundary)
	if err != nil {
		return "", wrapUnexpectedError(err)
	}

	return rank, nil
}
