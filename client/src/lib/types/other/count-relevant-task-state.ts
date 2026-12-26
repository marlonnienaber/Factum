import type { CalendarDate } from '@internationalized/date';

/**
 * The part of a task's state that decides which server-provided task counts it contributes to, such as today's progress
 * and the scheduling counts.
 */
export type CountRelevantTaskState = {
	date?: CalendarDate;
	done: boolean;
	trashed: boolean;
};
