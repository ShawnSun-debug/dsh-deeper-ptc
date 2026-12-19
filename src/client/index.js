window.__ModuleLoader__.load({ id: 'dsh-deeper-ptc', factory: require => {
  const React = require('react');
  const h = React.createElement;
  let ReactDOM;
  try { ReactDOM = require('react-dom'); } catch { /* hosts without portals keep the inline panel */ }
  const NS = 'deeper-ptc-settings';
  const inject = ['slots', 'locale', 'configForms'];
  // @client i18n
  const dictionaries = createDictionaries();

  // Placeholders are filled here, so the text is right whether or not the host locale interpolates.
  const fill = (text, values) => String(text).replace(/\{(\w+)\}/gu, (whole, key) => values[key] === undefined ? whole : String(values[key]));
  const tf = (t, key, values) => fill(t(key, values), values);
  const commandMessageKeys = new Map([
    ['No active conversation. / 当前没有活动对话。', 'commandNoSession'],
    ['This command is available in Deeper PTC sessions only. / 该功能仅在Deeper PTC 会话中可用。', 'commandWrongMode'],
    ['Invalid skill card command. / 无效的 Skill 卡片操作。', 'commandInvalidSkill'],
  ]);
  // Command texts may start with a stable code, `[dpt:<code>] human text` (lib/model-view.mjs). The
  // client acts on the code, never on the wording.
  const COMMAND_CODE = /^\[dpt:([a-z][a-z0-9-]*(?::[a-z0-9-]+)*)\] ?/u;
  const commandCodeKeys = new Map([['no-session', 'commandNoSession'], ['wrong-mode', 'commandWrongMode']]);
  function commandCode(text) { return COMMAND_CODE.exec(typeof text === 'string' ? text : '')?.[1]; }
  function stripCode(text) { return typeof text === 'string' ? text.replace(COMMAND_CODE, '') : ''; }
  function commandText(text, t) {
    const key = commandCodeKeys.get(commandCode(text)) ?? commandMessageKeys.get(stripCode(text));
    return key ? t(key) : stripCode(text);
  }
  // The host context apply() received; modules read it when they act, through this holder.
  const HOST = { ctx: undefined };

  // @client command
  const { runCommand, commandResult, commandFailure, commandError } = createCommandHelpers({ commandText });

  // @client card-delivery
  const { useCardPresence, useCardReceipts } = createCardDelivery({ React });

  // ---------------------------------------------------------------------------------------------
  // Stylesheet. The cards render only in Deeper PTC sessions. The visual effects (the refined look and
  // its motion) apply only while the conversation on screen is a Deeper PTC session and effects are on:
  // every effect rule is scoped by body[data-dpt-ui]. Effect rules target the host's own stable
  // attributes (data-composer-card, data-message-bubble); the send button is the one element tagged.
  // Looping animations change opacity or transform only, so the compositor runs them without repaints.
  // ---------------------------------------------------------------------------------------------
  const PLUGIN = 'dsh-deeper-ptc';
  const ON = 'body[data-dpt-ui]';
  const DARK = 'body[data-ds-dark-theme]:not([data-ds-dark-theme="false"])';
  const ON_DARK = 'body[data-dpt-ui][data-ds-dark-theme]:not([data-ds-dark-theme="false"])';
  const COMPOSER = '[data-composer-card]';
  const BUBBLE = ':is([data-chat-flow-kind="user"],[data-chat-flow-kind="steering"]) [data-message-bubble]';
  // A boundary keeps a failing bridge or panel from taking the conversation with it.
  class Boundary extends React.Component {
    constructor(props) { super(props); this.state = { failed: false }; }
    static getDerivedStateFromError() { return { failed: true }; }
    componentDidCatch(error) { console.warn(`[${PLUGIN}] conversation extras disabled:`, error); }
    render() { return this.state.failed ? null : this.props.children; }
  }

  // @client styles
  const { CARD_CSS, THEME_CSS } = createStyles({ ON, DARK, ON_DARK, COMPOSER, BUBBLE });

  function injectCss() {
    if (typeof document === 'undefined') return () => {};
    const id = `${PLUGIN}/style.css`;
    document.querySelector(`style[data-plugin-css=${JSON.stringify(id)}]`)?.remove();
    const tag = document.createElement('style');
    tag.dataset.plugin = PLUGIN;
    tag.dataset.pluginCss = id;
    tag.textContent = CARD_CSS + THEME_CSS;
    document.head.appendChild(tag);
    return () => tag.remove();
  }

  // ---------------------------------------------------------------------------------------------
  // Which session is on screen. Each conversation header mounts a hidden bridge; the visible one
  // in the main conversation decides whether the effects are on and whether the agent works. An
  // IntersectionObserver on each bridge's container reports when a conversation is shown or hidden
  // without remounting (split views, a fullscreen sidebar).
  // ---------------------------------------------------------------------------------------------
  const SESSIONS = {
    map: new Map(), subs: new Set(),
    // Sessions whose subagents are running, reported by the capsule (Deeper PTC sessions only).
    working: new Map(),
    visibility: undefined,
    watch(element) {
      if (!element || typeof IntersectionObserver !== 'function') return () => {};
      this.visibility ??= new IntersectionObserver(() => this.emit());
      this.visibility.observe(element);
      return () => this.visibility?.unobserve(element);
    },
    setWorking(id, value) { if (this.working.get(id) === value) return; if (value) this.working.set(id, true); else this.working.delete(id); this.emit(); },
    set(id, value) { this.map.set(id, value); this.emit(); },
    del(id) { this.map.delete(id); this.emit(); },
    emit() { for (const listener of this.subs) { try { listener(); } catch (error) { console.warn(`[${PLUGIN}]`, error); } } },
    current() {
      let pick, fallback;
      for (const value of this.map.values()) {
        const shown = value.el?.parentElement?.getClientRects?.().length > 0;
        if (!shown) { fallback ??= value; continue; }
        const main = value.el.closest?.('[data-slot="main.conversation"]');
        if (main || pick === undefined) pick = value;
      }
      return pick ?? fallback;
    },
  };

  // @client effects
  const { appearancePlugin, getEffects, getEffectsChoice, subscribeEffects, toggleEffects, watchActiveSession, diagnostics } = createEffects({ PLUGIN, COMPOSER, BUBBLE, SESSIONS });

  // @client skill-card
  const { SkillDock, SkillCommandRow, SKILL_COMMAND_NAME, runSkillCommand } = createSkillCard({ React, h, tf, commandText, runCommand, SkillSwitch, projectionValue, useCardReceipts });

  function SkillSwitch({ on, disabled, label, onChange }) {
    return h('button', { type: 'button', role: 'switch', className: 'dpt-switch', 'aria-checked': on, 'aria-label': label, title: label, disabled,
      onClick: () => { if (!disabled) onChange(!on); } }, h('span', { className: 'dpt-switch-thumb', 'aria-hidden': 'true' }));
  }

  function DirectNote({ useProjection, t }) {
    const cards = projectionValue(useProjection, 'deepPtcCards');
    return cards?.delegated ? h('p', { className: 'dpt-direct', role: 'note' }, t('delegatedDirect')) : null;
  }

  function AssignmentCard({ node, t }) {
    return h('section', { className: 'dpt-cc', 'aria-label': t('delegatedAssignment') },
      h('header', { className: 'dpt-cc-head' }, h('div', { className: 'dpt-cc-titles' },
        h('span', { className: 'dpt-cc-sub' }, t('delegatedAssignment')), h('span', { className: 'dpt-cc-title' }, node.data.title))),
      h('ul', { className: 'dpt-tb-items dpt-cc-body' }, ...node.data.items.map((item, index) => h('li', { key: index, className: 'dpt-cc-text' }, item))));
  }

  function ProjectSync({ sessionId, useProjection, form, refresh }) {
    const deep = projectionValue(useProjection, 'agentPreset') === 'deeper-ptc';
    const enabled = useFormValue(form, 'projectCards') !== false;
    React.useEffect(() => { if (deep && enabled) void refresh().catch(() => {}); }, [sessionId, deep, enabled]);
    return null;
  }

  // ---------------------------------------------------------------------------------------------
  // Conversation cards. They are plugin state, not host cards: the model leaves one through the
  // plugin's own tool, the projection stores it in the session log, and the button runs a host
  // command. They render at the end of the latest turn, in the page flow.
  // ---------------------------------------------------------------------------------------------
  const CARD_COMMAND_NAME = 'deeper-ptc-card-act';

  function CardCommandRow({ node, t }) {
    const outcome = node?.outcome;
    if (outcome?.kind === 'error') return h('div', { className: 'dpt-command-error', role: 'status' }, commandText(outcome.text, t));
    return h('span', { hidden: true, 'data-dpt-hidden-command': CARD_COMMAND_NAME });
  }

  // The host's session API, injected on its own so a host without it still renders every card.
  const REMOTE_SESSION = { current: undefined };
  async function sendReply(_child, sessionId, text) {
    try {
      const prompt = REMOTE_SESSION.current?.remote?.session?.prompt;
      if (typeof prompt !== 'function') return false;
      const requestId = globalThis.crypto?.randomUUID?.() ?? `dpt-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      const result = await prompt({ requestId, sessionId, mode: 'steer', content: [{ type: 'text', text }] });
      return result?.ok !== false;
    } catch (error) {
      console.warn(`[${PLUGIN}] could not send a message to the model`, error);
      return false;
    }
  }

  function runVirtualCommand(child, sessionId, payload) {
    return runCommand(child, sessionId, '/deeper-ptc-virtual-dsh ' + JSON.stringify(payload));
  }

  // `via` names the surface the user acted on (the chat or the waiting bar): the ledger records it.
  async function runCardCommand(child, sessionId, payload, via = 'chat') {
    const result = await runCommand(child, sessionId, `/${CARD_COMMAND_NAME} ` + JSON.stringify({ ...payload, sessionId, via, codedReceipt: true }));
    const outcome = commandResult(result);
    if (result?.ok && outcome?.kind !== 'error') cardDrafts.clear(cardDrafts.ledgerKey(sessionId, payload));
    return result;
  }

  // @client audio
  const audio = createAudio();

  // @client notices
  const { installNotices, installWaiting } = createNotices({ audio });

  // @client notice-open
  const { installOpenBridge } = createNoticeOpen();

  // @client sound-settings
  const { SoundSettings } = createSoundSettings({ React, h, tf, useFormValue, audio });
  // @client env-context-settings
  const { EnvContextSettings } = createEnvContextSettings({ React, h, tf, SkillSwitch, useFormValue });

  // @client features
  const { FEATURE_OF_KIND, featureTree, useFeatures } = createFeatures({ React });

  // @client card-drafts
  const cardDrafts = createCardDrafts({ React });
  // @client task-cards
  const { TaskConfirmCard, TaskAdjustCard, SleepConfirmCard, ItemGroups } = createTaskCards({ React, h, tf, commandError, cardDrafts });

  // @client card-waiting
  const cardWaiting = createCardWaiting();

  // @client card-block-views
  const cardBlocks = createCardBlockViews({ React, h, Boundary });

  // @client card-questions
  const cardQuestions = createCardQuestions({ React, h, tf, commandError, cardDrafts, ChoiceBlock: cardBlocks.ChoiceBlock, present: cardBlocks.present, svg: cardBlocks.svg, stroke: cardBlocks.stroke });

  // @client card-layout
  const { layoutSizes } = createCardLayout();

  // @client card-ledger
  const cardLedger = createCardLedger({ cardWaiting, FEATURE_OF_KIND });

  // @client conversation-cards
  const { ConversationCards, DecisionCard, waitingVersions, useLedgerIndex, CardVersion } = createConversationCards({ React, h, tf, commandError, useCardReceipts,
    useFeatures, TaskConfirmCard, TaskAdjustCard, SleepConfirmCard, cardDrafts,
    CardBlock: cardBlocks.CardBlock, initialValues: cardBlocks.initialValues, missingFor: cardBlocks.missingFor,
    TONE_ICON: cardBlocks.TONE_ICON, CardIcon: cardBlocks.CardIcon, svg: cardBlocks.svg, stroke: cardBlocks.stroke,
    QuestionCard: cardQuestions.QuestionCard, DecisionCard: cardQuestions.DecisionCard, layoutSizes,
    needsDecision: cardLedger.needsDecision, indexOfLedger: cardLedger.indexOfLedger, shown: cardLedger.shown, waitingVersions: cardLedger.waitingVersions });

  // @client waiting-dock
  const { WaitingDock } = createWaitingDock({ React, h, tf, projectionValue, useFeatures, waitingVersions, useLedgerIndex, CardVersion, cardDrafts });

  // ---------------------------------------------------------------------------------------------
  // Settings switches for the two card features, and the 特点卡片 (project cards) view.
  // ---------------------------------------------------------------------------------------------
  function formValue(form, key) {
    try { return form?.getSnapshot?.()?.value?.[key]; } catch { return undefined; }
  }
  function useFormValue(form, key) {
    const subscribe = React.useCallback(listener => form?.subscribe?.(listener) ?? noSubscribe(), [form]);
    const read = React.useCallback(() => formValue(form, key), [form, key]);
    return React.useSyncExternalStore(subscribe, read, read);
  }

  // @client project-cards
  const { PROJECT_COMMAND_NAME, runProjectCommand, ProjectView, ProjectInline } = createProjectCards({ React, h, tf, DecisionCard, commandError, runCommand, commandResult, commandCode, stripCode, projectionValue, useFormValue, useCardReceipts, cardDrafts, openTab: openConversationTab, TaskSection: props => h(TaskProjectSection, props) });

  // @client shared-board
  const { SharedBoardSection } = createSharedBoard({ React, h, tf, PLUGIN, HOST });


  // @client task-panel
  const { TaskDock, TaskProjectSection, LegacyBriefInline } = createTaskPanel({ React, h, tf, projectionValue, useFeatures, ItemGroups });
  // The task brief's command (2.8.1 and earlier) leaves rows in older logs; they stay hidden.
  const BRIEF_COMMAND_NAME = 'deeper-ptc-brief';

  // The execution environment for Deeper PTC sessions created from now on. It writes the same host
  // settings form as the plugin settings page; a session keeps the environment it was created with.
  const ENV_SHORT = { auto: 'envAuto', 'fl-bash': 'fl_bash', wsl: 'WSL', powershell: 'PowerShell', zsh: 'Zsh', bash: 'Bash' };
  const NO_FORM = { status: 'unavailable' };
  const noSubscribe = () => () => {};
  const noSnapshot = () => NO_FORM;
  const allowedEnvironments = (platform, arch) => platform === 'win32'
    ? (arch === 'x64' ? ['auto', 'fl-bash', 'wsl', 'powershell', 'bash'] : ['auto', 'wsl', 'powershell', 'bash'])
    : ['auto', 'zsh', 'bash'];
  const effectiveEnvironment = (environment, platform, arch) => environment !== 'auto' ? environment
    : platform === 'win32' ? (arch === 'x64' ? 'fl-bash' : 'powershell') : platform === 'darwin' ? 'zsh' : 'bash';
  const envLabel = (value, t) => value === 'auto' ? t('envAuto') : ENV_SHORT[value] ?? value;
  // @client panel-sections
  const { ToolStateControls, EnvironmentSection, BackgroundJobs, LiveBackgroundJobs, OutputsSection, CreativeSection, ProjectSection, DeepSleepSection } = createPanelSections({ React, h, tf, commandCode, stripCode, commandText, HOST, PLUGIN, SkillSwitch, commandError, commandResult, commandFailure, useFormValue, allowedEnvironments, effectiveEnvironment, envLabel, shellLabel, useSettingsForm, projectionValue, openConversationTab });

  function shellLabel(label, t) {
    if (label === 'PowerShell 7 Preview') return t('shellPreview');
    if (label === 'PowerShell 7 (Microsoft Store)') return t('shellStore');
    const system = /^(bash|zsh) \(system\)$/u.exec(label);
    return system ? tf(t, 'shellSystem', { name: system[1] }) : label;
  }

  // @client preset-labels
  const { installPresetLabels, refreshPresetStatus } = createPresetLabels({ React, h, tf });

  function useSettingsForm(form) {
    const subscribe = React.useCallback(listener => form ? form.subscribe(listener) : () => {}, [form]);
    const read = React.useCallback(() => form ? form.getSnapshot() : NO_FORM, [form]);
    return React.useSyncExternalStore(form ? subscribe : noSubscribe, form ? read : noSnapshot, form ? read : noSnapshot);
  }

  function projectionValue(useProjection, key) {
    try { return typeof useProjection === 'function' ? useProjection(key) : undefined; } catch { return undefined; }
  }

  // Switch this conversation to one of its view tabs (对话 / 轨迹 / 统计 / 特点卡片) by its label.
  // The host renders the tabs as role="tab" buttons; clicking one goes through its own selection.
  // Plugin views can instead sit in the host's "more views" menu beside the tab row (a portaled
  // role="menu" of role="menuitem" buttons): open it, pick the item, and close it again on a miss.
  // Resolves whether a view was selected.
  async function openConversationTab(sessionId, matches) {
    if (typeof document === 'undefined') return false;
    const root = SESSIONS.map.get(sessionId)?.el?.closest?.('[data-slot="main.conversation"]') ?? document;
    const tabs = [...root.querySelectorAll('[data-conversation-tabs] [role="tab"]')];
    const tab = tabs.find(matches);
    if (tab) { tab.click(); return true; }
    const more = root.querySelector('[data-conversation-tabs]')?.parentElement?.querySelector?.('button[aria-haspopup="menu"]');
    if (!more) return false;
    if (more.getAttribute('aria-expanded') !== 'true') more.click();
    for (let attempt = 0; attempt < 10; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 30));
      const item = [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].find(node => matches(node, -1));
      if (item) { item.click(); return true; }
    }
    if (more.getAttribute('aria-expanded') === 'true') more.click();
    return false;
  }

  const BETTER_TAB = 'deeper-ptc:panel';
  // dsh-better-sidebar's service, while that plugin is loaded.
  const BETTER = { service: undefined };
  // The right sidebar's tab type for the panel.
  const TAB_KIND = 'deeper-ptc';
  const readStored = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const writeStored = (key, value) => { try { localStorage.setItem(key, value); } catch { /* kept in memory */ } };
  // @client side-panel
  const { subagentRows, useSubagentRows, DeepPtcPanel } = createSidePanel({ React, h, tf, HOST, PLUGIN, formValue, featureTree, ToolStateControls, EnvironmentSection, BackgroundJobs, LiveBackgroundJobs, OutputsSection, CreativeSection, ProjectSection, DeepSleepSection, SharedBoardSection, projectionValue, readStored, writeStored });
  // @client panel-host
  const { PLACEMENTS, LOCATIONS, PANEL, usePanel, useCompactComposer, resolvePlacement, DockHost, ToolbarHost, SidebarPanel, SessionPanelSection, TabHost, TabTitle } = createPanelHost({ React, h, ReactDOM, HOST, PLUGIN, Boundary, SESSIONS, appearancePlugin, envLabel, useSettingsForm, projectionValue, BETTER_TAB, BETTER, TAB_KIND, readStored, writeStored, subagentRows, useSubagentRows, DeepPtcPanel });

  // @client settings-page
  const { Card, SettingsPage, SettingsIcon } = createSettingsPage({ React, h, tf, appearancePlugin, getEffects, getEffectsChoice, subscribeEffects, toggleEffects, diagnostics, SkillSwitch, SoundSettings, EnvContextSettings, useFormValue, useFeatures, allowedEnvironments, effectiveEnvironment, shellLabel, PLACEMENTS, LOCATIONS, BETTER, PANEL, usePanel, useCompactComposer, resolvePlacement });

  // When this conversation's model starts the virtual DSH, the user gets to see it: it opens in the right
  // sidebar once, when it runs, if the conversation is on screen.
  const OPENED_KEY = `${PLUGIN}:virtual-opened`;
  function openVirtual(status, sessionId, element) {
    const open = status?.open;
    if (status?.state !== 'running' || !status.url || open?.session !== sessionId || Date.now() - open.at > 15 * 60_000) return;
    if (!(element?.parentElement?.getClientRects?.().length > 0)) return;
    try {
      if (globalThis.sessionStorage?.getItem(OPENED_KEY) === String(open.at)) return;
      globalThis.sessionStorage?.setItem(OPENED_KEY, String(open.at));
      HOST.ctx?.get?.('sidebarRight')?.openTab('browser', { params: { url: status.url } });
    } catch (error) { console.warn(`[${PLUGIN}] virtual DSH did not open:`, error); }
  }

  function SessionBridge(props) {
    const { sessionId } = props;
    const marker = React.useRef(null);
    const preset = projectionValue(props.useProjection, 'agentPreset');
    // A stalled projection must not disable the delivery deadline.
    useCardPresence(!preset || preset === 'deeper-ptc' ? sessionId : undefined);
    const statuses = typeof props.useSessionStatus === 'function' ? props.useSessionStatus(state => state) : undefined;
    const busy = statuses?.get?.(sessionId)?.running === true;
    React.useEffect(() => { SESSIONS.set(sessionId, { id: sessionId, preset, busy, el: marker.current }); }, [sessionId, preset, busy]);
    React.useEffect(() => () => SESSIONS.del(sessionId), [sessionId]);
    React.useEffect(() => SESSIONS.watch(marker.current?.parentElement), []);
    const virtual = projectionValue(props.useProjection, 'deepPtcVirtual')?.status;
    React.useEffect(() => { openVirtual(virtual, sessionId, marker.current); }, [virtual, sessionId]);
    return h('span', { ref: marker, hidden: true, 'aria-hidden': 'true', 'data-dpt-bridge': sessionId });
  }

  // Per-conversation props for the panel and its composer capsule.
  function sessionTools(child) {
    return sessionId => {
      const jobs = child.get?.('jobs');
      const props = {
        reply: text => sendReply(child, sessionId, text),
        runProject: payload => runProjectCommand(child, sessionId, payload),
        runVirtual: payload => runVirtualCommand(child, sessionId, payload),
        reset: () => runCommand(child, sessionId, '/deeper-ptc-reset-tools'),
        runSleep: payload => runCommand(child, sessionId, '/deeper-ptc-sleep ' + JSON.stringify(payload)),
        runCreative: payload => runCommand(child, sessionId, '/deeper-ptc-creative ' + JSON.stringify(payload)),
      };
      if (jobs?.state && typeof jobs.watchRows === 'function') {
        props.hooks = { jobs: jobs.state };
        props.watchJobs = id => jobs.watchRows(id);
      }
      return props;
    };
  }

  function apply(ctx) {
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
        function inline(kind, match, component, inject, dataOf = () => ({})) {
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
              name: 'conversation.chat.node', key: kind, locale: 'deeper-ptc', inject,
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
  }
  return { apply, inject };
} });
