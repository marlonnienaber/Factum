<script lang="ts">
	import { CalendarDayLast, Ghost, MousePointer2, PencilSparkles, Plus, SquareX, Trash2, XCircle } from '@lucide/svelte';
	import CategoryFilter from '$lib/components/archive/category-filter.svelte';
	import { categoryStore } from '$lib/stores/category-store.svelte';
	import { schedulingStore } from '$lib/stores/scheduling-store.svelte';
	import Button from '$lib/components/shared/button.svelte';
	import InfiniteScrollContainer from '$lib/components/shared/infinite-scroll-container.svelte';
	import TaskDialog from '$lib/components/taskCreation/task-dialog.svelte';
	import Task from '$lib/components/taskDisplay/task.svelte';
	import { datedUntrashedOpenTaskStore } from '$lib/stores/dated-untrashed-open-task-store.svelte';
	import { undatedTaskStore } from '$lib/stores/undated-task-store.svelte';
	import { taskService } from '$lib/services/task-service.svelte';
	import type { TaskDragAndDropRequest } from '$lib/types/requests/task-drag-and-drop-request';
	import { getDateLabel } from '$lib/utils/date';
	import { padToEqualDigitCount } from '$lib/utils/numbers';
	import { getLocalTimeZone, parseDate, today } from '@internationalized/date';
	import type { DatedUntrashedOpenTaskResponse } from '$lib/types/responses/dated-untrashed-open-task-response';
	import type { UndatedTaskResponse } from '$lib/types/responses/undated-task-response';
	import { type DndEvent, dndzone, SHADOW_ITEM_MARKER_PROPERTY_NAME as isShadowTask, TRIGGERS } from 'svelte-dnd-action';

	type TaskDragItem = (DatedUntrashedOpenTaskResponse | UndatedTaskResponse) & {
		[isShadowTask]?: boolean;
	};

	const maximumBatchSize = 50;
	const todayDate = today(getLocalTimeZone());

	let taskDialogOpen = $state(false);
	let taskDialogTask = $state<DatedUntrashedOpenTaskResponse | UndatedTaskResponse>();
	let dragging = $state(false);
	let selectionEnabled = $state(false);
	let selectedTaskIds = $state<number[]>([]);
	let unselectedCategoryIds = $state<number[]>([]);
	let undatedTaskDragItems = $state<TaskDragItem[]>([...undatedTaskStore.undatedTasks]);
	let dateKeyToDatedTaskDragItemsRecord = $state<Record<string, TaskDragItem[]>>(createGroupKeyToDatedTaskItemsRecord());

	const paddedPendingTaskCount = $derived(padToEqualDigitCount(schedulingStore.pendingTaskCount, schedulingStore.scheduledTaskCount));
	const paddedScheduledTaskCount = $derived(padToEqualDigitCount(schedulingStore.scheduledTaskCount, schedulingStore.pendingTaskCount));

	$effect.pre(() => {
		if (dragging) return;
		undatedTaskDragItems = [...undatedTaskStore.undatedTasks];
		dateKeyToDatedTaskDragItemsRecord = createGroupKeyToDatedTaskItemsRecord();
	});

	function createGroupKeyToDatedTaskItemsRecord(): Record<string, TaskDragItem[]> {
		const dateKeyToTaskDragItemsMap = Map.groupBy(datedUntrashedOpenTaskStore.allTasks, (task) => task.date.toString());
		return Object.fromEntries(dateKeyToTaskDragItemsMap);
	}

	function handleConsider(event: CustomEvent<DndEvent<TaskDragItem>>, dateKey?: string): void {
		dragging = true;
		setTaskDragItems(event.detail.items, dateKey);
	}

	async function handleFinalize(event: CustomEvent<DndEvent<TaskDragItem>>, dateKey?: string): Promise<void> {
		const taskDragItems = event.detail.items;
		setTaskDragItems(taskDragItems, dateKey);

		const taskDragItemId = Number(event.detail.info.id);
		const wasTaskDragItemDroppedIntoZoneOfHandler = event.detail.info.trigger === TRIGGERS.DROPPED_INTO_ZONE;
		const doesTaskForTaskDragItemIdExist =
			undatedTaskStore.undatedTasks.some((task) => task.id === taskDragItemId) ||
			datedUntrashedOpenTaskStore.allTasks.some((task) => task.id === taskDragItemId);
		if (wasTaskDragItemDroppedIntoZoneOfHandler && doesTaskForTaskDragItemIdExist) {
			const taskDragItemIndex = taskDragItems.findIndex((task) => task.id === taskDragItemId);
			const request: TaskDragAndDropRequest = {
				date: dateKey ? parseDate(dateKey) : undefined,
				done: false,
				trashed: false,
				previousTaskId: taskDragItems[taskDragItemIndex - 1]?.id
			};
			await taskService.dragAndDropTask(taskDragItemId, request);
		}

		dragging = false;
	}

	function setTaskDragItems(taskDragItems: TaskDragItem[], dateKey?: string): void {
		if (dateKey) {
			dateKeyToDatedTaskDragItemsRecord = {
				...dateKeyToDatedTaskDragItemsRecord,
				[dateKey]: taskDragItems
			};
		} else {
			undatedTaskDragItems = taskDragItems;
		}
	}

	function getTaskDragItemKey(task: TaskDragItem): string {
		return `${task.id}-${task[isShadowTask] ? 'shadow' : 'item'}`;
	}

	function openCreateTaskDialog() {
		taskDialogTask = undefined;
		taskDialogOpen = true;
	}

	function openTaskDialog(task: DatedUntrashedOpenTaskResponse | UndatedTaskResponse) {
		taskDialogTask = task;
		taskDialogOpen = true;
	}

	async function moveTaskToToday(task: UndatedTaskResponse): Promise<void> {
		const request: TaskDragAndDropRequest = {
			date: todayDate,
			done: false,
			trashed: false
		};
		await taskService.dragAndDropTask(task.id, request);
	}

	function getTaskActions(task: DatedUntrashedOpenTaskResponse | UndatedTaskResponse) {
		const actions = [
			{ label: 'Edit', icon: PencilSparkles, onclick: () => openTaskDialog(task) },
			{
				label: 'Trash',
				icon: Trash2,
				onclick: () => taskService.trashTask(task.id)
			}
		];
		if (!('date' in task)) {
			const todayAction = { label: 'Today', icon: CalendarDayLast, onclick: () => moveTaskToToday(task) };
			actions.unshift(todayAction);
		}
		return actions;
	}

	function loadMoreUndatedTasks(): Promise<void> | undefined {
		const lastLoadedTaskRank = undatedTaskStore.undatedTasks.at(-1)?.rank;
		if (lastLoadedTaskRank !== undefined) return taskService.fetchUndatedTasks(lastLoadedTaskRank, getSelectedCategoryIds());
	}

	function loadMoreDatedUntrashedOpenTasks(): Promise<void> | undefined {
		const lastLoadedTask = datedUntrashedOpenTaskStore.allTasks.at(-1);
		if (lastLoadedTask !== undefined) {
			return taskService.fetchDatedUntrashedOpenTasks(
				{ date: lastLoadedTask.date, rank: lastLoadedTask.rank },
				getSelectedCategoryIds()
			);
		}
	}

	function handleCategorySelectionChange(nextUnselectedCategoryIds: number[]): void {
		unselectedCategoryIds = nextUnselectedCategoryIds;
		const selectedCategoryIds = getSelectedCategoryIds();
		if (selectedCategoryIds.length === 0) {
			undatedTaskStore.reset();
			datedUntrashedOpenTaskStore.clearAllTasksPages();
		} else {
			void taskService.fetchUndatedTasks(undefined, selectedCategoryIds);
			void taskService.fetchDatedUntrashedOpenTasks(undefined, selectedCategoryIds);
		}
	}

	function getSelectedCategoryIds(): number[] {
		return categoryStore.categories
			.filter((category) => !unselectedCategoryIds.includes(category.id))
			.map((category) => category.id);
	}

	function startTaskSelection(): void {
		selectionEnabled = true;
	}

	function cancelTaskSelection(): void {
		selectionEnabled = false;
		selectedTaskIds = [];
	}

	async function completeSelectedTasks(): Promise<void> {
		const completed = await taskService.completeTasks(selectedTaskIds);
		if (completed) cancelTaskSelection();
	}

	async function trashSelectedTasks(): Promise<void> {
		const trashed = await taskService.trashTasks(selectedTaskIds);
		if (trashed) cancelTaskSelection();
	}

	function updateTaskSelection(taskId: number, selected: boolean): void {
		if (selected && !selectedTaskIds.includes(taskId)) {
			selectedTaskIds = [...selectedTaskIds, taskId];
		} else if (!selected) {
			selectedTaskIds = selectedTaskIds.filter((selectedTaskId) => selectedTaskId !== taskId);
		}
	}
</script>

<svelte:head>
	<title>Backlog</title>
</svelte:head>

<div class="frame">
	<div class="left-column-container">
		<div class="controls-section">
			{#if selectionEnabled}
				<Button onclick={cancelTaskSelection}>
					Cancel
					{#snippet trailingIcon()}<XCircle size={17} aria-hidden="true" />{/snippet}
				</Button>
				<Button
					disabled={selectedTaskIds.length === 0 || selectedTaskIds.length > maximumBatchSize}
					onclick={completeSelectedTasks}
				>
					Complete
					{#snippet trailingIcon()}<SquareX size={17} aria-hidden="true" />{/snippet}
				</Button>
				<Button disabled={selectedTaskIds.length === 0 || selectedTaskIds.length > maximumBatchSize} onclick={trashSelectedTasks}>
					Trash
					{#snippet trailingIcon()}<Trash2 size={17} aria-hidden="true" />{/snippet}
				</Button>
				<span class:limit-exceeded={selectedTaskIds.length > maximumBatchSize} class="selection-count">
					{selectedTaskIds.length} / {maximumBatchSize}
				</span>
			{:else}
				<Button onclick={openCreateTaskDialog}>
					Add Task
					{#snippet trailingIcon()}<Plus size={17} strokeWidth={2.5} />{/snippet}
				</Button>
				<Button onclick={startTaskSelection}>
					Select Tasks
					{#snippet trailingIcon()}<MousePointer2 size={17} aria-hidden="true" />{/snippet}
				</Button>
			{/if}
		</div>
		<section class="category-selection-section">
			<h1>Category Filter</h1>
			<div class="category-filter-container">
				{#if categoryStore.categories.length === 0}
					<div class="no-categories">
						<Ghost size={40} aria-hidden="true" />
						<span>No Categories Available</span>
					</div>
				{:else}
					<CategoryFilter {unselectedCategoryIds} onSelectionChange={handleCategorySelectionChange} />
				{/if}
			</div>
		</section>
		<section class="scheduling-section">
			<h1>Scheduling</h1>
			<div class="scheduling-content">
				<div class="scheduling-count">
					<span class="scheduling-count-value">{paddedPendingTaskCount}</span>
					<span class="scheduling-count-label">pending</span>
				</div>
				<div class="scheduling-count-divider"></div>
				<div class="scheduling-count">
					<span class="scheduling-count-value">{paddedScheduledTaskCount}</span>
					<span class="scheduling-count-label">scheduled</span>
				</div>
			</div>
		</section>
	</div>
	<div class="no-date-section">
		<h1>No Date Assigned</h1>
		<InfiniteScrollContainer hasMore={undatedTaskStore.hasMore} disabled={dragging} loadMore={loadMoreUndatedTasks}>
			<div
				class="task-item-drop-zone"
				aria-label="Tasks without a date"
				use:dndzone={{
					items: undatedTaskDragItems,
					dragDisabled: selectionEnabled,
					dropTargetStyle: { outline: 'none' }
				}}
				onconsider={handleConsider}
				onfinalize={handleFinalize}
			>
				{#each undatedTaskDragItems as taskDragItem (getTaskDragItemKey(taskDragItem))}
					<Task
						task={taskDragItem}
						actions={getTaskActions(taskDragItem)}
						isShadowItem={Boolean(taskDragItem[isShadowTask])}
						{selectionEnabled}
						selected={selectedTaskIds.includes(taskDragItem.id)}
						onSelectedChange={updateTaskSelection}
					/>
				{/each}
			</div>
		</InfiniteScrollContainer>
	</div>
	<div class="date-section">
		<h1>Date Assigned</h1>
		<InfiniteScrollContainer
			hasMore={datedUntrashedOpenTaskStore.allTasksHasMore}
			disabled={dragging}
			loadMore={loadMoreDatedUntrashedOpenTasks}
		>
			<div class="date-groups">
				{#each Object.entries(dateKeyToDatedTaskDragItemsRecord) as [groupKey, taskDragItems] (groupKey)}
					{@const groupDate = parseDate(groupKey)}
					<div class="date-group">
						<h2>{getDateLabel(groupDate)}</h2>
						<div
							class="task-item-drop-zone"
							aria-label={`Tasks dated ${getDateLabel(groupDate)}`}
							use:dndzone={{
								items: taskDragItems,
								dragDisabled: selectionEnabled,
								dropTargetStyle: { outline: 'none' }
							}}
							onconsider={(event) => handleConsider(event, groupKey)}
							onfinalize={(event) => handleFinalize(event, groupKey)}
						>
							{#each taskDragItems as taskDragItem (getTaskDragItemKey(taskDragItem))}
								<Task
									task={taskDragItem}
									actions={getTaskActions(taskDragItem)}
									isShadowItem={Boolean(taskDragItem[isShadowTask])}
									{selectionEnabled}
									selected={selectedTaskIds.includes(taskDragItem.id)}
									onSelectedChange={updateTaskSelection}
								/>
							{/each}
						</div>
					</div>
				{/each}
			</div>
		</InfiniteScrollContainer>
	</div>
</div>

<TaskDialog bind:open={taskDialogOpen} bind:task={taskDialogTask} />

<style lang="scss">
	.frame {
		flex: 1;
		min-height: 0;
		width: 100%;
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		box-sizing: border-box;
		padding: 1rem;
		gap: 1rem;
		overflow: hidden;

		h1 {
			font-size: 1.25rem;
			margin: 0;
			font-weight: 500;
		}

		h2 {
			font-size: 1rem;
			margin: 0;
			font-weight: 500;
		}

		.task-item-drop-zone {
			display: flex;
			flex-direction: column;
			gap: 0.75rem;
		}

		.left-column-container {
			display: grid;
			grid-template-rows: 3.75rem repeat(2, minmax(0, 1fr));
			min-height: 0;
			gap: 1rem;

			.controls-section {
				display: flex;
				align-items: center;
				gap: 0.75rem;
				box-sizing: border-box;
				padding: 0.75rem;
				border: 1px solid var(--border);
				border-radius: 0.75rem;

				.selection-count {
					margin-left: auto;
					color: var(--text-subtle);
					font-size: 0.865rem;

					&.limit-exceeded {
						color: var(--danger);
					}
				}
			}

			.category-selection-section {
				display: grid;
				grid-template-rows: auto minmax(0, 1fr);
				min-height: 0;
				box-sizing: border-box;
				padding: 0.75rem;
				row-gap: 0.75rem;
				border: 1px solid var(--border);
				border-radius: 0.75rem;

				.category-filter-container {
					display: flex;
					align-items: safe center;
					justify-content: center;
					min-height: 0;

					.no-categories {
						display: flex;
						flex-direction: column;
						align-items: center;
						gap: 0.75rem;
						color: var(--text);
						font-size: 0.875rem;

						span {
							color: var(--text-subtle);
						}
					}
				}
			}

			.scheduling-section {
				display: grid;
				grid-template-rows: auto minmax(0, 1fr);
				min-height: 0;
				box-sizing: border-box;
				padding: 0.75rem;
				row-gap: 0.75rem;
				border: 1px solid var(--border);
				border-radius: 0.75rem;

				.scheduling-content {
					display: grid;
					grid-template-columns: minmax(0, 1fr) 1px minmax(0, 1fr);
					align-items: center;
					align-self: center;
					justify-self: center;
					column-gap: 3rem;
					width: min(20rem, calc(100% - 2rem));
					min-height: 0;

					.scheduling-count {
						display: flex;
						flex-direction: column;
						align-items: center;
						justify-content: center;
						gap: 0.5rem;

						.scheduling-count-value {
							font-size: clamp(5.5rem, 15vh, 10rem);
							font-weight: 500;
							font-variant-numeric: tabular-nums;
							line-height: 0.85;
						}

						.scheduling-count-label {
							color: var(--text-subtle);
							font-size: 1rem;
							font-weight: 600;
						}
					}

					.scheduling-count-divider {
						width: 1px;
						height: 70%;
						background: var(--border);
					}
				}
			}
		}

		.no-date-section {
			grid-column: 2;
			display: flex;
			flex-direction: column;
			width: 100%;
			min-height: 0;
			box-sizing: border-box;
			padding: 0.75rem;
			border: 1px solid var(--border);
			border-radius: 0.75rem;
			gap: 0.75rem;
		}

		.date-section {
			grid-column: 3;
			display: flex;
			flex-direction: column;
			height: 100%;
			min-height: 0;
			flex: 1;
			box-sizing: border-box;
			padding: 0.75rem;
			border: 1px solid var(--border);
			border-radius: 0.75rem;
			gap: 0.75rem;

			.date-groups {
				display: flex;
				flex-direction: column;
				gap: 0.75rem;
			}

			.date-group {
				display: flex;
				flex-direction: column;
				gap: 0.75rem;

				&:last-child {
					flex: 1;

					.task-item-drop-zone {
						flex: 1;
					}
				}
			}
		}
	}

	/*noinspection CssUnusedSymbol*/
	:global(#dnd-action-dragged-el) {
		opacity: 1 !important;
	}
</style>
