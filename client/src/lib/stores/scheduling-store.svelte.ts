import type { CountRelevantTaskState } from '$lib/types/other/count-relevant-task-state';
import type { GetSchedulingStateResponse } from '$lib/types/responses/get-scheduling-state-response';

let scheduledTaskCount = $state(0);
let pendingTaskCount = $state(0);

function setSchedulingState(schedulingState: GetSchedulingStateResponse): void {
	scheduledTaskCount = schedulingState.scheduledTaskCount;
	pendingTaskCount = schedulingState.pendingTaskCount;
}

/**
 * Updates the scheduled and pending task counts by first removing the task's previous contribution and then adding its next contribution.
 * A task contributes to exactly one count when it is untrashed and open: to the scheduled count if it has a date, or to the
 * pending count otherwise. An undefined state represents a task that does not exist before or after the transition.
 */
function applyTaskTransition(previousState?: CountRelevantTaskState, nextState?: CountRelevantTaskState): void {
	if (previousState && !previousState.trashed && !previousState.done) {
		if (previousState.date) {
			scheduledTaskCount--;
		} else {
			pendingTaskCount--;
		}
	}
	if (nextState && !nextState.trashed && !nextState.done) {
		if (nextState.date) {
			scheduledTaskCount++;
		} else {
			pendingTaskCount++;
		}
	}
}

function reset(): void {
	scheduledTaskCount = 0;
	pendingTaskCount = 0;
}

export const schedulingStore = {
	get scheduledTaskCount(): number {
		return scheduledTaskCount;
	},
	get pendingTaskCount(): number {
		return pendingTaskCount;
	},
	setSchedulingState,
	applyTaskTransition,
	reset
};
