package shared

import (
	"fmt"
	"net/http"

	"github.com/gin-contrib/sessions"
	"github.com/gin-contrib/sessions/postgres"
	"github.com/gin-gonic/gin"
	"github.com/jmoiron/sqlx"
	"github.com/marlonnienaber/Factum/server/internal/injections"
)

func NewSessionConfigurationMiddleware(env injections.Environment, db *sqlx.DB) (gin.HandlerFunc, error) {
	errorTraceMessage := "initializing session middleware failed"

	store, err := postgres.NewStore(db.DB, []byte(env.SessionSecretKey))
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	store.Options(sessions.Options{
		Path:     "/",
		Secure:   env.SessionCookieSecure,
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
	})

	return sessions.Sessions("factumSession", store), nil
}
