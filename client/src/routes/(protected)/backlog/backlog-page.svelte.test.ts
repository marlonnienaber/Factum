import { fireEvent, render, type RenderResult, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { getLocalTimeZone, today } from '@internationalized/date';
import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';
import { toast } from 'svelte-sonner';
import { type DndEvent, SOURCES, TRIGGERS } from 'svelte-dnd-action';
import { categoryStore } from '$lib/stores/category-store.svelte';
import { schedulingStore } from '$lib/stores/scheduling-store.svelte';
import { datedUntrashedDoneTaskStore } from '$lib/stores/dated-untrashed-done-task-store.svelte';
import { datedUntrashedOpenTaskStore } from '$lib/stores/dated-untrashed-open-task-store.svelte';
import { trashedTaskStore } from '$lib/stores/trashed-task-store.svelte';
import { undatedTaskStore } from '$lib/stores/undated-task-store.svelte';
import type { DatedUntrashedOpenTaskResponse } from '$lib/types/responses/dated-untrashed-open-task-response';
import type { UndatedTaskResponse } from '$lib/types/responses/undated-task-response';
import {
	expectInputToBeInvalid,
	expectRequestBody,
	expectRequestContentType,
	expectRequestCredentialsMode,
	expectRequestMethod,
	expectRequestPath,
	expectRequestUrl,
	expectSelectToBeInvalid,
	expectTextareaToBeInvalid,
	getInputById,
	getRequestSearchParameter,
	getResponse,
	getSelectById,
	getTextareaById,
	intersectionObserverMock,
	mockPendingFetch
} from '$lib/utils/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from './+page.svelte';

describe('backlog page tests', () => {
	beforeEach(() => {
		vi.unstubAllGlobals();
		vi.resetAllMocks();
		vi.stubGlobal('fetch', fetchMock);
		categoryStore.reset();
		undatedTaskStore.reset();
		datedUntrashedDoneTaskStore.reset();
		datedUntrashedOpenTaskStore.reset();
		trashedTaskStore.reset();
		schedulingStore.reset();
		categoryStore.setCategories([personalCategory, workCategory]);
		schedulingStore.setSchedulingState({
			pendingTaskCount: testData.noDatePartition.tasks.length,
			scheduledTaskCount: testData.pastDatedPartition.tasks.length + testData.futureDatedPartition.tasks.length
		});
	});

	afterEach(async () => {
		if (document.querySelector('[role="dialog"]')) await userEvent.keyboard('{Escape}');
		document.body.removeAttribute('style');
	});

	describe('has no more tasks scenario', () => {
		beforeEach(() => {
			undatedTaskStore.addOrUpdateTasks(testData.noDatePartition.tasks);
			datedUntrashedOpenTaskStore.addOrUpdateTasks([
				...testData.pastDatedPartition.tasks,
				...testData.futureDatedPartition.tasks
			]);
		});

		describe('filtering', () => {
			it('applies category filter', async () => {
				const undatedTasks = [testData.noDatePartition.thirdTask];
				const datedTasks = [testData.pastDatedPartition.thirdTask, testData.futureDatedPartition.thirdTask];
				mockFilterResponses(undatedTasks, datedTasks);

				const page = render(Page);
				const excludePersonalButtons = page.getAllByRole('button', { name: 'Exclude Personal' });
				await userEvent.click(excludePersonalButtons[0]!);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
				expectRequestUrl(fetchMock, '/api/tasks/undated?categoryId=8');
				expectRequestMethod(fetchMock, 'GET');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, undefined);
				expectRequestUrl(fetchMock, '/api/tasks/dated-untrashed-open?categoryId=8', 1);
				expectRequestMethod(fetchMock, 'GET', 1);
				expectRequestCredentialsMode(fetchMock, 'same-origin', 1);
				expectRequestBody(fetchMock, undefined, 1);
				expect(undatedTaskStore.undatedTasks).toEqual(undatedTasks);
				expect(datedUntrashedOpenTaskStore.allTasks).toEqual(datedTasks);
			});
		});

		describe('category operations', () => {
			it('successfully creates and deletes a category', async () => {
				const newCategoryId = 9;
				const newCategoryTitle = 'Errands';
				const newCategoryColor = '#3b82f6';

				const createCategoryResponse = getResponse({ id: newCategoryId }, 201);
				fetchMock.mockResolvedValue(createCategoryResponse);

				const page = render(Page);
				await openCreateTaskDialog(page);
				await startCategoryCreation(page);
				const categoryNameInput = page.getByRole('textbox', { name: 'Category name' });
				await fireEvent.input(categoryNameInput, { target: { value: newCategoryTitle } });
				const categoryColorInput = page.getByLabelText('Choose category color');
				await fireEvent.input(categoryColorInput, { target: { value: newCategoryColor } });
				const createCategoryButton = page.getByRole('button', { name: 'Create category' });
				await userEvent.click(createCategoryButton);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				const createRequestBody = JSON.stringify({ title: newCategoryTitle, color: newCategoryColor });
				expectRequestUrl(fetchMock, '/api/categories');
				expectRequestMethod(fetchMock, 'POST');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, createRequestBody);
				expectRequestContentType(fetchMock, 'application/json');
				const categorySelect = getSelectById(page, 'task-category');
				expect(categorySelect).toHaveTextContent(newCategoryTitle);

				fetchMock.mockClear();
				const deleteCategoryResponse = new Response(null, { status: 204 });
				fetchMock.mockResolvedValue(deleteCategoryResponse);

				await openCategorySelect(page);
				const deleteCategoryButton = await page.findByRole('button', { name: `Delete ${newCategoryTitle}` });
				await userEvent.click(deleteCategoryButton);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				expectRequestUrl(fetchMock, `/api/categories/${newCategoryId}`);
				expectRequestMethod(fetchMock, 'DELETE');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, undefined);
				await waitFor(() => expect(categorySelect).toHaveTextContent('None chosen'));
				expect(categoryStore.categories).not.toContainEqual({
					id: newCategoryId,
					title: newCategoryTitle,
					color: newCategoryColor
				});
			});

			it('shows an error toast when deleting a referenced category', async () => {
				const errorMessage = 'Category cannot be deleted while it is referenced by tasks.';
				const errorResponse = getResponse({ errorCode: 'category_still_referenced', message: errorMessage }, 409);

				fetchMock.mockResolvedValue(errorResponse);

				const page = render(Page);
				await openCreateTaskDialog(page);
				await openCategorySelect(page);
				const deleteCategoryButton = await page.findByRole('button', { name: `Delete ${personalCategory.title}` });
				await userEvent.click(deleteCategoryButton);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				expectRequestUrl(fetchMock, `/api/categories/${personalCategory.id}`);
				expectRequestMethod(fetchMock, 'DELETE');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, undefined);
				expect(toastErrorMock).toHaveBeenCalledOnce();
				expect(toastErrorMock).toHaveBeenCalledWith(errorMessage);
				expect(categoryStore.categories).toContainEqual(personalCategory);
				expect(deleteCategoryButton).toBeInTheDocument();
			});
		});

		describe('task creation', () => {
			it('reacts correctly to missing task title', async () => {
				const page = render(Page);
				await openCreateTaskDialog(page);
				await selectCategory(page, personalCategory.title);
				const titleInput = getInputById(page, 'task-title');
				await userEvent.click(titleInput);
				await userEvent.tab();

				const createButton = page.getByRole('button', { name: 'Create' });
				expect(createButton).toBeDisabled();
				await expectInputToBeInvalid(page, 'task-title', 'Title must have at least 1 character');
			});

			it('reacts correctly to too long task title', async () => {
				const page = render(Page);
				await openCreateTaskDialog(page);
				await selectCategory(page, personalCategory.title);
				const tooLongTitle = 'Plan the weekend hiking route '.repeat(4);
				const titleInput = await enterTaskTitle(page, tooLongTitle);
				await fireEvent.blur(titleInput);

				const createButton = page.getByRole('button', { name: 'Create' });
				expect(createButton).toBeDisabled();
				await expectInputToBeInvalid(page, 'task-title', 'Title must have at most 100 characters');
			});

			it('reacts correctly to too long task description', async () => {
				const page = render(Page);
				await openCreateTaskDialog(page);
				await selectCategory(page, personalCategory.title);
				await enterTaskTitle(page, 'Plan a team workshop');
				const tooLongDescription = 'Compare the available trails, travel times, and weather forecast. '.repeat(9);
				const descriptionInput = await enterTaskDescription(page, tooLongDescription);
				await fireEvent.blur(descriptionInput);

				const createButton = page.getByRole('button', { name: 'Create' });
				expect(createButton).toBeDisabled();
				await expectTextareaToBeInvalid(page, 'task-description', 'Description must have at most 500 characters');
			});

			it('reacts correctly to missing task category', async () => {
				const page = render(Page);
				await openCreateTaskDialog(page);
				await enterTaskTitle(page, 'Schedule an annual checkup');
				const categorySelect = getSelectById(page, 'task-category');
				await userEvent.click(categorySelect);
				await userEvent.keyboard('{Escape}');
				await userEvent.tab();

				const createButton = page.getByRole('button', { name: 'Create' });
				expect(createButton).toBeDisabled();
				await expectSelectToBeInvalid(page, 'task-category', 'Category is required');
			});

			it('cancels and closes the create-task dialog', async () => {
				const page = render(Page);
				await openCreateTaskDialog(page);
				const cancelButton = page.getByRole('button', { name: 'Cancel' });
				await userEvent.click(cancelButton);

				const createTaskDialog = page.queryByRole('dialog', { name: 'Create Task' });
				expect(createTaskDialog).not.toBeInTheDocument();
			});

			it('successfully adds a task', async () => {
				const title = 'Prepare the quarterly presentation';
				const description = 'Summarize project results and prepare the final slides.';
				const rank = generateKeyBetween(testData.noDatePartition.thirdTask.rank, undefined);

				const response = getResponse({ id: 13, rank }, 201);
				fetchMock.mockResolvedValue(response);

				const page = render(Page);
				await openCreateTaskDialog(page);
				await enterTaskTitle(page, title);
				await enterTaskDescription(page, description);
				await selectCategory(page, personalCategory.title);
				const createButton = page.getByRole('button', { name: 'Create' });
				await userEvent.click(createButton);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				const createTaskDialog = page.queryByRole('dialog', { name: 'Create Task' });
				expect(createTaskDialog).not.toBeInTheDocument();
				const requestBody = JSON.stringify({
					title,
					description,
					categoryId: personalCategory.id
				});
				expectRequestUrl(fetchMock, '/api/tasks');
				expectRequestMethod(fetchMock, 'POST');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, requestBody);
				expectRequestContentType(fetchMock, 'application/json');
				const tasksWithoutDateList = page.getByLabelText('Tasks without a date');
				expectTaskToBePresent(tasksWithoutDateList, title, description, personalCategory.title);
			});
		});

		describe('task editing', () => {
			it('reacts correctly to missing task title', async () => {
				const task = testData.noDatePartition.firstTask;

				const page = render(Page);
				await openEditTaskDialog(page, task.title);
				const titleInput = await enterTaskTitle(page, '');
				await fireEvent.blur(titleInput);

				const saveButton = page.getByRole('button', { name: 'Save' });
				expect(saveButton).toBeDisabled();
				await expectInputToBeInvalid(page, 'task-title', 'Title must have at least 1 character');
			});

			it('reacts correctly to too long task title', async () => {
				const task = testData.noDatePartition.firstTask;

				const page = render(Page);
				await openEditTaskDialog(page, task.title);
				const tooLongTitle = 'Plan the weekend hiking route '.repeat(4);
				const titleInput = await enterTaskTitle(page, tooLongTitle);
				await fireEvent.blur(titleInput);

				const saveButton = page.getByRole('button', { name: 'Save' });
				expect(saveButton).toBeDisabled();
				await expectInputToBeInvalid(page, 'task-title', 'Title must have at most 100 characters');
			});

			it('reacts correctly to too long task description', async () => {
				const task = testData.noDatePartition.firstTask;

				const page = render(Page);
				await openEditTaskDialog(page, task.title);
				const tooLongDescription = 'Compare the available trails, travel times, and weather forecast. '.repeat(9);
				const descriptionInput = await enterTaskDescription(page, tooLongDescription);
				await fireEvent.blur(descriptionInput);

				const saveButton = page.getByRole('button', { name: 'Save' });
				expect(saveButton).toBeDisabled();
				await expectTextareaToBeInvalid(page, 'task-description', 'Description must have at most 500 characters');
			});

			it('cancels and closes the edit-task dialog', async () => {
				const task = testData.noDatePartition.firstTask;

				const page = render(Page);
				await openEditTaskDialog(page, task.title);
				const cancelButton = page.getByRole('button', { name: 'Cancel' });
				await userEvent.click(cancelButton);

				const editTaskDialog = page.queryByRole('dialog', { name: 'Edit Task' });
				expect(editTaskDialog).not.toBeInTheDocument();
			});

			it('successfully edits a task without a date', async () => {
				const task = testData.noDatePartition.firstTask;
				const newTitle = 'Book the hiking trail transfer';
				const newDescription = 'Reserve the earliest train and the return connection.';

				const response = getResponse({
					id: task.id,
					categoryId: personalCategory.id,
					title: newTitle,
					description: newDescription,
					done: false,
					rank: task.rank,
					trashed: false
				});
				fetchMock.mockResolvedValue(response);

				const page = render(Page);
				await openEditTaskDialog(page, task.title);
				await enterTaskTitle(page, newTitle);
				await enterTaskDescription(page, newDescription);
				const saveButton = page.getByRole('button', { name: 'Save' });
				await userEvent.click(saveButton);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				const editTaskDialog = page.queryByRole('dialog', { name: 'Edit Task' });
				expect(editTaskDialog).not.toBeInTheDocument();
				const requestBody = JSON.stringify({
					title: newTitle,
					description: newDescription,
					categoryId: personalCategory.id,
					id: task.id
				});
				expectRequestUrl(fetchMock, '/api/tasks');
				expectRequestMethod(fetchMock, 'PUT');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, requestBody);
				expectRequestContentType(fetchMock, 'application/json');
				const tasksWithoutDateList = page.getByLabelText('Tasks without a date');
				expectTaskToBePresent(tasksWithoutDateList, newTitle, newDescription, personalCategory.title);
				expect(undatedTaskStore.undatedTasks).toContainEqual({
					id: task.id,
					categoryId: personalCategory.id,
					title: newTitle,
					description: newDescription,
					rank: task.rank,
					done: false
				});
			});

			it('successfully edits a task with a date', async () => {
				const task = testData.pastDatedPartition.firstTask;
				const taskDate = testData.pastDatedPartitionDate;
				const newTitle = 'Book the hiking trail transfer';
				const newDescription = 'Reserve the earliest train and the return connection.';

				const response = getResponse({
					id: task.id,
					categoryId: personalCategory.id,
					title: newTitle,
					description: newDescription,
					date: taskDate.toString(),
					done: false,
					rank: task.rank,
					trashed: false
				});
				fetchMock.mockResolvedValue(response);

				const page = render(Page);
				await openEditTaskDialog(page, task.title);
				await enterTaskTitle(page, newTitle);
				await enterTaskDescription(page, newDescription);
				const saveButton = page.getByRole('button', { name: 'Save' });
				await userEvent.click(saveButton);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				const editTaskDialog = page.queryByRole('dialog', { name: 'Edit Task' });
				expect(editTaskDialog).not.toBeInTheDocument();
				const serializedDate = taskDate.toString();
				const requestBody = JSON.stringify({
					title: newTitle,
					description: newDescription,
					categoryId: personalCategory.id,
					date: serializedDate,
					id: task.id
				});
				expectRequestUrl(fetchMock, '/api/tasks');
				expectRequestMethod(fetchMock, 'PUT');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, requestBody);
				expectRequestContentType(fetchMock, 'application/json');
				const datedTaskList = page.getByLabelText(`Tasks dated ${testData.pastDatedPartitionLabel}`);
				expectTaskToBePresent(datedTaskList, newTitle, newDescription, personalCategory.title);
				expect(datedUntrashedOpenTaskStore.allTasks).toContainEqual({
					id: task.id,
					categoryId: personalCategory.id,
					title: newTitle,
					description: newDescription,
					date: taskDate,
					rank: task.rank,
					done: false
				});
			});
		});

		describe('task completion', () => {
			it('successfully completes a task without a date', async () => {
				const task = testData.noDatePartition.firstTask;
				const completedTaskDate = todayDate;
				const completedTaskRank = generateKeyBetween(undefined, undefined);

				const response = getResponse({ date: completedTaskDate.toString(), rank: completedTaskRank });
				fetchMock.mockResolvedValue(response);

				const page = render(Page);
				const completeTaskButton = page.getByRole('checkbox', {
					name: `Mark "${task.title}" as completed`
				});
				await userEvent.click(completeTaskButton);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				const requestUrl = `/api/tasks/${task.id}/toggle-done`;
				expectRequestUrl(fetchMock, requestUrl);
				expectRequestMethod(fetchMock, 'PATCH');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, undefined);
				expectTaskNotToBePresent(page, task.title);
				expect(datedUntrashedDoneTaskStore.allTasks).toContainEqual({
					...task,
					date: completedTaskDate,
					rank: completedTaskRank,
					done: true
				});
			});

			it('successfully completes a task with a date', async () => {
				const task = testData.pastDatedPartition.firstTask;
				const completedTaskRank = generateKeyBetween(undefined, undefined);

				const response = getResponse({ date: task.date.toString(), rank: completedTaskRank });
				fetchMock.mockResolvedValue(response);

				const page = render(Page);
				const completeTaskButton = page.getByRole('checkbox', {
					name: `Mark "${task.title}" as completed`
				});
				await userEvent.click(completeTaskButton);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				const requestUrl = `/api/tasks/${task.id}/toggle-done`;
				expectRequestUrl(fetchMock, requestUrl);
				expectRequestMethod(fetchMock, 'PATCH');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, undefined);
				expectTaskNotToBePresent(page, task.title);
				expect(datedUntrashedDoneTaskStore.allTasks).toContainEqual({
					...task,
					rank: completedTaskRank,
					done: true
				});
			});

			it('reports potentially inconsistent data when completing a dated task returns no rank', async () => {
				const task = testData.pastDatedPartition.firstTask;

				const response = getResponse({ date: task.date.toString() });
				fetchMock.mockResolvedValue(response);

				const page = render(Page);
				const completeTaskButton = page.getByRole('checkbox', {
					name: `Mark "${task.title}" as completed`
				});
				await userEvent.click(completeTaskButton);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				expect(toastErrorMock).toHaveBeenCalledWith(
					'An unexpected error occurred. Your data might be inconsistent. Please reload the page to resolve the issue.'
				);
				expectTaskToBePresent(
					page.getByLabelText(`Tasks dated ${testData.pastDatedPartitionLabel}`),
					task.title,
					task.description,
					personalCategory.title
				);
				expect(datedUntrashedDoneTaskStore.allTasks).toHaveLength(0);
			});
		});

		describe('task trashing', () => {
			it('successfully trashes a task without a date', async () => {
				const task = testData.noDatePartition.firstTask;

				const response = getResponse({ rank: generateKeyBetween(undefined, undefined) });
				fetchMock.mockResolvedValue(response);

				const page = render(Page);
				const moreOptionsButton = page.getByRole('button', {
					name: `More options for "${task.title}"`
				});
				await fireEvent.click(moreOptionsButton);
				const trashButton = await page.findByRole('button', { name: 'Trash' });
				await userEvent.click(trashButton);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				expectRequestPath(fetchMock, `/api/tasks/${task.id}/trash`);
				expectRequestMethod(fetchMock, 'PATCH');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, undefined);
				expectTaskNotToBePresent(page, task.title);
			});

			it('successfully trashes a task with a date', async () => {
				const task = testData.pastDatedPartition.firstTask;

				const response = getResponse({ rank: generateKeyBetween(undefined, undefined) });
				fetchMock.mockResolvedValue(response);

				const page = render(Page);
				const moreOptionsButton = page.getByRole('button', {
					name: `More options for "${task.title}"`
				});
				await fireEvent.click(moreOptionsButton);
				const trashButton = await page.findByRole('button', { name: 'Trash' });
				await userEvent.click(trashButton);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				expectRequestPath(fetchMock, `/api/tasks/${task.id}/trash`);
				expectRequestMethod(fetchMock, 'PATCH');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, undefined);
				expectTaskNotToBePresent(page, task.title);
			});
		});

		it('task today scheduling', async () => {
			const task = testData.noDatePartition.firstTask;
			const todayDate = today(getLocalTimeZone());
			const movedTaskRank = generateKeyBetween(undefined, undefined);
			fetchMock.mockResolvedValue(getResponse({ rank: movedTaskRank }));

			const page = render(Page);
			const moreOptionsButton = page.getByRole('button', { name: `More options for "${task.title}"` });
			await fireEvent.click(moreOptionsButton);
			const todayButton = await page.findByRole('button', { name: 'Today' });
			await userEvent.click(todayButton);

			await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
			const requestUrl = `/api/tasks/${task.id}/drag-and-drop`;
			const requestBody = JSON.stringify({ date: todayDate.toString(), done: false, trashed: false });
			expectRequestUrl(fetchMock, requestUrl);
			expectRequestMethod(fetchMock, 'PATCH');
			expectRequestCredentialsMode(fetchMock, 'same-origin');
			expectRequestBody(fetchMock, requestBody);
			expectRequestContentType(fetchMock, 'application/json');
			expect(undatedTaskStore.undatedTasks).not.toContainEqual(task);
			expect(datedUntrashedOpenTaskStore.todayTasks).toContainEqual({
				...task,
				date: todayDate,
				rank: movedTaskRank
			});
			const todayTaskList = page.getByLabelText('Tasks dated Today');
			expectTaskToBePresent(todayTaskList, task.title, task.description, personalCategory.title);
		});

		describe('task batch operations', () => {
			it('successfully completes all tasks', async () => {
				const tasks = [
					testData.noDatePartition.firstTask,
					testData.pastDatedPartition.secondTask,
					testData.futureDatedPartition.thirdTask
				] as const;
				const taskIds = tasks.map((task) => task.id);
				const completedTaskRanks = generateNKeysBetween(undefined, undefined, tasks.length);
				const completedTasks = [
					{
						id: tasks[0].id,
						date: todayDate.toString(),
						rank: completedTaskRanks[0]
					},
					{
						id: tasks[1].id,
						date: testData.pastDatedPartitionDate.toString(),
						rank: completedTaskRanks[1]
					},
					{
						id: tasks[2].id,
						date: testData.futureDatedPartitionDate.toString(),
						rank: completedTaskRanks[2]
					}
				];

				const response = getResponse(completedTasks);
				fetchMock.mockResolvedValue(response);

				const page = render(Page);
				await clickOnSelectTasksButton(page);
				for (const task of tasks) await clickOnTask(page, task.title);
				const completeAllButton = page.getByRole('button', { name: 'Complete' });
				await userEvent.click(completeAllButton);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				const requestBody = JSON.stringify({ taskIds });
				expectRequestUrl(fetchMock, '/api/tasks/batch-complete');
				expectRequestMethod(fetchMock, 'PATCH');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, requestBody);
				expectRequestContentType(fetchMock, 'application/json');
				for (const task of tasks) expectTaskNotToBePresent(page, task.title);
				expect(datedUntrashedDoneTaskStore.allTasks).toHaveLength(3);
				const selectTasksButton = page.getByRole('button', { name: 'Select Tasks' });
				expect(selectTasksButton).toBeInTheDocument();
			});

			it('successfully trashes all tasks', async () => {
				const tasks = [
					testData.noDatePartition.firstTask,
					testData.pastDatedPartition.secondTask,
					testData.futureDatedPartition.thirdTask
				] as const;

				const taskIds = tasks.map((task) => task.id);
				const trashedTaskRanks = generateNKeysBetween(undefined, undefined, tasks.length);
				const trashedTasks = tasks.map((task, index) => ({ id: task.id, rank: trashedTaskRanks[index] }));
				const response = getResponse(trashedTasks);
				fetchMock.mockResolvedValue(response);

				const page = render(Page);
				await clickOnSelectTasksButton(page);
				for (const task of tasks) await clickOnTask(page, task.title);
				const trashAllButton = page.getByRole('button', { name: 'Trash' });
				await userEvent.click(trashAllButton);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				expectRequestPath(fetchMock, '/api/tasks/batch-trash');
				const requestBody = JSON.stringify({ taskIds });
				expectRequestMethod(fetchMock, 'PATCH');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, requestBody);
				expectRequestContentType(fetchMock, 'application/json');
				for (const task of tasks) expectTaskNotToBePresent(page, task.title);
				expect(trashedTaskStore.trashedTasks).toHaveLength(3);
				const selectTasksButton = page.getByRole('button', { name: 'Select Tasks' });
				expect(selectTasksButton).toBeInTheDocument();
			});

			it('successfully cancels a batch operation', async () => {
				const task = testData.noDatePartition.firstTask;

				const page = render(Page);
				await clickOnSelectTasksButton(page);
				await clickOnTask(page, task.title);
				const cancelSelectionButton = page.getByRole('button', { name: 'Cancel' });
				await userEvent.click(cancelSelectionButton);

				const selectTasksButton = page.getByRole('button', { name: 'Select Tasks' });
				expect(selectTasksButton).toBeInTheDocument();
				const completeTaskButton = page.getByRole('checkbox', {
					name: `Mark "${task.title}" as completed`
				});
				expect(completeTaskButton).toBeInTheDocument();
				expect(fetchMock).not.toHaveBeenCalled();
			});

			it('disables batch actions when no tasks are selected', async () => {
				const page = render(Page);
				await clickOnSelectTasksButton(page);

				const completeAllButton = page.getByRole('button', { name: 'Complete' });
				const trashAllButton = page.getByRole('button', { name: 'Trash' });
				expect(completeAllButton).toBeDisabled();
				expect(trashAllButton).toBeDisabled();
				expect(page.getByText('0 / 50')).toBeInTheDocument();
			});

			it('disables batch trash when more than 50 tasks are selected', async () => {
				const taskTitles = addTasksExceedingMaximumBatchSize();

				const page = render(Page);
				await clickOnSelectTasksButton(page);
				for (const title of taskTitles) await clickOnTask(page, title);

				const trashAllButton = page.getByRole('button', { name: 'Trash' });
				expect(trashAllButton).toBeDisabled();
				expect(page.getByText('51 / 50')).toBeInTheDocument();
				expect(fetchMock).not.toHaveBeenCalled();
			});

			it('disables batch completion when more than 50 tasks are selected', async () => {
				const taskTitles = addTasksExceedingMaximumBatchSize();

				const page = render(Page);
				await clickOnSelectTasksButton(page);
				for (const title of taskTitles) await clickOnTask(page, title);

				const completeAllButton = page.getByRole('button', { name: 'Complete' });
				expect(completeAllButton).toBeDisabled();
				expect(page.getByText('51 / 50')).toBeInTheDocument();
				expect(fetchMock).not.toHaveBeenCalled();
			});
		});

		describe('drag and drop', () => {
			describe('within the no-date partition', () => {
				it('moves a task to the first index', async () => {
					const expectedRank = generateKeyBetween(undefined, testData.noDatePartition.firstTask.rank);
					const response = getResponse({ rank: expectedRank });
					fetchMock.mockResolvedValue(response);

					const page = render(Page);
					const tasksWithoutDateList = page.getByLabelText('Tasks without a date');
					const reorderedTasks = [
						testData.noDatePartition.thirdTask,
						testData.noDatePartition.firstTask,
						testData.noDatePartition.secondTask
					];
					await dropTask(tasksWithoutDateList, reorderedTasks, testData.noDatePartition.thirdTask.id);

					await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
					const requestBody = JSON.stringify({ done: false, trashed: false });
					expectRequestUrl(fetchMock, `/api/tasks/${testData.noDatePartition.thirdTask.id}/drag-and-drop`);
					expectRequestMethod(fetchMock, 'PATCH');
					expectRequestCredentialsMode(fetchMock, 'same-origin');
					expectRequestBody(fetchMock, requestBody);
					expectRequestContentType(fetchMock, 'application/json');
					expectTaskOrder(tasksWithoutDateList, reorderedTasks);
				});

				it('moves a task to the middle index', async () => {
					const expectedRank = generateKeyBetween(
						testData.noDatePartition.firstTask.rank,
						testData.noDatePartition.secondTask.rank
					);
					const response = getResponse({ rank: expectedRank });
					fetchMock.mockResolvedValue(response);

					const page = render(Page);
					const tasksWithoutDateList = page.getByLabelText('Tasks without a date');
					const reorderedTasks = [
						testData.noDatePartition.firstTask,
						testData.noDatePartition.thirdTask,
						testData.noDatePartition.secondTask
					];
					await dropTask(tasksWithoutDateList, reorderedTasks, testData.noDatePartition.thirdTask.id);

					await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
					const requestBody = JSON.stringify({
						done: false,
						trashed: false,
						previousTaskId: testData.noDatePartition.firstTask.id
					});
					expectRequestUrl(fetchMock, `/api/tasks/${testData.noDatePartition.thirdTask.id}/drag-and-drop`);
					expectRequestMethod(fetchMock, 'PATCH');
					expectRequestCredentialsMode(fetchMock, 'same-origin');
					expectRequestBody(fetchMock, requestBody);
					expectRequestContentType(fetchMock, 'application/json');
					expectTaskOrder(tasksWithoutDateList, reorderedTasks);
				});

				it('moves a task to the last index', async () => {
					const expectedRank = generateKeyBetween(testData.noDatePartition.thirdTask.rank, undefined);
					const response = getResponse({ rank: expectedRank });
					fetchMock.mockResolvedValue(response);

					const page = render(Page);
					const tasksWithoutDateList = page.getByLabelText('Tasks without a date');
					const reorderedTasks = [
						testData.noDatePartition.secondTask,
						testData.noDatePartition.thirdTask,
						testData.noDatePartition.firstTask
					];
					await dropTask(tasksWithoutDateList, reorderedTasks, testData.noDatePartition.firstTask.id);

					await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
					const requestBody = JSON.stringify({
						done: false,
						trashed: false,
						previousTaskId: testData.noDatePartition.thirdTask.id
					});
					expectRequestUrl(fetchMock, `/api/tasks/${testData.noDatePartition.firstTask.id}/drag-and-drop`);
					expectRequestMethod(fetchMock, 'PATCH');
					expectRequestCredentialsMode(fetchMock, 'same-origin');
					expectRequestBody(fetchMock, requestBody);
					expectRequestContentType(fetchMock, 'application/json');
					expectTaskOrder(tasksWithoutDateList, reorderedTasks);
				});
			});

			describe('within the dated partition', () => {
				it('moves a task to the first index', async () => {
					const expectedRank = generateKeyBetween(undefined, testData.pastDatedPartition.firstTask.rank);
					const response = getResponse({ rank: expectedRank });
					fetchMock.mockResolvedValue(response);

					const page = render(Page);
					const datedTaskList = page.getByLabelText(`Tasks dated ${testData.pastDatedPartitionLabel}`);
					const reorderedTasks = [
						testData.pastDatedPartition.thirdTask,
						testData.pastDatedPartition.firstTask,
						testData.pastDatedPartition.secondTask
					];
					await dropTask(datedTaskList, reorderedTasks, testData.pastDatedPartition.thirdTask.id);

					await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
					const requestBody = JSON.stringify({
						date: testData.pastDatedPartitionDate.toString(),
						done: false,
						trashed: false
					});
					expectRequestUrl(fetchMock, `/api/tasks/${testData.pastDatedPartition.thirdTask.id}/drag-and-drop`);
					expectRequestMethod(fetchMock, 'PATCH');
					expectRequestCredentialsMode(fetchMock, 'same-origin');
					expectRequestBody(fetchMock, requestBody);
					expectRequestContentType(fetchMock, 'application/json');
					expectTaskOrder(datedTaskList, reorderedTasks);
				});

				it('moves a task to the middle index', async () => {
					const expectedRank = generateKeyBetween(
						testData.pastDatedPartition.firstTask.rank,
						testData.pastDatedPartition.secondTask.rank
					);
					const response = getResponse({ rank: expectedRank });
					fetchMock.mockResolvedValue(response);

					const page = render(Page);
					const datedTaskList = page.getByLabelText(`Tasks dated ${testData.pastDatedPartitionLabel}`);
					const reorderedTasks = [
						testData.pastDatedPartition.firstTask,
						testData.pastDatedPartition.thirdTask,
						testData.pastDatedPartition.secondTask
					];
					await dropTask(datedTaskList, reorderedTasks, testData.pastDatedPartition.thirdTask.id);

					await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
					const requestBody = JSON.stringify({
						date: testData.pastDatedPartitionDate.toString(),
						done: false,
						trashed: false,
						previousTaskId: testData.pastDatedPartition.firstTask.id
					});
					expectRequestUrl(fetchMock, `/api/tasks/${testData.pastDatedPartition.thirdTask.id}/drag-and-drop`);
					expectRequestMethod(fetchMock, 'PATCH');
					expectRequestCredentialsMode(fetchMock, 'same-origin');
					expectRequestBody(fetchMock, requestBody);
					expectRequestContentType(fetchMock, 'application/json');
					expectTaskOrder(datedTaskList, reorderedTasks);
				});

				it('moves a task to the last index', async () => {
					const expectedRank = generateKeyBetween(testData.pastDatedPartition.thirdTask.rank, undefined);
					const response = getResponse({ rank: expectedRank });
					fetchMock.mockResolvedValue(response);

					const page = render(Page);
					const datedTaskList = page.getByLabelText(`Tasks dated ${testData.pastDatedPartitionLabel}`);
					const reorderedTasks = [
						testData.pastDatedPartition.secondTask,
						testData.pastDatedPartition.thirdTask,
						testData.pastDatedPartition.firstTask
					];
					await dropTask(datedTaskList, reorderedTasks, testData.pastDatedPartition.firstTask.id);

					await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
					const requestBody = JSON.stringify({
						date: testData.pastDatedPartitionDate.toString(),
						done: false,
						trashed: false,
						previousTaskId: testData.pastDatedPartition.thirdTask.id
					});
					expectRequestUrl(fetchMock, `/api/tasks/${testData.pastDatedPartition.firstTask.id}/drag-and-drop`);
					expectRequestMethod(fetchMock, 'PATCH');
					expectRequestCredentialsMode(fetchMock, 'same-origin');
					expectRequestBody(fetchMock, requestBody);
					expectRequestContentType(fetchMock, 'application/json');
					expectTaskOrder(datedTaskList, reorderedTasks);
				});
			});

			describe('between different dated partitions', () => {
				it('moves a task to the first index', async () => {
					const expectedRank = generateKeyBetween(undefined, testData.futureDatedPartition.firstTask.rank);
					const response = getResponse({ rank: expectedRank });
					fetchMock.mockResolvedValue(response);

					const page = render(Page);
					const sourceTaskList = page.getByLabelText(`Tasks dated ${testData.pastDatedPartitionLabel}`);
					const destinationTaskList = page.getByLabelText(`Tasks dated ${testData.futureDatedPartitionLabel}`);
					const reorderedTasks = [
						testData.pastDatedPartition.firstTask,
						testData.futureDatedPartition.firstTask,
						testData.futureDatedPartition.secondTask,
						testData.futureDatedPartition.thirdTask
					];
					await dropTask(destinationTaskList, reorderedTasks, testData.pastDatedPartition.firstTask.id);

					await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
					const requestBody = JSON.stringify({
						date: testData.futureDatedPartitionDate.toString(),
						done: false,
						trashed: false
					});
					expectRequestUrl(fetchMock, `/api/tasks/${testData.pastDatedPartition.firstTask.id}/drag-and-drop`);
					expectRequestMethod(fetchMock, 'PATCH');
					expectRequestCredentialsMode(fetchMock, 'same-origin');
					expectRequestBody(fetchMock, requestBody);
					expectRequestContentType(fetchMock, 'application/json');
					expectTaskOrder(destinationTaskList, reorderedTasks);
					expect(
						within(sourceTaskList).queryByRole('listitem', { name: testData.pastDatedPartition.firstTask.title })
					).not.toBeInTheDocument();
				});

				it('moves a task to the middle index', async () => {
					const expectedRank = generateKeyBetween(
						testData.futureDatedPartition.firstTask.rank,
						testData.futureDatedPartition.secondTask.rank
					);
					const response = getResponse({ rank: expectedRank });
					fetchMock.mockResolvedValue(response);

					const page = render(Page);
					const sourceTaskList = page.getByLabelText(`Tasks dated ${testData.pastDatedPartitionLabel}`);
					const destinationTaskList = page.getByLabelText(`Tasks dated ${testData.futureDatedPartitionLabel}`);
					const reorderedTasks = [
						testData.futureDatedPartition.firstTask,
						testData.pastDatedPartition.firstTask,
						testData.futureDatedPartition.secondTask,
						testData.futureDatedPartition.thirdTask
					];
					await dropTask(destinationTaskList, reorderedTasks, testData.pastDatedPartition.firstTask.id);

					await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
					const requestBody = JSON.stringify({
						date: testData.futureDatedPartitionDate.toString(),
						done: false,
						trashed: false,
						previousTaskId: testData.futureDatedPartition.firstTask.id
					});
					expectRequestUrl(fetchMock, `/api/tasks/${testData.pastDatedPartition.firstTask.id}/drag-and-drop`);
					expectRequestMethod(fetchMock, 'PATCH');
					expectRequestCredentialsMode(fetchMock, 'same-origin');
					expectRequestBody(fetchMock, requestBody);
					expectRequestContentType(fetchMock, 'application/json');
					expectTaskOrder(destinationTaskList, reorderedTasks);
					expect(
						within(sourceTaskList).queryByRole('listitem', { name: testData.pastDatedPartition.firstTask.title })
					).not.toBeInTheDocument();
				});

				it('moves a task to the last index', async () => {
					const expectedRank = generateKeyBetween(testData.futureDatedPartition.thirdTask.rank, undefined);
					const response = getResponse({ rank: expectedRank });
					fetchMock.mockResolvedValue(response);

					const page = render(Page);
					const sourceTaskList = page.getByLabelText(`Tasks dated ${testData.pastDatedPartitionLabel}`);
					const destinationTaskList = page.getByLabelText(`Tasks dated ${testData.futureDatedPartitionLabel}`);
					const reorderedTasks = [
						testData.futureDatedPartition.firstTask,
						testData.futureDatedPartition.secondTask,
						testData.futureDatedPartition.thirdTask,
						testData.pastDatedPartition.firstTask
					];
					await dropTask(destinationTaskList, reorderedTasks, testData.pastDatedPartition.firstTask.id);

					await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
					const requestBody = JSON.stringify({
						date: testData.futureDatedPartitionDate.toString(),
						done: false,
						trashed: false,
						previousTaskId: testData.futureDatedPartition.thirdTask.id
					});
					expectRequestUrl(fetchMock, `/api/tasks/${testData.pastDatedPartition.firstTask.id}/drag-and-drop`);
					expectRequestMethod(fetchMock, 'PATCH');
					expectRequestCredentialsMode(fetchMock, 'same-origin');
					expectRequestBody(fetchMock, requestBody);
					expectRequestContentType(fetchMock, 'application/json');
					expectTaskOrder(destinationTaskList, reorderedTasks);
					expect(
						within(sourceTaskList).queryByRole('listitem', { name: testData.pastDatedPartition.firstTask.title })
					).not.toBeInTheDocument();
				});
			});

			describe('from the no-date partition', () => {
				it.each([
					[
						'first',
						testData.pastDatedPartitionDate,
						testData.pastDatedPartitionLabel,
						[testData.noDatePartition.thirdTask, ...testData.pastDatedPartition.tasks],
						undefined,
						testData.pastDatedPartition.firstTask.rank
					],
					[
						'middle',
						testData.pastDatedPartitionDate,
						testData.pastDatedPartitionLabel,
						[
							testData.pastDatedPartition.firstTask,
							testData.noDatePartition.thirdTask,
							testData.pastDatedPartition.secondTask,
							testData.pastDatedPartition.thirdTask
						],
						testData.pastDatedPartition.firstTask.rank,
						testData.pastDatedPartition.secondTask.rank
					],
					[
						'last',
						testData.pastDatedPartitionDate,
						testData.pastDatedPartitionLabel,
						[...testData.pastDatedPartition.tasks, testData.noDatePartition.thirdTask],
						testData.pastDatedPartition.thirdTask.rank,
						undefined
					]
				])(
					'moves a task to the %s index of the dated partition',
					async (_, destinationDate, destinationDateLabel, reorderedTasks, previousRank, nextRank) => {
						const response = getResponse({ rank: generateKeyBetween(previousRank, nextRank) });
						fetchMock.mockResolvedValue(response);

						const page = render(Page);
						const sourceTaskList = page.getByLabelText('Tasks without a date');
						const destinationTaskList = page.getByLabelText(`Tasks dated ${destinationDateLabel}`);
						await dropTask(destinationTaskList, reorderedTasks, testData.noDatePartition.thirdTask.id);

						await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
						const draggedTaskIndex = reorderedTasks.findIndex((task) => task.id === testData.noDatePartition.thirdTask.id);
						const requestBody = JSON.stringify({
							date: destinationDate.toString(),
							done: false,
							trashed: false,
							previousTaskId: reorderedTasks[draggedTaskIndex - 1]?.id
						});
						expectRequestUrl(fetchMock, `/api/tasks/${testData.noDatePartition.thirdTask.id}/drag-and-drop`);
						expectRequestMethod(fetchMock, 'PATCH');
						expectRequestCredentialsMode(fetchMock, 'same-origin');
						expectRequestBody(fetchMock, requestBody);
						expectRequestContentType(fetchMock, 'application/json');
						expectTaskOrder(destinationTaskList, reorderedTasks);
						expect(
							within(sourceTaskList).queryByRole('listitem', { name: testData.noDatePartition.thirdTask.title })
						).not.toBeInTheDocument();
					}
				);
			});

			describe('from the dated partition', () => {
				it.each([
					[
						'first',
						[testData.pastDatedPartition.thirdTask, ...testData.noDatePartition.tasks],
						undefined,
						testData.noDatePartition.firstTask.rank
					],
					[
						'middle',
						[
							testData.noDatePartition.firstTask,
							testData.pastDatedPartition.thirdTask,
							testData.noDatePartition.secondTask,
							testData.noDatePartition.thirdTask
						],
						testData.noDatePartition.firstTask.rank,
						testData.noDatePartition.secondTask.rank
					],
					[
						'last',
						[...testData.noDatePartition.tasks, testData.pastDatedPartition.thirdTask],
						testData.noDatePartition.thirdTask.rank,
						undefined
					]
				])('moves a task to the %s index of the no-date partition', async (_, reorderedTasks, previousRank, nextRank) => {
					const response = getResponse({ rank: generateKeyBetween(previousRank, nextRank) });
					fetchMock.mockResolvedValue(response);

					const page = render(Page);
					const sourceTaskList = page.getByLabelText(`Tasks dated ${testData.pastDatedPartitionLabel}`);
					const destinationTaskList = page.getByLabelText('Tasks without a date');
					await dropTask(destinationTaskList, reorderedTasks, testData.pastDatedPartition.thirdTask.id);

					await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
					const draggedTaskIndex = reorderedTasks.findIndex((task) => task.id === testData.pastDatedPartition.thirdTask.id);
					const requestBody = JSON.stringify({
						done: false,
						trashed: false,
						previousTaskId: reorderedTasks[draggedTaskIndex - 1]?.id
					});
					expectRequestUrl(fetchMock, `/api/tasks/${testData.pastDatedPartition.thirdTask.id}/drag-and-drop`);
					expectRequestMethod(fetchMock, 'PATCH');
					expectRequestCredentialsMode(fetchMock, 'same-origin');
					expectRequestBody(fetchMock, requestBody);
					expectRequestContentType(fetchMock, 'application/json');
					expectTaskOrder(destinationTaskList, reorderedTasks);
					expect(
						within(sourceTaskList).queryByRole('listitem', { name: testData.pastDatedPartition.thirdTask.title })
					).not.toBeInTheDocument();
				});

				it('offers the today action for a task moved to the no-date partition', async () => {
					const task = testData.pastDatedPartition.thirdTask;
					const movedTaskRank = generateKeyBetween(testData.noDatePartition.thirdTask.rank, undefined);
					const response = getResponse({ rank: movedTaskRank });
					fetchMock.mockResolvedValue(response);

					const page = render(Page);
					const destinationTaskList = page.getByLabelText('Tasks without a date');
					const reorderedTasks = [...testData.noDatePartition.tasks, task];
					await dropTask(destinationTaskList, reorderedTasks, task.id);

					await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
					const requestBody = JSON.stringify({
						done: false,
						trashed: false,
						previousTaskId: testData.noDatePartition.thirdTask.id
					});
					expectRequestUrl(fetchMock, `/api/tasks/${task.id}/drag-and-drop`);
					expectRequestMethod(fetchMock, 'PATCH');
					expectRequestCredentialsMode(fetchMock, 'same-origin');
					expectRequestBody(fetchMock, requestBody);
					expectRequestContentType(fetchMock, 'application/json');
					expect(undatedTaskStore.undatedTasks).toContainEqual({
						id: task.id,
						categoryId: task.categoryId,
						title: task.title,
						description: task.description,
						rank: movedTaskRank,
						done: false
					});
					const moreOptionsButton = page.getByRole('button', { name: `More options for "${task.title}"` });
					await fireEvent.click(moreOptionsButton);
					expect(await page.findByRole('button', { name: 'Today' })).toBeInTheDocument();
				});
			});
		});

		describe('infinite scroll', () => {
			it('does not enable infinite scrolling for exhausted partitions', () => {
				const page = render(Page);
				const noDateColumn = getTaskColumn(page, 'No Date Assigned');
				const datedColumn = getTaskColumn(page, 'Date Assigned');

				expect(noDateColumn.querySelector('.loading-sentinel')).not.toBeInTheDocument();
				expect(datedColumn.querySelector('.loading-sentinel')).not.toBeInTheDocument();
				expect(fetchMock).not.toHaveBeenCalled();
			});
		});

		describe('scheduling', () => {
			it('displays scheduling information correctly', () => {
				const expectedPendingTaskCount = testData.noDatePartition.tasks.length;
				const expectedScheduledTaskCount = testData.pastDatedPartition.tasks.length + testData.futureDatedPartition.tasks.length;

				const page = render(Page);

				expectSchedulingInformation(page, expectedPendingTaskCount, expectedScheduledTaskCount);
			});

			it('pads the shorter count with leading zeros to the digit count of the longer count', () => {
				schedulingStore.setSchedulingState({ pendingTaskCount: 7, scheduledTaskCount: 120 });

				const page = render(Page);

				expectSchedulingInformation(page, '007', '120');
			});

			it('reacts correctly to completion of a task without a date by checkbox', async () => {
				const task = testData.noDatePartition.firstTask;
				const completedTaskRank = generateKeyBetween(undefined, undefined);
				const response = getResponse({ date: todayDate.toString(), rank: completedTaskRank });
				fetchMock.mockResolvedValue(response);

				const page = render(Page);
				const completeTaskButton = page.getByRole('checkbox', {
					name: `Mark "${task.title}" as completed`
				});
				await userEvent.click(completeTaskButton);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				const requestUrl = `/api/tasks/${task.id}/toggle-done`;
				expectRequestUrl(fetchMock, requestUrl);
				expectRequestMethod(fetchMock, 'PATCH');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, undefined);
				const expectedPendingTaskCount = testData.noDatePartition.tasks.length - 1;
				const expectedScheduledTaskCount = testData.pastDatedPartition.tasks.length + testData.futureDatedPartition.tasks.length;
				await waitFor(() => expectSchedulingInformation(page, expectedPendingTaskCount, expectedScheduledTaskCount));
			});

			it('reacts correctly to completion of a task with a date by checkbox', async () => {
				const task = testData.pastDatedPartition.firstTask;
				const completedTaskRank = generateKeyBetween(undefined, undefined);
				const response = getResponse({ date: task.date.toString(), rank: completedTaskRank });
				fetchMock.mockResolvedValue(response);

				const page = render(Page);
				const completeTaskButton = page.getByRole('checkbox', {
					name: `Mark "${task.title}" as completed`
				});
				await userEvent.click(completeTaskButton);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				const requestUrl = `/api/tasks/${task.id}/toggle-done`;
				expectRequestUrl(fetchMock, requestUrl);
				expectRequestMethod(fetchMock, 'PATCH');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, undefined);
				const expectedPendingTaskCount = testData.noDatePartition.tasks.length;
				const expectedScheduledTaskCount =
					testData.pastDatedPartition.tasks.length + testData.futureDatedPartition.tasks.length - 1;
				await waitFor(() => expectSchedulingInformation(page, expectedPendingTaskCount, expectedScheduledTaskCount));
			});

			it('reacts correctly to trashing of a task without a date', async () => {
				const task = testData.noDatePartition.firstTask;
				const response = getResponse({ rank: generateKeyBetween(undefined, undefined) });
				fetchMock.mockResolvedValue(response);

				const page = render(Page);
				const moreOptionsButton = page.getByRole('button', {
					name: `More options for "${task.title}"`
				});
				await fireEvent.click(moreOptionsButton);
				const trashButton = await page.findByRole('button', { name: 'Trash' });
				await userEvent.click(trashButton);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				expectRequestPath(fetchMock, `/api/tasks/${task.id}/trash`);
				expectRequestMethod(fetchMock, 'PATCH');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, undefined);
				const expectedPendingTaskCount = testData.noDatePartition.tasks.length - 1;
				const expectedScheduledTaskCount = testData.pastDatedPartition.tasks.length + testData.futureDatedPartition.tasks.length;
				await waitFor(() => expectSchedulingInformation(page, expectedPendingTaskCount, expectedScheduledTaskCount));
			});

			it('reacts correctly to moving a task without a date to today', async () => {
				const task = testData.noDatePartition.firstTask;
				const movedTaskRank = generateKeyBetween(undefined, undefined);
				fetchMock.mockResolvedValue(getResponse({ rank: movedTaskRank }));

				const page = render(Page);
				const moreOptionsButton = page.getByRole('button', { name: `More options for "${task.title}"` });
				await fireEvent.click(moreOptionsButton);
				const todayButton = await page.findByRole('button', { name: 'Today' });
				await userEvent.click(todayButton);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				const requestUrl = `/api/tasks/${task.id}/drag-and-drop`;
				const requestBody = JSON.stringify({ date: todayDate.toString(), done: false, trashed: false });
				expectRequestUrl(fetchMock, requestUrl);
				expectRequestMethod(fetchMock, 'PATCH');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, requestBody);
				expectRequestContentType(fetchMock, 'application/json');
				const expectedPendingTaskCount = testData.noDatePartition.tasks.length - 1;
				const expectedScheduledTaskCount =
					testData.pastDatedPartition.tasks.length + testData.futureDatedPartition.tasks.length + 1;
				await waitFor(() => expectSchedulingInformation(page, expectedPendingTaskCount, expectedScheduledTaskCount));
			});

			it('reacts correctly to dating by drag and drop', async () => {
				const task = testData.noDatePartition.thirdTask;
				const response = getResponse({ rank: generateKeyBetween(testData.pastDatedPartition.thirdTask.rank, undefined) });
				fetchMock.mockResolvedValue(response);

				const page = render(Page);
				const destinationTaskList = page.getByLabelText(`Tasks dated ${testData.pastDatedPartitionLabel}`);
				const reorderedTasks = [...testData.pastDatedPartition.tasks, task];
				await dropTask(destinationTaskList, reorderedTasks, task.id);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				const requestBody = JSON.stringify({
					date: testData.pastDatedPartitionDate.toString(),
					done: false,
					trashed: false,
					previousTaskId: testData.pastDatedPartition.thirdTask.id
				});
				expectRequestUrl(fetchMock, `/api/tasks/${task.id}/drag-and-drop`);
				expectRequestMethod(fetchMock, 'PATCH');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, requestBody);
				expectRequestContentType(fetchMock, 'application/json');
				const expectedPendingTaskCount = testData.noDatePartition.tasks.length - 1;
				const expectedScheduledTaskCount =
					testData.pastDatedPartition.tasks.length + testData.futureDatedPartition.tasks.length + 1;
				await waitFor(() => expectSchedulingInformation(page, expectedPendingTaskCount, expectedScheduledTaskCount));
			});

			it('reacts correctly to undating by drag and drop', async () => {
				const task = testData.pastDatedPartition.thirdTask;
				const response = getResponse({ rank: generateKeyBetween(testData.noDatePartition.thirdTask.rank, undefined) });
				fetchMock.mockResolvedValue(response);

				const page = render(Page);
				const destinationTaskList = page.getByLabelText('Tasks without a date');
				const reorderedTasks = [...testData.noDatePartition.tasks, task];
				await dropTask(destinationTaskList, reorderedTasks, task.id);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				const requestBody = JSON.stringify({
					done: false,
					trashed: false,
					previousTaskId: testData.noDatePartition.thirdTask.id
				});
				expectRequestUrl(fetchMock, `/api/tasks/${task.id}/drag-and-drop`);
				expectRequestMethod(fetchMock, 'PATCH');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, requestBody);
				expectRequestContentType(fetchMock, 'application/json');
				const expectedPendingTaskCount = testData.noDatePartition.tasks.length + 1;
				const expectedScheduledTaskCount =
					testData.pastDatedPartition.tasks.length + testData.futureDatedPartition.tasks.length - 1;
				await waitFor(() => expectSchedulingInformation(page, expectedPendingTaskCount, expectedScheduledTaskCount));
			});
		});
	});

	describe('has more tasks scenario', () => {
		beforeEach(() => {
			undatedTaskStore.addPage(testData.noDatePartition.tasks, true);
			datedUntrashedOpenTaskStore.addAllTasksPage(
				[...testData.pastDatedPartition.tasks, ...testData.futureDatedPartition.tasks],
				true
			);
		});

		describe('infinite scroll', () => {
			it('loads more undated tasks with applied filters', async () => {
				const undatedTasks = [testData.noDatePartition.thirdTask];
				const datedTasks = [testData.futureDatedPartition.thirdTask];
				mockFilterResponses(undatedTasks, datedTasks, true);

				const page = render(Page);
				const excludePersonalButtons = page.getAllByRole('button', { name: 'Exclude Personal' });
				await userEvent.click(excludePersonalButtons[0]!);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
				fetchMock.mockClear();

				const nextTaskResponse = {
					id: 13,
					categoryId: workCategory.id,
					title: 'Next task',
					rank: generateKeyBetween(testData.noDatePartition.thirdTask.rank, undefined)
				};
				const nextTask: UndatedTaskResponse = { ...nextTaskResponse, done: false };
				const resolveFetch = mockPendingFetch(fetchMock);
				const taskColumn = getTaskColumn(page, 'No Date Assigned');
				intersectionObserverMock.enterNode(getLoadingSentinel(taskColumn));

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				expectRequestPath(fetchMock, '/api/tasks/undated');
				expectRequestMethod(fetchMock, 'GET');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, undefined);
				expect(getRequestSearchParameter(fetchMock, 'categoryId')).toBe(String(workCategory.id));
				expect(getRequestSearchParameter(fetchMock, 'rank')).toBe(testData.noDatePartition.thirdTask.rank);

				resolveFetch(getResponse({ tasks: [nextTaskResponse], hasMore: false }));

				await waitFor(() => expect(undatedTaskStore.undatedTasks).toContainEqual(nextTask));
				expect(undatedTaskStore.hasMore).toBe(false);
				expectTaskToBePresent(taskColumn, nextTask.title, nextTask.description, workCategory.title);
				expect(taskColumn.querySelector('.loading-sentinel')).not.toBeInTheDocument();
			});

			it('loads more dated tasks with applied filters', async () => {
				const undatedTasks = [testData.noDatePartition.thirdTask];
				const datedTasks = [testData.futureDatedPartition.thirdTask];
				mockFilterResponses(undatedTasks, datedTasks, true);

				const page = render(Page);
				const excludePersonalButtons = page.getAllByRole('button', { name: 'Exclude Personal' });
				await userEvent.click(excludePersonalButtons[0]!);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
				fetchMock.mockClear();

				const nextTaskResponse = {
					id: 13,
					categoryId: workCategory.id,
					title: 'Next task',
					date: testData.futureDatedPartitionDate.toString(),
					rank: generateKeyBetween(testData.futureDatedPartition.thirdTask.rank, undefined)
				};
				const nextTask: DatedUntrashedOpenTaskResponse = {
					...nextTaskResponse,
					date: testData.futureDatedPartitionDate,
					done: false
				};
				const resolveFetch = mockPendingFetch(fetchMock);
				const taskColumn = getTaskColumn(page, 'Date Assigned');
				intersectionObserverMock.enterNode(getLoadingSentinel(taskColumn));

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				expectRequestPath(fetchMock, '/api/tasks/dated-untrashed-open');
				expectRequestMethod(fetchMock, 'GET');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, undefined);
				expect(getRequestSearchParameter(fetchMock, 'categoryId')).toBe(String(workCategory.id));
				expect(getRequestSearchParameter(fetchMock, 'rank')).toBe(testData.futureDatedPartition.thirdTask.rank);
				expect(getRequestSearchParameter(fetchMock, 'date')).toBe(testData.futureDatedPartitionDate.toString());

				resolveFetch(getResponse({ tasks: [nextTaskResponse], hasMore: false }));

				await waitFor(() => expect(datedUntrashedOpenTaskStore.allTasks).toContainEqual(nextTask));
				expect(datedUntrashedOpenTaskStore.allTasksHasMore).toBe(false);
				expectTaskToBePresent(taskColumn, nextTask.title, nextTask.description, workCategory.title);
				expect(taskColumn.querySelector('.loading-sentinel')).not.toBeInTheDocument();
			});

			it('loads more undated tasks without applied filters', async () => {
				const nextTaskResponse = {
					id: 13,
					categoryId: personalCategory.id,
					title: 'Buy train tickets',
					rank: generateKeyBetween(testData.noDatePartition.thirdTask.rank, undefined)
				};
				const nextTask: UndatedTaskResponse = { ...nextTaskResponse, done: false };
				const existingDatedTasks = [...datedUntrashedOpenTaskStore.allTasks];
				const resolveFetch = mockPendingFetch(fetchMock);

				const page = render(Page);
				const noDateColumn = getTaskColumn(page, 'No Date Assigned');
				const loadingSentinel = getLoadingSentinel(noDateColumn);
				intersectionObserverMock.enterNode(loadingSentinel);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				expectRequestPath(fetchMock, '/api/tasks/undated');
				expectRequestMethod(fetchMock, 'GET');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, undefined);
				expect(getRequestSearchParameter(fetchMock, 'rank')).toBe(testData.noDatePartition.thirdTask.rank);
				expect(within(noDateColumn).getByLabelText('Loading more items')).toBeInTheDocument();
				expect(within(getTaskColumn(page, 'Date Assigned')).queryByLabelText('Loading more items')).not.toBeInTheDocument();

				resolveFetch(getResponse({ tasks: [nextTaskResponse], hasMore: false }));

				await waitFor(() => expect(undatedTaskStore.undatedTasks).toContainEqual(nextTask));
				expect(undatedTaskStore.hasMore).toBe(false);
				expectTaskToBePresent(noDateColumn, nextTask.title, nextTask.description, personalCategory.title);
				expect(noDateColumn.querySelector('.loading-sentinel')).not.toBeInTheDocument();
				expect(datedUntrashedOpenTaskStore.allTasks).toEqual(existingDatedTasks);
			});

			it('loads more dated tasks without applied filters', async () => {
				const nextTaskResponse = {
					id: 13,
					categoryId: personalCategory.id,
					title: 'Check in for the train',
					date: testData.futureDatedPartitionDate.toString(),
					rank: generateKeyBetween(testData.futureDatedPartition.thirdTask.rank, undefined)
				};
				const nextTask: DatedUntrashedOpenTaskResponse = {
					...nextTaskResponse,
					date: testData.futureDatedPartitionDate,
					done: false
				};
				const resolveFetch = mockPendingFetch(fetchMock);

				const page = render(Page);
				const datedColumn = getTaskColumn(page, 'Date Assigned');
				const loadingSentinel = getLoadingSentinel(datedColumn);
				intersectionObserverMock.enterNode(loadingSentinel);

				await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
				expectRequestPath(fetchMock, '/api/tasks/dated-untrashed-open');
				expectRequestMethod(fetchMock, 'GET');
				expectRequestCredentialsMode(fetchMock, 'same-origin');
				expectRequestBody(fetchMock, undefined);
				expect(getRequestSearchParameter(fetchMock, 'date')).toBe(testData.futureDatedPartitionDate.toString());
				expect(getRequestSearchParameter(fetchMock, 'rank')).toBe(testData.futureDatedPartition.thirdTask.rank);
				expect(within(datedColumn).getByLabelText('Loading more items')).toBeInTheDocument();

				resolveFetch(getResponse({ tasks: [nextTaskResponse], hasMore: false }));

				await waitFor(() => expect(datedUntrashedOpenTaskStore.allTasks).toContainEqual(nextTask));
				expect(datedUntrashedOpenTaskStore.allTasksHasMore).toBe(false);
				const taskList = page.getByLabelText(`Tasks dated ${testData.futureDatedPartitionLabel}`);
				expectTaskToBePresent(taskList, nextTask.title, nextTask.description, personalCategory.title);
				expect(datedColumn.querySelector('.loading-sentinel')).not.toBeInTheDocument();
			});

			it('disables infinite scrolling while a task is being dragged', async () => {
				const page = render(Page);
				const noDateColumn = getTaskColumn(page, 'No Date Assigned');
				const datedColumn = getTaskColumn(page, 'Date Assigned');
				const noDateLoadingSentinel = getLoadingSentinel(noDateColumn);
				const datedLoadingSentinel = getLoadingSentinel(datedColumn);

				const noDateTaskList = page.getByLabelText('Tasks without a date');
				const event = new CustomEvent<DndEvent<UndatedTaskResponse>>('consider', {
					detail: {
						items: testData.noDatePartition.tasks,
						info: {
							trigger: TRIGGERS.DRAG_STARTED,
							id: String(testData.noDatePartition.firstTask.id),
							source: SOURCES.POINTER
						}
					}
				});
				await fireEvent(noDateTaskList, event);

				intersectionObserverMock.enterNodes([noDateLoadingSentinel, datedLoadingSentinel]);
				expect(fetchMock).not.toHaveBeenCalled();
			});
		});
	});
});

const fetchMock = vi.fn();
const toastErrorMock = vi.mocked(toast.error);
const personalCategory = { id: 7, title: 'Personal', color: '#22c55e' };
const workCategory = { id: 8, title: 'Work', color: '#3b82f6' };
const localTimeZone = getLocalTimeZone();
const todayDate = today(localTimeZone);
const testData = createTestData();

type TaskPartition<Task> = {
	firstTask: Task;
	secondTask: Task;
	thirdTask: Task;
	tasks: Task[];
};

function createTestData() {
	const pastDatedDate = todayDate.subtract({ days: 1 });
	const futureDatedDate = todayDate.add({ days: 1 });
	let taskId = 1;

	const noDateTaskDetails = [
		{
			categoryId: personalCategory.id,
			title: 'Plan weekend hiking route',
			description: 'Compare trails near Munich and choose one suitable for Saturday.'
		},
		{ categoryId: personalCategory.id, title: 'Organize the photo archive' },
		{
			categoryId: workCategory.id,
			title: 'Call the bicycle repair shop',
			description: 'Ask when the replacement brake pads will arrive.'
		}
	] as const;
	const noDateTaskRanks = generateNKeysBetween(undefined, undefined, noDateTaskDetails.length);
	const noDateTasks: UndatedTaskResponse[] = noDateTaskDetails.map((details, index) => ({
		...details,
		id: taskId++,
		rank: noDateTaskRanks[index],
		done: false
	}));

	const pastDatedTaskDetails = [
		{
			categoryId: personalCategory.id,
			title: 'Renew the library books',
			description: 'Extend the loans that are due this week.'
		},
		{
			categoryId: personalCategory.id,
			title: 'Reply to the dentist',
			description: 'Confirm the proposed appointment for next month.'
		},
		{ categoryId: workCategory.id, title: 'Back up the laptop' }
	] as const;
	const pastDatedTaskRanks = generateNKeysBetween(undefined, undefined, pastDatedTaskDetails.length);
	const pastDatedTasks: DatedUntrashedOpenTaskResponse[] = pastDatedTaskDetails.map((details, index) => ({
		...details,
		id: taskId++,
		date: pastDatedDate,
		rank: pastDatedTaskRanks[index],
		done: false
	}));

	const futureDatedTaskDetails = [
		{
			categoryId: personalCategory.id,
			title: 'Pack the conference bag',
			description: 'Include the charger, notebook, and name badge.'
		},
		{
			categoryId: personalCategory.id,
			title: 'Confirm the train seat',
			description: 'Check the carriage and seat number in the booking.'
		},
		{ categoryId: workCategory.id, title: 'Download the city map', description: 'Save an offline map before leaving home.' }
	] as const;
	const futureDatedTaskRanks = generateNKeysBetween(undefined, undefined, futureDatedTaskDetails.length);
	const futureDatedTasks: DatedUntrashedOpenTaskResponse[] = futureDatedTaskDetails.map((details, index) => ({
		...details,
		id: taskId++,
		date: futureDatedDate,
		rank: futureDatedTaskRanks[index],
		done: false
	}));

	const noDatePartition: TaskPartition<UndatedTaskResponse> = {
		firstTask: noDateTasks[0]!,
		secondTask: noDateTasks[1]!,
		thirdTask: noDateTasks[2]!,
		tasks: noDateTasks
	};
	const pastDatedPartition: TaskPartition<DatedUntrashedOpenTaskResponse> = {
		firstTask: pastDatedTasks[0]!,
		secondTask: pastDatedTasks[1]!,
		thirdTask: pastDatedTasks[2]!,
		tasks: pastDatedTasks
	};
	const futureDatedPartition: TaskPartition<DatedUntrashedOpenTaskResponse> = {
		firstTask: futureDatedTasks[0]!,
		secondTask: futureDatedTasks[1]!,
		thirdTask: futureDatedTasks[2]!,
		tasks: futureDatedTasks
	};

	const pastDatedPartitionLabel = `${String(pastDatedDate.day).padStart(2, '0')}.${String(pastDatedDate.month).padStart(2, '0')}.${pastDatedDate.year}`;
	const futureDatedPartitionLabel = `${String(futureDatedDate.day).padStart(2, '0')}.${String(futureDatedDate.month).padStart(2, '0')}.${futureDatedDate.year}`;

	return {
		noDatePartition,
		pastDatedPartition,
		pastDatedPartitionDate: pastDatedDate,
		pastDatedPartitionLabel,
		futureDatedPartition,
		futureDatedPartitionDate: futureDatedDate,
		futureDatedPartitionLabel
	};
}

async function openCreateTaskDialog(page: RenderResult<typeof Page>): Promise<void> {
	const addTaskButton = page.getByRole('button', { name: 'Add Task' });
	await userEvent.click(addTaskButton);
}

async function openEditTaskDialog(page: RenderResult<typeof Page>, title: string): Promise<void> {
	const moreOptionsButton = page.getByRole('button', { name: `More options for "${title}"` });
	await fireEvent.click(moreOptionsButton);
	const editButton = await page.findByRole('button', { name: 'Edit' });
	await userEvent.click(editButton);
}

async function enterTaskTitle(page: RenderResult<typeof Page>, title: string): Promise<HTMLInputElement> {
	const titleInput = getInputById(page, 'task-title');
	await fireEvent.input(titleInput, { target: { value: title } });
	return titleInput;
}

async function enterTaskDescription(
	page: RenderResult<typeof Page>,
	description: string | undefined
): Promise<HTMLTextAreaElement> {
	const descriptionInput = getTextareaById(page, 'task-description');
	await fireEvent.input(descriptionInput, { target: { value: description ?? '' } });
	return descriptionInput;
}

async function selectCategory(page: RenderResult<typeof Page>, categoryName: string): Promise<void> {
	const categorySelect = getSelectById(page, 'task-category');
	categorySelect.focus();
	const firstCategoryNameCharacter = categoryName[0];
	const categoryTypeaheadKey = firstCategoryNameCharacter?.toLowerCase();
	await fireEvent.keyDown(categorySelect, { key: categoryTypeaheadKey });
}

async function startCategoryCreation(page: RenderResult<typeof Page>): Promise<void> {
	await openCategorySelect(page);
	const addCategoryOption = await page.findByRole('option', { name: 'Add category' });
	await fireEvent.pointerUp(addCategoryOption);
}

async function openCategorySelect(page: RenderResult<typeof Page>): Promise<void> {
	const categorySelect = getSelectById(page, 'task-category');
	categorySelect.focus();
	await fireEvent.keyDown(categorySelect, { key: 'ArrowDown' });
}

function addTasksExceedingMaximumBatchSize(): string[] {
	const taskCount = 51;
	const firstTaskId = 13;
	const ranks = generateNKeysBetween(undefined, undefined, taskCount);
	const tasks = ranks.map((rank, index) => ({
		id: firstTaskId + index,
		categoryId: personalCategory.id,
		title: `Review project note ${index + 1}`,
		description: `Review and organize project note ${index + 1}.`,
		rank,
		done: false as const
	}));
	undatedTaskStore.addOrUpdateTasks(tasks);
	return tasks.map((task) => task.title);
}

async function clickOnSelectTasksButton(page: RenderResult<typeof Page>): Promise<void> {
	const selectTasksButton = page.getByRole('button', { name: 'Select Tasks' });
	await userEvent.click(selectTasksButton);
}

async function clickOnTask(page: RenderResult<typeof Page>, title: string): Promise<void> {
	const task = page.getByRole('listitem', { name: title });
	await fireEvent.pointerUp(task);
}

async function dropTask(
	taskList: HTMLElement,
	newOrderedTasks: (UndatedTaskResponse | DatedUntrashedOpenTaskResponse)[],
	draggedTaskId: number
): Promise<void> {
	const event = new CustomEvent<DndEvent<UndatedTaskResponse | DatedUntrashedOpenTaskResponse>>('finalize', {
		detail: {
			items: newOrderedTasks,
			info: { trigger: TRIGGERS.DROPPED_INTO_ZONE, id: String(draggedTaskId), source: SOURCES.POINTER }
		}
	});
	await fireEvent(taskList, event);
}

function expectTaskOrder(taskList: HTMLElement, tasks: (UndatedTaskResponse | DatedUntrashedOpenTaskResponse)[]): void {
	const taskListContent = within(taskList);
	const renderedTasks = taskListContent.getAllByRole('listitem');
	const renderedTaskTitles = renderedTasks.map((task) => task.getAttribute('aria-label'));
	const expectedTaskTitles = tasks.map((task) => task.title);
	expect(renderedTaskTitles).toEqual(expectedTaskTitles);
}

function expectTaskToBePresent(
	taskList: HTMLElement,
	title: string,
	description: string | undefined,
	categoryName: string
): void {
	const taskListContent = within(taskList);
	const task = taskListContent.getByRole('listitem', { name: title });
	const taskContent = within(task);
	const taskCategory = taskContent.getByText(categoryName);
	expect(task).toBeInTheDocument();
	if (description !== undefined) expect(taskContent.getByText(description)).toBeInTheDocument();
	expect(taskCategory).toBeInTheDocument();
}

function expectTaskNotToBePresent(page: RenderResult<typeof Page>, title: string): void {
	const task = page.queryByRole('listitem', { name: title });
	expect(task).not.toBeInTheDocument();
}

function mockFilterResponses(
	undatedTasks: UndatedTaskResponse[],
	datedTasks: DatedUntrashedOpenTaskResponse[],
	hasMore = false
): void {
	const serializeTasks = (tasks: (UndatedTaskResponse | DatedUntrashedOpenTaskResponse)[]) =>
		tasks.map((task) => ({
			id: task.id,
			categoryId: task.categoryId,
			title: task.title,
			description: task.description,
			...('date' in task ? { date: task.date.toString() } : {}),
			rank: task.rank
		}));
	const undatedTasksResponse = getResponse({ tasks: serializeTasks(undatedTasks), hasMore });
	const datedTasksResponse = getResponse({ tasks: serializeTasks(datedTasks), hasMore });
	fetchMock.mockResolvedValueOnce(undatedTasksResponse).mockResolvedValueOnce(datedTasksResponse);
}

function expectSchedulingInformation(
	page: RenderResult<typeof Page>,
	pendingTaskCount: number | string,
	scheduledTaskCount: number | string
): void {
	const schedulingSection = getTaskColumn(page, 'Counts');
	const schedulingSectionContent = within(schedulingSection);
	const pendingTaskCountContainer = schedulingSectionContent.getByText('pending').parentElement;
	const scheduledTaskCountContainer = schedulingSectionContent.getByText('scheduled').parentElement;

	expect(pendingTaskCountContainer).toHaveTextContent(`${pendingTaskCount} pending`);
	expect(scheduledTaskCountContainer).toHaveTextContent(`${scheduledTaskCount} scheduled`);
}

function getTaskColumn(page: RenderResult<typeof Page>, heading: string): HTMLElement {
	const taskColumn = page.getByRole('heading', { name: heading }).parentElement;
	if (!(taskColumn instanceof HTMLElement)) throw new Error(`Expected a task column headed "${heading}".`);
	return taskColumn;
}

function getLoadingSentinel(taskColumn: HTMLElement): HTMLElement {
	const loadingSentinel = taskColumn.querySelector('.loading-sentinel');
	if (!(loadingSentinel instanceof HTMLElement)) throw new Error('Expected the task column to have a loading sentinel.');
	return loadingSentinel;
}
