package utils

import (
	"github.com/marlonnienaber/Factum/server/internal/features/tasks/types/domain"
	"github.com/marlonnienaber/Factum/server/internal/features/tasks/types/transport"
)

func IsValidDragAndDropAction(task *domain.Task, request transport.TaskDragAndDropRequest) bool {
	isMovingFromDatedOpenUntrashedToDatedDoneUntrashed := isMovingFromDatedOpenUntrashedToDatedDoneUntrashed(task, request)
	isMovingFromDatedDoneUntrashedToDatedOpenUntrashed := isMovingFromDatedDoneUntrashedToDatedOpenUntrashed(task, request)
	isMovingWithinDatedOpenUntrashed := isMovingWithinDatedOpenUntrashed(task, request)
	isMovingWithinDatedDoneUntrashed := isMovingWithinDatedDoneUntrashed(task, request)

	isValidWorkbenchAction := isMovingFromDatedOpenUntrashedToDatedDoneUntrashed ||
		isMovingFromDatedDoneUntrashedToDatedOpenUntrashed ||
		isMovingWithinDatedOpenUntrashed ||
		isMovingWithinDatedDoneUntrashed

	isMovingFromDatedOpenUntrashedToDatedOpenUntrashed := isMovingFromDatedOpenUntrashedToDatedOpenUntrashed(task, request)
	isMovingFromDatedOpenUntrashedToUndatedOpenUntrashed := isMovingFromDatedOpenUntrashedToUndatedOpenUntrashed(task, request)
	isMovingFromUndatedOpenUntrashedToDatedOpenUntrashed := isMovingFromUndatedOpenUntrashedToDatedOpenUntrashed(task, request)
	isMovingWithinUndatedOpenUntrashed := isMovingWithinUndatedOpenUntrashed(task, request)

	isValidBacklogAction := isMovingFromDatedOpenUntrashedToDatedOpenUntrashed ||
		isMovingFromDatedOpenUntrashedToUndatedOpenUntrashed ||
		isMovingFromUndatedOpenUntrashedToDatedOpenUntrashed ||
		isMovingWithinDatedOpenUntrashed ||
		isMovingWithinUndatedOpenUntrashed

	isMovingFromDatedDoneUntrashedToDatedDoneUntrashed := isMovingFromDatedDoneUntrashedToDatedDoneUntrashed(task, request)
	isMovingFromDatedDoneUntrashedToDatedDoneTrashed := isMovingFromDatedDoneUntrashedToDatedDoneTrashed(task, request)
	isMovingFromTrashedToDatedDoneUntrashed := isMovingFromTrashedToDatedDoneUntrashed(task, request)
	isMovingWithinTrashed := isMovingWithinTrashed(task, request)

	isValidArchiveAction := isMovingFromDatedDoneUntrashedToDatedDoneUntrashed ||
		isMovingFromDatedDoneUntrashedToDatedDoneTrashed ||
		isMovingFromTrashedToDatedDoneUntrashed ||
		isMovingWithinDatedDoneUntrashed ||
		isMovingWithinTrashed

	return isValidWorkbenchAction || isValidBacklogAction || isValidArchiveAction
}

func isMovingFromDatedOpenUntrashedToDatedDoneUntrashed(task *domain.Task, request transport.TaskDragAndDropRequest) bool {
	taskIsDatedOpenUntrashed := task.Date != nil && !task.Done && !task.Trashed
	targetIsSameDatedDoneUntrashed := DatesAreEqual(task.Date, request.Date) && request.Done && !request.Trashed
	return taskIsDatedOpenUntrashed && targetIsSameDatedDoneUntrashed
}

func isMovingFromDatedDoneUntrashedToDatedOpenUntrashed(task *domain.Task, request transport.TaskDragAndDropRequest) bool {
	taskIsDatedDoneUntrashed := task.Date != nil && task.Done && !task.Trashed
	targetIsSameDatedOpenUntrashed := DatesAreEqual(task.Date, request.Date) && !request.Done && !request.Trashed
	return taskIsDatedDoneUntrashed && targetIsSameDatedOpenUntrashed
}

func isMovingWithinDatedOpenUntrashed(task *domain.Task, request transport.TaskDragAndDropRequest) bool {
	taskIsDatedOpenUntrashed := task.Date != nil && !task.Done && !task.Trashed
	targetIsSameDatedOpenUntrashed := DatesAreEqual(task.Date, request.Date) && !request.Done && !request.Trashed
	return taskIsDatedOpenUntrashed && targetIsSameDatedOpenUntrashed
}

func isMovingWithinDatedDoneUntrashed(task *domain.Task, request transport.TaskDragAndDropRequest) bool {
	taskIsDatedDoneUntrashed := task.Date != nil && task.Done && !task.Trashed
	targetIsSameDatedDoneUntrashed := DatesAreEqual(task.Date, request.Date) && request.Done && !request.Trashed
	return taskIsDatedDoneUntrashed && targetIsSameDatedDoneUntrashed
}

func isMovingFromDatedOpenUntrashedToDatedOpenUntrashed(task *domain.Task, request transport.TaskDragAndDropRequest) bool {
	taskIsDatedOpenUntrashed := task.Date != nil && !task.Done && !task.Trashed
	targetIsDifferentDatedOpenUntrashed := request.Date != nil && !DatesAreEqual(task.Date, request.Date) && !request.Done && !request.Trashed
	return taskIsDatedOpenUntrashed && targetIsDifferentDatedOpenUntrashed
}

func isMovingFromDatedOpenUntrashedToUndatedOpenUntrashed(task *domain.Task, request transport.TaskDragAndDropRequest) bool {
	taskIsDatedOpenUntrashed := task.Date != nil && !task.Done && !task.Trashed
	targetIsUndatedOpenUntrashed := request.Date == nil && !request.Done && !request.Trashed
	return taskIsDatedOpenUntrashed && targetIsUndatedOpenUntrashed
}

func isMovingFromUndatedOpenUntrashedToDatedOpenUntrashed(task *domain.Task, request transport.TaskDragAndDropRequest) bool {
	taskIsUndatedOpenUntrashed := task.Date == nil && !task.Done && !task.Trashed
	targetIsDatedOpenUntrashed := request.Date != nil && !request.Done && !request.Trashed
	return taskIsUndatedOpenUntrashed && targetIsDatedOpenUntrashed
}

func isMovingWithinUndatedOpenUntrashed(task *domain.Task, request transport.TaskDragAndDropRequest) bool {
	taskIsUndatedOpenUntrashed := task.Date == nil && !task.Done && !task.Trashed
	targetIsUndatedOpenUntrashed := request.Date == nil && !request.Done && !request.Trashed
	return taskIsUndatedOpenUntrashed && targetIsUndatedOpenUntrashed
}

func isMovingFromDatedDoneUntrashedToDatedDoneUntrashed(task *domain.Task, request transport.TaskDragAndDropRequest) bool {
	taskIsDatedDoneUntrashed := task.Date != nil && task.Done && !task.Trashed
	targetIsDifferentDatedDoneUntrashed := request.Date != nil && !DatesAreEqual(task.Date, request.Date) && request.Done && !request.Trashed
	return taskIsDatedDoneUntrashed && targetIsDifferentDatedDoneUntrashed
}

func isMovingFromDatedDoneUntrashedToDatedDoneTrashed(task *domain.Task, request transport.TaskDragAndDropRequest) bool {
	taskIsDatedDoneUntrashed := task.Date != nil && task.Done && !task.Trashed
	targetIsDatedDoneTrashed := request.Date != nil && request.Done && request.Trashed
	return taskIsDatedDoneUntrashed && targetIsDatedDoneTrashed
}

func isMovingFromTrashedToDatedDoneUntrashed(task *domain.Task, request transport.TaskDragAndDropRequest) bool {
	taskIsDatedDoneTrashed := task.Date != nil && task.Done && task.Trashed
	taskIsDatedOpenTrashed := task.Date != nil && !task.Done && task.Trashed
	taskIsUndatedOpenTrashed := task.Date == nil && !task.Done && task.Trashed
	targetIsDatedDoneUntrashed := request.Date != nil && request.Done && !request.Trashed
	return (taskIsDatedDoneTrashed || taskIsDatedOpenTrashed || taskIsUndatedOpenTrashed) && targetIsDatedDoneUntrashed
}

func isMovingWithinTrashed(task *domain.Task, request transport.TaskDragAndDropRequest) bool {
	isMovingWithinDatedDoneTrashed := task.Date != nil && task.Done && task.Trashed &&
		DatesAreEqual(task.Date, request.Date) && request.Done && request.Trashed
	isMovingWithinDatedOpenTrashed := task.Date != nil && !task.Done && task.Trashed &&
		DatesAreEqual(task.Date, request.Date) && !request.Done && request.Trashed
	isMovingWithinUndatedOpenTrashed := task.Date == nil && !task.Done && task.Trashed &&
		DatesAreEqual(task.Date, request.Date) && !request.Done && request.Trashed
	return isMovingWithinDatedDoneTrashed || isMovingWithinDatedOpenTrashed || isMovingWithinUndatedOpenTrashed
}
