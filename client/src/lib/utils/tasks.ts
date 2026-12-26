import type { CalendarDate } from '@internationalized/date';

interface DatedRankedTask {
	id: number;
	date: CalendarDate;
	rank: string;
}

type SortingStrategy = { type: 'dateAscending' } | { type: 'dateDescending' };

export function unionAndSort<T extends DatedRankedTask>(current: T[], tasks: T[], sortingStrategy: SortingStrategy): T[] {
	const ids = new Set(tasks.map((task) => task.id));
	const compareTasks =
		sortingStrategy.type === 'dateAscending' ? compareTasksByDateAscendingAndRank : compareTasksByDateDescendingAndRank;
	return [...current.filter((task) => !ids.has(task.id)), ...tasks].sort(compareTasks);
}

function compareTasksByDateAscendingAndRank(first: DatedRankedTask, second: DatedRankedTask): number {
	const dateComparison = first.date.compare(second.date);
	if (dateComparison !== 0) return dateComparison;
	return first.rank < second.rank ? -1 : first.rank > second.rank ? 1 : 0;
}

function compareTasksByDateDescendingAndRank(first: DatedRankedTask, second: DatedRankedTask): number {
	const dateComparison = first.date.compare(second.date);
	if (dateComparison !== 0) return -dateComparison;
	return first.rank < second.rank ? -1 : first.rank > second.rank ? 1 : 0;
}
