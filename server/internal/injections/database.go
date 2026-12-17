package injections

import (
	"fmt"
	"github.com/jmoiron/sqlx"
	_ "github.com/lib/pq"
)

func NewDatabase(databaseURL string) (*sqlx.DB, error) {
	errorTraceMessage := "connecting to database failed"

	db, err := sqlx.Connect("postgres", databaseURL)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	return db, nil
}
