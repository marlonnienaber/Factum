package application

import (
	"context"
	"fmt"
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jmoiron/sqlx"
	authHandlers "github.com/marlonnienaber/Factum/server/internal/features/authentication/handlers"
	authServices "github.com/marlonnienaber/Factum/server/internal/features/authentication/services"
	"github.com/marlonnienaber/Factum/server/internal/features/authentication/stores"
	categoriesHandlers "github.com/marlonnienaber/Factum/server/internal/features/categories/handlers"
	categoriesServices "github.com/marlonnienaber/Factum/server/internal/features/categories/services"
	categoriesStores "github.com/marlonnienaber/Factum/server/internal/features/categories/stores"
	tasksHandlers "github.com/marlonnienaber/Factum/server/internal/features/tasks/handlers"
	tasksJobs "github.com/marlonnienaber/Factum/server/internal/features/tasks/jobs"
	tasksServices "github.com/marlonnienaber/Factum/server/internal/features/tasks/services"
	tasksStores "github.com/marlonnienaber/Factum/server/internal/features/tasks/stores"
	"github.com/marlonnienaber/Factum/server/internal/injections"
	"github.com/marlonnienaber/Factum/server/internal/shared"
)

type Application struct {
	Router *gin.Engine
	jobs   []shared.Job
}

func NewApplication(env injections.Environment, db *sqlx.DB, injectionOptions ...InjectionOption) (*Application, error) {
	errorTraceMessage := "initializing application failed"

	gin.EnableJsonDecoderDisallowUnknownFields()
	shared.RegisterJsonPropertyNames()
	shared.RegisterRankValidation()
	shared.RegisterEmailVerificationTokenValidation()

	injectableComponents := injectableAppComponents{
		emailService: authServices.NewDevelopmentEmailService(),
		clock:        shared.NewDefaultClock(env.TimeZone),
	}
	for _, option := range injectionOptions {
		option.inject(&injectableComponents)
	}

	userStore := stores.NewUserStore(db)
	emailVerificationTokenRecordStore := stores.NewEmailVerificationTokenRecordStore(db)
	authenticationService := authServices.NewAuthenticationService(
		db,
		userStore,
		emailVerificationTokenRecordStore,
		injectableComponents.emailService,
		injectableComponents.clock,
		env,
	)
	categoryStore := categoriesStores.NewCategoryStore(db)
	categoryService := categoriesServices.NewCategoryService(db, categoryStore)
	taskStore := tasksStores.NewTaskStore(db)
	rankService := tasksServices.NewRankService(taskStore)
	taskService := tasksServices.NewTaskService(db, taskStore, categoryStore, rankService, injectableComponents.clock)

	clearTrashJob := tasksJobs.NewClearTrashJob(taskStore, injectableComponents.clock)

	app := gin.Default()
	sessionMiddleware, err := shared.NewSessionConfigurationMiddleware(env, db)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	app.Use(sessionMiddleware)
	api := app.Group("/api")

	api.POST(
		"/verify-email",
		authHandlers.NewVerifyEmailHandler(authenticationService),
	)
	api.POST(
		"/sign-up",
		authHandlers.NewSignUpHandler(authenticationService),
	)
	api.POST(
		"/sign-in",
		authHandlers.NewSignInHandler(authenticationService),
	)
	api.POST(
		"/sign-out",
		shared.RequireAuth(authHandlers.NewSignOutHandler(authenticationService)),
	)
	api.GET(
		"/current-authentication",
		shared.RequireAuth(authHandlers.NewGetCurrentAuthenticationHandler(userStore)),
	)

	api.GET(
		"/categories",
		shared.RequireAuth(categoriesHandlers.NewGetCategoriesHandler(categoryStore)),
	)
	api.POST(
		"/categories",
		shared.RequireAuth(categoriesHandlers.NewCreateCategoryHandler(categoryService)),
	)
	api.DELETE(
		"/categories/:id",
		shared.RequireAuth(categoriesHandlers.NewDeleteCategoryHandler(categoryStore)),
	)

	api.POST(
		"/tasks",
		shared.RequireAuth(tasksHandlers.NewCreateTaskHandler(taskService)),
	)
	api.PUT(
		"/tasks",
		shared.RequireAuth(tasksHandlers.NewUpdateTaskHandler(taskService)),
	)
	api.PATCH(
		"/tasks/:id/drag-and-drop",
		shared.RequireAuth(tasksHandlers.NewTaskDragAndDropHandler(taskService)),
	)
	api.PATCH(
		"/tasks/batch-complete",
		shared.RequireAuth(tasksHandlers.NewBatchCompleteTasksHandler(taskService)),
	)
	api.PATCH(
		"/tasks/batch-open",
		shared.RequireAuth(tasksHandlers.NewBatchOpenTasksHandler(taskService)),
	)
	api.PATCH(
		"/tasks/batch-trash",
		shared.RequireAuth(tasksHandlers.NewBatchTrashTasksHandler(taskService)),
	)
	api.PATCH(
		"/tasks/:id/trash",
		shared.RequireAuth(tasksHandlers.NewTrashTaskHandler(taskService)),
	)
	api.PATCH(
		"/tasks/:id/restore",
		shared.RequireAuth(tasksHandlers.NewRestoreTaskHandler(taskService)),
	)
	api.PATCH(
		"/tasks/:id/toggle-done",
		shared.RequireAuth(tasksHandlers.NewToggleTaskDoneHandler(taskService)),
	)
	api.DELETE(
		"/tasks/:id",
		shared.RequireAuth(tasksHandlers.NewDeleteTaskHandler(taskService)),
	)
	api.GET(
		"/tasks/today-progress",
		shared.RequireAuth(tasksHandlers.NewGetTodayProgressHandler(taskStore, injectableComponents.clock)),
	)
	api.GET(
		"/tasks/scheduling-state",
		shared.RequireAuth(tasksHandlers.NewGetSchedulingStateHandler(taskStore)),
	)
	api.GET(
		"/tasks/undated",
		shared.RequireAuth(tasksHandlers.NewGetUndatedTasksHandler(taskStore)),
	)
	api.GET(
		"/tasks/dated-untrashed-done",
		shared.RequireAuth(tasksHandlers.NewGetDatedUntrashedDoneTasksHandler(taskStore)),
	)
	api.GET(
		"/tasks/dated-untrashed-done-today",
		shared.RequireAuth(tasksHandlers.NewGetDatedUntrashedDoneTodayTasksHandler(taskStore, injectableComponents.clock)),
	)
	api.GET(
		"/tasks/dated-untrashed-open-today",
		shared.RequireAuth(tasksHandlers.NewGetDatedUntrashedOpenTodayTasksHandler(taskStore, injectableComponents.clock)),
	)
	api.GET(
		"/tasks/dated-untrashed-open",
		shared.RequireAuth(tasksHandlers.NewGetDatedUntrashedOpenTasksHandler(taskStore)),
	)
	api.GET(
		"/tasks/trashed",
		shared.RequireAuth(tasksHandlers.NewGetTrashedTasksHandler(taskStore)),
	)

	return &Application{
		Router: app,
		jobs:   []shared.Job{clearTrashJob},
	}, nil
}

func (app *Application) Run(ctx context.Context, address string) error {
	errorTraceMessage := "running application failed"

	jobsCtx, stopJobs := context.WithCancel(ctx)
	var runningJobs sync.WaitGroup
	for _, job := range app.jobs {
		runningJobs.Go(func() { job.Run(jobsCtx) })
	}

	server := &http.Server{Addr: address, Handler: app.Router}
	serverErrors := make(chan error, 1)
	go func() { serverErrors <- server.ListenAndServe() }()

	var err error
	select {
	case err = <-serverErrors:
	case <-ctx.Done():
		shutdownCtx, cancelShutdown := context.WithTimeout(context.Background(), 10*time.Second)
		if shutdownErr := server.Shutdown(shutdownCtx); shutdownErr != nil {
			err = fmt.Errorf("shutting down server failed: %w", shutdownErr)
		}
		cancelShutdown()
	}

	stopJobs()
	runningJobs.Wait()

	if err != nil {
		return fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	return nil
}
