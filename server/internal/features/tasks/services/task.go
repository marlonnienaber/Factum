package services

import (
	"context"
	"errors"
	"fmt"

	"github.com/jmoiron/sqlx"
	categoriesStores "github.com/marlonnienaber/Factum/server/internal/features/categories/stores"
	"github.com/marlonnienaber/Factum/server/internal/features/tasks/stores"
	"github.com/marlonnienaber/Factum/server/internal/features/tasks/types/domain"
	"github.com/marlonnienaber/Factum/server/internal/features/tasks/types/transport"
	"github.com/marlonnienaber/Factum/server/internal/features/tasks/utils"
	"github.com/marlonnienaber/Factum/server/internal/shared"
)

var (
	ErrRequestDataRepresentInvalidDragAndDropGesture = errors.New("provided request data do not match a valid drag and drop gesture for the given task id")
	ErrPreviousTaskNotFound                          = errors.New("previous task not found")
	ErrMaximumTaskCountReached                       = errors.New("maximum task count reached")
	ErrTaskAlreadyTrashed                            = errors.New("task is already trashed")
	ErrTaskIsTrashed                                 = errors.New("task is trashed")
	ErrTaskAlreadyRestored                           = errors.New("task is already restored")
	ErrTaskAlreadyCompleted                          = errors.New("task is already completed")
	ErrTaskAlreadyOpen                               = errors.New("task is already open")
	ErrTaskNotTrashed                                = errors.New("task is not trashed")
)

const maximumTaskCountPerUser = 1_000

type TaskService struct {
	db            *sqlx.DB
	taskStore     *stores.TaskStore
	categoryStore *categoriesStores.CategoryStore
	rankService   *RankService
	clock         shared.Clock
}

func NewTaskService(
	db *sqlx.DB,
	taskStore *stores.TaskStore,
	categoryStore *categoriesStores.CategoryStore,
	rankService *RankService,
	clock shared.Clock,
) *TaskService {
	return &TaskService{
		db:            db,
		taskStore:     taskStore,
		categoryStore: categoryStore,
		rankService:   rankService,
		clock:         clock,
	}
}

func (service *TaskService) CreateTask(ctx context.Context, userId int64, request transport.CreateTaskRequest) (*transport.CreateTaskResponse, error) {
	errorTraceMessage := "creating task failed"

	task, err := shared.ExecuteAsSerializableTransaction(ctx, service.db, func(transaction *sqlx.Tx) (*transport.CreateTaskResponse, error) {
		taskCount, err := service.taskStore.CountTasksForUser(ctx, transaction, userId)
		if err != nil {
			return nil, err
		}
		if taskCount >= maximumTaskCountPerUser {
			return nil, ErrMaximumTaskCountReached
		}

		categoryExists, err := service.categoryStore.DoesCategoryExistForUser(ctx, transaction, request.CategoryId, userId)
		if err != nil {
			return nil, err
		}
		if !categoryExists {
			return nil, stores.ErrCategoryNotFound
		}

		var rank string
		if request.Date == nil {
			rank, err = service.rankService.GetPrependUndatedUntrashedOpenRank(ctx, transaction, userId)
		} else {
			rank, err = service.rankService.GetPrependDatedUntrashedOpenRank(ctx, transaction, userId, request.Date)
		}
		if err != nil {
			return nil, err
		}

		return service.taskStore.InsertTask(ctx, transaction, userId, request, rank)
	})
	if err != nil {
		if errors.Is(err, stores.ErrCategoryNotFound) || errors.Is(err, ErrMaximumTaskCountReached) {
			return nil, err
		}
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return task, nil
}

func (service *TaskService) UpdateTask(ctx context.Context, userId int64, request transport.UpdateTaskRequest) (*transport.UpdateTaskResponse, error) {
	errorTraceMessage := "updating task failed"

	taskResponse, err := shared.ExecuteAsSerializableTransaction(ctx, service.db, func(transaction *sqlx.Tx) (*transport.UpdateTaskResponse, error) {
		task, err := service.taskStore.GetTaskByIdForUser(ctx, transaction, request.Id, userId)
		if err != nil {
			return nil, err
		}

		categoryExists, err := service.categoryStore.DoesCategoryExistForUser(ctx, transaction, request.CategoryId, userId)
		if err != nil {
			return nil, err
		}
		if !categoryExists {
			return nil, stores.ErrCategoryNotFound
		}

		updatedDone := task.Done
		if request.Date == nil {
			updatedDone = false
		}

		dateChanged := !utils.DatesAreEqual(task.Date, request.Date)
		targetPartitionChanged := !task.Trashed && dateChanged
		if targetPartitionChanged {
			var rank string
			switch {
			case request.Date == nil:
				rank, err = service.rankService.GetPrependUndatedUntrashedOpenRank(ctx, transaction, userId)
			case updatedDone:
				rank, err = service.rankService.GetPrependDatedUntrashedDoneRank(ctx, transaction, userId, request.Date)
			default:
				rank, err = service.rankService.GetPrependDatedUntrashedOpenRank(ctx, transaction, userId, request.Date)
			}
			if err != nil {
				return nil, err
			}
			task.Rank = rank
		}

		task.CategoryId = request.CategoryId
		task.Title = request.Title
		task.Description = request.Description
		task.Date = request.Date
		task.Done = updatedDone

		if err := service.taskStore.UpdateTask(ctx, transaction, task); err != nil {
			return nil, err
		}

		return task.ToUpdateTaskResponse(), nil
	})
	if err != nil {
		switch {
		case errors.Is(err, stores.ErrTaskNotFound),
			errors.Is(err, stores.ErrCategoryNotFound):
			return nil, err
		default:
			return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
		}
	}

	return taskResponse, nil
}

func (service *TaskService) DragAndDropTask(ctx context.Context, userId int64, taskId int64, request transport.TaskDragAndDropRequest) (*transport.TaskDragAndDropResponse, error) {
	errorTraceMessage := "dragging and dropping task failed"

	response, err := shared.ExecuteAsSerializableTransaction(ctx, service.db, func(transaction *sqlx.Tx) (*transport.TaskDragAndDropResponse, error) {
		task, err := service.taskStore.GetTaskByIdForUser(ctx, transaction, taskId, userId)
		if err != nil {
			return nil, err
		}

		isValidDragAndDropAction := utils.IsValidDragAndDropAction(task, request)
		if !isValidDragAndDropAction {
			return nil, ErrRequestDataRepresentInvalidDragAndDropGesture
		}

		rank, err := service.rankService.GetDragAndDropRank(ctx, transaction, userId, taskId, request)
		if err != nil {
			return nil, err
		}

		task.Date = request.Date
		task.Done = request.Done
		task.Trashed = request.Trashed
		task.Rank = rank
		if err := service.taskStore.UpdateTaskForDragAndDrop(ctx, transaction, task); err != nil {
			return nil, err
		}

		return &transport.TaskDragAndDropResponse{Rank: rank}, nil
	})
	if err != nil {
		switch {
		case errors.Is(err, stores.ErrTaskNotFound),
			errors.Is(err, ErrRequestDataRepresentInvalidDragAndDropGesture),
			errors.Is(err, ErrPreviousTaskNotFound):
			return nil, err
		default:
			return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
		}
	}
	return response, nil
}

func (service *TaskService) TrashTask(ctx context.Context, userId int64, taskId int64) (*transport.TrashTaskResponse, error) {
	errorTraceMessage := "trashing task failed"

	response, err := shared.ExecuteAsSerializableTransaction(ctx, service.db, func(transaction *sqlx.Tx) (*transport.TrashTaskResponse, error) {
		task, err := service.taskStore.GetTaskByIdForUser(ctx, transaction, taskId, userId)
		if err != nil {
			return nil, err
		}
		if task.Trashed {
			return nil, ErrTaskAlreadyTrashed
		}

		rank, err := service.rankService.GetPrependTrashedRank(ctx, transaction, userId)
		if err != nil {
			return nil, err
		}

		if err := service.taskStore.TrashTask(ctx, transaction, userId, taskId, rank); err != nil {
			return nil, err
		}
		return &transport.TrashTaskResponse{Rank: rank}, nil
	})
	if err != nil {
		switch {
		case errors.Is(err, stores.ErrTaskNotFound),
			errors.Is(err, ErrTaskAlreadyTrashed):
			return nil, err
		default:
			return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
		}
	}

	return response, nil
}

func (service *TaskService) BatchTrashTasks(ctx context.Context, userId int64, taskIds []int64) ([]transport.BatchTrashTaskResponse, error) {
	errorTraceMessage := "batch trashing tasks failed"

	response, err := shared.ExecuteAsSerializableTransaction(ctx, service.db, func(transaction *sqlx.Tx) ([]transport.BatchTrashTaskResponse, error) {
		tasks, err := service.taskStore.GetTasksByIdsForUser(ctx, transaction, taskIds, userId)
		if err != nil {
			return nil, err
		}

		for _, task := range tasks {
			if task.Trashed {
				return nil, ErrTaskAlreadyTrashed
			}
		}

		ranks, err := service.rankService.GetPrependTrashedRanks(ctx, transaction, userId, len(taskIds))
		if err != nil {
			return nil, err
		}

		if err := service.taskStore.TrashTasks(ctx, transaction, userId, taskIds, ranks); err != nil {
			return nil, err
		}

		return service.createBatchTrashTasksResponse(taskIds, ranks), nil
	})
	if err != nil {
		switch {
		case errors.Is(err, stores.ErrTaskNotFound),
			errors.Is(err, ErrTaskAlreadyTrashed):
			return nil, err
		default:
			return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
		}
	}

	return response, nil
}

func (service *TaskService) RestoreTask(ctx context.Context, userId int64, taskId int64) (*transport.RestoreTaskResponse, error) {
	errorTraceMessage := "restoring task failed"

	response, err := shared.ExecuteAsSerializableTransaction(ctx, service.db, func(transaction *sqlx.Tx) (*transport.RestoreTaskResponse, error) {
		task, err := service.taskStore.GetTaskByIdForUser(ctx, transaction, taskId, userId)
		if err != nil {
			return nil, err
		}
		if !task.Trashed {
			return nil, ErrTaskAlreadyRestored
		}

		var rank string
		switch {
		case task.Date == nil:
			rank, err = service.rankService.GetPrependUndatedUntrashedOpenRank(ctx, transaction, userId)
		case task.Done:
			rank, err = service.rankService.GetPrependDatedUntrashedDoneRank(ctx, transaction, userId, task.Date)
		default:
			rank, err = service.rankService.GetPrependDatedUntrashedOpenRank(ctx, transaction, userId, task.Date)
		}
		if err != nil {
			return nil, err
		}

		if err := service.taskStore.RestoreTask(ctx, transaction, userId, taskId, rank); err != nil {
			return nil, err
		}

		return &transport.RestoreTaskResponse{Rank: rank}, nil
	})
	if err != nil {
		switch {
		case errors.Is(err, stores.ErrTaskNotFound),
			errors.Is(err, ErrTaskAlreadyRestored):
			return nil, err
		default:
			return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
		}
	}

	return response, nil
}

func (service *TaskService) DeleteTrashedTask(ctx context.Context, userId int64, taskId int64) error {
	errorTraceMessage := "deleting trashed task failed"

	err := shared.ExecuteAsSerializableTransactionWithoutResult(ctx, service.db, func(transaction *sqlx.Tx) error {
		task, err := service.taskStore.GetTaskByIdForUser(ctx, transaction, taskId, userId)
		if err != nil {
			return err
		}
		if !task.Trashed {
			return ErrTaskNotTrashed
		}

		return service.taskStore.DeleteTrashedTask(ctx, transaction, userId, taskId)
	})
	if err != nil {
		switch {
		case errors.Is(err, stores.ErrTaskNotFound),
			errors.Is(err, ErrTaskNotTrashed):
			return err
		default:
			return fmt.Errorf("%s: %w", errorTraceMessage, err)
		}
	}

	return nil
}

func (service *TaskService) ToggleTaskDone(ctx context.Context, userId int64, taskId int64) (*transport.ToggleTaskDoneResponse, error) {
	errorTraceMessage := "toggling task done failed"

	response, err := shared.ExecuteAsSerializableTransaction(ctx, service.db, func(transaction *sqlx.Tx) (*transport.ToggleTaskDoneResponse, error) {
		task, err := service.taskStore.GetTaskByIdForUser(ctx, transaction, taskId, userId)
		if err != nil {
			return nil, err
		}
		task.Done = !task.Done
		if task.Done && task.Date == nil {
			currentDate := shared.NewDate(service.clock.Now())
			task.Date = &currentDate
		}
		if task.Trashed {
			if err := service.taskStore.UpdateTaskDoneState(ctx, transaction, task); err != nil {
				return nil, err
			}
			return &transport.ToggleTaskDoneResponse{Date: *task.Date}, nil
		}

		var rank string
		if task.Done {
			rank, err = service.rankService.GetAppendDatedUntrashedDoneRank(ctx, transaction, userId, task.Date)
		} else {
			rank, err = service.rankService.GetPrependDatedUntrashedOpenRank(ctx, transaction, userId, task.Date)
		}
		if err != nil {
			return nil, err
		}
		task.Rank = rank

		if err := service.taskStore.UpdateTaskDoneState(ctx, transaction, task); err != nil {
			return nil, err
		}
		return &transport.ToggleTaskDoneResponse{Date: *task.Date, Rank: &rank}, nil
	})
	if err != nil {
		switch {
		case errors.Is(err, stores.ErrTaskNotFound):
			return nil, err
		default:
			return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
		}
	}

	return response, nil
}

func (service *TaskService) BatchCompleteTasks(ctx context.Context, userId int64, taskIds []int64) ([]transport.BatchCompleteTaskResponse, error) {
	errorTraceMessage := "batch completing tasks failed"
	currentDate := shared.NewDate(service.clock.Now())

	response, err := shared.ExecuteAsSerializableTransaction(ctx, service.db, func(transaction *sqlx.Tx) ([]transport.BatchCompleteTaskResponse, error) {
		tasks, err := service.taskStore.GetTasksByIdsForUser(ctx, transaction, taskIds, userId)
		if err != nil {
			return nil, err
		}

		if err := service.checkThatTasksAreUntrashed(tasks); err != nil {
			return nil, err
		}
		if err := service.checkThatTasksAreOpen(tasks); err != nil {
			return nil, err
		}
		service.setDoneFlagAndIfNeededDate(tasks, currentDate)

		if err := service.assignRanksForBatchDoneUpdate(ctx, transaction, userId, true, tasks); err != nil {
			return nil, err
		}
		if err := service.taskStore.BatchUpdateDoneForUntrashedTasks(ctx, transaction, userId, tasks, true); err != nil {
			return nil, err
		}

		return service.createBatchCompleteTasksResponse(tasks), nil
	})
	if err != nil {
		switch {
		case errors.Is(err, stores.ErrTaskNotFound),
			errors.Is(err, ErrTaskAlreadyCompleted),
			errors.Is(err, ErrTaskIsTrashed):
			return nil, err
		default:
			return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
		}
	}

	return response, nil
}

func (service *TaskService) BatchOpenTasks(ctx context.Context, userId int64, taskIds []int64) ([]transport.BatchOpenTaskResponse, error) {
	errorTraceMessage := "batch opening tasks failed"

	response, err := shared.ExecuteAsSerializableTransaction(ctx, service.db, func(transaction *sqlx.Tx) ([]transport.BatchOpenTaskResponse, error) {
		tasks, err := service.taskStore.GetTasksByIdsForUser(ctx, transaction, taskIds, userId)
		if err != nil {
			return nil, err
		}

		if err := service.checkThatTasksAreUntrashed(tasks); err != nil {
			return nil, err
		}
		if err := service.checkThatTasksAreCompleted(tasks); err != nil {
			return nil, err
		}
		service.unsetDoneFlag(tasks)

		if err := service.assignRanksForBatchDoneUpdate(ctx, transaction, userId, false, tasks); err != nil {
			return nil, err
		}
		if err := service.taskStore.BatchUpdateDoneForUntrashedTasks(ctx, transaction, userId, tasks, false); err != nil {
			return nil, err
		}

		return service.createBatchOpenTasksResponse(tasks), nil
	})
	if err != nil {
		switch {
		case errors.Is(err, stores.ErrTaskNotFound),
			errors.Is(err, ErrTaskAlreadyOpen),
			errors.Is(err, ErrTaskIsTrashed):
			return nil, err
		default:
			return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
		}
	}

	return response, nil
}

func (service *TaskService) checkThatTasksAreOpen(tasks []*domain.Task) error {
	for _, task := range tasks {
		if task.Done {
			return ErrTaskAlreadyCompleted
		}
	}
	return nil
}

func (service *TaskService) checkThatTasksAreCompleted(tasks []*domain.Task) error {
	for _, task := range tasks {
		if !task.Done {
			return ErrTaskAlreadyOpen
		}
	}
	return nil
}

func (service *TaskService) checkThatTasksAreUntrashed(tasks []*domain.Task) error {
	for _, task := range tasks {
		if task.Trashed {
			return ErrTaskIsTrashed
		}
	}
	return nil
}

func (service *TaskService) setDoneFlagAndIfNeededDate(tasks []*domain.Task, currentDate shared.Date) {
	for _, task := range tasks {
		task.Done = true
		if task.Date == nil {
			taskDate := currentDate
			task.Date = &taskDate
		}
	}
}

func (service *TaskService) unsetDoneFlag(tasks []*domain.Task) {
	for _, task := range tasks {
		task.Done = false
	}
}

func (service *TaskService) assignRanksForBatchDoneUpdate(
	ctx context.Context,
	transaction *sqlx.Tx,
	userId int64,
	targetDoneState bool,
	tasks []*domain.Task,
) error {
	tasksByDate := make(map[shared.Date][]*domain.Task)
	for _, task := range tasks {
		taskDate := *task.Date
		tasksByDate[taskDate] = append(tasksByDate[taskDate], task)
	}

	countsByDate := make(map[shared.Date]int, len(tasksByDate))
	for date, tasks := range tasksByDate {
		countsByDate[date] = len(tasks)
	}

	ranksByDate, err := service.rankService.GetBatchToggleDoneRanks(ctx, transaction, userId, countsByDate, targetDoneState)
	if err != nil {
		return err
	}
	for date, tasks := range tasksByDate {
		for index, task := range tasks {
			task.Rank = ranksByDate[date][index]
		}
	}
	return nil
}

func (service *TaskService) createBatchCompleteTasksResponse(tasks []*domain.Task) []transport.BatchCompleteTaskResponse {
	response := make([]transport.BatchCompleteTaskResponse, 0, len(tasks))
	for _, task := range tasks {
		response = append(response, transport.BatchCompleteTaskResponse{
			Id:   task.Id,
			Date: *task.Date,
			Rank: task.Rank,
		})
	}
	return response
}

func (service *TaskService) createBatchOpenTasksResponse(tasks []*domain.Task) []transport.BatchOpenTaskResponse {
	response := make([]transport.BatchOpenTaskResponse, 0, len(tasks))
	for _, task := range tasks {
		response = append(response, transport.BatchOpenTaskResponse{
			Id:   task.Id,
			Rank: task.Rank,
		})
	}
	return response
}

func (service *TaskService) createBatchTrashTasksResponse(taskIds []int64, ranks []string) []transport.BatchTrashTaskResponse {
	response := make([]transport.BatchTrashTaskResponse, 0, len(taskIds))
	for index, taskId := range taskIds {
		response = append(response, transport.BatchTrashTaskResponse{
			Id:   taskId,
			Rank: ranks[index],
		})
	}
	return response
}
