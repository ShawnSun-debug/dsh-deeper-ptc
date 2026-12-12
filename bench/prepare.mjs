// Reset one task's workspace to its fixture before a run, so runs start from the same bytes.
//   node bench/prepare.mjs <taskId> <workspaceDir>
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const tasks = JSON.parse(readFileSync(new URL('./tasks.json', import.meta.url), 'utf8'));
const [id, target] = process.argv.slice(2);
const task = tasks.tasks.find(entry => entry.id === id);
if (!task || !target) { console.error('usage: node bench/prepare.mjs <taskId> <workspaceDir>'); process.exit(2); }
mkdirSync(target, { recursive: true });
for (const name of readdirSync(target)) rmSync(join(target, name), { recursive: true, force: true });
if (task.fixture) cpSync(new URL(`./fixtures/${task.fixture}/`, import.meta.url), target, { recursive: true });
console.log(`${id}: ${readdirSync(target).join(', ') || '(empty)'} -> ${target}`);