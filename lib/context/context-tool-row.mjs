// The `context` tool as a Deeper PTC preset row, so only conversations of this preset see it.
//
// The row owns its own layer: the tool needs the host's session projections and plugin records
// (lib/context/context-tool.mjs), and a host missing either should lose the tool, never the preset.
import { startLayer } from '../core/layer.mjs';
import { installContextTool } from './context-tool.mjs';

export const name = 'deeper-ptc-context-tool';
export const inject = ['tools'];

export function apply(ctx) {
  void startLayer(ctx, { name: 'deeper-ptc-context-runtime', inject: ['sessionProjections'],
    apply: child => installContextTool(child) }, 'Deeper PTC: the context tool is off (%s)');
}
