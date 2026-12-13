// The task tool as a Deeper PTC preset row, so only Deeper PTC conversations see it. The row shares the
// profile-level runtime that lib/tasks/task-context.mjs installs.
import { taskToolDefinition } from './task-tool.mjs';

export const name = 'deeper-ptc-task-tool';
export const inject = ['tools'];

export function apply(ctx) {
  ctx.effect(() => ctx.tools.register(taskToolDefinition()), 'Deeper PTC: task tool');
}
