// The board tool as a Deeper PTC preset row, so only Deeper PTC conversations see it. The
// profile-level runtime (lib/board/board-context.mjs) installs the store and the bridge it reads.
import { boardToolDefinition } from './board-context.mjs';

export const name = 'deeper-ptc-board-tool';
export const inject = ['tools'];

export function apply(ctx) {
  ctx.effect(() => ctx.tools.register(boardToolDefinition()), 'Deeper PTC: shared board tool');
}
