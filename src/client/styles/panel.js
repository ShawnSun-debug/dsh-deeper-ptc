export function panelBase({ ON }) {
  return `
.dpt-panel{box-sizing:border-box;display:flex;flex-direction:column;height:100%;min-height:0;color:var(--dsw-alias-label-primary,#101828);font-size:12.5px;line-height:19px;container-type:inline-size}
.dpt-panel[data-inline]{height:auto;max-height:min(60vh,520px);margin:6px 0 2px;border:1px solid var(--dpt-line);border-radius:10px;background:var(--dsw-alias-bg-base,#fff);overflow:hidden;animation:dpt-rise 200ms var(--dpt-ease) both}
.dpt-side-body{flex:1;overflow:auto;min-height:0;padding:4px 0 10px}
.dpt-side-section{position:relative;padding:8px 12px 10px}
.dpt-side-section+.dpt-side-section{border-top:1px solid var(--dpt-line)}
.dpt-side-sleep[data-on],.dpt-side-creative[data-on]{background:var(--dpt-surface-active);box-shadow:inset 2px 0 0 var(--dpt-accent,#3370ff)}
.dpt-side-agents{padding-left:8px;padding-right:8px}
.dpt-side-agents .dpt-agents-list{display:flex;flex-direction:column;gap:2px;padding:1px 0;max-height:min(42vh,360px);overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable;border-radius:6px}
.dpt-side-agents>.dpt-side-label{padding:0 4px}
.dpt-side-label{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:20px;margin-bottom:5px;font-size:11.5px;line-height:16px;font-weight:600;letter-spacing:.01em;color:var(--dsw-alias-label-secondary,#4a5565)}
.dpt-side-hint{min-width:0;font-size:11px;font-weight:400;color:var(--dsw-alias-label-tertiary,#667085);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.dpt-seg{display:flex;gap:2px;padding:2px;border-radius:8px;background:color-mix(in srgb,var(--dpt-accent) 7%,transparent);border:.5px solid color-mix(in srgb,var(--dpt-accent) 12%,transparent)}
.dpt-settings-tabs{position:sticky;top:0;z-index:2;grid-column:1/-1;backdrop-filter:blur(10px);background:color-mix(in srgb,var(--dpt-surface-subtle) 85%,var(--dsw-alias-bg-base,#fff));border-color:var(--dpt-line);box-shadow:0 4px 12px -8px rgba(16,24,40,.14)}
.dpt-seg-btn{flex:1 1 auto;min-width:0;height:26px;padding:0 8px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,#4a5565);font:inherit;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;transition:background-color 120ms,color 120ms,box-shadow 120ms}
.dpt-seg-btn:hover:not(:disabled):not([aria-checked="true"]):not([aria-selected="true"]){color:var(--dsw-alias-label-primary,#101828);background:var(--dpt-hover-bg)}
.dpt-seg-btn[aria-checked="true"],.dpt-seg-btn[aria-selected="true"]{background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#101828);font-weight:600;box-shadow:0 1px 2px color-mix(in srgb,var(--dpt-accent) 18%,transparent),0 0 0 .5px color-mix(in srgb,var(--dpt-accent) 32%,var(--dpt-border-strong))}
.dpt-seg-btn:disabled{cursor:default;opacity:.55}
.dpt-seg-btn:focus-visible,.dpt-input:focus-visible,.dpt-select:focus-visible{outline:2px solid var(--dpt-accent,#3370ff);outline-offset:1px}
@container (max-width:340px){.dpt-env-seg:is([data-count="4"],[data-count="5"],[data-count="6"]){display:grid;grid-template-columns:repeat(auto-fit,minmax(72px,1fr))}}
.dpt-field{display:flex;gap:6px;margin-top:6px}
.dpt-input,.dpt-select{flex:1;min-width:0;box-sizing:border-box;height:28px;padding:0 8px;border:1px solid var(--dpt-line);border-radius:6px;background:var(--dsw-alias-bg-base,#fff);color:inherit;font:inherit;font-size:12px;transition:border-color 120ms}
.dpt-input:hover:not(:disabled),.dpt-select:hover:not(:disabled){border-color:var(--dpt-border-strong)}
.dpt-btn-block{display:flex;width:100%}
.dpt-side-hint[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary,#b45309)}
.dpt-tool-failures{margin:0 0 8px;padding:8px 10px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 10%,transparent);font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary,#4a5565)}
.dpt-tool-failures p{margin:0 0 4px}
.dpt-tool-failures ul{margin:0;padding-left:16px}
.dpt-tool-failures code{font-family:var(--ds-font-family-code,ui-monospace,monospace)}
.dpt-side-note{margin:6px 0 0;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#667085)}
.dpt-settings .dpt-skill-list{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-direction:column;gap:6px;min-width:0}
.dpt-settings .dpt-skill-row{display:flex;align-items:flex-start;gap:10px;min-width:0;max-width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--dpt-line);border-radius:8px}
.dpt-settings .dpt-skill-main{flex:1;min-width:0;max-width:100%}
.dpt-settings .dpt-skill-name{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0;font-size:12.5px}
.dpt-settings .dpt-skill-name code{font-size:12px;padding:0 2px;overflow-wrap:anywhere}
.dpt-settings .dpt-skill-source{font-size:10.5px;line-height:16px;color:var(--dsw-alias-label-tertiary,#667085);border:1px solid currentColor;border-radius:999px;padding:0 6px;white-space:nowrap}
.dpt-settings .dpt-skill-desc{margin:3px 0 0;font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary,#475467);white-space:normal;overflow-wrap:anywhere;word-break:break-word}
.dpt-settings .dpt-skill-filter{width:100%;max-width:100%;box-sizing:border-box;margin-top:8px;padding:6px 8px;font-size:12px;border:1px solid var(--dpt-line);border-radius:8px;background:transparent;color:inherit}
.dpt-side-note[data-tone="ok"]{color:var(--dsw-alias-state-success-primary,#0f7a4f)}
.dpt-side-note[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary,#b45309)}
.dpt-side-note[data-tone="error"]{color:var(--dsw-alias-state-error-primary,#c4321f)}
.dpt-agents-list{list-style:none;margin:0;padding:0;overflow:visible;min-height:0}
.dpt-agent{display:flex;align-items:flex-start;gap:8px;width:100%;box-sizing:border-box;min-height:28px;padding:4px 8px 4px calc(8px + var(--dpt-depth,0) * 14px);border:0;border-radius:6px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;transition:background-color 120ms}
.dpt-agent:hover:not(:disabled){background:var(--dpt-hover-bg,color-mix(in srgb,var(--dpt-accent) 7%,transparent))}
.dpt-agent:disabled{cursor:default}
.dpt-agent-dot{flex:none;width:7px;height:7px;margin-top:6px;border-radius:50%;background:var(--dsw-alias-label-tertiary,#98a2b3)}
.dpt-agent[data-state="running"] .dpt-agent-dot,.dpt-capsule[data-state="running"] .dpt-agent-dot,.dpt-job[data-state="running"] .dpt-agent-dot{background:var(--dpt-accent,#3370ff);box-shadow:0 0 6px 2px color-mix(in srgb,var(--dpt-accent,#3370ff) 60%,transparent)}
${ON} .dpt-capsule[data-state="running"] .dpt-agent-dot,${ON} .dpt-agent[data-state="running"] .dpt-agent-dot{animation:dpt-dot-flash 1.2s ease-in-out infinite}
@keyframes dpt-dot-flash{0%,100%{opacity:1}50%{opacity:.35}}
.dpt-agent[data-state="completed"] .dpt-agent-dot,.dpt-job[data-state="completed"] .dpt-agent-dot{background:var(--dsw-alias-state-success-primary,#0f7a4f)}
.dpt-job[data-state="stopping"] .dpt-agent-dot,.dpt-job[data-state="killed"] .dpt-agent-dot{background:var(--dsw-alias-state-warn-primary,#b45309)}
.dpt-job[data-state="failed"] .dpt-agent-dot{background:var(--dsw-alias-state-error-primary,#c4321f)}
.dpt-side-effects .dpt-side-label{align-items:center}
.dpt-jobs-list{display:grid;gap:2px;list-style:none;padding:0;margin:0}
.dpt-job{display:flex;align-items:center;gap:8px;min-height:28px;padding:0 6px;border-radius:6px;font-size:12px;animation:dpt-row-in 180ms var(--dpt-ease,ease) both;transition:background-color 120ms}
.dpt-job .dpt-agent-dot{margin-top:0}
.dpt-job .dpt-agent-name{flex:1;min-width:0;font-family:var(--ds-font-family-code,ui-monospace,Consolas,monospace);font-size:11.5px;font-weight:400}
.dpt-job:hover{background:var(--dpt-hover-bg,color-mix(in srgb,var(--dpt-accent) 6%,transparent))}
.dpt-jobs-more{padding:2px 6px 0;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#667085)}
.dpt-jobs-recent{margin-top:4px;padding-top:4px;border-top:1px dashed var(--dpt-line)}
.dpt-jobs-recent .dpt-job{animation:none}
.dpt-side-count{font-size:11px;font-weight:400;line-height:18px;color:var(--dsw-alias-label-tertiary,#667085)}
.dpt-side-count:hover,.dpt-side-count[aria-expanded="true"]{color:var(--dpt-accent,#3370ff)}
.dpt-agent{animation:dpt-row-in 180ms var(--dpt-ease,ease) both}
@keyframes dpt-row-in{from{opacity:0}to{opacity:1}}
.dpt-agent-main{flex:1;min-width:0;display:flex;flex-direction:column}
.dpt-agent-name{font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dpt-side-agents .dpt-agent{align-items:center}
.dpt-side-agents .dpt-agent-dot{margin-top:0}
.dpt-side-agents .dpt-agent-name{flex:1;min-width:0}
.dpt-agent-duration{flex:none;min-width:4.2em;margin-left:auto;font-size:11px;text-align:right;color:var(--dsw-alias-label-tertiary,#667085);font-variant-numeric:tabular-nums;white-space:nowrap}
.dpt-job[data-state="completed"] .dpt-agent-duration{color:var(--dsw-alias-state-success-primary,#0f7a4f)}
.dpt-job[data-state="failed"] .dpt-agent-duration{color:var(--dsw-alias-state-error-primary,#c4321f)}
.dpt-agent-meta{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#667085);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`;
}
