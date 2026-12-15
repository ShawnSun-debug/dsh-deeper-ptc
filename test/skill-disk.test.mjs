import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { scanAgentsSkills, scanHomeSkills } from '../lib/skill/skill-disk.mjs';

const temporary = () => mkdtempSync(join(tmpdir(), 'dpt-skill-disk-'));
const write = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
const file = (name, description, extra = '') => ['---', 'name: ' + name, 'description: ' + description, extra, '---', '', '# ' + name, ''].join('\n');

test('both roots feed one list; the .dsh root wins a duplicate and .system is skipped', async () => {
  const home = temporary();
  const dsh = join(home, '.dsh', 'skills');
  const agents = join(home, '.agents', 'skills');
  write(join(dsh, 'shared', 'SKILL.md'), file('shared', 'from dsh'));
  write(join(agents, 'shared', 'SKILL.md'), file('shared', 'from agents'));
  write(join(agents, 'defaults', 'SKILL.md'), file('defaults', 'defaults'));
  write(join(agents, 'disabled', 'SKILL.md'), file('disabled', 'disabled', 'disable-model-invocation: true'));
  write(join(agents, 'user-only', 'SKILL.md'), file('user-only', 'user', 'user-invocable: false'));
  write(join(dsh, '.system', 'system-skill', 'SKILL.md'), file('system-skill', 'system'));
  write(join(agents, 'top.md'), file('top', 'top level'));
  write(join(agents, 'missing-description', 'SKILL.md'), '---\nname: missing-description\n---\n');
  write(join(agents, 'legacy', 'SKILL.md'), file('legacy', 'legacy', 'modelInvocable: false'));

  const rows = await scanHomeSkills({ home, env: {} });
  assert.deepEqual(rows.map(row => row.name), ['shared', 'defaults', 'disabled', 'top', 'user-only']);
  assert.equal(rows[0].description, 'from dsh');
  assert.equal(rows[0].source, 'user-dsh');
  assert.equal(rows.find(row => row.name === 'disabled').invocation.modelInvocable, false);
  assert.equal(rows.find(row => row.name === 'user-only').invocation.userInvocable, false);
  assert.equal(rows.find(row => row.name === 'defaults').invocation.modelInvocable, true);
  assert.equal(rows.find(row => row.name === 'defaults').invocation.userInvocable, true);
  assert.equal(rows.find(row => row.name === 'top').resourceBase.path, agents);
  assert.doesNotMatch(rows.map(row => row.name).join('|'), /system-skill|missing-description|legacy/u);
});

test('a junction entry is read through its path, not skipped the way a glob would', async (t) => {
  const home = temporary();
  const agents = join(home, '.agents', 'skills');
  const source = join(home, 'linked-source');
  write(join(source, 'SKILL.md'), file('linked', 'linked'));
  mkdirSync(agents, { recursive: true });
  try { symlinkSync(source, join(agents, 'linked'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { t.skip('link not available: ' + error.code); return; }
  const rows = await scanAgentsSkills({ home, env: {} });
  assert.ok(rows.some(row => row.name === 'linked' && row.source === 'user-agents'));
});
