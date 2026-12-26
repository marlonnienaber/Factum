package stores

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/lib/pq"
	"github.com/marlonnienaber/Factum/server/internal/features/tasks/types/domain"
	"github.com/marlonnienaber/Factum/server/internal/features/tasks/types/transport"
	"github.com/marlonnienaber/Factum/server/internal/shared"
)

const tasksBatchSize = 50

type dateAndRankPair struct {
	Date shared.Date `db:"date"`
	Rank string      `db:"rank"`
}

var (
	ErrCategoryNotFound      = errors.New("no category exists for the given id")
	ErrTaskNotFound          = errors.New("no task exists for the given id and user id")
	ErrTaskRankAlreadyExists = errors.New("task rank already exists in the target task list")
	ErrNoTrashedTasks        = errors.New("no trashed tasks exist for the given user id")
)

type TaskStore struct {
	db *sqlx.DB
}

func NewTaskStore(db *sqlx.DB) *TaskStore {
	return &TaskStore{
		db: db,
	}
}

func (store *TaskStore) DoTrashedTasksExist(ctx context.Context, userId int64) (bool, error) {
	errorTraceMessage := "checking whether trashed tasks exist failed"

	var trashedTasksExist bool
	err := store.db.GetContext(ctx, &trashedTasksExist, `
		SELECT EXISTS (
			SELECT 1
			FROM tasks
			WHERE user_id = $1
			  AND trashed = TRUE
		)
	`, userId)
	if err != nil {
		return false, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return trashedTasksExist, nil
}

func (store *TaskStore) GetTodayProgress(ctx context.Context, userId int64, today shared.Date) (*transport.GetTodayProgressResponse, error) {
	errorTraceMessage := "retrieving today's task progress failed"

	var response transport.GetTodayProgressResponse
	err := store.db.GetContext(ctx, &response, `
		SELECT COUNT(*) FILTER (WHERE done = FALSE) AS open_task_count,
		       COUNT(*) FILTER (WHERE done = TRUE) AS done_task_count
		FROM tasks
		WHERE user_id = $1
		  AND date = $2
		  AND trashed = FALSE
	`, userId, today)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return &response, nil
}

func (store *TaskStore) GetSchedulingState(ctx context.Context, userId int64) (*transport.GetSchedulingStateResponse, error) {
	errorTraceMessage := "retrieving task scheduling state failed"

	var response transport.GetSchedulingStateResponse
	err := store.db.GetContext(ctx, &response, `
		SELECT COUNT(*) FILTER (WHERE date IS NOT NULL) AS scheduled_task_count,
		       COUNT(*) FILTER (WHERE date IS NULL) AS pending_task_count
		FROM tasks
		WHERE user_id = $1
		  AND done = FALSE
		  AND trashed = FALSE
	`, userId)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return &response, nil
}

func (store *TaskStore) DeleteTrashedTask(ctx context.Context, transaction *sqlx.Tx, userId int64, taskId int64) error {
	errorTraceMessage := "deleting trashed task failed"

	result, err := transaction.ExecContext(ctx, `
		DELETE FROM tasks
		WHERE id = $1
		  AND user_id = $2
		  AND trashed = TRUE
	`, taskId, userId)
	if err != nil {
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	rowsAffected, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	if rowsAffected == 0 {
		return ErrTaskNotFound
	}

	return nil
}

func (store *TaskStore) DeleteTrashedTasks(ctx context.Context, userId int64) error {
	errorTraceMessage := "deleting trashed tasks failed"

	result, err := store.db.ExecContext(ctx, `
		DELETE FROM tasks
		WHERE user_id = $1
		  AND trashed = TRUE
	`, userId)
	if err != nil {
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	rowsAffected, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	if rowsAffected == 0 {
		return ErrNoTrashedTasks
	}

	return nil
}

func (store *TaskStore) GetTaskByIdForUser(ctx context.Context, transaction *sqlx.Tx, id int64, userId int64) (*domain.Task, error) {
	errorTraceMessage := "retrieving task by id and user id failed"

	var task domain.Task
	err := transaction.GetContext(ctx, &task, `
		SELECT id,
		       user_id,
		       category_id,
		       title,
		       description,
		       date,
		       rank,
		       done,
		       trashed
		FROM tasks
		WHERE id = $1
		  AND user_id = $2
	`, id, userId)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrTaskNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return &task, nil
}

func (store *TaskStore) GetTasksByIdsForUser(ctx context.Context, transaction *sqlx.Tx, ids []int64, userId int64) ([]*domain.Task, error) {
	errorTraceMessage := "retrieving tasks by ids and user id failed"

	tasks := make([]*domain.Task, 0, len(ids))
	err := transaction.SelectContext(ctx, &tasks, `
		SELECT id,
		       user_id,
		       category_id,
		       title,
		       description,
		       date,
		       rank,
		       done,
		       trashed
		FROM tasks
		WHERE id = ANY($1::BIGINT[])
		  AND user_id = $2
	`, pq.Array(ids), userId)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	if len(tasks) != len(ids) {
		return nil, ErrTaskNotFound
	}

	return tasks, nil
}

func (store *TaskStore) GetLowestUntrashedTaskRanksByDate(
	ctx context.Context,
	transaction *sqlx.Tx,
	userId int64,
	dates []shared.Date,
) (map[shared.Date]*string, error) {
	errorTraceMessage := "retrieving lowest untrashed task ranks by date failed"

	if len(dates) == 0 {
		return map[shared.Date]*string{}, nil
	}

	var dateAndRankPairs []dateAndRankPair
	err := transaction.SelectContext(ctx, &dateAndRankPairs, `
		SELECT date,
		       MIN(rank) AS rank
		FROM tasks
		WHERE user_id = $1
		  AND date = ANY($2::DATE[])
		  AND done = FALSE
		  AND trashed = FALSE
		GROUP BY date
	`, userId, pq.Array(dates))
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	lowestRanksByDate := make(map[shared.Date]*string, len(dateAndRankPairs))
	for index := range dateAndRankPairs {
		pair := &dateAndRankPairs[index]
		lowestRanksByDate[pair.Date] = &pair.Rank
	}
	return lowestRanksByDate, nil
}

func (store *TaskStore) GetHighestUntrashedTaskRanksByDate(
	ctx context.Context,
	transaction *sqlx.Tx,
	userId int64,
	dates []shared.Date,
) (map[shared.Date]*string, error) {
	errorTraceMessage := "retrieving highest untrashed task ranks by date failed"

	if len(dates) == 0 {
		return map[shared.Date]*string{}, nil
	}

	var dateAndRankPairs []dateAndRankPair
	err := transaction.SelectContext(ctx, &dateAndRankPairs, `
		SELECT date,
		       MAX(rank) AS rank
		FROM tasks
		WHERE user_id = $1
		  AND date = ANY($2::DATE[])
		  AND done = TRUE
		  AND trashed = FALSE
		GROUP BY date
	`, userId, pq.Array(dates))
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	highestRanksByDate := make(map[shared.Date]*string, len(dateAndRankPairs))
	for index := range dateAndRankPairs {
		pair := &dateAndRankPairs[index]
		highestRanksByDate[pair.Date] = &pair.Rank
	}
	return highestRanksByDate, nil
}

func (store *TaskStore) BatchUpdateDoneForUntrashedTasks(
	ctx context.Context,
	transaction *sqlx.Tx,
	userId int64,
	tasks []*domain.Task,
	done bool,
) error {
	if len(tasks) == 0 {
		return nil
	}

	errorTraceMessage := "updating untrashed tasks done state failed"

	ids := make([]int64, 0, len(tasks))
	dates := make([]shared.Date, 0, len(tasks))
	ranks := make([]string, 0, len(tasks))
	for _, task := range tasks {
		ids = append(ids, task.Id)
		dates = append(dates, *task.Date)
		ranks = append(ranks, task.Rank)
	}

	result, err := transaction.ExecContext(ctx, `
		UPDATE tasks
		SET date = updates.date,
		    rank = updates.rank,
		    done = $4
		FROM UNNEST(
			$1::BIGINT[],
			$2::DATE[],
			$3::TEXT[]
		) AS updates(id, date, rank)
		WHERE tasks.id = updates.id
		  AND tasks.user_id = $5
		  AND tasks.trashed = FALSE
	`, pq.Array(ids), pq.Array(dates), pq.Array(ranks), done, userId)
	if err != nil {
		var postgresError *pq.Error
		if errors.As(err, &postgresError) && postgresError.Constraint == "tasks_untrashed_user_id_done_date_rank_unique" {
			return ErrTaskRankAlreadyExists
		}
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	rowsAffected, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	if rowsAffected != int64(len(tasks)) {
		return ErrTaskNotFound
	}
	return nil
}

func (store *TaskStore) UpdateTaskForDragAndDrop(ctx context.Context, transaction *sqlx.Tx, task *domain.Task) error {
	errorTraceMessage := "updating task for drag and drop failed"

	result, err := transaction.ExecContext(ctx, `
		UPDATE tasks
		SET date = $1,
		    done = $2,
		    trashed = $3,
		    rank = $4
		WHERE id = $5
		  AND user_id = $6
	`, task.Date, task.Done, task.Trashed, task.Rank, task.Id, task.UserId)
	if err != nil {
		var postgresError *pq.Error
		if errors.As(err, &postgresError) &&
			(postgresError.Constraint == "tasks_untrashed_user_id_done_date_rank_unique" ||
				postgresError.Constraint == "tasks_trashed_user_id_rank_unique") {
			return ErrTaskRankAlreadyExists
		}
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	rowsAffected, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	if rowsAffected == 0 {
		return ErrTaskNotFound
	}

	return nil
}

func (store *TaskStore) GetSuccessorTaskRankForDragAndDrop(
	ctx context.Context,
	transaction *sqlx.Tx,
	userId int64,
	taskId int64,
	targetDate *shared.Date,
	targetDone bool,
	targetTrashed bool,
	previousTaskRank string,
) (string, error) {
	errorTraceMessage := "retrieving next task rank failed"

	var rank string
	err := transaction.GetContext(ctx, &rank, `
		SELECT rank
		FROM tasks
		WHERE user_id = $1
		  AND id <> $2
		  AND (
		      ($5 = TRUE AND trashed = TRUE)
		      OR ($5 = FALSE AND trashed = FALSE AND date IS NOT DISTINCT FROM $3 AND done = $4)
		  )
		  AND rank > $6
		ORDER BY rank
		LIMIT 1
	`, userId, taskId, targetDate, targetDone, targetTrashed, previousTaskRank)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	return rank, nil
}

func (store *TaskStore) TrashTask(ctx context.Context, transaction *sqlx.Tx, userId int64, taskId int64, rank string) error {
	errorTraceMessage := "updating task trash state failed"

	result, err := transaction.ExecContext(ctx, `
		UPDATE tasks
		SET trashed = TRUE,
		    rank = $1
		WHERE id = $2
		  AND user_id = $3
		  AND trashed = FALSE
	`, rank, taskId, userId)
	if err != nil {
		var postgresError *pq.Error
		if errors.As(err, &postgresError) && postgresError.Constraint == "tasks_trashed_user_id_rank_unique" {
			return ErrTaskRankAlreadyExists
		}
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	rowsAffected, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	if rowsAffected == 0 {
		return ErrTaskNotFound
	}

	return nil
}

func (store *TaskStore) RestoreTask(ctx context.Context, transaction *sqlx.Tx, userId int64, taskId int64, rank string) error {
	errorTraceMessage := "updating task restored state failed"

	result, err := transaction.ExecContext(ctx, `
		UPDATE tasks
		SET trashed = FALSE,
		    rank = $1
		WHERE id = $2
		  AND user_id = $3
		  AND trashed = TRUE
	`, rank, taskId, userId)
	if err != nil {
		var postgresError *pq.Error
		if errors.As(err, &postgresError) && postgresError.Constraint == "tasks_untrashed_user_id_done_date_rank_unique" {
			return ErrTaskRankAlreadyExists
		}
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	rowsAffected, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	if rowsAffected == 0 {
		return ErrTaskNotFound
	}

	return nil
}

func (store *TaskStore) TrashTasks(
	ctx context.Context,
	transaction *sqlx.Tx,
	userId int64,
	taskIds []int64,
	ranks []string,
) error {
	errorTraceMessage := "updating tasks trash state failed"

	result, err := transaction.ExecContext(ctx, `
		UPDATE tasks
		SET trashed = TRUE,
		    rank = updates.rank
		FROM UNNEST(
			$1::BIGINT[],
			$2::TEXT[]
		) AS updates(id, rank)
		WHERE tasks.id = updates.id
		  AND tasks.user_id = $3
		  AND tasks.trashed = FALSE
	`, pq.Array(taskIds), pq.Array(ranks), userId)
	if err != nil {
		var postgresError *pq.Error
		if errors.As(err, &postgresError) && postgresError.Constraint == "tasks_trashed_user_id_rank_unique" {
			return ErrTaskRankAlreadyExists
		}
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	rowsAffected, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	if rowsAffected != int64(len(taskIds)) {
		return ErrTaskNotFound
	}

	return nil
}

func (store *TaskStore) GetLowestTrashedTaskRank(ctx context.Context, transaction *sqlx.Tx, userId int64) (*string, error) {
	errorTraceMessage := "retrieving lowest trashed task rank failed"

	var rank string
	err := transaction.GetContext(ctx, &rank, `
		SELECT rank
		FROM tasks
		WHERE user_id = $1
		  AND trashed = TRUE
		ORDER BY rank ASC
		LIMIT 1
	`, userId)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return &rank, nil
}

func (store *TaskStore) UpdateTaskDoneState(ctx context.Context, transaction *sqlx.Tx, task *domain.Task) error {
	errorTraceMessage := "updating task done state failed"

	result, err := transaction.ExecContext(ctx, `
		UPDATE tasks
		SET date = $1,
		    rank = $2,
		    done = $3
		WHERE id = $4
		  AND user_id = $5
	`, task.Date, task.Rank, task.Done, task.Id, task.UserId)
	if err != nil {
		var postgresError *pq.Error
		if errors.As(err, &postgresError) && postgresError.Constraint == "tasks_untrashed_user_id_done_date_rank_unique" {
			return ErrTaskRankAlreadyExists
		}
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	rowsAffected, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	if rowsAffected == 0 {
		return ErrTaskNotFound
	}

	return nil
}

func (store *TaskStore) UpdateTask(ctx context.Context, transaction *sqlx.Tx, task *domain.Task) error {
	errorTraceMessage := "updating task failed"

	result, err := transaction.ExecContext(ctx, `
		UPDATE tasks
		SET category_id = $1,
		    title = $2,
		    description = $3,
		    date = $4,
		    rank = $5,
		    done = $6
		WHERE id = $7
		  AND user_id = $8
	`,
		task.CategoryId,
		task.Title,
		task.Description,
		task.Date,
		task.Rank,
		task.Done,
		task.Id,
		task.UserId,
	)
	if err != nil {
		var postgresError *pq.Error
		if errors.As(err, &postgresError) {
			switch postgresError.Constraint {
			case "tasks_category_id_foreign_key":
				return ErrCategoryNotFound
			case "tasks_untrashed_user_id_done_date_rank_unique", "tasks_trashed_user_id_rank_unique":
				return ErrTaskRankAlreadyExists
			}
		}
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	rowsAffected, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	if rowsAffected == 0 {
		return ErrTaskNotFound
	}

	return nil
}

func (store *TaskStore) GetLowestUndatedUntrashedOpenTaskRank(ctx context.Context, transaction *sqlx.Tx, userId int64) (*string, error) {
	errorTraceMessage := "retrieving lowest undated untrashed undone task rank failed"

	var rank string
	err := transaction.GetContext(ctx, &rank, `
		SELECT rank
		FROM tasks
		WHERE user_id = $1
		  AND date IS NULL
		  AND trashed = FALSE
		  AND done = FALSE
		ORDER BY rank ASC
		LIMIT 1
	`, userId)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return &rank, nil
}

func (store *TaskStore) GetLowestDatedUntrashedOpenTaskRank(ctx context.Context, transaction *sqlx.Tx, userId int64, date *shared.Date) (*string, error) {
	errorTraceMessage := "retrieving lowest dated untrashed open task rank failed"

	var rank string
	err := transaction.GetContext(ctx, &rank, `
		SELECT rank
		FROM tasks
		WHERE user_id = $1
		  AND date = $2
		  AND trashed = FALSE
		  AND done = FALSE
		ORDER BY rank ASC
		LIMIT 1
	`, userId, date)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return &rank, nil
}

func (store *TaskStore) GetLowestDatedUntrashedDoneTaskRank(ctx context.Context, transaction *sqlx.Tx, userId int64, date *shared.Date) (*string, error) {
	errorTraceMessage := "retrieving lowest dated untrashed done task rank failed"

	var rank string
	err := transaction.GetContext(ctx, &rank, `
		SELECT rank
		FROM tasks
		WHERE user_id = $1
		  AND date = $2
		  AND trashed = FALSE
		  AND done = TRUE
		ORDER BY rank ASC
		LIMIT 1
	`, userId, date)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return &rank, nil
}

func (store *TaskStore) GetHighestDatedUntrashedDoneTaskRank(ctx context.Context, transaction *sqlx.Tx, userId int64, date *shared.Date) (*string, error) {
	errorTraceMessage := "retrieving highest dated untrashed done task rank failed"

	var rank string
	err := transaction.GetContext(ctx, &rank, `
		SELECT rank
		FROM tasks
		WHERE user_id = $1
		  AND date = $2
		  AND trashed = FALSE
		  AND done = TRUE
		ORDER BY rank DESC
		LIMIT 1
	`, userId, date)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return &rank, nil
}

func (store *TaskStore) CountTasksForUser(ctx context.Context, transaction *sqlx.Tx, userId int64) (int64, error) {
	errorTraceMessage := "counting tasks for user failed"

	var taskCount int64
	if err := transaction.GetContext(ctx, &taskCount, "SELECT COUNT(*) FROM tasks WHERE user_id = $1", userId); err != nil {
		return 0, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return taskCount, nil
}

func (store *TaskStore) InsertTask(
	ctx context.Context,
	transaction *sqlx.Tx,
	userId int64,
	request transport.CreateTaskRequest,
	rank string,
) (*transport.CreateTaskResponse, error) {
	errorTraceMessage := "inserting task failed"

	var task transport.CreateTaskResponse
	err := transaction.GetContext(ctx, &task, `
		INSERT INTO tasks (user_id, category_id, title, description, date, rank)
		VALUES ($1, $2, $3, $4, $5, $6)
		RETURNING id,
		          rank
	`,
		userId,
		request.CategoryId,
		request.Title,
		request.Description,
		request.Date,
		rank,
	)
	if err != nil {
		var postgresError *pq.Error
		if errors.As(err, &postgresError) && postgresError.Constraint == "tasks_category_id_foreign_key" {
			return nil, ErrCategoryNotFound
		}
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return &task, nil
}

func (store *TaskStore) GetUndatedUntrashedUndoneTasks(ctx context.Context, userId int64, categoryIds []int64, rank *string) (*transport.GetUndatedTasksResponse, error) {
	errorTraceMessage := "retrieving undated untrashed undone tasks failed"

	tasks := make([]transport.UndatedTaskResponse, 0, tasksBatchSize+1)
	err := store.db.SelectContext(ctx, &tasks, `
		SELECT id,
		       category_id,
		       title,
		       description,
		       rank
		FROM tasks
		WHERE user_id = $1
		  AND (cardinality($2::BIGINT[]) = 0 OR category_id = ANY($2))
		  AND date IS NULL
		  AND trashed = FALSE
		  AND done = FALSE
		  AND ($3::TEXT IS NULL OR rank > $3)
		ORDER BY rank ASC
		LIMIT $4
	`, userId, pq.Array(categoryIds), rank, tasksBatchSize+1)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	hasMore := len(tasks) > tasksBatchSize
	if hasMore {
		tasks = tasks[:tasksBatchSize]
	}

	return &transport.GetUndatedTasksResponse{Tasks: tasks, HasMore: hasMore}, nil
}

func (store *TaskStore) GetDatedUntrashedOpenTodayTasks(
	ctx context.Context,
	userId int64,
	today shared.Date,
	rank *string,
) (*transport.GetDatedUntrashedTasksResponse, error) {
	errorTraceMessage := "retrieving dated untrashed open today tasks failed"

	tasks := make([]transport.DatedUntrashedTaskResponse, 0, tasksBatchSize+1)
	err := store.db.SelectContext(ctx, &tasks, `
		SELECT id,
		       category_id,
		       title,
		       description,
		       date,
		       rank
		FROM tasks
		WHERE user_id = $1
		  AND date = $2
		  AND trashed = FALSE
		  AND done = FALSE
		  AND ($3::TEXT IS NULL OR rank > $3)
		ORDER BY rank ASC
		LIMIT $4
	`, userId, today, rank, tasksBatchSize+1)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	hasMore := len(tasks) > tasksBatchSize
	if hasMore {
		tasks = tasks[:tasksBatchSize]
	}

	return &transport.GetDatedUntrashedTasksResponse{Tasks: tasks, HasMore: hasMore}, nil
}

func (store *TaskStore) GetDatedUntrashedDoneTodayTasks(
	ctx context.Context,
	userId int64,
	today shared.Date,
	rank *string,
) (*transport.GetDatedUntrashedTasksResponse, error) {
	errorTraceMessage := "retrieving dated untrashed done today tasks failed"

	tasks := make([]transport.DatedUntrashedTaskResponse, 0, tasksBatchSize+1)
	err := store.db.SelectContext(ctx, &tasks, `
		SELECT id,
		       category_id,
		       title,
		       description,
		       date,
		       rank
		FROM tasks
		WHERE user_id = $1
		  AND date = $2
		  AND trashed = FALSE
		  AND done = TRUE
		  AND ($3::TEXT IS NULL OR rank > $3)
		ORDER BY rank ASC
		LIMIT $4
	`, userId, today, rank, tasksBatchSize+1)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	hasMore := len(tasks) > tasksBatchSize
	if hasMore {
		tasks = tasks[:tasksBatchSize]
	}

	return &transport.GetDatedUntrashedTasksResponse{Tasks: tasks, HasMore: hasMore}, nil
}

func (store *TaskStore) GetDatedUntrashedOpenTasks(
	ctx context.Context,
	userId int64,
	categoryIds []int64,
	date *time.Time,
	rank *string,
) (*transport.GetDatedUntrashedTasksResponse, error) {
	errorTraceMessage := "retrieving dated untrashed open tasks failed"

	tasks := make([]transport.DatedUntrashedTaskResponse, 0, tasksBatchSize+1)
	err := store.db.SelectContext(ctx, &tasks, `
		SELECT id,
		       category_id,
		       title,
		       description,
		       date,
		       rank
		FROM tasks
		WHERE user_id = $1
		  AND (cardinality($2::BIGINT[]) = 0 OR category_id = ANY($2))
		  AND date IS NOT NULL
		  AND trashed = FALSE
		  AND done = FALSE
		  AND (
		      ($3::DATE IS NULL AND $4::TEXT IS NULL)
		      OR (
		          $3::DATE IS NOT NULL
		          AND $4::TEXT IS NOT NULL
		          AND (
		              date > $3
		              OR (date = $3 AND rank > $4)
		          )
		      )
		  )
		ORDER BY date ASC, rank ASC
		LIMIT $5
	`, userId, pq.Array(categoryIds), date, rank, tasksBatchSize+1)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	hasMore := len(tasks) > tasksBatchSize
	if hasMore {
		tasks = tasks[:tasksBatchSize]
	}

	return &transport.GetDatedUntrashedTasksResponse{Tasks: tasks, HasMore: hasMore}, nil
}

func (store *TaskStore) GetDatedUntrashedDoneTasks(
	ctx context.Context,
	userId int64,
	categoryIds []int64,
	startDate *time.Time,
	endDate *time.Time,
	cursorDate *time.Time,
	cursorRank *string,
) (*transport.GetDatedUntrashedTasksResponse, error) {
	errorTraceMessage := "retrieving dated untrashed done tasks failed"

	tasks := make([]transport.DatedUntrashedTaskResponse, 0, tasksBatchSize+1)
	err := store.db.SelectContext(ctx, &tasks, `
		SELECT id,
		       category_id,
		       title,
		       description,
		       date,
		       rank
		FROM tasks
		WHERE user_id = $1
		  AND date IS NOT NULL
		  AND trashed = FALSE
		  AND done = TRUE
		  AND (cardinality($2::BIGINT[]) = 0 OR category_id = ANY($2))
		  AND ($3::DATE IS NULL OR date >= $3)
		  AND ($4::DATE IS NULL OR date <= $4)
		  AND (
		      ($5::DATE IS NULL AND $6::TEXT IS NULL)
		      OR (
		          $5::DATE IS NOT NULL
		          AND $6::TEXT IS NOT NULL
		          AND (date < $5 OR (date = $5 AND rank > $6))
		      )
		  )
		ORDER BY date DESC, rank ASC
		LIMIT $7
	`, userId, pq.Array(categoryIds), startDate, endDate, cursorDate, cursorRank, tasksBatchSize+1)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	hasMore := len(tasks) > tasksBatchSize
	if hasMore {
		tasks = tasks[:tasksBatchSize]
	}

	return &transport.GetDatedUntrashedTasksResponse{Tasks: tasks, HasMore: hasMore}, nil
}

func (store *TaskStore) GetTrashedTasks(
	ctx context.Context,
	userId int64,
	categoryIds []int64,
	startDate *time.Time,
	endDate *time.Time,
	rank *string,
) (*transport.GetTrashedTasksResponse, error) {
	errorTraceMessage := "retrieving trashed tasks failed"

	tasks := make([]transport.TrashedTaskResponse, 0, tasksBatchSize+1)
	err := store.db.SelectContext(ctx, &tasks, `
		SELECT id,
		       category_id,
		       title,
		       description,
		       date,
		       done,
		       rank
		FROM tasks
		WHERE user_id = $1
		  AND trashed = TRUE
		  AND (cardinality($2::BIGINT[]) = 0 OR category_id = ANY($2))
		  AND ($3::DATE IS NULL OR date >= $3)
		  AND ($4::DATE IS NULL OR date <= $4)
		  AND ($5::TEXT IS NULL OR rank > $5)
		ORDER BY rank ASC
		LIMIT $6
	`, userId, pq.Array(categoryIds), startDate, endDate, rank, tasksBatchSize+1)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	hasMore := len(tasks) > tasksBatchSize
	if hasMore {
		tasks = tasks[:tasksBatchSize]
	}

	return &transport.GetTrashedTasksResponse{Tasks: tasks, HasMore: hasMore}, nil
}
