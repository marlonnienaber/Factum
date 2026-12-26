import type { DatedUntrashedDoneTaskResponse } from '$lib/types/responses/dated-untrashed-done-task-response';
import { unionAndSort } from '$lib/utils/tasks';
import { getLocalTimeZone, today } from '@internationalized/date';

let todayTasks: DatedUntrashedDoneTaskResponse[] = $state<DatedUntrashedDoneTaskResponse[]>([]);
let allTasks: DatedUntrashedDoneTaskResponse[] = $state<DatedUntrashedDoneTaskResponse[]>([]);
let todayTasksHasMore = $state(false);
let allTasksHasMore = $state(false);

function addOrUpdateTasks(tasks: DatedUntrashedDoneTaskResponse[]): void {
	const currentDate = today(getLocalTimeZone());
	const ids = new Set(tasks.map((task) => task.id));

	allTasks = unionAndSort(allTasks, tasks, { type: 'dateDescending' });

	const todayTasksWithoutChangedTasks = todayTasks.filter((task) => !ids.has(task.id));
	const newTodayTasks = tasks.filter((task) => task.date.compare(currentDate) === 0);
	todayTasks = unionAndSort(todayTasksWithoutChangedTasks, newTodayTasks, { type: 'dateDescending' });
}

function addOrUpdateTask(task: DatedUntrashedDoneTaskResponse): void {
	addOrUpdateTasks([task]);
}

function removeTask(id: number): void {
	removeTasks([id]);
}

function removeTasks(ids: number[]): void {
	const taskIds = new Set(ids);
	todayTasks = todayTasks.filter((task) => !taskIds.has(task.id));
	allTasks = allTasks.filter((task) => !taskIds.has(task.id));
}

function addTodayTasksPage(tasks: DatedUntrashedDoneTaskResponse[], pageHasMore: boolean): void {
	todayTasks = unionAndSort(todayTasks, tasks, { type: 'dateDescending' });
	todayTasksHasMore = pageHasMore;
}

function addAllTasksPage(tasks: DatedUntrashedDoneTaskResponse[], pageHasMore: boolean): void {
	allTasks = unionAndSort(allTasks, tasks, { type: 'dateDescending' });
	allTasksHasMore = pageHasMore;
}

function clearTodayTasksPages(): void {
	todayTasks = [];
	todayTasksHasMore = false;
}

function clearAllTasksPages(): void {
	allTasks = [];
	allTasksHasMore = false;
}

function reset(): void {
	todayTasks = [];
	allTasks = [];
	todayTasksHasMore = false;
	allTasksHasMore = false;
}

export const datedUntrashedDoneTaskStore = {
	get allTasks(): DatedUntrashedDoneTaskResponse[] {
		return allTasks;
	},
	get todayTasks(): DatedUntrashedDoneTaskResponse[] {
		return todayTasks;
	},
	get todayTasksHasMore(): boolean {
		return todayTasksHasMore;
	},
	get allTasksHasMore(): boolean {
		return allTasksHasMore;
	},
	addOrUpdateTasks,
	addOrUpdateTask,
	removeTask,
	removeTasks,
	addTodayTasksPage,
	addAllTasksPage,
	clearTodayTasksPages,
	clearAllTasksPages,
	reset
};
