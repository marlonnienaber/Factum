import {
	type NetworkCall,
	jsonDeleteWithoutBodyWithoutResponse,
	jsonGetWithoutBodyWithResponse,
	jsonPatchWithBodyWithResponse,
	jsonPatchWithoutBodyWithResponse,
	jsonPostWithBodyWithResponse,
	jsonPutWithBodyWithResponse
} from '$lib/utils/networking';
import { datedUntrashedDoneTaskStore } from '$lib/stores/dated-untrashed-done-task-store.svelte';
import { datedUntrashedOpenTaskStore } from '$lib/stores/dated-untrashed-open-task-store.svelte';
import { trashedTaskStore } from '$lib/stores/trashed-task-store.svelte';
import { undatedTaskStore } from '$lib/stores/undated-task-store.svelte';
import { todayProgressStore } from '$lib/stores/today-progress-store.svelte';
import type { CountRelevantTaskState } from '$lib/types/other/count-relevant-task-state';
import { schedulingStore } from '$lib/stores/scheduling-store.svelte';
import type { BatchTrashTasksRequest } from '$lib/types/requests/batch-trash-tasks-request';
import type { BatchUpdateDoneRequest } from '$lib/types/requests/batch-update-done-request';
import type { CreateTaskRequest } from '$lib/types/requests/create-task-request';
import type { DatedUntrashedTasksCursor } from '$lib/types/requests/dated-untrashed-tasks-cursor';
import type { TaskDragAndDropRequest } from '$lib/types/requests/task-drag-and-drop-request';
import type { UpdateTaskRequest } from '$lib/types/requests/update-task-request';
import { BatchCompleteResponseSchema, type BatchCompleteResponse } from '$lib/types/responses/batch-complete-response';
import { BatchOpenResponseSchema, type BatchOpenResponse } from '$lib/types/responses/batch-open-response';
import { BatchTrashResponseSchema, type BatchTrashResponse } from '$lib/types/responses/batch-trash-response';
import { CreateTaskResponseSchema, type CreateTaskResponse } from '$lib/types/responses/create-task-response';
import {
	GetDatedUntrashedDoneTasksResponseSchema,
	type GetDatedUntrashedDoneTasksResponse
} from '$lib/types/responses/get-dated-untrashed-done-tasks-response';
import {
	GetDatedUntrashedOpenTasksResponseSchema,
	type GetDatedUntrashedOpenTasksResponse
} from '$lib/types/responses/get-dated-untrashed-open-tasks-response';
import { GetUndatedTasksResponseSchema, type GetUndatedTasksResponse } from '$lib/types/responses/get-undated-tasks-response';
import { GetTrashedTasksResponseSchema, type GetTrashedTasksResponse } from '$lib/types/responses/get-trashed-tasks-response';
import { GetTodayProgressResponseSchema, type GetTodayProgressResponse } from '$lib/types/responses/get-today-progress-response';
import {
	GetSchedulingStateResponseSchema,
	type GetSchedulingStateResponse
} from '$lib/types/responses/get-scheduling-state-response';
import type { TrashedTaskResponse } from '$lib/types/responses/trashed-task-response';
import { TrashTaskResponseSchema, type TrashTaskResponse } from '$lib/types/responses/trash-task-response';
import { RestoreTaskResponseSchema, type RestoreTaskResponse } from '$lib/types/responses/restore-task-response';
import { TaskDragAndDropResponseSchema, type TaskDragAndDropResponse } from '$lib/types/responses/task-drag-and-drop-response';
import { ToggleTaskDoneResponseSchema, type ToggleTaskDoneResponse } from '$lib/types/responses/toggle-task-done-response';
import { UpdateTaskResponseSchema, type UpdateTaskResponse } from '$lib/types/responses/update-task-response';
import type { DateValue } from '@internationalized/date';
import { SvelteURLSearchParams } from 'svelte/reactivity';
import { toast } from 'svelte-sonner';

function applyTaskTransition(previousState?: CountRelevantTaskState, nextState?: CountRelevantTaskState): void {
	todayProgressStore.applyTaskTransition(previousState, nextState);
	schedulingStore.applyTaskTransition(previousState, nextState);
}

function getCountRelevantTaskState(taskId: number): CountRelevantTaskState | undefined {
	const openTask =
		datedUntrashedOpenTaskStore.todayTasks.find((task) => task.id === taskId) ??
		datedUntrashedOpenTaskStore.allTasks.find((task) => task.id === taskId);
	if (openTask !== undefined) return { date: openTask.date, done: false, trashed: false };

	const doneTask =
		datedUntrashedDoneTaskStore.todayTasks.find((task) => task.id === taskId) ??
		datedUntrashedDoneTaskStore.allTasks.find((task) => task.id === taskId);
	if (doneTask !== undefined) return { date: doneTask.date, done: true, trashed: false };

	const undatedTask = undatedTaskStore.undatedTasks.find((task) => task.id === taskId);
	if (undatedTask !== undefined) return { done: false, trashed: false };

	const trashedTask = trashedTaskStore.trashedTasks.find((task) => task.id === taskId);
	if (trashedTask !== undefined) return { date: trashedTask.date, done: trashedTask.done, trashed: true };

	return undefined;
}

async function fetchDatedUntrashedDoneTasks(
	cursor?: DatedUntrashedTasksCursor,
	categoryIds: number[] = [],
	startDate?: DateValue,
	endDate?: DateValue
): Promise<void> {
	const queryParameters = new SvelteURLSearchParams();
	for (const categoryId of categoryIds) queryParameters.append('categoryId', String(categoryId));
	if (startDate !== undefined) queryParameters.set('startDate', startDate.toString());
	if (endDate !== undefined) queryParameters.set('endDate', endDate.toString());
	if (cursor) {
		queryParameters.set('cursorDate', cursor.date.toString());
		queryParameters.set('cursorRank', cursor.rank);
	}
	const encodedQueryParameters = queryParameters.toString();
	const url = `/api/tasks/dated-untrashed-done${encodedQueryParameters ? `?${encodedQueryParameters}` : ''}`;
	const networkCall: NetworkCall<GetDatedUntrashedDoneTasksResponse> = await jsonGetWithoutBodyWithResponse(
		url,
		GetDatedUntrashedDoneTasksResponseSchema
	);
	if (networkCall.status === 'success') {
		if (cursor === undefined) {
			datedUntrashedDoneTaskStore.clearAllTasksPages();
		}
		datedUntrashedDoneTaskStore.addAllTasksPage(networkCall.result.tasks, networkCall.result.hasMore);
	}
}

async function fetchUndatedTasks(rank?: string, categoryIds: number[] = []): Promise<void> {
	const queryParameters = new SvelteURLSearchParams();
	for (const categoryId of categoryIds) queryParameters.append('categoryId', String(categoryId));
	if (rank !== undefined) queryParameters.set('rank', rank);
	const encodedQueryParameters = queryParameters.toString();
	const networkCall: NetworkCall<GetUndatedTasksResponse> = await jsonGetWithoutBodyWithResponse(
		`/api/tasks/undated${encodedQueryParameters ? `?${encodedQueryParameters}` : ''}`,
		GetUndatedTasksResponseSchema
	);
	if (networkCall.status === 'success') {
		if (rank === undefined) undatedTaskStore.reset();
		undatedTaskStore.addPage(networkCall.result.tasks, networkCall.result.hasMore);
	}
}

async function fetchDatedUntrashedOpenTodayTasks(rank?: string): Promise<void> {
	const queryParameters = new SvelteURLSearchParams();
	if (rank !== undefined) queryParameters.set('rank', rank);
	const encodedQueryParameters = queryParameters.toString();
	const networkCall: NetworkCall<GetDatedUntrashedOpenTasksResponse> = await jsonGetWithoutBodyWithResponse(
		`/api/tasks/dated-untrashed-open-today${encodedQueryParameters ? `?${encodedQueryParameters}` : ''}`,
		GetDatedUntrashedOpenTasksResponseSchema
	);
	if (networkCall.status === 'success') {
		if (rank === undefined) datedUntrashedOpenTaskStore.clearTodayTasksPages();
		datedUntrashedOpenTaskStore.addTodayTasksPage(networkCall.result.tasks, networkCall.result.hasMore);
	}
}

async function fetchDatedUntrashedDoneTodayTasks(rank?: string): Promise<void> {
	const queryParameters = new SvelteURLSearchParams();
	if (rank !== undefined) queryParameters.set('rank', rank);
	const encodedQueryParameters = queryParameters.toString();
	const networkCall: NetworkCall<GetDatedUntrashedDoneTasksResponse> = await jsonGetWithoutBodyWithResponse(
		`/api/tasks/dated-untrashed-done-today${encodedQueryParameters ? `?${encodedQueryParameters}` : ''}`,
		GetDatedUntrashedDoneTasksResponseSchema
	);
	if (networkCall.status === 'success') {
		if (rank === undefined) datedUntrashedDoneTaskStore.clearTodayTasksPages();
		datedUntrashedDoneTaskStore.addTodayTasksPage(networkCall.result.tasks, networkCall.result.hasMore);
	}
}

async function fetchDatedUntrashedOpenTasks(cursor?: DatedUntrashedTasksCursor, categoryIds: number[] = []): Promise<void> {
	const queryParameters = new SvelteURLSearchParams();
	for (const categoryId of categoryIds) queryParameters.append('categoryId', String(categoryId));
	if (cursor !== undefined) {
		queryParameters.set('date', cursor.date.toString());
		queryParameters.set('rank', cursor.rank);
	}
	const encodedQueryParameters = queryParameters.toString();
	const networkCall: NetworkCall<GetDatedUntrashedOpenTasksResponse> = await jsonGetWithoutBodyWithResponse(
		`/api/tasks/dated-untrashed-open${encodedQueryParameters ? `?${encodedQueryParameters}` : ''}`,
		GetDatedUntrashedOpenTasksResponseSchema
	);
	if (networkCall.status === 'success') {
		if (cursor === undefined) datedUntrashedOpenTaskStore.clearAllTasksPages();
		datedUntrashedOpenTaskStore.addAllTasksPage(networkCall.result.tasks, networkCall.result.hasMore);
	}
}

async function fetchTrashedTasks(
	rank?: string,
	categoryIds: number[] = [],
	startDate?: DateValue,
	endDate?: DateValue
): Promise<void> {
	const queryParameters = new SvelteURLSearchParams();
	for (const categoryId of categoryIds) queryParameters.append('categoryId', String(categoryId));
	if (startDate !== undefined) queryParameters.set('startDate', startDate.toString());
	if (endDate !== undefined) queryParameters.set('endDate', endDate.toString());
	if (rank !== undefined) queryParameters.set('rank', rank);
	const encodedQueryParameters = queryParameters.toString();
	const networkCall: NetworkCall<GetTrashedTasksResponse> = await jsonGetWithoutBodyWithResponse(
		`/api/tasks/trashed${encodedQueryParameters ? `?${encodedQueryParameters}` : ''}`,
		GetTrashedTasksResponseSchema
	);
	if (networkCall.status === 'success') {
		if (rank === undefined) {
			trashedTaskStore.clearPages();
		}
		trashedTaskStore.addPage(networkCall.result.tasks, networkCall.result.hasMore);
	}
}

async function fetchTodayProgress(): Promise<void> {
	const networkCall: NetworkCall<GetTodayProgressResponse> = await jsonGetWithoutBodyWithResponse(
		'/api/tasks/today-progress',
		GetTodayProgressResponseSchema
	);
	if (networkCall.status === 'success') todayProgressStore.setProgress(networkCall.result);
}

async function fetchSchedulingState(): Promise<void> {
	const networkCall: NetworkCall<GetSchedulingStateResponse> = await jsonGetWithoutBodyWithResponse(
		'/api/tasks/scheduling-state',
		GetSchedulingStateResponseSchema
	);
	if (networkCall.status === 'success') schedulingStore.setSchedulingState(networkCall.result);
}

async function createTask(request: CreateTaskRequest): Promise<void> {
	const networkCall: NetworkCall<CreateTaskResponse> = await jsonPostWithBodyWithResponse(
		'/api/tasks',
		request,
		CreateTaskResponseSchema
	);
	if (networkCall.status !== 'success') return;

	const previousState = undefined;
	const nextState = { date: request.date, done: false, trashed: false };
	applyTaskTransition(previousState, nextState);

	if (request.date !== undefined) {
		datedUntrashedOpenTaskStore.addOrUpdateTask({
			id: networkCall.result.id,
			categoryId: request.categoryId,
			title: request.title,
			description: request.description,
			date: request.date,
			rank: networkCall.result.rank,
			done: false
		});
	} else {
		undatedTaskStore.addOrUpdateTask({
			id: networkCall.result.id,
			categoryId: request.categoryId,
			title: request.title,
			description: request.description,
			rank: networkCall.result.rank,
			done: false
		});
	}
}

async function updateTask(request: UpdateTaskRequest): Promise<void> {
	const networkCall: NetworkCall<UpdateTaskResponse> = await jsonPutWithBodyWithResponse(
		'/api/tasks',
		request,
		UpdateTaskResponseSchema
	);
	if (networkCall.status !== 'success') return;

	const updatedTask = networkCall.result;
	if (updatedTask.done && updatedTask.date === undefined) {
		toast.error('An unexpected error occurred. Your data might be inconsistent. Please reload the page to resolve the issue.');
		return;
	}

	const previousState = getCountRelevantTaskState(request.id);
	const nextState = {
		date: updatedTask.date,
		done: updatedTask.done,
		trashed: updatedTask.trashed
	};
	applyTaskTransition(previousState, nextState);

	undatedTaskStore.removeTask(request.id);
	datedUntrashedOpenTaskStore.removeTask(request.id);
	datedUntrashedDoneTaskStore.removeTask(request.id);
	trashedTaskStore.removeTask(request.id);
	if (updatedTask.trashed) {
		trashedTaskStore.addOrUpdateTask({
			id: updatedTask.id,
			categoryId: updatedTask.categoryId,
			title: updatedTask.title,
			description: updatedTask.description,
			date: updatedTask.date,
			done: updatedTask.done,
			rank: updatedTask.rank
		});
	} else if (updatedTask.done && updatedTask.date !== undefined) {
		datedUntrashedDoneTaskStore.addOrUpdateTask({
			id: updatedTask.id,
			categoryId: updatedTask.categoryId,
			title: updatedTask.title,
			description: updatedTask.description,
			date: updatedTask.date,
			rank: updatedTask.rank,
			done: true
		});
	} else if (updatedTask.date !== undefined) {
		datedUntrashedOpenTaskStore.addOrUpdateTask({
			id: updatedTask.id,
			categoryId: updatedTask.categoryId,
			title: updatedTask.title,
			description: updatedTask.description,
			date: updatedTask.date,
			rank: updatedTask.rank,
			done: false
		});
	} else {
		undatedTaskStore.addOrUpdateTask({
			id: updatedTask.id,
			categoryId: updatedTask.categoryId,
			title: updatedTask.title,
			description: updatedTask.description,
			rank: updatedTask.rank,
			done: false
		});
	}
}

async function toggleTaskDone(id: number): Promise<void> {
	const datedOpenTask =
		datedUntrashedOpenTaskStore.todayTasks.find((task) => task.id === id) ??
		datedUntrashedOpenTaskStore.allTasks.find((task) => task.id === id);
	const datedDoneTask =
		datedUntrashedDoneTaskStore.todayTasks.find((task) => task.id === id) ??
		datedUntrashedDoneTaskStore.allTasks.find((task) => task.id === id);
	const undatedTask = undatedTaskStore.undatedTasks.find((task) => task.id === id);
	const trashedTask = trashedTaskStore.trashedTasks.find((task) => task.id === id);
	const task = datedOpenTask ?? datedDoneTask ?? undatedTask ?? trashedTask;
	if (!task) return;

	const networkCall: NetworkCall<ToggleTaskDoneResponse> = await jsonPatchWithoutBodyWithResponse(
		`/api/tasks/${id}/toggle-done`,
		ToggleTaskDoneResponseSchema
	);
	if (networkCall.status !== 'success') return;

	const previousState = getCountRelevantTaskState(id);
	const nextState = {
		date: networkCall.result.date,
		done: !task.done,
		trashed: trashedTask !== undefined
	};
	applyTaskTransition(previousState, nextState);

	if (trashedTask !== undefined) {
		trashedTaskStore.addOrUpdateTask({
			id: trashedTask.id,
			categoryId: trashedTask.categoryId,
			title: trashedTask.title,
			description: trashedTask.description,
			date: networkCall.result.date,
			done: !trashedTask.done,
			rank: trashedTask.rank
		});
		return;
	}

	if (networkCall.result.rank === undefined) {
		toast.error('An unexpected error occurred. Your data might be inconsistent. Please reload the page to resolve the issue.');
		return;
	}

	undatedTaskStore.removeTask(id);
	datedUntrashedOpenTaskStore.removeTask(id);
	datedUntrashedDoneTaskStore.removeTask(id);
	if (datedDoneTask !== undefined) {
		datedUntrashedOpenTaskStore.addOrUpdateTask({
			id: datedDoneTask.id,
			categoryId: datedDoneTask.categoryId,
			title: datedDoneTask.title,
			description: datedDoneTask.description,
			date: networkCall.result.date,
			rank: networkCall.result.rank,
			done: false
		});
	} else {
		datedUntrashedDoneTaskStore.addOrUpdateTask({
			id: task.id,
			categoryId: task.categoryId,
			title: task.title,
			description: task.description,
			date: networkCall.result.date,
			rank: networkCall.result.rank,
			done: true
		});
	}
}

async function completeTasks(taskIds: number[]): Promise<boolean> {
	const tasks = taskIds
		.map((taskId) => {
			const datedTask =
				datedUntrashedOpenTaskStore.todayTasks.find((task) => task.id === taskId) ??
				datedUntrashedOpenTaskStore.allTasks.find((task) => task.id === taskId);
			const undatedTask = undatedTaskStore.undatedTasks.find((task) => task.id === taskId);
			return datedTask ?? undatedTask;
		})
		.filter((task) => task !== undefined);
	if (tasks.length !== taskIds.length) return false;

	const request: BatchUpdateDoneRequest = { taskIds };
	const networkCall: NetworkCall<BatchCompleteResponse> = await jsonPatchWithBodyWithResponse(
		'/api/tasks/batch-complete',
		request,
		BatchCompleteResponseSchema
	);
	if (networkCall.status !== 'success') return false;

	const completedTasks = networkCall.result
		.map((completedTask) => {
			const task = tasks.find((task) => task.id === completedTask.id);
			if (task === undefined) return undefined;
			return {
				id: task.id,
				categoryId: task.categoryId,
				title: task.title,
				description: task.description,
				date: completedTask.date,
				rank: completedTask.rank,
				done: true as const
			};
		})
		.filter((task) => task !== undefined);
	if (completedTasks.length !== taskIds.length) return false;

	for (const completedTask of completedTasks) {
		const previousState = getCountRelevantTaskState(completedTask.id);
		const nextState = {
			date: completedTask.date,
			done: true,
			trashed: false
		};
		applyTaskTransition(previousState, nextState);
	}

	undatedTaskStore.removeTasks(taskIds);
	datedUntrashedOpenTaskStore.removeTasks(taskIds);
	datedUntrashedDoneTaskStore.addOrUpdateTasks(completedTasks);
	return true;
}

async function openTasks(taskIds: number[]): Promise<boolean> {
	const tasks = taskIds
		.map(
			(taskId) =>
				datedUntrashedDoneTaskStore.todayTasks.find((task) => task.id === taskId) ??
				datedUntrashedDoneTaskStore.allTasks.find((task) => task.id === taskId)
		)
		.filter((task) => task !== undefined);
	if (tasks.length !== taskIds.length) return false;

	const request: BatchUpdateDoneRequest = { taskIds };
	const networkCall: NetworkCall<BatchOpenResponse> = await jsonPatchWithBodyWithResponse(
		'/api/tasks/batch-open',
		request,
		BatchOpenResponseSchema
	);
	if (networkCall.status !== 'success') return false;

	const openedTasks = networkCall.result
		.map((openedTask) => {
			const task = tasks.find((task) => task.id === openedTask.id);
			if (task === undefined) return undefined;
			return {
				id: task.id,
				categoryId: task.categoryId,
				title: task.title,
				description: task.description,
				date: task.date,
				rank: openedTask.rank,
				done: false as const
			};
		})
		.filter((task) => task !== undefined);
	if (openedTasks.length !== taskIds.length) return false;

	for (const openedTask of openedTasks) {
		const previousState = getCountRelevantTaskState(openedTask.id);
		const nextState = {
			date: openedTask.date,
			done: false,
			trashed: false
		};
		applyTaskTransition(previousState, nextState);
	}

	datedUntrashedDoneTaskStore.removeTasks(taskIds);
	datedUntrashedOpenTaskStore.addOrUpdateTasks(openedTasks);
	return true;
}

async function trashTask(id: number): Promise<void> {
	const datedTask =
		datedUntrashedOpenTaskStore.todayTasks.find((task) => task.id === id) ??
		datedUntrashedOpenTaskStore.allTasks.find((task) => task.id === id);
	const completedTask =
		datedUntrashedDoneTaskStore.todayTasks.find((task) => task.id === id) ??
		datedUntrashedDoneTaskStore.allTasks.find((task) => task.id === id);
	const undatedTask = undatedTaskStore.undatedTasks.find((task) => task.id === id);
	const task = datedTask ?? completedTask ?? undatedTask;
	if (!task) return;

	const networkCall: NetworkCall<TrashTaskResponse> = await jsonPatchWithoutBodyWithResponse(
		`/api/tasks/${id}/trash`,
		TrashTaskResponseSchema
	);
	if (networkCall.status !== 'success') return;

	const previousState = getCountRelevantTaskState(id);
	const nextState = {
		date: previousState?.date,
		done: previousState?.done ?? false,
		trashed: true
	};
	applyTaskTransition(previousState, nextState);

	undatedTaskStore.removeTask(id);
	datedUntrashedOpenTaskStore.removeTask(id);
	datedUntrashedDoneTaskStore.removeTask(id);
	trashedTaskStore.addOrUpdateTask({
		id: task.id,
		categoryId: task.categoryId,
		title: task.title,
		description: task.description,
		date: datedTask?.date ?? completedTask?.date,
		done: completedTask !== undefined,
		rank: networkCall.result.rank
	});
}

async function trashTasks(taskIds: number[]): Promise<boolean> {
	const tasks = taskIds
		.map((taskId) => {
			const datedOpenTask =
				datedUntrashedOpenTaskStore.todayTasks.find((task) => task.id === taskId) ??
				datedUntrashedOpenTaskStore.allTasks.find((task) => task.id === taskId);
			const undatedOpenTask = undatedTaskStore.undatedTasks.find((task) => task.id === taskId);
			const datedDoneTask =
				datedUntrashedDoneTaskStore.todayTasks.find((task) => task.id === taskId) ??
				datedUntrashedDoneTaskStore.allTasks.find((task) => task.id === taskId);
			return datedOpenTask ?? undatedOpenTask ?? datedDoneTask;
		})
		.filter((task) => task !== undefined);
	if (tasks.length !== taskIds.length) return false;

	const request: BatchTrashTasksRequest = { taskIds };
	const networkCall: NetworkCall<BatchTrashResponse> = await jsonPatchWithBodyWithResponse(
		'/api/tasks/batch-trash',
		request,
		BatchTrashResponseSchema
	);
	if (networkCall.status !== 'success') return false;

	const trashedTasks: TrashedTaskResponse[] = networkCall.result
		.map((trashedTask) => {
			const task = tasks.find((task) => task.id === trashedTask.id);
			if (task === undefined) return undefined;
			return {
				id: task.id,
				categoryId: task.categoryId,
				title: task.title,
				description: task.description,
				date: 'date' in task ? task.date : undefined,
				done: task.done,
				rank: trashedTask.rank
			};
		})
		.filter((task) => task !== undefined);
	if (trashedTasks.length !== taskIds.length) return false;

	for (const taskId of taskIds) {
		const previousState = getCountRelevantTaskState(taskId);
		const nextState = {
			date: previousState?.date,
			done: previousState?.done ?? false,
			trashed: true
		};
		applyTaskTransition(previousState, nextState);
	}

	undatedTaskStore.removeTasks(taskIds);
	datedUntrashedOpenTaskStore.removeTasks(taskIds);
	datedUntrashedDoneTaskStore.removeTasks(taskIds);
	trashedTaskStore.addOrUpdateTasks(trashedTasks);
	return true;
}

async function restoreTask(id: number): Promise<void> {
	const task = trashedTaskStore.trashedTasks.find((task) => task.id === id);
	if (!task) return;

	const networkCall: NetworkCall<RestoreTaskResponse> = await jsonPatchWithoutBodyWithResponse(
		`/api/tasks/${id}/restore`,
		RestoreTaskResponseSchema
	);
	if (networkCall.status !== 'success') return;

	const previousState = { date: task.date, done: task.done, trashed: true };
	const nextState = { date: task.date, done: task.done, trashed: false };
	applyTaskTransition(previousState, nextState);

	trashedTaskStore.removeTask(id);
	if (task.done && task.date !== undefined) {
		datedUntrashedDoneTaskStore.addOrUpdateTask({
			id: task.id,
			categoryId: task.categoryId,
			title: task.title,
			description: task.description,
			date: task.date,
			rank: networkCall.result.rank,
			done: true
		});
	} else if (task.date !== undefined) {
		datedUntrashedOpenTaskStore.addOrUpdateTask({
			id: task.id,
			categoryId: task.categoryId,
			title: task.title,
			description: task.description,
			date: task.date,
			rank: networkCall.result.rank,
			done: false
		});
	} else {
		undatedTaskStore.addOrUpdateTask({
			id: task.id,
			categoryId: task.categoryId,
			title: task.title,
			description: task.description,
			rank: networkCall.result.rank,
			done: false
		});
	}
}

async function deleteTrashedTask(id: number): Promise<void> {
	const task = trashedTaskStore.trashedTasks.find((task) => task.id === id);
	if (!task) return;

	const networkCall = await jsonDeleteWithoutBodyWithoutResponse(`/api/tasks/${id}`);
	if (networkCall.status !== 'success') return;

	trashedTaskStore.removeTask(id);
}

async function dragAndDropTask(id: number, request: TaskDragAndDropRequest): Promise<void> {
	const undatedTask = undatedTaskStore.undatedTasks.find((task) => task.id === id);
	const datedTask =
		datedUntrashedOpenTaskStore.todayTasks.find((task) => task.id === id) ??
		datedUntrashedOpenTaskStore.allTasks.find((task) => task.id === id);
	const completedTask =
		datedUntrashedDoneTaskStore.todayTasks.find((task) => task.id === id) ??
		datedUntrashedDoneTaskStore.allTasks.find((task) => task.id === id);
	const trashedTask = trashedTaskStore.trashedTasks.find((task) => task.id === id);
	const task = undatedTask ?? datedTask ?? completedTask ?? trashedTask;
	if (!task) return;

	const networkCall: NetworkCall<TaskDragAndDropResponse> = await jsonPatchWithBodyWithResponse(
		`/api/tasks/${id}/drag-and-drop`,
		request,
		TaskDragAndDropResponseSchema
	);
	if (networkCall.status === 'failed') return;

	const previousState = getCountRelevantTaskState(id);
	const nextState = {
		date: request.date,
		done: request.done,
		trashed: request.trashed
	};
	applyTaskTransition(previousState, nextState);

	if (request.trashed && completedTask !== undefined) {
		datedUntrashedDoneTaskStore.removeTask(id);
		trashedTaskStore.addOrUpdateTask({
			id: completedTask.id,
			categoryId: completedTask.categoryId,
			title: completedTask.title,
			description: completedTask.description,
			date: completedTask.date,
			done: true,
			rank: networkCall.result.rank
		});
		return;
	}
	if (request.trashed && trashedTask !== undefined) {
		trashedTaskStore.addOrUpdateTask({
			id: trashedTask.id,
			categoryId: trashedTask.categoryId,
			title: trashedTask.title,
			description: trashedTask.description,
			date: trashedTask.date,
			done: trashedTask.done,
			rank: networkCall.result.rank
		});
		return;
	}
	if (!request.trashed && trashedTask !== undefined && request.date !== undefined) {
		trashedTaskStore.removeTask(id);
		datedUntrashedDoneTaskStore.addOrUpdateTask({
			id: trashedTask.id,
			categoryId: trashedTask.categoryId,
			title: trashedTask.title,
			description: trashedTask.description,
			date: request.date,
			rank: networkCall.result.rank,
			done: true
		});
		return;
	}
	if (!request.trashed && request.done && datedTask !== undefined && request.date !== undefined) {
		datedUntrashedOpenTaskStore.removeTask(id);
		datedUntrashedDoneTaskStore.addOrUpdateTask({
			id: datedTask.id,
			categoryId: datedTask.categoryId,
			title: datedTask.title,
			description: datedTask.description,
			date: request.date,
			rank: networkCall.result.rank,
			done: true
		});
		return;
	}
	if (!request.trashed && !request.done && completedTask !== undefined && request.date !== undefined) {
		datedUntrashedDoneTaskStore.removeTask(id);
		datedUntrashedOpenTaskStore.addOrUpdateTask({
			id: completedTask.id,
			categoryId: completedTask.categoryId,
			title: completedTask.title,
			description: completedTask.description,
			date: request.date,
			rank: networkCall.result.rank,
			done: false
		});
		return;
	}
	if (completedTask !== undefined && request.date !== undefined) {
		datedUntrashedDoneTaskStore.addOrUpdateTask({
			id: completedTask.id,
			categoryId: completedTask.categoryId,
			title: completedTask.title,
			description: completedTask.description,
			date: request.date,
			rank: networkCall.result.rank,
			done: true
		});
		return;
	}

	const openTask = undatedTask ?? datedTask;
	if (openTask === undefined) return;
	undatedTaskStore.removeTask(id);
	datedUntrashedOpenTaskStore.removeTask(id);
	if (request.date) {
		datedUntrashedOpenTaskStore.addOrUpdateTask({
			id: openTask.id,
			categoryId: openTask.categoryId,
			title: openTask.title,
			description: openTask.description,
			date: request.date,
			rank: networkCall.result.rank,
			done: false
		});
	} else {
		undatedTaskStore.addOrUpdateTask({
			id: openTask.id,
			categoryId: openTask.categoryId,
			title: openTask.title,
			description: openTask.description,
			rank: networkCall.result.rank,
			done: false
		});
	}
}

export const taskService = {
	fetchDatedUntrashedDoneTasks,
	fetchUndatedTasks,
	fetchDatedUntrashedOpenTodayTasks,
	fetchDatedUntrashedDoneTodayTasks,
	fetchDatedUntrashedOpenTasks,
	fetchTrashedTasks,
	fetchTodayProgress,
	fetchSchedulingState,
	createTask,
	updateTask,
	toggleTaskDone,
	completeTasks,
	openTasks,
	trashTask,
	trashTasks,
	restoreTask,
	deleteTrashedTask,
	dragAndDropTask
};
