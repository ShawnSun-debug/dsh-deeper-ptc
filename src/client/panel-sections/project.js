// Project cards and the workspace access tree, arranged by panel-sections.js.
export function createProjectSection(deps) {
  const { React, h, tf, commandCode, commandResult, commandError, useFormValue, projectionValue, openConversationTab } = deps;
  // Which related workspaces' project cards this conversation reads (lib/project-access.mjs mirrors
  // the same rule on the server). The own workspace is always read; nested workspaces are read unless
  // excluded, or only when ticked once "parent does not read children" is on; any other workspace is
  // read only when ticked.
  const pathKey = path => {
    const text = String(path ?? '').replace(/[\\/]+$/u, '');
    return /^[A-Za-z]:|\\/u.test(text) ? text.replace(/\//gu, '\\').toLowerCase() : text;
  };

  /** The family from the project view as a tree, plus the reading rule. Undefined when unusable. */

  function accessTree(family, access) {
    if (!family || !Array.isArray(family.nodes)) return undefined;
    const byKey = new Map(family.nodes.map(node => [pathKey(node.path), node]));
    const self = byKey.get(pathKey(family.self));
    if (!self) return undefined;
    const parentOf = node => node?.parent == null ? undefined : byKey.get(pathKey(node.parent));
    const children = new Map();
    for (const node of family.nodes) {
      const parent = node.parent == null ? '' : pathKey(node.parent);
      children.set(parent, [...children.get(parent) ?? [], node]);
    }
    for (const list of children.values()) list.sort((a, b) => String(a.title).localeCompare(String(b.title)));
    const ancestors = [];
    for (let node = parentOf(self); node && ancestors.length < 64; node = parentOf(node)) ancestors.push(node);
    const nested = node => {
      for (let cursor = parentOf(node), depth = 0; cursor && depth < 64; cursor = parentOf(cursor), depth++) if (cursor === self) return true;
      return false;
    };
    const listed = (list, node) => list.some(path => pathKey(path) === pathKey(node.path));
    const without = (list, node) => list.filter(path => pathKey(path) !== pathKey(node.path));
    const byDefault = node => nested(node) && !access.noChildren;
    const reads = node => node === self || (byDefault(node) ? !listed(access.exclude, node) : listed(access.include, node));
    return {
      self, ancestors, reads,
      top: children.get('') ?? [],
      kidsOf: node => children.get(pathKey(node.path)) ?? [],
      onPath: node => node === self || ancestors.includes(node),
      linked: family.nodes.filter(node => node !== self && reads(node)).length,
      /** The access choice after flipping one workspace. */
      toggled(node) {
        const on = !reads(node);
        if (byDefault(node)) return { ...access, exclude: on ? without(access.exclude, node) : [...without(access.exclude, node), node.path] };
        return { ...access, include: on ? [...without(access.include, node), node.path] : without(access.include, node) };
      },
    };
  }

  // A small folder tree drawn with connector lines. By default it shows only the parent, this
  // workspace and its children: the other folders beside the path fold into one row, and higher
  // folders and deeper children open on request. Few people change this, so it stays compact.
  function ProjectAccess({ project, runProject, t }) {
    const [open, setOpen] = React.useState(false);
    const [up, setUp] = React.useState(1);
    const [expanded, setExpanded] = React.useState(() => new Set());
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState();
    const access = { include: [], exclude: [], noChildren: false, ...(project?.access ?? {}) };
    const tree = accessTree(project?.family, access);
    if (tree === undefined || typeof runProject !== 'function') return null;
    const atTop = up > tree.ancestors.length;
    const roots = atTop ? tree.top : [tree.ancestors[up - 1]];
    const canRaise = !atTop && (up < tree.ancestors.length || tree.top.length > 1);

    async function save(next) {
      setBusy(true);
      setError(undefined);
      try {
        const failed = commandError(await runProject({ op: 'access', include: next.include, exclude: next.exclude, noChildren: next.noChildren }), t);
        if (failed) setError(String(failed).slice(0, 180));
      } catch (failure) {
        setError(String(failure?.message ?? failure).slice(0, 180));
      } finally { setBusy(false); }
    }
    const flip = key => setExpanded(previous => {
      const next = new Set(previous);
      if (!next.delete(key)) next.add(key);
      return next;
    });
    // One level of folders. Where the path to this workspace passes through, the folders beside it
    // fold into one row; elsewhere every folder shows.
    function branch(nodes, key, beside) {
      const path = nodes.find(node => tree.onPath(node));
      if (path === undefined) return nodes.map(item);
      const others = nodes.filter(node => node !== path);
      if (others.length === 0) return [item(path)];
      const shown = expanded.has(key);
      const ticked = others.filter(tree.reads).length;
      const words = [tf(t, beside ? 'accessSiblings' : 'accessOthers', { count: others.length }), ticked ? tf(t, 'accessTicked', { count: ticked }) : ''].filter(Boolean).join(' · ');
      return [item(path),
        h('li', { key: 'more:' + key, className: 'dpt-access-item' },
          h('button', { type: 'button', className: 'dpt-access-more', 'aria-expanded': shown, onClick: () => flip(key) }, (shown ? '▾ ' : '▸ ') + words),
          shown ? h('ul', { className: 'dpt-access-list' }, others.map(item)) : null)];
    }
    function item(node) {
      const kids = tree.kidsOf(node);
      const key = pathKey(node.path);
      const fixed = tree.onPath(node);
      const shown = kids.length > 0 && (fixed || expanded.has(key));
      const count = Number(node.cards) || 0;
      const self = node === tree.self;
      return h('li', { key, className: 'dpt-access-item' },
        h('div', { className: 'dpt-access-row', 'data-self': self ? '' : undefined },
          h('label', { className: 'dpt-access-label', title: self ? node.path + '\n' + t('accessAlways') : node.path },
            h('input', { type: 'checkbox', checked: tree.reads(node), disabled: self || busy, onChange: () => { void save(tree.toggled(node)); } }),
            h('span', { className: 'dpt-access-name' }, node.title),
            self ? h('span', { className: 'dpt-access-tag' }, t('accessSelf')) : null),
          kids.length > 0 && !fixed
            ? h('button', { type: 'button', className: 'dpt-access-twist', 'aria-expanded': shown, 'aria-label': t(shown ? 'accessCollapse' : 'accessExpand'), onClick: () => flip(key) }, shown ? '▾' : '▸')
            : null,
          count > 0 ? h('span', { className: 'dpt-access-count', title: tf(t, 'accessCards', { count }) }, count) : null),
        shown ? h('ul', { className: 'dpt-access-list' },
          fixed && !self ? branch(kids, 'kids:' + key, node === tree.ancestors[0]) : kids.map(item)) : null);
    }
    return h('div', { className: 'dpt-access' },
      h('button', { type: 'button', className: 'dpt-access-head', 'aria-expanded': open, title: t('accessHint'), onClick: () => setOpen(!open) },
        h('span', null, (open ? '▾ ' : '▸ ') + t('accessTitle')),
        h('span', { className: 'dpt-side-hint' }, tree.linked === 0 ? t('accessOnlySelf') : tf(t, 'accessLinked', { count: tree.linked }))),
      open ? h('div', { className: 'dpt-access-body' },
        canRaise ? h('button', { type: 'button', className: 'dpt-access-raise', onClick: () => setUp(up + 1) }, '↑ ' + t('accessRaise')) : null,
        h('ul', { className: 'dpt-access-tree', role: 'list' }, branch(roots, 'roots', tree.self.parent == null)),
        h('label', { className: 'dpt-access-option', title: t('accessNoChildrenHint') },
          h('input', { type: 'checkbox', checked: access.noChildren, disabled: busy, onChange: () => { void save({ ...access, noChildren: !access.noChildren }); } }),
          h('span', null, t('accessNoChildren'))),
        error ? h('p', { className: 'dpt-side-note', role: 'alert', 'data-tone': 'error' }, error) : null) : null);
  }

  // Project cards from the panel: open the editor (the model is not involved), or ask the model to
  // guide setup in the main conversation (first setup or further setup; it asks with question cards).
  function ProjectSection({ sessionId, useProjection, reply, runProject, form, t }) {
    const enabled = useFormValue(form, 'projectCards') !== false;
    const project = projectionValue(useProjection, 'deepPtcProject');
    const [note, setNote] = React.useState();
    if (!enabled) return null;
    const cards = Array.isArray(project?.cards) ? project.cards : [];
    const settings = cards.filter(card => card.kind === 'setting').length;
    const pending = Array.isArray(project?.proposals) ? project.proposals.length : 0;
    const status = cards.length === 0 ? t('projectPanelNone') : tf(t, 'projectPanelCount', { count: settings, records: cards.length - settings });
    const openEditor = () => {
      setNote(undefined);
      void openConversationTab(sessionId, tab => tab.textContent.trim() === t('projectTab'))
        .then(opened => { if (!opened) setNote(t('projectPanelNoTab')); });
    };
    const guide = async () => {
      setNote(undefined);
      // The server tells the model in its structured form; an older server leaves it to this text.
      const asked = typeof runProject === 'function' ? await runProject({ op: 'ask', kind: cards.length === 0 ? 'guide-first' : 'guide-more' }).catch(() => undefined) : undefined;
      const notified = commandCode(commandResult(asked)?.text) === 'notified';
      const sent = notified || (typeof reply === 'function' ? await reply(t(cards.length === 0 ? 'projectMsgGuideFirst' : 'projectMsgGuideMore')) : false);
      if (sent === false) { setNote(t('cardReplyFailed')); return; }
      // The guidance happens in the main conversation: show it there.
      openConversationTab(sessionId, (tab, index) => index === 0);
      setNote(t('projectPanelGuideSent'));
    };
    return h('section', { className: 'dpt-side-section dpt-side-project', 'aria-label': t('projectTab') },
      h('div', { className: 'dpt-side-label' }, h('span', null, t('projectTab')),
        h('span', { className: 'dpt-side-hint', 'data-tone': pending > 0 ? 'warn' : undefined, title: status },
          pending > 0 ? tf(t, 'projectPanelPending', { count: pending }) : cards.length === 0 ? t('sideNone') : status)),
      h('div', { className: 'dpt-side-buttons' },
        h('button', { type: 'button', className: 'dpt-btn', title: t('projectPanelEditHint'), onClick: openEditor }, t('projectPanelEdit')),
        h('button', { type: 'button', className: 'dpt-btn', title: t('projectPanelGuideHint'), onClick: () => { void guide(); } },
          t(cards.length === 0 ? 'projectPanelGuideFirst' : 'projectPanelGuideMore'))),
      note ? h('p', { className: 'dpt-side-note', role: 'status' }, note) : null,
      h(ProjectAccess, { key: sessionId, project, runProject, t }));
  }

  return { ProjectSection };
}
