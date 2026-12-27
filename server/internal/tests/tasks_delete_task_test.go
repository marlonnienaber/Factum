package tests

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	categoriesTransport "github.com/marlonnienaber/Factum/server/internal/features/categories/types/transport"
	"github.com/marlonnienaber/Factum/server/internal/tests/support"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTasksDeleteTaskUnauthenticated(t *testing.T) {
	sut := support.PrepareTestEnvironment(t)
	router := sut.Router

	resp := support.MakeJsonRequest(t, router, http.MethodDelete, "/api/tasks/1", nil)

	support.AssertErrorResponse(
		t,
		resp,
		http.StatusUnauthorized,
		"authentication_required",
		"This endpoint requires authentication. Please sign-in.",
	)
}

func TestTasksDeleteTaskInvalidId(t *testing.T) {
	sut := support.PrepareTestEnvironment(t, support.TestUser1Email)
	router := sut.Router
	signUpResp := support.MakeVerifyEmailSignUpAndSignInRequests(t, sut, support.TestUser1Email, support.TestUser1Password)

	resp := support.MakeJsonRequest(t, router, http.MethodDelete, "/api/tasks/invalid", nil, signUpResp.Result().Cookies()...)

	support.AssertErrorResponse(t, resp, http.StatusBadRequest, "invalid_task_id", "Task id must be a positive integer.")
}

func TestTasksDeleteTaskNotFound(t *testing.T) {
	sut := support.PrepareTestEnvironment(t, support.TestUser1Email)
	router := sut.Router
	signUpResp := support.MakeVerifyEmailSignUpAndSignInRequests(t, sut, support.TestUser1Email, support.TestUser1Password)

	resp := support.MakeJsonRequest(t, router, http.MethodDelete, "/api/tasks/1", nil, signUpResp.Result().Cookies()...)

	support.AssertErrorResponse(t, resp, http.StatusNotFound, "task_not_found", "No task exists for the provided id.")
}

func TestTasksDeleteTaskOwnedByDifferentUser(t *testing.T) {
	sut := support.PrepareTestEnvironment(t, support.TestUser1Email, support.TestUser2Email)
	router := sut.Router
	ownerSignUpResp := support.MakeVerifyEmailSignUpAndSignInRequests(t, sut, support.TestUser1Email, support.TestUser1Password)
	ownerCookies := ownerSignUpResp.Result().Cookies()
	otherSignUpResp := support.MakeVerifyEmailSignUpAndSignInRequests(t, sut, support.TestUser2Email, support.TestUser2Password)

	categoryResp := support.MakeCreateCategoryRequest(t, router, "Work", "#3b82f6", ownerCookies...)
	require.Equal(t, http.StatusCreated, categoryResp.Code)
	var category categoriesTransport.CreateCategoryResponse
	require.NoError(t, json.NewDecoder(categoryResp.Body).Decode(&category), "failed to decode category response")
	trashedTasks := support.PrepareTrashedTasks(t, router, category.Id, support.TestTaskDate, ownerCookies...)

	resp := support.MakeJsonRequest(
		t,
		router,
		http.MethodDelete,
		fmt.Sprintf("/api/tasks/%d", trashedTasks[0].Id),
		nil,
		otherSignUpResp.Result().Cookies()...,
	)

	support.AssertErrorResponse(t, resp, http.StatusNotFound, "task_not_found", "No task exists for the provided id.")
}

func TestTasksDeleteTaskNotTrashed(t *testing.T) {
	sut := support.PrepareTestEnvironment(t, support.TestUser1Email)
	router := sut.Router
	signUpResp := support.MakeVerifyEmailSignUpAndSignInRequests(t, sut, support.TestUser1Email, support.TestUser1Password)
	cookies := signUpResp.Result().Cookies()

	categoryResp := support.MakeCreateCategoryRequest(t, router, "Work", "#3b82f6", cookies...)
	require.Equal(t, http.StatusCreated, categoryResp.Code)
	var category categoriesTransport.CreateCategoryResponse
	require.NoError(t, json.NewDecoder(categoryResp.Body).Decode(&category), "failed to decode category response")
	tasks := support.PrepareOpenUndatedUntrashedTasks(t, router, category.Id, cookies...)

	resp := support.MakeJsonRequest(t, router, http.MethodDelete, fmt.Sprintf("/api/tasks/%d", tasks[0].Id), nil, cookies...)

	support.AssertErrorResponse(t, resp, http.StatusBadRequest, "task_not_trashed", "Only trashed tasks can be deleted.")
}

func TestTasksDeleteTask(t *testing.T) {
	sut := support.PrepareTestEnvironment(t, support.TestUser1Email)
	router := sut.Router
	signUpResp := support.MakeVerifyEmailSignUpAndSignInRequests(t, sut, support.TestUser1Email, support.TestUser1Password)
	cookies := signUpResp.Result().Cookies()

	categoryResp := support.MakeCreateCategoryRequest(t, router, "Work", "#3b82f6", cookies...)
	require.Equal(t, http.StatusCreated, categoryResp.Code)
	var category categoriesTransport.CreateCategoryResponse
	require.NoError(t, json.NewDecoder(categoryResp.Body).Decode(&category), "failed to decode category response")
	trashedTasks := support.PrepareTrashedTasks(t, router, category.Id, support.TestTaskDate, cookies...)

	resp := support.MakeJsonRequest(t, router, http.MethodDelete, fmt.Sprintf("/api/tasks/%d", trashedTasks[0].Id), nil, cookies...)

	require.Equal(t, http.StatusNoContent, resp.Code)
	assert.Empty(t, resp.Body.String(), "expected an empty response body")
}
