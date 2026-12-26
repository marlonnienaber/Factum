import { categoryService } from '$lib/services/category-service.svelte';
import type { LayoutLoad } from './$types';

export const load: LayoutLoad = async () => {
	await categoryService.fetchCategories();
};
