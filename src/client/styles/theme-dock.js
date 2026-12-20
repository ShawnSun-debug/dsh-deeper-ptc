export function themeDock({ DARK }) {
  return `
.dpt-taskdock{box-sizing:border-box;width:calc(100% - var(--dsh-composer-side-clearance,0px) * 2 - var(--dsh-composer-dock-inset,0px) * 4);max-width:calc(var(--dsh-composer-card-max-width,100%) - var(--dsh-composer-dock-inset,0px) * 4);flex:0 1 auto;min-height:0;display:flex;flex-direction:column;margin:0 auto;border-radius:var(--dsw-radius-lg,16px);background:var(--dsw-specific-menu,var(--dsw-alias-bg-base,#fff));backdrop-filter:var(--dsw-menu-backdrop-filter);box-shadow:var(--dsw-elevation-panel,0 4px 20px rgba(16,24,40,.12));color:var(--dsw-alias-label-primary,#101828);overflow:hidden}
.dpt-taskdock-head{flex:none;display:flex;align-items:center;gap:10px;width:100%;box-sizing:border-box;padding:6px 12px;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.dpt-taskdock-head:focus-visible{outline:2px solid var(--dpt-accent,#3370ff);outline-offset:-2px;border-radius:var(--dsw-radius-lg,16px)}
.dpt-taskdock-lead{flex:none;display:grid;place-items:center;color:var(--dsw-alias-label-tertiary,#667085)}
.dpt-taskdock-label{flex:none;font-size:13px;font-weight:500;line-height:24px}
.dpt-taskdock-text{flex:1;min-width:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary,#4a5565);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dpt-taskdock-progress{flex:none;font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary,#667085);font-variant-numeric:tabular-nums}
.dpt-taskdock-progress[data-done]{color:var(--dsw-alias-state-success-primary,#0f7a4f)}
.dpt-taskdock-chevron{flex:none;display:grid;place-items:center;color:var(--dsw-alias-label-tertiary,#667085)}
.dpt-taskdock[data-open]{padding-bottom:calc(var(--dsh-composer-stack-gap,8px) + 3px)}
.dpt-taskdock-body{flex:1 1 auto;min-height:0;max-height:min(42vh,380px);overflow:auto;border-top:.5px solid var(--dsw-alias-border-l1,#e3e7ee)}
.dpt-wait{box-sizing:border-box;width:calc(100% - var(--dsh-composer-side-clearance,0px) * 2 - var(--dsh-composer-dock-inset,0px) * 4);max-width:calc(var(--dsh-composer-card-max-width,100%) - var(--dsh-composer-dock-inset,0px) * 4);display:flex;flex-direction:column;margin:0 auto;border-radius:var(--dsw-radius-lg,16px);background:var(--dsw-specific-menu,var(--dsw-alias-bg-base,#fff));border:.5px solid color-mix(in srgb,var(--dsw-alias-brand-primary,#3370ff) 35%,var(--dsw-alias-border-l1,#e3e7ee))}
.dpt-wait-head{display:flex;align-items:center;gap:8px;padding:6px 12px;font-size:13px;line-height:20px}
.dpt-wait-dot{flex:none;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-brand-primary,#3370ff)}
.dpt-wait-title{flex:none;font-weight:500}
.dpt-wait-hint{flex:1;min-width:0;color:var(--dsw-alias-label-tertiary,#667085);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dpt-wait-list{margin:0;padding:0 6px 6px;list-style:none;display:flex;flex-direction:column;gap:2px}
.dpt-wait-row{display:flex;align-items:center;gap:10px;width:100%;box-sizing:border-box;padding:5px 8px;border:0;border-radius:10px;background:none;color:inherit;font:inherit;font-size:13px;text-align:left;cursor:pointer}
.dpt-wait-row:hover,.dpt-wait-row[aria-expanded="true"]{background:var(--dsw-alias-bg-hover,rgba(0,0,0,.04))}
.dpt-wait-kind{flex:none;font-size:11px;font-weight:600;color:var(--dsw-alias-brand-primary,#3370ff)}
.dpt-wait-name{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dpt-wait-action{flex:none;font-size:12px;color:var(--dsw-alias-label-tertiary,#667085)}
.dpt-wait-card{max-height:min(48vh,440px);overflow:auto;padding:0 8px 8px}
.dpt-cq-group{flex:none;font-size:11px;line-height:18px;padding:0 6px;border-radius:999px;background:var(--cc-track);color:var(--cc-ink-2);font-weight:500}
.dpt-tk-lead{padding:4px 14px 0}
.dpt-cc .dpt-tk-host-warning{margin:8px 14px;padding:10px 12px;color:#b42318;background:#fff1f0;border-inline-start:3px solid currentColor;border-radius:6px;font-size:13px;line-height:1.6;font-weight:600;overflow-wrap:anywhere}
${DARK} .dpt-cc .dpt-tk-host-warning{color:#ffaaa4;background:#391d20}
.dpt-tk-revise{padding:0 14px 10px}
.dpt-tk-revise .dpt-cc-input{width:100%;box-sizing:border-box}
.dpt-tk-rows{margin:0;padding:6px 14px 10px;list-style:none;display:flex;flex-direction:column;gap:6px}
.dpt-tk-row{display:flex;flex-direction:column;gap:4px;padding:6px 8px;border-radius:8px;background:var(--cc-raised)}
.dpt-tk-row[data-skipped]{opacity:.55}
.dpt-tk-row[data-op="drop"]{background:color-mix(in srgb,var(--cc-bad) 8%,var(--cc-raised))}
.dpt-tk-pick{display:flex;align-items:center;gap:8px;font-size:12px}
.dpt-tk-op{font-size:11px;font-weight:600;color:var(--cc-accent)}
.dpt-tk-pair{display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:13px;line-height:19px}
.dpt-tk-before{color:var(--cc-ink-3);text-decoration:line-through;text-decoration-color:color-mix(in srgb,var(--cc-ink-3) 60%,transparent);overflow-wrap:anywhere}
.dpt-tk-after{overflow-wrap:anywhere}
.dpt-tk-row[data-op="add"] .dpt-tk-pair,.dpt-tk-row[data-op="remove"] .dpt-tk-pair{grid-template-columns:1fr}
.dpt-tk-quota{display:flex;align-items:center;gap:10px;font-size:12.5px}
.dpt-tk-quota .dpt-cc-input{width:90px}
.dpt-taskdock-progress[data-warn]{color:var(--dsw-alias-state-warning-primary,#b54708)}
.dpt-feature-tree{display:flex;flex-direction:column;gap:8px;min-width:0}
.dpt-feature{position:relative;min-width:0}
.dpt-feature[data-depth="1"]{margin-left:12px;padding-left:12px;border-left:1.5px solid var(--dpt-line)}
.dpt-feature[data-depth="2"]{margin-left:28px;padding-left:12px;border-left:1.5px solid var(--dpt-line)}
.dpt-feature[data-depth="3"]{margin-left:44px;padding-left:12px;border-left:1.5px solid var(--dpt-line)}
.dpt-feature[data-blocked] .dpt-side-label,.dpt-feature[data-blocked] .dpt-side-note:not(.dpt-feature-blocked){opacity:.5}
.dpt-feature-blocked{display:inline-flex;align-items:center;margin:4px 0 0;padding:1px 7px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#b45309) 10%,transparent);color:var(--dsw-alias-state-warn-primary,#b45309);font-size:10.5px;line-height:16px;font-weight:500}
.dpt-cc[data-bare]{border:0;border-radius:0;background:transparent;animation:none;overflow:visible}
.dpt-cc[data-bare]::before,.dpt-cc[data-bare]>.dpt-cc-head,.dpt-cc[data-bare]>.dpt-tb-meter{display:none}
.dpt-cc[data-bare]>.dpt-cc-body{padding-top:10px}
.dpt-cc[data-bare]>.dpt-cc-foot{position:sticky;bottom:0;z-index:1;background:var(--dsw-alias-bg-base,#fff)}
@media (max-width:520px){.dpt-cc-donut svg{width:88px;height:88px}.dpt-cc-bar-label{max-width:96px}}`;
}
