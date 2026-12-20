// The run_code boundary carried by the unconfirmed refusals: run_code is allowed only as the
// tool-calling entry, direct Node file and process APIs stay forbidden as a rule the model must
// keep, the gate cannot intercept them, and real enforcement needs the host.
// Kept in its own module so existing modules can import the new name under live updates.
export const RUN_CODE_BOUNDARY = '`run_code` is allowed here only because it is the entry that calls tools: every tool call inside the program is checked again against this policy. Node file and process APIs used directly by the program (`node:fs`, `node:child_process` and the like) are still forbidden. This gate only checks tool calls and cannot intercept Node calls a program makes, so that boundary is a rule the model must keep, not something the plugin enforces. Real enforcement needs the host: while the card is unconfirmed, the host would have to deny program access to files and processes, or not allow `run_code` at all.';
