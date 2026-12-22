import { MAX_PAUSE_SECONDS, programPauseIssue, shellPauseSeconds } from './sleep-lint.mjs';
import { steeringPending } from './reachable.mjs';
import { SHELL_TOOL_NAMES } from '../interaction/shell-names.mjs';
import { programSideEffectIssue } from './program-effects.mjs';

const SHELL_TOOLS = new Set(SHELL_TOOL_NAMES);
const blocked = (fn, session) => { try { return fn(session) === true; } catch { return false; } };
const LATER = 'Start long work with run_in_background (or let it move to the background), continue other steps, '
  + 'or end the turn; a finished job wakes you and the user can write to you meanwhile.';

export function reachabilityText(config = {}) {
  const fg = Number.isFinite(config?.foregroundSeconds) ? config.foregroundSeconds : 30;
  const maxPolls = Number.isFinite(config?.maxPollsPerProgram) ? config.maxPollsPerProgram : 3;
  const maxQ = Number.isFinite(config?.maxQuestionSeconds) ? config.maxQuestionSeconds : 300;
  const background = config?.flBash
    ? '- fl_bash executes commands directly and has no background mode (bounded by timeoutMs); split long work.'
    : `- A foreground command running > ${fg} s or on a user message moves to a background job by itself (early = reply to user).`;
  return `## Reachability
${background}
- job_output waits end on a user message; waiting while unread is refused.
- Pauses > ${MAX_PAUSE_SECONDS} s (sleep/Start-Sleep/awaited timer) and polling a job > ${maxPolls} times per run_code are refused.
- Sandbox escalation returns approval-N without blocking; tell user and read job_output (wait: true) before ending the turn.
- Bound noisy command logs in run_code and stop temporary servers/watchers you started once verification finishes (unless asked to keep them).
${config?.questionCards ? '- ui_card kind "question" returns at once. The conversation then waits for the user.' : `- ask_user_question waits at most ${maxQ} s (<=0 refused); unanswered = pending.`}`;
}

/**
 * @param options - `{ sideEffectsBlocked(session) }`: whether a run_code program that changes
 *   something outside the conversation must be refused now (the task card allows no work, or the
 *   user paused execution).
 * @returns the denial reason for one tool execution, or undefined to allow it.
 */
export function reachabilityGuard(config, jobsOf = () => undefined, languageOf = () => undefined, { sideEffectsBlocked = () => false } = {}) {
  const polls = new Map();
  const countPoll = (rootCallId, jobId) => {
    const key = `${rootCallId}\u0000${jobId}`;
    const count = (polls.get(key) ?? 0) + 1;
    polls.delete(key);
    polls.set(key, count);
    if (polls.size > 500) polls.delete(polls.keys().next().value);
    return count;
  };
  return exec => {
    const args = exec.arguments ?? {};
    if (SHELL_TOOLS.has(exec.name) && args.run_in_background !== true && typeof args.command === 'string') {
      const seconds = shellPauseSeconds(args.command, exec.name === 'pwsh' ? 'powershell' : 'posix');
      if (seconds > MAX_PAUSE_SECONDS) {
        const duration = seconds === Infinity ? 'endless' : `${seconds} s`;
        if (exec.name === 'fl_bash')
          return `Deeper PTC refuses a ${duration} foreground pause. fl_bash has no background mode; split long work into shorter bounded commands.`;
        return `Deeper PTC refuses a ${duration} foreground pause. ${LATER}`;
      }
    }
    if (exec.name === 'run_code' && typeof args.code === 'string') {
      const issue = programPauseIssue(args.code, languageOf());
      if (issue) return `Deeper PTC refuses run_code programs that wait (${issue}; pauses up to ${MAX_PAUSE_SECONDS} s are allowed). ${LATER}`;
      const sideEffect = programSideEffectIssue(args.code);
      if (sideEffect !== undefined && blocked(sideEffectsBlocked, exec.agent?.session)) {
        return `Deeper PTC refuses a run_code program with side effects now (${sideEffect}): the task card authorizes no work yet, or execution is paused. Inspect with read, glob and grep; confirm the card or lift the pause first.`;
      }
    }
    if (exec.name === 'job_output') {
      if (args.wait === true && steeringPending(exec.agent))
        return 'The user sent a new message. Do not wait now: finish this step, read the message and answer it. The job keeps running and you will be notified when it finishes.';
      const nested = exec.rootCallId !== undefined && exec.rootCallId !== exec.callId;
      const job = nested ? jobsOf()?.list?.(exec.agent?.id)?.find(row => row.id === args.job_id) : undefined;
      if (job?.status === 'running' && countPoll(exec.rootCallId, args.job_id) > config.maxPollsPerProgram)
        return `Deeper PTC refuses polling job ${args.job_id} again inside this run_code program. ${LATER}`;
    }
    // Only a positive, bounded timeout keeps the turn reachable; -1, 0 and other non-positive values wait forever.
    if (exec.name === 'ask_user_question' && typeof args.timeout === 'number'
      && !(args.timeout > 0 && args.timeout <= config.maxQuestionSeconds))
      return `Deeper PTC limits ask_user_question to 0 < timeout <= ${config.maxQuestionSeconds} seconds. An unanswered question becomes pending and the user can still answer it later; continue independent work meanwhile.`;
    return undefined;
  };
}
