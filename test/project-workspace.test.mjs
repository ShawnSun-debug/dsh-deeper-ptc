import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { within, workspaceRootOf } from '../lib/project/project-workspace.mjs';
import { samePath } from '../lib/project/project-paths.mjs';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'dpt-workspace-')));
const project = join(root, 'repo');
const child = join(project, 'child');
const src = join(project, 'src');
mkdirSync(join(child, 'sub'), { recursive: true });
mkdirSync(src, { recursive: true });
const alias = join(root, 'repo-alias');
symlinkSync(project, alias, process.platform === 'win32' ? 'junction' : 'dir');

const host = workspaces => ({ get: name => name === 'workspaceRegistry' ? { list: () => workspaces } : undefined });
const session = (id, cwd) => ({ id, header: { cwd } });

test('a workspace owns the conversations attached to it', () => {
  const ctx = host([{ path: project, sessionIds: ['one'] }, { path: child, sessionIds: ['two'] }]);
  assert.equal(workspaceRootOf(ctx, session('one', project)), project);
  assert.equal(workspaceRootOf(ctx, session('two', child)), child);
});

test('the closest enclosing workspace answers for a nested folder', () => {
  const ctx = host([{ path: project, sessionIds: [] }, { path: child, sessionIds: [] }]);
  assert.equal(workspaceRootOf(ctx, session('three', join(child, 'sub'))), child, 'the deeper workspace wins');
});

test('a folder inside a workspace belongs to that workspace', () => {
  const ctx = host([{ path: project, sessionIds: [] }]);
  assert.equal(workspaceRootOf(ctx, session('four', src)), project);
});

test('no registry, no rows or a failing registry leaves the decision to the caller', () => {
  assert.equal(workspaceRootOf({}, session('five', project)), undefined);
  assert.equal(workspaceRootOf(host([]), session('five', project)), undefined);
  const failing = { get: () => { throw new Error('not ready'); } };
  assert.equal(workspaceRootOf(failing, session('five', project)), undefined);
});

test('containment compares whole path segments', () => {
  assert.equal(within(project, src), true);
  assert.equal(within(project, project), true);
  assert.equal(within(src, project), false);
  assert.equal(within(project, project + '2'), false);
});

test('workspace path comparison folds case only on Windows', () => {
  assert.equal(samePath(project, project.toUpperCase()), process.platform === 'win32');
  assert.equal(samePath(join(project, 'child'), join(project, 'CHILD')), process.platform === 'win32');
});

test('a conversation without a folder has no workspace', () => {
  assert.equal(workspaceRootOf(host([{ path: project, sessionIds: ['six'] }]), { id: 'six' }), undefined);
});

test('containment compares canonical paths but returns the registered spelling', () => {
  const throughAlias = host([{ path: alias, sessionIds: [] }]);
  assert.equal(workspaceRootOf(throughAlias, session('seven', join(child, 'sub'))), alias,
    'a workspace registered under a linked spelling owns the real folder and comes back as registered');
  const throughReal = host([{ path: project, sessionIds: [] }]);
  assert.equal(workspaceRootOf(throughReal, session('eight', join(alias, 'child', 'sub'))), project,
    'a conversation opened through a linked spelling finds the real workspace');
  const nested = host([{ path: alias, sessionIds: [] }, { path: child, sessionIds: [] }]);
  assert.equal(workspaceRootOf(nested, session('nine', join(alias, 'child', 'sub'))), child,
    'the deepest canonical workspace wins and keeps its own spelling');
});
