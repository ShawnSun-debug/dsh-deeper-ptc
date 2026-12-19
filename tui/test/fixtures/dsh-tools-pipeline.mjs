// Stand-in for @deepseek-ai/dsh-tools/pipeline in the TUI tests (resolved by a hook in
// tui/test/card-locks.test.mjs). It runs the tools/pre-execute gate the host installs
// before executing a tool call, so card button commands hit the real CARD_WAITS gate.

export const pipelineControl = {
  gate: undefined,
  respond: undefined,
};

export class ToolExecutionPipeline {
  constructor(ctx, source) {
    this.ctx = ctx;
    this.source = source;
  }
}

export async function executeToolBatch(input) {
  const results = [];
  for (const call of input.calls) {
    const args = JSON.parse(call.arguments);
    const exec = { agent: input.agent, callId: call.id, name: call.name, arguments: args };
    const decision = pipelineControl.gate === undefined ? { kind: 'allow' } : await pipelineControl.gate(exec);
    if (decision?.kind === 'deny') {
      results.push({ result: { isError: true, error: { message: decision.reason } } });
      continue;
    }
    const result = pipelineControl.respond === undefined
      ? { value: { kind: 'foreground', exitCode: 0, stdout: '', stderr: '' } }
      : await pipelineControl.respond({ call, args, exec });
    results.push({ result });
  }
  return { results };
}
