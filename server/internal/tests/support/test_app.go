package support

import (
	"context"
	"testing"
	"time"

	"github.com/marlonnienaber/Factum/server/internal/application"
	"github.com/marlonnienaber/Factum/server/internal/injections"
	"github.com/stretchr/testify/require"
)

type SystemUnderTest struct {
	*application.Application
	EmailService *TestingEmailService
	Clock        *TestingClock
}

func NewSystemUnderTest(env injections.Environment) SystemUnderTest {
	emailService := NewTestingEmailService()
	clock := NewTestingClock(time.Now(), env.TimeZone)
	app, err := application.NewApplication(
		env,
		DB,
		application.WithEmailService(emailService),
		application.WithClock(clock),
	)
	if err != nil {
		panic(err)
	}

	return SystemUnderTest{
		Application:  app,
		EmailService: emailService,
		Clock:        clock,
	}
}

func RunApplication(t *testing.T, sut SystemUnderTest) {
	t.Helper()

	ctx, stopApplication := context.WithCancel(t.Context())
	runErrors := make(chan error, 1)
	go func() { runErrors <- sut.Run(ctx, "127.0.0.1:0") }()
	t.Cleanup(func() {
		stopApplication()
		require.NoError(t, <-runErrors, "running application failed")
	})
}
