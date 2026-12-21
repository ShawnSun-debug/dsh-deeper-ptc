// Limits of one deep sleep run that are not part of its folded state shape.

export const DEFAULT_WAIT_MINUTES = 10;
export const MAX_WAIT_MINUTES = 120;

/** How long one wait for running jobs or subagents may last in this run. */
export const runWaitCapMs = state => state.phase === 'running' ? (state.run.waitMinutes ?? DEFAULT_WAIT_MINUTES) * 60000 : undefined;
