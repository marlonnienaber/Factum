package shared

import "time"

type Clock interface {
	Now() time.Time
}

type DefaultClock struct {
	location *time.Location
}

func NewDefaultClock(location *time.Location) *DefaultClock {
	return &DefaultClock{location: location}
}

func (clock *DefaultClock) Now() time.Time {
	return time.Now().In(clock.location)
}
