package tests

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	categoriesTransport "github.com/marlonnienaber/Factum/server/internal/features/categories/types/transport"
	tasksTransport "github.com/marlonnienaber/Factum/server/internal/features/tasks/types/transport"
	"github.com/marlonnienaber/Factum/server/internal/tests/support"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTasksClearTrashJobDeletesTrashedTasksOfAllUsersAtMidnight(t *testing.T) {
	sut := support.PrepareTestEnvironment(t, support.TestUser1Email, support.TestUser2Email)
	router := sut.Router
	user1SignUpResp := support.MakeVerifyEmailSignUpAndSignInRequests(t, sut, support.TestUser1Email, support.TestUser1Password)
	user1Cookies := user1SignUpResp.Result().Cookies()
	user2SignUpResp := support.MakeVerifyEmailSignUpAndSignInRequests(t, sut, support.TestUser2Email, support.TestUser2Password)
	user2Cookies := user2SignUpResp.Result().Cookies()

	user1CategoryResp := support.MakeCreateCategoryRequest(t, router, "Work", "#3b82f6", user1Cookies...)
	require.Equal(t, http.StatusCreated, user1CategoryResp.Code)
	var user1Category categoriesTransport.CreateCategoryResponse
	require.NoError(t, json.NewDecoder(user1CategoryResp.Body).Decode(&user1Category), "failed to decode category response")
	user2CategoryResp := support.MakeCreateCategoryRequest(t, router, "Personal", "#22c55e", user2Cookies...)
	require.Equal(t, http.StatusCreated, user2CategoryResp.Code)
	var user2Category categoriesTransport.CreateCategoryResponse
	require.NoError(t, json.NewDecoder(user2CategoryResp.Body).Decode(&user2Category), "failed to decode category response")
	support.PrepareTrashedTasks(t, router, user1Category.Id, support.TestTaskDate, user1Cookies...)
	support.PrepareTrashedTasks(t, router, user2Category.Id, support.TestTaskDate, user2Cookies...)
	testTimeZone := sut.Clock.Now().Location()
	justBeforeMidnightInTimeZone := time.Date(2026, time.March, 25, 23, 59, 59, 950_000_000, testTimeZone)
	sut.Clock.Set(justBeforeMidnightInTimeZone)

	support.RunApplication(t, sut)

	require.EventuallyWithT(t, func(collect *assert.CollectT) {
		resp := support.MakeJsonRequest(t, router, http.MethodGet, "/api/tasks/trashed", nil, user1Cookies...)
		require.Equal(collect, http.StatusOK, resp.Code)
		var response tasksTransport.GetTrashedTasksResponse
		require.NoError(collect, json.NewDecoder(resp.Body).Decode(&response), "failed to decode trashed tasks response")
		assert.Empty(collect, response.Tasks)
	}, 2*time.Second, 10*time.Millisecond)
	resp := support.MakeJsonRequest(t, router, http.MethodGet, "/api/tasks/trashed", nil, user2Cookies...)
	require.Equal(t, http.StatusOK, resp.Code)
	var response tasksTransport.GetTrashedTasksResponse
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&response), "failed to decode trashed tasks response")
	require.Empty(t, response.Tasks)
}

func TestTasksClearTrashJobKeepsUntrashedTasks(t *testing.T) {
	sut := support.PrepareTestEnvironment(t, support.TestUser1Email)
	router := sut.Router
	signUpResp := support.MakeVerifyEmailSignUpAndSignInRequests(t, sut, support.TestUser1Email, support.TestUser1Password)
	cookies := signUpResp.Result().Cookies()

	categoryResp := support.MakeCreateCategoryRequest(t, router, "Work", "#3b82f6", cookies...)
	require.Equal(t, http.StatusCreated, categoryResp.Code)
	var category categoriesTransport.CreateCategoryResponse
	require.NoError(t, json.NewDecoder(categoryResp.Body).Decode(&category), "failed to decode category response")
	support.PrepareTrashedTasks(t, router, category.Id, support.TestTaskDate, cookies...)
	undatedTasks := support.PrepareOpenUndatedUntrashedTasks(t, router, category.Id, cookies...)
	testTimeZone := sut.Clock.Now().Location()
	justBeforeMidnightInTimeZone := time.Date(2026, time.March, 25, 23, 59, 59, 950_000_000, testTimeZone)
	sut.Clock.Set(justBeforeMidnightInTimeZone)

	support.RunApplication(t, sut)

	require.EventuallyWithT(t, func(collect *assert.CollectT) {
		resp := support.MakeJsonRequest(t, router, http.MethodGet, "/api/tasks/trashed", nil, cookies...)
		require.Equal(collect, http.StatusOK, resp.Code)
		var response tasksTransport.GetTrashedTasksResponse
		require.NoError(collect, json.NewDecoder(resp.Body).Decode(&response), "failed to decode trashed tasks response")
		assert.Empty(collect, response.Tasks)
	}, 2*time.Second, 10*time.Millisecond)
	resp := support.MakeJsonRequest(t, router, http.MethodGet, "/api/tasks/undated", nil, cookies...)
	require.Equal(t, http.StatusOK, resp.Code)
	var response tasksTransport.GetUndatedTasksResponse
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&response), "failed to decode undated tasks response")
	require.Equal(t, undatedTasks, response.Tasks)
}
