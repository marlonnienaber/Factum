package support

import (
	"time"

	"github.com/gin-gonic/gin"
	"github.com/marlonnienaber/Factum/server/internal/application"
	"github.com/marlonnienaber/Factum/server/internal/injections"
)

type SystemUnderTest struct {
	Router       *gin.Engine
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
		Router:       app.Router,
		EmailService: emailService,
		Clock:        clock,
	}
}
