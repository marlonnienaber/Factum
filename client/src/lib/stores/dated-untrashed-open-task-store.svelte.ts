import type { DatedUntrashedOpenTaskResponse } from '$lib/types/responses/dated-untrashed-open-task-response';
import { unionAndSort } from '$lib/utils/tasks';
import { getLocalTimeZone, today } from '@internationalized/date';

let todayTasks: DatedUntrashedOpenTaskResponse[] = $state<DatedUntrashedOpenTaskResponse[]>([]);
let allTasks: DatedUntrashedOpenTaskResponse[] = $state<DatedUntrashedOpenTaskResponse[]>([]);
let todayTasksHasMore = $state(false);
let allTasksHasMore = $state(false);


function addOrUpdateTasks(tasks: DatedUntrashedOpenTaskResponse[]): void {
	const currentDate = today(getLocalTimeZone());
	const ids = new Set(tasks.map((task) => task.id));

	allTasks = unionAndSort(allTasks, tasks, { type: 'dateAscending' });

	const todayTasksWithoutChangedTasks = todayTasks.filter((task) => !ids.has(task.id));
	const newTodayTasks = tasks.filter((task) => task.date.compare(currentDate) === 0);
	todayTasks = unionAndSort(todayTasksWithoutChangedTasks, newTodayTasks, { type: 'dateAscending' });
}

function addOrUpdateTask(task: DatedUntrashedOpenTaskResponse): void {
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

function addTodayTasksPage(tasks: DatedUntrashedOpenTaskResponse[], pageHasMore: boolean): void {
	todayTasks = unionAndSort(todayTasks, tasks, { type: 'dateAscending' });
	todayTasksHasMore = pageHasMore;
}

function addAllTasksPage(tasks: DatedUntrashedOpenTaskResponse[], pageHasMore: boolean): void {
	allTasks = unionAndSort(allTasks, tasks, { type: 'dateAscending' });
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


export const datedUntrashedOpenTaskStore = {
	get allTasks(): DatedUntrashedOpenTaskResponse[] {
		return allTasks;
	},
	get todayTasks(): DatedUntrashedOpenTaskResponse[] {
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
