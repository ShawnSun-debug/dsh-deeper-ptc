// Output files and SSH hosts of one session, arranged by panel-sections.js.
export function createOutputSections({ React, h, tf, HOST, useSettingsForm, effectiveEnvironment }) {
  // Output files: newest first, at most three positions, and overflow takes one of them.
  const OUTPUT_PREVIEW_LIMIT = 3;

  const fileName = path => String(path).split(/[\\/]/u).filter(Boolean).at(-1) ?? String(path);

  function openOutputFile(sessionId, path) {
    // Use the same session-scoped resource address as the host's deliverable cards.
    const segment = value => encodeURIComponent(value).replace(/%3A/giu, ':');
    const normalized = path.replace(/\\/gu, '/').replace(/^(?:\.\/)+/u, '');
    const address = `dsh-resource://file/session/${segment(sessionId)}/${normalized.split('/').map(segment).join('/')}`;
    const sidebar = HOST.ctx?.get?.('sidebarRight');
    if (typeof sidebar?.openResourceIn === 'function') return sidebar.openResourceIn(sessionId, address);
    if (typeof sidebar?.openResource === 'function') return sidebar.openResource(address);
    throw new Error('File preview is unavailable');
  }

  function OutputsSection({ sessionId, outputs, t }) {
    const [failed, setFailed] = React.useState(false);
    React.useEffect(() => setFailed(false), [sessionId]);
    async function open(path) {
      setFailed(false);
      try { await openOutputFile(sessionId, path); } catch { setFailed(true); }
    }
    const rows = Array.isArray(outputs) ? outputs : [];
    const overflow = rows.length > OUTPUT_PREVIEW_LIMIT;
    const visible = rows.slice(0, overflow ? OUTPUT_PREVIEW_LIMIT - 1 : OUTPUT_PREVIEW_LIMIT);
    const hidden = overflow ? rows.slice(visible.length) : [];
    const row = item => h('li', { key: item.path },
      h('button', { type: 'button', className: 'dpt-file dpt-file-open', 'data-kind': item.kind, title: item.path,
        onClick: () => { void open(item.path); } },
      h('span', { className: 'dpt-file-name' }, fileName(item.path)),
      h('span', { className: 'dpt-file-meta' }, item.kind === 'presented' ? t('outputPresented') : tf(t, 'outputTurn', { turn: item.turn }))));
    const title = t('outputsTitle');
    return h('section', { className: 'dpt-side-section dpt-side-files', 'aria-label': title, 'data-compact': rows.length || failed ? undefined : '' },
      h('div', { className: 'dpt-side-label' }, h('span', null, title),
        h('span', { className: 'dpt-side-hint', title: rows.length ? undefined : t('outputsEmpty') }, rows.length ? String(rows.length) : t('sideNone'))),
      rows.length ? h('ul', { className: 'dpt-files' }, ...visible.map(row),
        hidden.length ? h('li', { className: 'dpt-files-more' },
          h('details', null, h('summary', null, tf(t, 'outputsMore', { count: hidden.length })),
            h('ul', { className: 'dpt-files' }, ...hidden.map(row)))) : null) : null,
      failed ? h('p', { className: 'dpt-side-note', role: 'status' }, t('outputOpenFailed')) : null);
  }

  // SSH: the configured host aliases and the hosts this conversation reached, most recent first.
  function SshSection({ form, ssh, t }) {
    const settings = useSettingsForm(form);
    const [copyStatus, setCopyStatus] = React.useState();
    const configured = settings.status === 'ready' && Array.isArray(settings.value?.sshHosts) ? settings.value.sshHosts : [];
    const client = settings.status === 'ready' ? settings.value?.sshClient : undefined;
    const used = Array.isArray(ssh) ? ssh : [];
    const names = new Set(used.map(row => row.host));
    const rows = [...used.map(row => ({ host: row.host, used: row, config: configured.find(item => item.alias === row.host) })),
      ...configured.filter(item => !names.has(item.alias)).map(item => ({ host: item.alias, config: item }))];
    const endpoint = config => config ? [config.user ? `${config.user}@` : '', config.hostName || '', config.port && config.port !== '22' ? `:${config.port}` : ''].join('') : '';
    async function copyHost(item, go) {
      const config = item.config;
      let text;
      if (go) {
        text = tf(t, 'sshGoDetails', { host: config?.hostName || item.host, port: config?.port || '22',
          user: config?.user || t('sshUserNeeded'), alias: item.host });
      } else {
        const value = settings.value;
        const powershell = effectiveEnvironment(value?.environment ?? 'auto', value?.hostPlatform, value?.hostArch) === 'powershell';
        const quoteEscape = powershell ? "''" : "'\\''";
        const host = "'" + item.host.replaceAll("'", quoteEscape) + "'";
        text = `ssh -o BatchMode=yes -o ConnectTimeout=10 -o ConnectionAttempts=1 -- ${host} hostname`;
      }
      try {
        await navigator.clipboard.writeText(text);
        setCopyStatus('sshCopied');
      } catch { setCopyStatus('sshCopyFailed'); }
    }
    const title = t('sshTitle');
    return h('section', { className: 'dpt-side-section dpt-side-ssh', 'aria-label': title, 'data-compact': rows.length || copyStatus ? undefined : '' },
      h('div', { className: 'dpt-side-label' }, h('span', null, title),
        h('span', { className: 'dpt-side-hint', 'data-tone': client === '' ? 'warn' : undefined, title: client === '' ? undefined : rows.length ? t('sshHint') : t('sshEmpty') },
          client === '' ? t('sshNoClient') : rows.length ? t('sshHint') : t('sshNone'))),
      rows.length ? h('ul', { className: 'dpt-files' }, ...rows.slice(0, 8).map(item => h('li', { key: item.host },
        h('div', { className: 'dpt-file dpt-host',
        'data-state': item.used ? (item.used.ok ? 'ok' : 'failed') : 'idle', title: endpoint(item.config) || item.host },
        h('span', { className: 'dpt-agent-dot', 'aria-hidden': 'true' }),
        h('span', { className: 'dpt-file-name' }, item.host),
        h('span', { className: 'dpt-file-meta' }, item.used
          ? tf(t, item.used.ok ? 'sshUsed' : 'sshFailed', { count: item.used.count, turn: item.used.turn })
          : endpoint(item.config) || t('sshConfigured'))),
        h('div', { className: 'dpt-ssh-actions' },
          h('button', { type: 'button', className: 'dpt-link', onClick: () => { void copyHost(item, false); } }, t('sshCopy')),
          h('button', { type: 'button', className: 'dpt-link', onClick: () => { void copyHost(item, true); } }, t('sshGoCopy')))))) : null,
      copyStatus ? h('p', { className: 'dpt-side-note', role: 'status' }, t(copyStatus)) : null);
  }

  return { OutputsSection, SshSection };
}
