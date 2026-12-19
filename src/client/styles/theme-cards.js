export function themeCards({ DARK }) {
  return `
@keyframes dpt-card-fade{from{opacity:0}to{opacity:1}}
.dpt-cc[data-family]{animation-name:dpt-card-fade}
.dpt-cc{--cc-surface:var(--dsw-static-neutral-50,#f8f9fb);--cc-raised:var(--dsw-alias-bg-base,#fff);--cc-line:var(--dsw-alias-border-l1,#e6e9ef);--cc-ink:var(--dsw-alias-label-primary,#101828);--cc-ink-2:var(--dsw-alias-label-secondary,#4a5565);--cc-ink-3:var(--dsw-alias-label-tertiary,#667085);--cc-track:color-mix(in srgb,var(--cc-ink) 8%,transparent);--cc-s1:#2a78d6;--cc-s2:#eb6834;--cc-s3:#1baf7a;--cc-s4:#eda100;--cc-s5:#e87ba4;--cc-good:#0ca30c;--cc-warn:#fab219;--cc-bad:#d03b3b;--cc-accent:var(--cc-s1);position:relative;box-sizing:border-box;width:100%;border:.5px solid var(--dsw-alias-border-l2,#d9dee7);border-radius:14px;background:var(--cc-surface);color:var(--cc-ink);font-size:13px;line-height:20px;overflow:hidden;animation:dpt-rise 220ms var(--dpt-ease,cubic-bezier(.22,1,.36,1)) both}
${DARK} .dpt-cc{--cc-surface:var(--dsw-static-neutral-850,#1b1f27);--cc-raised:color-mix(in srgb,#fff 4%,var(--cc-surface));--cc-track:color-mix(in srgb,#fff 10%,transparent);--cc-s1:#3987e5;--cc-s2:#d95926;--cc-s3:#199e70;--cc-s4:#c98500;--cc-s5:#d55181}
.dpt-cc[data-tone="success"]{--cc-accent:var(--cc-good)}.dpt-cc[data-tone="warn"]{--cc-accent:var(--cc-warn)}.dpt-cc[data-tone="danger"]{--cc-accent:var(--cc-bad)}
.dpt-cc::before{content:"";position:absolute;inset:0 0 auto;height:2px;background:linear-gradient(90deg,var(--cc-accent),transparent);opacity:.85}
.dpt-cc-head{display:flex;align-items:flex-start;gap:10px;padding:12px 14px 4px}
.dpt-cc-icon{flex:none;display:grid;place-items:center;width:30px;height:30px;border-radius:9px;background:color-mix(in srgb,var(--cc-accent) 13%,transparent);color:var(--cc-accent)}
.dpt-cc-titles{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px;padding-top:1px}
.dpt-cc-title{font-size:14px;font-weight:600;line-height:20px;letter-spacing:-.005em;overflow-wrap:anywhere}
.dpt-cc-sub{font-size:12px;line-height:17px;color:var(--cc-ink-3);overflow-wrap:anywhere}
.dpt-cc-pill{flex:none;display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;border-radius:999px;background:var(--cc-track);color:var(--cc-ink-2);font-size:11px;font-weight:500}
.dpt-cc-pill::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.dpt-cc-pill[data-phase="stopping"]::before{animation:dpt-pulse 1.1s ease-in-out infinite}
.dpt-cc-pill[data-phase="stopped"]{color:var(--cc-good)}.dpt-cc-pill[data-phase="failed"]{color:var(--cc-bad)}
.dpt-side-buttons{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}
.dpt-access{--dpt-access-line:var(--dsw-alias-border-primary,rgba(102,112,133,.32));margin-top:8px;border-top:1px solid var(--dsw-alias-border-secondary,rgba(0,0,0,.08));padding-top:6px}
.dpt-access-head{display:flex;width:100%;align-items:baseline;justify-content:space-between;gap:8px;padding:2px 0;border:0;background:none;color:var(--dsw-alias-label-secondary,#4a5565);font:inherit;font-size:12px;line-height:18px;cursor:pointer;text-align:left}
.dpt-access-body{margin-top:4px}
.dpt-access-raise{display:block;margin:2px 0 4px;padding:0;border:0;background:none;color:var(--dsw-alias-label-tertiary,#667085);font:inherit;font-size:11px;line-height:16px;cursor:pointer}
.dpt-access-raise:hover,.dpt-access-more:hover{color:var(--dpt-accent,#3370ff)}
.dpt-access-tree,.dpt-access-list{list-style:none;margin:0;padding:0}
.dpt-access-tree{margin:2px 0 8px}
.dpt-access-list{margin-left:6px}
.dpt-access-list>.dpt-access-item{position:relative;padding-left:14px}
.dpt-access-list>.dpt-access-item::before{content:"";position:absolute;left:0;top:0;width:10px;height:11px;border-left:1px solid var(--dpt-access-line);border-bottom:1px solid var(--dpt-access-line);border-bottom-left-radius:5px}
.dpt-access-list>.dpt-access-item:not(:last-child)::after{content:"";position:absolute;left:0;top:11px;bottom:0;border-left:1px solid var(--dpt-access-line)}
.dpt-access-row{display:flex;align-items:center;gap:4px;min-width:0;min-height:22px}
.dpt-access-label{display:flex;flex:0 1 auto;min-width:0;align-items:center;gap:6px;font-size:12px;line-height:18px;cursor:pointer}
.dpt-access-label input,.dpt-access-option input{flex:none;margin:0}
.dpt-access-row[data-self] .dpt-access-label{cursor:default}
.dpt-access-row[data-self] .dpt-access-name{font-weight:600}
.dpt-access-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dpt-access-tag{flex:none;padding:0 6px;border-radius:9px;background:color-mix(in srgb,var(--dpt-accent,#3370ff) 12%,transparent);color:var(--dpt-accent,#3370ff);font-size:10.5px;line-height:16px}
.dpt-access-twist{flex:none;width:16px;height:18px;padding:0;border:0;border-radius:4px;background:none;color:var(--dsw-alias-label-tertiary,#667085);font-size:10px;line-height:18px;text-align:center;cursor:pointer}
.dpt-access-twist:hover{background:var(--dsw-alias-fill-secondary,rgba(0,0,0,.05))}
.dpt-access-count{flex:none;margin-left:auto;min-width:16px;padding:0 5px;border-radius:9px;background:var(--dsw-alias-fill-secondary,rgba(0,0,0,.05));color:var(--dsw-alias-label-tertiary,#667085);font-size:10.5px;line-height:16px;text-align:center}
.dpt-access-more{display:block;min-height:22px;padding:0;border:0;background:none;color:var(--dsw-alias-label-tertiary,#667085);font:inherit;font-size:11px;line-height:22px;cursor:pointer;text-align:left}
.dpt-access-option{display:flex;align-items:center;gap:6px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary,#4a5565);cursor:pointer}
.dpt-virtual{display:flex;flex-direction:column;gap:8px;margin-top:6px;padding:9px 10px;border:.5px solid var(--dpt-line,#e3e7ee);border-radius:10px;background:var(--dsw-static-neutral-50,#f8f9fb)}
${DARK} .dpt-virtual{background:var(--dsw-static-neutral-850,#1b1f27)}
.dpt-virtual-head{display:flex;align-items:center;justify-content:flex-start;gap:8px}
.dpt-virtual-title{flex:1;min-width:0;font-size:12.5px;font-weight:600;cursor:help;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@keyframes dpt-spin-pulse{from{opacity:.35}to{opacity:1}}
.dpt-virtual-error{margin:0;font-size:12px;color:#d03b3b;overflow-wrap:anywhere}
.dpt-side-buttons .dpt-btn{flex:1 1 auto}
.dpt-side-section[data-compact]{padding-bottom:9px}
.dpt-side-section[data-compact]>.dpt-side-label{margin-bottom:0}
.dpt-side-tail{display:inline-flex;align-items:baseline;gap:10px;min-width:0}
.dpt-side-label .dpt-link{font-size:11px;font-weight:500;line-height:18px}
.dpt-side-label .dpt-link:disabled{opacity:.5;cursor:default}
.dpt-side-hint[data-tone="ok"]{color:var(--dsw-alias-state-success-primary,#0f7a4f)}
.dpt-side-creative>.dpt-side-label{align-items:center}
.dpt-side-creative>.dpt-side-label>span[title]{cursor:help}
.dpt-virtual-dot{flex:none;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-label-tertiary,#98a2b3);opacity:.6}
.dpt-virtual-dot[data-state="running"]{background:#0ca30c;opacity:1;box-shadow:0 0 0 3px color-mix(in srgb,#0ca30c 18%,transparent)}
.dpt-virtual-dot[data-state="failed"]{background:#d03b3b;opacity:1}
.dpt-virtual-dot:is([data-state="preparing"],[data-state="installing"],[data-state="adding package"],[data-state="starting"],[data-state="restarting"],[data-state="stopping"]){background:var(--dpt-accent,#3370ff);opacity:1;animation:dpt-spin-pulse 1s ease-in-out infinite alternate}
.dpt-virtual .dpt-side-note{margin:0}
.dpt-virtual .dpt-side-buttons{margin-top:0}`;
}
