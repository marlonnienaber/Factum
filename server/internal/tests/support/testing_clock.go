package support

import "time"

type TestingClock struct {
	currentTime time.Time
	location    *time.Location
}

func NewTestingClock(currentTime time.Time, location *time.Location) *TestingClock {
	return &TestingClock{currentTime: currentTime, location: location}
}

func (clock *TestingClock) Now() time.Time {
	return clock.currentTime.In(clock.location)
}

func (clock *TestingClock) Advance(duration time.Duration) {
	clock.currentTime = clock.currentTime.Add(duration)
}

func (clock *TestingClock) Set(currentTime time.Time) {
	clock.currentTime = currentTime
}
