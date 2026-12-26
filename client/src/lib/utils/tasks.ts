import type { CalendarDate } from '@internationalized/date';

interface DatedRankedTask {
	id: number;
	date: CalendarDate;
	rank: string;
}

type SortingStrategy = 'dateAscRankAsc' | 'dateDescRankAsc';

export function unionAndSort<T extends DatedRankedTask>(current: T[], tasks: T[], sortingStrategy: SortingStrategy): T[] {
	const ids = new Set(tasks.map((task) => task.id));
	const compareTasks = sortingStrategy === 'dateAscRankAsc' ? compareTasksByDateAscRankAsc : compareTasksByDateDescRankAsc;
	return [...current.filter((task) => !ids.has(task.id)), ...tasks].sort(compareTasks);
}

function compareTasksByDateAscRankAsc(first: DatedRankedTask, second: DatedRankedTask): number {
	const dateComparison = first.date.compare(second.date);
	if (dateComparison !== 0) return dateComparison;
	return first.rank < second.rank ? -1 : first.rank > second.rank ? 1 : 0;
}

function compareTasksByDateDescRankAsc(first: DatedRankedTask, second: DatedRankedTask): number {
	const dateComparison = first.date.compare(second.date);
	if (dateComparison !== 0) return -dateComparison;
	return first.rank < second.rank ? -1 : first.rank > second.rank ? 1 : 0;
}
