import z from '@deepseek-ai/schemastery';
import { reachabilityGuard, reachabilityText } from './rules.mjs';
import { failOpen } from '../tools/tool-policy.mjs';
import { isSubagentSession, REPORT_TO_PARENT } from '../interaction/subagent-interaction.mjs';
import { promptOrder } from '../context/prompt-orders.mjs';
import { approvalJobs } from './approval-jobs.mjs';

export const name = 'deeper-ptc-reachability-guard';
export const inject = ['tools', 'systemPrompt'];
export const Config = z.object({
  foregroundSeconds: z.number().min(5).max(600).default(30),
  maxQuestionSeconds: z.number().min(10).max(3600).default(300),
  maxPollsPerProgram: z.number().min(1).max(100).default(3),
  // The question kind of ui_card replaces ask_user_question while question cards are on.
  questionCards: z.boolean().default(false),
  flBash: z.boolean().default(false),
});

export function apply(ctx, config) {
  const reachable = reachabilityGuard(config, () => ctx.get('jobs'), () => ctx.get('ptcRuntime')?.language);
  // An escalation becomes an approval job first, so no call ever parks on the approval prompt.
  ctx.tools.guard(failOpen(ctx, 'reachability guard', exec => approvalJobs.intercept(ctx, exec) ?? reachable(exec)));
  ctx.systemPrompt.section({ name: 'deeper-ptc:reachability', order: promptOrder('deeper-ptc:reachability'), text: ({ agent }) => isSubagentSession(agent?.session) ? REPORT_TO_PARENT : reachabilityText(config) });
}
