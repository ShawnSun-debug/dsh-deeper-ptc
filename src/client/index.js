window.__ModuleLoader__.load({ id: 'dsh-deeper-ptc', factory: require => {
  const React = require('react');
  const h = React.createElement;
  let ReactDOM;
  try { ReactDOM = require('react-dom'); } catch { /* hosts without portals keep the inline panel */ }
  const NS = 'deeper-ptc-settings';
  const inject = ['slots', 'locale', 'configForms'];
  // @client i18n/zh
  // @client i18n/en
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

  // @client styles/card-base
  // @client styles/panel
  // @client styles/capsule
  // @client styles/settings
  // @client styles/outputs
  // @client styles/board
  // @client styles
  // @client styles/theme-shell
  // @client styles/theme-cards
  // @client styles/theme-project
  // @client styles/theme-dock
  // @client styles/theme-sounds
  // @client styles/theme-dialogs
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
  const { SkillDock, SkillCommandRow, SKILL_COMMAND_NAME, runSkillCommand } = createSkillCard({ React, h, tf, commandText, commandError, runCommand, SkillSwitch, projectionValue, useCardReceipts });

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
  // @client panel-sections/tools
  // @client panel-sections/jobs
  // @client panel-sections/outputs
  // @client panel-sections/creative
  // @client panel-sections/project
  // @client panel-sections/sleep
  // @client panel-sections/interface
  // @client panel-sections
  const PANEL_SECTION_DEPS = { React, h, tf, commandCode, stripCode, commandText, HOST, PLUGIN, SkillSwitch, commandError, commandResult, commandFailure, useFormValue, allowedEnvironments, effectiveEnvironment, envLabel, shellLabel, useSettingsForm, projectionValue, openConversationTab };
  const { ToolStateControls, EnvironmentSection, BackgroundJobs, LiveBackgroundJobs, OutputsSection, CreativeSection, ProjectSection, DeepSleepSection, InterfaceSection } = createPanelSections(PANEL_SECTION_DEPS);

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
  const { subagentRows, useSubagentRows, DeepPtcPanel } = createSidePanel({ React, h, tf, HOST, PLUGIN, formValue, featureTree, ToolStateControls, EnvironmentSection, BackgroundJobs, LiveBackgroundJobs, OutputsSection, CreativeSection, ProjectSection, DeepSleepSection, InterfaceSection, SharedBoardSection, projectionValue, readStored, writeStored });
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

  // @client apply
  const APPLY_DEPS = { AssignmentCard, BETTER, BETTER_TAB, BRIEF_COMMAND_NAME, Boundary, CARD_COMMAND_NAME, Card, CardCommandRow, ConversationCards, DirectNote, DockHost, HOST, LegacyBriefInline, NS, PANEL, PLUGIN, PROJECT_COMMAND_NAME, ProjectInline, ProjectSync, ProjectView, REMOTE_SESSION, React, SESSIONS, SKILL_COMMAND_NAME, SessionBridge, SessionPanelSection, SettingsIcon, SettingsPage, SidebarPanel, SkillCommandRow, SkillDock, TAB_KIND, TabHost, TabTitle, TaskDock, ToolbarHost, WaitingDock, commandText, dictionaries, formValue, h, injectCss, installNotices, installOpenBridge, installPresetLabels, installWaiting, noSubscribe, refreshPresetStatus, runCardCommand, runProjectCommand, runSkillCommand, sendReply, sessionTools, watchActiveSession };
  const apply = createApply(APPLY_DEPS);
  return { apply, inject };
} });
