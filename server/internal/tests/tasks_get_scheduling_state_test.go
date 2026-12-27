package tests

import (
	"encoding/json"
	"net/http"
	"testing"

	categoriesTransport "github.com/marlonnienaber/Factum/server/internal/features/categories/types/transport"
	tasksTransport "github.com/marlonnienaber/Factum/server/internal/features/tasks/types/transport"
	"github.com/marlonnienaber/Factum/server/internal/shared"
	"github.com/marlonnienaber/Factum/server/internal/tests/support"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTasksGetSchedulingStateUnauthenticated(t *testing.T) {
	sut := support.PrepareTestEnvironment(t)
	router := sut.Router

	resp := support.MakeJsonRequest(t, router, http.MethodGet, "/api/tasks/scheduling-state", nil)

	support.AssertErrorResponse(
		t,
		resp,
		http.StatusUnauthorized,
		"authentication_required",
		"This endpoint requires authentication. Please sign-in.",
	)
}

func TestTasksGetSchedulingStateNoTasks(t *testing.T) {
	sut := support.PrepareTestEnvironment(t, support.TestUser1Email)
	router := sut.Router
	signUpResp := support.MakeVerifyEmailSignUpAndSignInRequests(t, sut, support.TestUser1Email, support.TestUser1Password)
	cookies := signUpResp.Result().Cookies()

	resp := support.MakeJsonRequest(t, router, http.MethodGet, "/api/tasks/scheduling-state", nil, cookies...)
	require.Equal(t, http.StatusOK, resp.Code)
	var respBody tasksTransport.GetSchedulingStateResponse
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&respBody), "failed to decode response")

	assert.Zero(t, respBody.ScheduledTaskCount)
	assert.Zero(t, respBody.PendingTaskCount)
}

func TestTasksGetSchedulingState(t *testing.T) {
	sut := support.PrepareTestEnvironment(t, support.TestUser1Email)
	router := sut.Router
	signUpResp := support.MakeVerifyEmailSignUpAndSignInRequests(t, sut, support.TestUser1Email, support.TestUser1Password)
	cookies := signUpResp.Result().Cookies()

	firstCategoryResp := support.MakeCreateCategoryRequest(t, router, "Work", "#3b82f6", cookies...)
	require.Equal(t, http.StatusCreated, firstCategoryResp.Code)
	var firstCategory categoriesTransport.CategoryResponse
	require.NoError(t, json.NewDecoder(firstCategoryResp.Body).Decode(&firstCategory), "failed to decode category response")
	secondCategoryResp := support.MakeCreateCategoryRequest(t, router, "Personal", "#22c55e", cookies...)
	require.Equal(t, http.StatusCreated, secondCategoryResp.Code)
	var secondCategory categoriesTransport.CategoryResponse
	require.NoError(t, json.NewDecoder(secondCategoryResp.Body).Decode(&secondCategory), "failed to decode category response")

	today := shared.NewDate(sut.Clock.Now())
	pastDate := shared.NewDate(today.AddDate(0, 0, -1))
	futureDate := shared.NewDate(today.AddDate(0, 0, 1))
	pastTasks := support.PrepareOpenDatedUntrashedTasks(t, router, firstCategory.Id, pastDate, cookies...)
	todayTasks := support.PrepareOpenDatedUntrashedTasks(t, router, secondCategory.Id, today, cookies...)
	futureTasks := support.PrepareOpenDatedUntrashedTasks(t, router, firstCategory.Id, futureDate, cookies...)
	firstUndatedTasks := support.PrepareOpenUndatedUntrashedTasks(t, router, firstCategory.Id, cookies...)
	secondUndatedTasks := support.PrepareOpenUndatedUntrashedTasks(t, router, secondCategory.Id, cookies...)

	resp := support.MakeJsonRequest(t, router, http.MethodGet, "/api/tasks/scheduling-state", nil, cookies...)
	require.Equal(t, http.StatusOK, resp.Code)
	var respBody tasksTransport.GetSchedulingStateResponse
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&respBody), "failed to decode response")

	assert.Equal(t, int64(len(pastTasks)+len(todayTasks)+len(futureTasks)), respBody.ScheduledTaskCount)
	assert.Equal(t, int64(len(firstUndatedTasks)+len(secondUndatedTasks)), respBody.PendingTaskCount)
}

func TestTasksGetSchedulingStateExcludesOtherTasks(t *testing.T) {
	sut := support.PrepareTestEnvironment(t, support.TestUser1Email, support.TestUser2Email)
	router := sut.Router
	firstSignUpResp := support.MakeVerifyEmailSignUpAndSignInRequests(t, sut, support.TestUser1Email, support.TestUser1Password)
	firstUserCookies := firstSignUpResp.Result().Cookies()
	secondSignUpResp := support.MakeVerifyEmailSignUpAndSignInRequests(t, sut, support.TestUser2Email, support.TestUser2Password)
	secondUserCookies := secondSignUpResp.Result().Cookies()

	firstCategoryResp := support.MakeCreateCategoryRequest(t, router, "Work", "#3b82f6", firstUserCookies...)
	require.Equal(t, http.StatusCreated, firstCategoryResp.Code)
	var firstCategory categoriesTransport.CategoryResponse
	require.NoError(t, json.NewDecoder(firstCategoryResp.Body).Decode(&firstCategory), "failed to decode category response")
	secondCategoryResp := support.MakeCreateCategoryRequest(t, router, "Work", "#3b82f6", secondUserCookies...)
	require.Equal(t, http.StatusCreated, secondCategoryResp.Code)
	var secondCategory categoriesTransport.CategoryResponse
	require.NoError(t, json.NewDecoder(secondCategoryResp.Body).Decode(&secondCategory), "failed to decode category response")

	today := shared.NewDate(sut.Clock.Now())
	support.PrepareDoneDatedUntrashedTasks(t, router, firstCategory.Id, today, firstUserCookies...)
	support.PrepareTrashedTasks(t, router, firstCategory.Id, today, firstUserCookies...)
	support.PrepareOpenDatedUntrashedTasks(t, router, secondCategory.Id, today, secondUserCookies...)
	support.PrepareOpenUndatedUntrashedTasks(t, router, secondCategory.Id, secondUserCookies...)

	resp := support.MakeJsonRequest(t, router, http.MethodGet, "/api/tasks/scheduling-state", nil, firstUserCookies...)
	require.Equal(t, http.StatusOK, resp.Code)
	var respBody tasksTransport.GetSchedulingStateResponse
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&respBody), "failed to decode response")

	assert.Zero(t, respBody.ScheduledTaskCount)
	assert.Zero(t, respBody.PendingTaskCount)
}
