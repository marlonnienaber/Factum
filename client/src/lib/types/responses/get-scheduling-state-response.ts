import { z } from 'zod';

export const GetSchedulingStateResponseSchema = z.strictObject({
	scheduledTaskCount: z.number().int().nonnegative(),
	pendingTaskCount: z.number().int().nonnegative()
});

export type GetSchedulingStateResponse = z.infer<typeof GetSchedulingStateResponseSchema>;
