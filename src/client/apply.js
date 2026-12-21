// Host side effects and view registrations of the plugin, split from the wiring in index.js.
export function createApply(deps) {
  const { AssignmentCard, BETTER, BETTER_TAB, BRIEF_COMMAND_NAME, Boundary, CARD_COMMAND_NAME, Card, CardCommandRow, ConversationCards, DirectNote, DockHost, HOST, LegacyBriefInline, NS, PANEL, PLUGIN, PROJECT_COMMAND_NAME, ProjectInline, ProjectSync, ProjectView, REMOTE_SESSION, React, SESSIONS, SKILL_COMMAND_NAME, SessionBridge, SessionPanelSection, SettingsIcon, SettingsPage, SidebarPanel, SkillCommandRow, SkillDock, TAB_KIND, TabHost, TabTitle, TaskDock, ToolbarHost, WaitingDock, commandText, dictionaries, formValue, h, injectCss, installNotices, installOpenBridge, installPresetLabels, installWaiting, noSubscribe, refreshPresetStatus, runCardCommand, runProjectCommand, runSkillCommand, sendReply, sessionTools, watchActiveSession } = deps;
  return function apply(ctx) {
    HOST.ctx = ctx;
    const t = ctx.locale.bind('deeper-ptc');
    const subscribeLocale = listener => ctx.locale.subscribe?.(listener) ?? noSubscribe();
    const readLocale = () => ctx.locale.getSnapshot?.()?.revision ?? 0;
    const useLocaleRevision = () => React.useSyncExternalStore(subscribeLocale, readLocale, readLocale);
    function LocalizedSlot({ component, ...props }) {
      useLocaleRevision();
      return h(component, { ...props, t: props.t ?? t });
    }
    // A slot the plugin can do without: when the host cannot register it, the host's default stays.
    const optional = (slots, spec, render) => {
      try { slots.inject(spec.name, () => slots.register(spec, render)); } catch { /* the host's default stays */ }
    };
    // A command row kept out of the chat: a failed command still shows its error in place.
    const quietCommand = key => props => h(LocalizedSlot, { ...props, component: ({ node, t: tt }) => node?.outcome?.kind === 'error'
      ? h('div', { className: 'dpt-command-error', role: 'status' }, commandText(node.outcome.text, tt))
      : h('span', { hidden: true, 'data-dpt-hidden-command': key }) });
    ctx.effect(() => ctx.locale.register('deeper-ptc', dictionaries));
    installPresetLabels(ctx.slots, t, useLocaleRevision);
    try {
      const presetForm = ctx.configForms.get(NS);
      ctx.effect(() => {
        const stop = presetForm?.subscribe?.(() => { void refreshPresetStatus(); });
        void refreshPresetStatus();
        return () => { if (typeof stop === 'function') stop(); };
      }, `${PLUGIN}: preset status`);
    } catch { /* the preset surfaces keep the published description */ }
    try {
      ctx.inject?.(['remote', 'remote.session'], child => {
        REMOTE_SESSION.current = child;
        child.effect(() => () => { if (REMOTE_SESSION.current === child) REMOTE_SESSION.current = undefined; }, `${PLUGIN}: session messages`);
      });
    } catch { /* reply buttons report that the message could not be sent */ }
    try {
      ctx.inject?.(['remote'], child => installNotices(child, {
        setting: key => formValue(ctx.configForms.get(NS), key), deep: id => SESSIONS.map.get(id)?.preset === 'deeper-ptc' }));
    } catch { /* cards keep working without sounds */ }
    try {
      ctx.inject?.(['sessions', 'uiSession'], child => installWaiting(child));
    } catch { /* the session list keeps its running spinner */ }
    try {
      ctx.inject?.(['uiWorkspace'], child => installOpenBridge(child, {
        setting: key => formValue(ctx.configForms.get(NS), key), workspace: () => child.uiWorkspace ?? HOST.ctx?.get?.('uiWorkspace') }));
    } catch { /* a host without workspace navigation keeps the notice as a focus-only action */ }
    ctx.effect(() => injectCss(), `${PLUGIN}: style`);
    ctx.effect(() => watchActiveSession(), `${PLUGIN}: active session`);
    ctx.effect(() => {
      if (typeof window?.addEventListener !== 'function') return () => {};
      const sync = event => PANEL.sync(event);
      window.addEventListener('storage', sync);
      return () => window.removeEventListener('storage', sync);
    }, `${PLUGIN}: panel preferences`);
    const form = ctx.configForms.get(NS);
    ctx.effect(() => ctx.configForms.whileServed([NS], () => {
      const disposers = [
        // The plugin manager row keeps its settings card.
        ctx.slots.inject('plugins.item', () => ctx.slots.register({
          name: 'plugins.item', id: 'deeper-ptc', order: 41,
          label: () => t('title'), locale: 'deeper-ptc',
        }, props => h(LocalizedSlot, { ...props, form, component: Card }))),
        // Deeper PTC's own settings page, under its own id: no other entry is shadowed.
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'deeper-ptc', order: 24,
          label: () => t('title'), locale: 'deeper-ptc',
        }, props => h(LocalizedSlot, { ...props, form, component: SettingsPage }))),
      ];
      try {
        disposers.push(ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon', id: 'deeper-ptc',
        }, SettingsIcon)));
      } catch { /* the nav keeps its default icon */ }
      return () => disposers.reverse().forEach(dispose => dispose?.());
    }));
    // Without these renderers the host shows its generic command rows.
    optional(ctx.slots, { name: 'conversation.chat.commandview', key: SKILL_COMMAND_NAME, locale: 'deeper-ptc' },
      props => h(LocalizedSlot, { ...props, component: SkillCommandRow }));
    optional(ctx.slots, { name: 'conversation.chat.commandview', key: CARD_COMMAND_NAME, locale: 'deeper-ptc' },
      props => h(LocalizedSlot, { ...props, component: CardCommandRow }));
    try {
      ctx.inject?.(['uiConversation', 'remote', 'remote.commands'], child => {
        const prefix = 'plugin:dsh-deeper-ptc/';
        function inline(kind, match, component, slotInject, dataOf = () => ({})) {
          // One kind registers on its own: a failure here used to take every later card kind with it,
          // silently, because the whole batch shared one try/catch.
          try {
            child.uiConversation.events.register({
              kind, target: 'chat', match,
              start: (_context, match) => match, update: context => context.state,
              buildViewNode(context) {
                const first = context.start ?? context.matches[0];
                if (!first) return null;
                return { key: context.key, kind, id: context.id, target: 'chat', anchorSeq: first.event.seq,
                  location: first.location, visibility: 'visible', groupTree: 'turn', data: { anchor: context.id, ...dataOf(first.event, context.matches) } };
              },
            });
            child.slots.inject('conversation.chat.node', () => child.slots.register({
              name: 'conversation.chat.node', key: kind, locale: 'deeper-ptc', inject: slotInject,
            }, props => h(LocalizedSlot, { ...props, anchor: props.node.data.anchor, component, form })));
          } catch (error) {
            console.warn('[deeper-ptc] the ' + kind + ' card did not register', error);
          }
        }
        const start = id => ({ id: String(id), role: 'start' });
        inline('deeper-ptc-cards', { [prefix + 'cards']: event => {
          const r = event.data;
          if (r?.op === 'phase' && r.next) return start(r.next.rev);
          return r?.op === 'show' ? start(r.group ?? r.rev) : r?.v === 1 ? start(event.seq) : null;
        } }, ConversationCards, sessionId => ({
          sessionId, run: (id, action, extra) => runCardCommand(child, sessionId, { id, action, ...extra }),
        }));
        const assignment = event => {
          const message = event.data?.message ?? event.data;
          if (message?.source?.kind !== 'agent-message' || !Array.isArray(message.content)) return;
          const block = message.content.find(row => row.type === 'text' && row.text?.startsWith('[Deeper PTC task assignment]\n'));
          if (!block) return;
          const [, title, ...lines] = block.text.split('\n');
          const items = lines.filter(line => line.startsWith('- ')).map(line => line.slice(2));
          if (title && items.length) return { title, items };
        };
        inline('deeper-ptc-assignment', { 'user/message': event => assignment(event) ? start(event.seq) : null },
          AssignmentCard, undefined, assignment);
        // A task brief from 2.8.1 or earlier: a read-only marker where it was; the task view shows its items.
        inline('deeper-ptc-task-brief', { [prefix + 'brief']: event => event.data?.rev ? start(event.data.anchor ?? event.data.rev) : null },
          LegacyBriefInline, undefined);
        inline('deeper-ptc-project-proposals', {
          [prefix + 'project']: event => event.data?.inlineNew !== false && event.data?.proposals?.length ? start(event.seq) : null,
          [prefix + 'project-proposal']: event => start(event.data?.anchor ?? event.seq),
        }, ProjectInline, sessionId => ({ sessionId, run: payload => runProjectCommand(child, sessionId, payload), reply: text => sendReply(child, sessionId, text) }));
        // Cards that wait for the user, answerable here even when the chat did not draw them (#69).
        child.slots.inject('conversation.input.dock', () => child.slots.register({
          name: 'conversation.input.dock', id: 'deeper-ptc-waiting', order: 4, locale: 'deeper-ptc',
          inject: sessionId => ({ sessionId, run: (id, action, extra) => runCardCommand(child, sessionId, { id, action, ...extra }, 'dock') }),
        }, props => h(LocalizedSlot, { ...props, form, component: WaitingDock })));
        // The confirmed task sits in the composer dock beside the host's plan (todo order 0).
        child.slots.inject('conversation.input.dock', () => child.slots.register({
          name: 'conversation.input.dock', id: 'deeper-ptc-task', order: 5, locale: 'deeper-ptc',
        }, props => h(LocalizedSlot, { ...props, form, component: TaskDock })));
        // A compaction asks which loaded skills stay; the question sits in the dock while the turn waits.
        child.slots.inject('conversation.input.dock', () => child.slots.register({
          name: 'conversation.input.dock', id: 'deeper-ptc-skills', order: 7, locale: 'deeper-ptc',
          inject: sessionId => ({ sessionId, setSkill: (name, enabled) => runSkillCommand(child, sessionId, { action: 'set', name, enabled }),
            setAll: enabled => runSkillCommand(child, sessionId, { action: 'all', enabled }),
            decide: id => runSkillCommand(child, sessionId, { action: 'decide', id }) }),
        }, props => h(LocalizedSlot, { ...props, component: SkillDock })));
        // In a subagent's conversation: what the user writes here also reaches the parent.
        child.slots.inject('conversation.input.dock', () => child.slots.register({
          name: 'conversation.input.dock', id: 'deeper-ptc-direct', order: 6, locale: 'deeper-ptc',
        }, props => h(LocalizedSlot, { ...props, component: DirectNote })));
        child.slots.inject('conversation.session.header.actions', () => child.slots.register({
          name: 'conversation.session.header.actions', id: 'deeper-ptc-project-sync',
          inject: sessionId => ({ sessionId, refresh: () => runProjectCommand(child, sessionId, { op: 'refresh' }) }),
        }, props => h(ProjectSync, { ...props, form })));
      });
    } catch { /* the conversation keeps working without the card */ }
    // The Virtual DSH card asks for its status through a command: keep those rows out of the chat.
    optional(ctx.slots, { name: 'conversation.chat.commandview', key: 'deeper-ptc-virtual-dsh', locale: 'deeper-ptc' },
      () => h('span', { hidden: true, 'data-dpt-hidden-command': 'deeper-ptc-virtual-dsh' }));
    optional(ctx.slots, { name: 'conversation.chat.commandview', key: BRIEF_COMMAND_NAME, locale: 'deeper-ptc' }, quietCommand(BRIEF_COMMAND_NAME));
    optional(ctx.slots, { name: 'conversation.chat.commandview', key: PROJECT_COMMAND_NAME, locale: 'deeper-ptc' }, quietCommand(PROJECT_COMMAND_NAME));
    try {
      // The 特点卡片 view joins 对话 / 轨迹 / 统计 only while a Deeper PTC conversation is on screen and
      // project cards are on; other conversations still read the cards in their prompt.
      ctx.inject?.(['remote', 'remote.commands'], child => {
        child.effect(() => {
          let dispose;
          const sync = () => {
            const wanted = SESSIONS.current()?.preset === 'deeper-ptc' && formValue(form, 'projectCards') !== false;
            if (wanted && dispose === undefined) {
              dispose = child.slots.inject('conversation.view', () => child.slots.register({
                name: 'conversation.view', id: 'deeper-ptc-project', order: 50, locale: 'deeper-ptc', label: () => t('projectTab'),
                inject: sessionId => ({ sessionId, run: payload => runProjectCommand(child, sessionId, payload), reply: text => sendReply(child, sessionId, text) }),
              }, props => h(LocalizedSlot, { ...props, component: ProjectView })));
            } else if (!wanted && dispose !== undefined) { const stop = dispose; dispose = undefined; stop?.(); }
          };
          sync();
          SESSIONS.subs.add(sync);
          const unsubscribe = form?.subscribe?.(sync);
          return () => { SESSIONS.subs.delete(sync); unsubscribe?.(); dispose?.(); dispose = undefined; };
        }, `${PLUGIN}: project cards view`);
      });
    } catch { /* conversations keep their other views */ }
    // Each conversation header reports which session is on screen and whether it works.
    optional(ctx.slots, { name: 'conversation.session.header.actions', id: 'deeper-ptc-session', order: 31 },
      props => h(Boundary, null, h(SessionBridge, props)));
    try {
      ctx.inject?.(['remote', 'remote.commands'], child => {
        // The host's own Session panel hosts the Deeper PTC controls. Its official activity sections
        // stay there, so this panel skips the sections the host already draws.
        optional(child.slots, { name: 'conversation.session.panel.section', id: 'deeper-ptc', order: 5,
          locale: 'deeper-ptc', label: () => t('sideTitle'), inject: sessionTools(child) },
          props => h(Boundary, null, h(LocalizedSlot, { ...props, form, component: SessionPanelSection })));
        // The capsule renders in the composer's own dock, in the page flow.
        optional(child.slots, { name: 'conversation.composer.dock', id: 'deeper-ptc-side', order: 89, locale: 'deeper-ptc', inject: sessionTools(child) },
          props => h(LocalizedSlot, { ...props, form, component: DockHost }));
        // The compact capsule joins the host's tool row, so a one-row composer keeps one row.
        optional(child.slots, { name: 'conversation.input.right', id: 'deeper-ptc-capsule', order: 80, locale: 'deeper-ptc' },
          props => h(LocalizedSlot, { ...props, form, component: ToolbarHost }));
      });
    } catch { /* the composer stays usable when this slot cannot register */ }
    try {
      // The tab holds a button that opens the panel. It is listed on the sidebar's new-tab guide only
      // while the capsule is hidden, as the way back to the panel; saved tabs open in any placement.
      ctx.inject?.(['remote', 'remote.commands', 'sidebarRightTabs'], child => {
        child.effect(() => {
          let hidden;
          let dispose;
          const register = () => {
            const next = !BETTER.service && (PANEL.placement === 'hidden' || PANEL.location === 'sidebar');
            if (next === hidden) return;
            hidden = next;
            dispose?.();
            dispose = child.sidebarRightTabs.register({
              id: PLUGIN, kind: TAB_KIND, title: () => t('sideTitle'),
              guide: hidden ? [{ id: TAB_KIND, order: 60, title: () => t('sideTitle'), description: () => t('sideGuide') }] : [],
            });
          };
          register();
          const unsubscribe = PANEL.subscribe(register);
          return () => { unsubscribe(); dispose?.(); };
        }, `${PLUGIN}: sidebar tab type`);
        child.slots.inject('sidebar.right.pane.tab', () => child.slots.register({
          name: 'sidebar.right.pane.tab', key: PLUGIN, locale: 'deeper-ptc', inject: sessionTools(child),
        }, props => h(LocalizedSlot, { ...props, form, component: TabHost })));
        child.slots.inject('sidebar.right.pane.tab.title', () => child.slots.register({
          name: 'sidebar.right.pane.tab.title', key: PLUGIN,
        }, props => h(LocalizedSlot, { ...props, component: TabTitle })));
      });
    } catch { /* without a right sidebar the capsule opens the panel in place */ }
    try {
      // With dsh-better-sidebar the panel is one of its pages (right sidebar or bottom workbench).
      ctx.inject?.(['betterSidebar'], child => {
        child.effect(() => {
          const service = child.betterSidebar ?? child.get?.('betterSidebar');
          if (typeof service?.registerTab !== 'function') return () => {};
          const dispose = service.registerTab({
            id: BETTER_TAB, title: () => t('sideTitle'), description: () => t('sideGuide'), order: 60, single: true,
            component: ({ scope }) => h(Boundary, null, h(LocalizedSlot, { component: SidebarPanel, sessionId: scope?.sessionId, form })),
          });
          BETTER.service = service;
          PANEL.emit();
          return () => {
            if (BETTER.service === service) { BETTER.service = undefined; PANEL.emit(); }
            dispose?.();
          };
        }, `${PLUGIN}: better sidebar tab type`);
      });
    } catch { /* the host's own sidebar tab stays */ }
  };
}
