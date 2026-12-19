// How the user and a subagent interact.
//
// The parent agent assigns the work, and its task cards arrive complete: the user never fills them in.
// The user may still write to a subagent directly. While they do, the subagent can put its own cards
// and approvals to them in its conversation, and what they said goes up to the parent as an internal
// card (lib/intervention.mjs). Without a direct message a subagent never interrupts the user.

import { userIsElsewhere } from './subagent-direct.mjs';
import { sandboxDenial } from './subagent-sandbox.mjs';
import { isSubagentSession } from '../core/session-kind.mjs';
import { formatDenial } from '../tasks/task-denials.mjs';

const MIRROR_PREFIX = 'dpt:';

export { isSubagentSession };

export const REPORT_TO_PARENT = 'Follow the parent’s assignment. Resolve small, reversible uncertainties yourself. Omit sandbox_permissions and justification on run_code and nested tools for normal work. If wider access is needed, ask the parent to perform that step. If a choice materially changes scope, acceptance criteria or permissions, ask the parent with ui_card (kind "question", your recommendation as the recommended option): the question card goes to the parent and your next step waits for its answer. Report progress and results with send_message.';

export { directRuntime, DIRECT_GUIDANCE, hasDirectInput, ownSince, userEngaged, userIsElsewhere } from './subagent-direct.mjs';

// ui_card is the only card tool. In a subagent the user is not talking to, a question posts itself to the
// parent (lib/interaction/parent-questions.mjs) and answering a child's card never reaches the user's UI,
// so both are allowed; anything that would show or ask the absent user is refused.
const INTERACTIVE_TOOLS = new Set(['ask_user_question', 'ui_card']);
const selfRouted = exec => exec.name === 'ui_card'
  && (exec.arguments?.kind === 'question' || exec.arguments?.answering !== undefined);
const mirrored = request => request?.questions?.length > 0 && request.questions.every(question => String(question?.id).startsWith(MIRROR_PREFIX));

export function installSubagentInteraction(ctx) {
  ctx.on('tools/pre-execute', (exec, next) => {
    if (userIsElsewhere(exec.agent?.session) && INTERACTIVE_TOOLS.has(exec.name) && !selfRouted(exec)) {
      return {
        kind: 'deny',
        reason: formatDenial({
          code: 'SUBAGENT_REPORT_TO_PARENT',
          phase: 'delegated',
          blockedTool: exec.name || '(interactive-tool)',
          nextAllowed: 'ui_card(kind="question") | send_message',
          note: REPORT_TO_PARENT,
        }),
      };
    }
    const reason = sandboxDenial(ctx, exec);
    if (reason) return { kind: 'deny', reason };
    return next();
  }, { prepend: true });

  // Host tools and external plugins can request native UI without using the Deeper PTC tools.
  ctx.on('approval/request', (request, next) => userIsElsewhere(request.agent?.session)
    ? Promise.resolve('rejected') : next(), { prepend: true });
  ctx.on('user-questions/request', (request, next) => {
    if (userIsElsewhere(request.agent?.session) && !mirrored(request)) throw new Error(REPORT_TO_PARENT);
    return next();
  }, { prepend: true });
}
