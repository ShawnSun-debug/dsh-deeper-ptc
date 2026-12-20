import z from '@deepseek-ai/schemastery';
import { fileURLToPath } from 'node:url';
import { cliCommand } from './preview.mjs';

import { promptOrder } from '../context/prompt-orders.mjs';
export const name = 'deeper-ptc-plugin-lab';
export const inject = ['systemPrompt'];
export const Config = z.object({});

export function apply(ctx) {
  const preview = fileURLToPath(new URL('./preview.mjs', import.meta.url));
  // The CLI of the running host version: the desktop app ships its own next to its executable.
  let cli;
  try { const found = cliCommand(undefined); cli = found.args[0] ?? found.command; } catch { cli = undefined; }
  const text = [
    'Deep creative mode is on. Use `cordis_inspect_list`/`cordis_inspect_query`. Develop in a separate checkout; test in virtual DSH via `virtual_dsh`: `start` (dir/.tgz), `chat`, `answer`, `ui`, `logs`, `add_plugin`/`remove_plugin`, `read_config`/`write_config`, `stop`. First start shows one approval card; async ops arrive as messages—no polling/sleep/scripts. Load `deeper-ptc-virtual-dsh-testing`. Do not paste its URL.',
    `Fallback job: node ${JSON.stringify(preview)} --package <abs .tgz>${cli ? ` --cli ${JSON.stringify(cli)}` : ''} (--no-credentials). Deploy to active profile only when asked.`,
  ].join('\n');
  ctx.systemPrompt.section({ name: 'deeper-ptc:plugin-lab', order: promptOrder('deeper-ptc:plugin-lab'), text });
}
