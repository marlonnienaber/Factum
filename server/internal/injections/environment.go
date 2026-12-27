package injections

import (
	"errors"
	"fmt"
	"os"
	"strings"
	"time"
	_ "time/tzdata"

	"github.com/joho/godotenv"
)

type Environment struct {
	ServerPort           string
	ClientPort           string
	AppUrl               string
	DatabaseUrl          string
	SignUpEmailWhitelist []string
	SessionCookieSecure  bool
	SessionSecretKey     string
	TimeZone             *time.Location
}

func LoadEnvironment() (Environment, error) {
	errorTraceMessage := "loading environment failed"

	if err := godotenv.Load(); err != nil && !errors.Is(err, os.ErrNotExist) {
		return Environment{}, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	serverPort := getStringEnvironmentVariable("SERVER_PORT", "3001")
	clientPort := getStringEnvironmentVariable("CLIENT_PORT", "5173")
	appUrl := getStringEnvironmentVariable("APP_URL", fmt.Sprintf("http://localhost:%s", clientPort))
	databaseUrl := getStringEnvironmentVariable("DATABASE_URL", "postgres://username:password@localhost:5435/factum_database?sslmode=disable")
	signUpEmailWhitelist := parseSignUpEmailWhitelist(getStringEnvironmentVariable("SIGN_UP_EMAIL_WHITELIST", ""))
	sessionCookieSecure, err := getBooleanEnvironmentVariable("SESSION_COOKIE_SECURE", false)
	if err != nil {
		return Environment{}, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}
	sessionSecretKey := getStringEnvironmentVariable("SESSION_SECRET_KEY", "dev-session-secret-key")
	timeZone, err := getTimeZoneEnvironmentVariable("TIME_ZONE", "Europe/Berlin")
	if err != nil {
		return Environment{}, fmt.Errorf("%s: %w", errorTraceMessage, err)
	}

	return Environment{
		ServerPort:           serverPort,
		ClientPort:           clientPort,
		AppUrl:               appUrl,
		DatabaseUrl:          databaseUrl,
		SignUpEmailWhitelist: signUpEmailWhitelist,
		SessionCookieSecure:  sessionCookieSecure,
		SessionSecretKey:     sessionSecretKey,
		TimeZone:             timeZone,
	}, nil
}

func getStringEnvironmentVariable(key, fallback string) string {
	if value, exists := os.LookupEnv(key); exists {
		return value
	}
	return fallback
}

func getBooleanEnvironmentVariable(key string, fallback bool) (bool, error) {
	value, exists := os.LookupEnv(key)
	if !exists {
		return fallback, nil
	}

	switch {
	case strings.EqualFold(value, "true"):
		return true, nil
	case strings.EqualFold(value, "false"):
		return false, nil
	default:
		return false, fmt.Errorf("invalid value for %s: %q", key, value)
	}
}

func getTimeZoneEnvironmentVariable(key, fallback string) (*time.Location, error) {
	value := getStringEnvironmentVariable(key, fallback)
	location, err := time.LoadLocation(value)
	if err != nil {
		return nil, fmt.Errorf("invalid value for %s: %q", key, value)
	}

	return location, nil
}

func parseSignUpEmailWhitelist(whitelistString string) []string {
	if whitelistString == "" {
		return []string{}
	}

	values := strings.Split(whitelistString, ",")
	emailWhitelist := make([]string, 0, len(values))

	for _, value := range values {
		email := strings.TrimSpace(strings.ToLower(value))
		if email != "" {
			emailWhitelist = append(emailWhitelist, email)
		}
	}

	return emailWhitelist
}
