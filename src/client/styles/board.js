export const boardCss = `
.dpt-board{display:flex;flex-direction:column;gap:8px}
.dpt-board-intro{margin:0}
.dpt-board-head-tools{display:inline-flex;align-items:center;gap:8px;min-width:0}
.dpt-board-refresh{flex:none;height:22px;padding:0 8px;border:.5px solid var(--dsw-alias-border-l3,#c9d0db);border-radius:11px;background:transparent;color:inherit;font:inherit;font-size:11px;cursor:pointer}
.dpt-board-refresh:hover{background:color-mix(in srgb,var(--dpt-accent) 8%,transparent)}
.dpt-board-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.dpt-board-stat{display:flex;flex-direction:column;min-width:0;padding:6px 8px;border:.5px solid var(--dsw-alias-border-l2,#d6dce6);border-radius:10px}
.dpt-board-stat-value{font-size:16px;font-weight:600;line-height:22px;white-space:nowrap}
.dpt-board-stat-label{font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-tertiary,#667085);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dpt-board [data-tone="warn"]{color:var(--dsw-alias-state-warn-primary,#b45309)}
.dpt-board [data-tone="ok"]{color:var(--dsw-alias-state-success-primary,#15803d)}
.dpt-board [data-tone="accent"]{color:var(--dpt-accent)}
.dpt-board-filters{display:flex;flex-wrap:wrap;gap:4px}
.dpt-board-filter{height:24px;padding:0 9px;border-radius:12px;border:.5px solid var(--dsw-alias-border-l3,#c9d0db);background:transparent;color:inherit;font:inherit;font-size:11px;cursor:pointer}
.dpt-board-filter[aria-selected="true"]{background:var(--dpt-accent);border-color:var(--dpt-accent);color:#fff}
.dpt-board-filter-count{opacity:.72}
.dpt-board-items{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.dpt-board-item{border:.5px solid var(--dsw-alias-border-l2,#d6dce6);border-radius:11px;padding:7px 10px;display:flex;flex-direction:column;gap:3px;min-width:0}
.dpt-board-item[data-status="claimed"]{border-color:color-mix(in srgb,#b45309 40%,transparent)}
.dpt-board-item[data-status="done"]{opacity:.82}
.dpt-board-item-head{display:flex;align-items:center;gap:6px;width:100%;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer;min-width:0}
.dpt-board-id{flex:none;font-family:var(--ds-font-family-code,ui-monospace,monospace);font-size:11px;color:var(--dsw-alias-label-tertiary,#667085)}
.dpt-board-item-title{flex:1;min-width:0;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dpt-board-status{flex:none;font-size:11px;padding:0 6px;border-radius:9px;background:color-mix(in srgb,currentColor 9%,transparent);white-space:nowrap}
.dpt-board-item-meta{display:flex;flex-wrap:wrap;gap:2px 10px;font-size:11px;color:var(--dsw-alias-label-tertiary,#667085)}
.dpt-board-detail{display:flex;flex-direction:column;gap:6px;margin-top:4px;padding-top:7px;border-top:.5px solid var(--dpt-line,#e3e7ee)}
.dpt-board-field h4{margin:0 0 2px;font-size:11.5px;font-weight:600;color:var(--dsw-alias-label-secondary,#4a5565)}
.dpt-board-field p{margin:0;font-size:12px;line-height:18px;white-space:pre-wrap;overflow-wrap:anywhere}
.dpt-board-timeline{margin:0;padding-left:16px;font-size:11.5px;line-height:17px;display:flex;flex-direction:column;gap:2px;overflow-wrap:anywhere}
.dpt-board-event{font-weight:500}
.dpt-board-event-text{white-space:pre-wrap;overflow-wrap:anywhere}
.dpt-board-empty{padding:12px;text-align:center;color:var(--dsw-alias-label-tertiary,#667085);font-size:12px}
.dpt-board-error{color:var(--dsw-alias-state-error-primary,#c4321f)}
.dpt-board button:focus-visible{outline:2px solid var(--dpt-accent,#3370ff);outline-offset:2px}
@container (max-width:320px){.dpt-board-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
@keyframes dpt-rise{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.dpt-card,.dpt-panel,.dpt-capsule,.dpt-agent-dot,.dpt-switch,.dpt-switch-thumb,.dpt-job,.dpt-agent{animation:none!important;transition:none!important}}
`;
