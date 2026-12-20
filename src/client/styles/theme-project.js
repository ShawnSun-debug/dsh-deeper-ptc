export function themeProject({ DARK }) {
  return `
.dpt-pv-polish{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dpt-pv-polish .dpt-seg{height:28px}
.dpt-pv-polishing{display:flex;align-items:center;gap:8px;margin:0;font-size:12px;color:var(--cc-ink-2)}
.dpt-pv-spinner{width:12px;height:12px;border-radius:50%;border:1.5px solid color-mix(in srgb,var(--cc-s1) 30%,transparent);border-top-color:var(--cc-s1);animation:dpt-spin .8s linear infinite}
.dpt-pv-editor[data-polishing] .dpt-pv-textarea{opacity:.65}
.dpt-pv-review{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border-radius:10px;border:.5px solid color-mix(in srgb,var(--cc-s1) 35%,var(--cc-line));background:color-mix(in srgb,var(--cc-s1) 4%,var(--cc-raised))}
.dpt-pv-review-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.dpt-pv-review-title{font-size:12.5px;font-weight:600}
.dpt-pv-review .dpt-pv-item{grid-template-columns:34px minmax(0,1fr) auto}
.dpt-pv-note{font-size:11.5px;line-height:16px;color:var(--cc-ink-3)}
.dpt-pv-take{flex:none;align-self:center}
.dpt-pv-take .dpt-seg-btn{padding:0 8px;font-size:11.5px}
.dpt-cc-pill[data-phase="archived"]{background:transparent;color:var(--cc-ink-3);padding:0}
.dpt-cc-pill[data-phase="archived"]::before{display:none}
.dpt-cc-pill[data-phase="question"]{color:var(--cc-s1);background:color-mix(in srgb,var(--cc-s1) 10%,transparent)}
.dpt-cc-pill[data-phase="question"]::before{animation:dpt-pulse 1.6s ease-in-out infinite}
.dpt-cc[data-archived]{background:transparent;border-style:dashed;border-color:var(--cc-line);animation:none}
.dpt-cc[data-archived]::before{opacity:.35}
.dpt-cc[data-archived] .dpt-cc-icon{background:var(--cc-track);color:var(--cc-ink-3)}
.dpt-cc[data-archived] .dpt-cc-option:not([aria-checked="true"]){opacity:.45}
.dpt-cc[data-archived] :is(.dpt-cc-option,.dpt-cc-input){cursor:default}
.dpt-cc-stub{align-self:flex-start;grid-column:1/-1;display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border:.5px dashed var(--cc-line,#e3e7ee);border-radius:999px;background:transparent;color:var(--dsw-alias-label-tertiary,#667085);font:inherit;font-size:11.5px;cursor:pointer}
.dpt-cc-stub:hover{color:var(--dsw-alias-label-primary,#101828)}
.dpt-cc-stub::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.5}
.dpt-cc-stub-open{grid-column:1/-1;display:flex;flex-direction:column;gap:6px}
.dpt-cq{--cc-accent:var(--cc-s1)}
.dpt-cq .dpt-cq-icon{background:color-mix(in srgb,var(--cc-accent) 12%,transparent);color:var(--cc-accent)}
.dpt-cq-kicker,.dpt-cc-kicker{font-size:11px;line-height:15px;font-weight:600;letter-spacing:.04em;color:var(--cc-accent)}
.dpt-cc[data-archived] .dpt-cc-kicker{color:var(--cc-ink-3)}
.dpt-cq[data-answered] .dpt-cq-kicker,.dpt-cq[data-archived] .dpt-cq-kicker{color:var(--cc-ink-3)}
.dpt-cq-list{margin:0;padding:6px 14px 12px;list-style:none;display:flex;flex-direction:column;gap:14px}
.dpt-cq-item{display:flex;flex-direction:column;gap:8px}
.dpt-cq-prompt{margin:0;display:flex;align-items:baseline;gap:8px;font-size:13px;line-height:20px;font-weight:500}
.dpt-cq-num{flex:none;display:inline-grid;place-items:center;width:18px;height:18px;border-radius:50%;background:var(--cc-track);color:var(--cc-ink-2);font-size:11px;font-weight:600;font-variant-numeric:tabular-nums}
.dpt-cq-optional{font-size:11px;font-weight:400;color:var(--cc-ink-3)}
.dpt-cq-text{box-sizing:border-box;width:100%;min-height:52px;padding:8px 10px;border-radius:8px;border:.5px solid var(--dsw-alias-border-l3,#c9d0db);background:var(--cc-raised);color:var(--cc-ink);font:inherit;font-size:13px;line-height:19px;resize:vertical}
.dpt-cq-text:focus{outline:2px solid color-mix(in srgb,var(--cc-s1) 55%,transparent);outline-offset:0;border-color:var(--cc-s1)}
.dpt-cq-answer{margin:0;padding-left:26px;font-size:13px;line-height:20px;color:var(--cc-ink-2);white-space:pre-wrap;overflow-wrap:anywhere}
.dpt-cq .dpt-cc-tags{padding-left:26px}
.dpt-tb-manage>summary,.dpt-skills>summary{cursor:pointer}
.dpt-tb-manage>summary{font-size:12px;padding:4px 8px}
.dpt-cc[data-readonly] .dpt-cc-body{padding-bottom:10px}
.dpt-tb{--cc-accent:var(--cc-s3)}
.dpt-tb-body{display:flex;flex-direction:column;gap:10px;padding:6px 14px 10px}
.dpt-tb-group{display:flex;flex-direction:column;gap:4px}
.dpt-tb-group-label{font-size:11px;line-height:15px;font-weight:600;letter-spacing:.04em;color:var(--cc-ink-3)}
.dpt-tb-items{display:flex;flex-direction:column;gap:2px;margin:0;padding:0;list-style:none}
.dpt-tb-item{display:grid;grid-template-columns:28px minmax(0,1fr) auto;align-items:baseline;column-gap:8px;padding:5px 8px;border-radius:8px;background:var(--cc-raised)}
.dpt-tb-item[data-check]{grid-template-columns:16px 28px minmax(0,1fr) auto}
.dpt-tb-id{font-size:11px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--cc-ink-3)}
.dpt-tb-main{display:flex;flex-direction:column;gap:1px;min-width:0}
.dpt-tb-text{overflow-wrap:anywhere}
.dpt-tb-item[data-status="done"] .dpt-tb-text{color:var(--cc-ink-3);text-decoration:line-through;text-decoration-color:color-mix(in srgb,var(--cc-ink-3) 60%,transparent)}
.dpt-tb-quote{font-size:11.5px;line-height:16px;color:var(--cc-ink-3);overflow-wrap:anywhere}
.dpt-tb-basis{font-size:11px;line-height:18px;padding:0 6px;border-radius:999px;background:var(--cc-track);color:var(--cc-ink-2);white-space:nowrap}
.dpt-tb-tools{display:flex;flex-wrap:wrap;gap:12px;padding-top:2px}
.dpt-tb .dpt-pv-link[data-danger]:hover{color:var(--cc-bad)}
.dpt-tb-edit{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.dpt-tb-edit .dpt-cc-input{flex:1;min-width:140px}
.dpt-tb-select{flex:0 0 auto!important;min-width:0!important}
.dpt-tb-msgs{display:flex;flex-direction:column;gap:6px;margin:2px 0 0;padding:8px 0 0;border-top:.5px solid var(--cc-line);list-style:none}
.dpt-tb-msg{display:flex;flex-direction:column;gap:4px}
.dpt-tb-msg-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:12px;color:var(--cc-ink-2)}
.dpt-tb-msg-cover{color:var(--cc-ink-3);font-variant-numeric:tabular-nums}
.dpt-tb-unfiled{display:flex;flex-wrap:wrap;gap:4px 6px;align-items:baseline}
.dpt-tb-unfiled-label{font-size:11px;font-weight:600;color:color-mix(in srgb,var(--cc-warn) 60%,var(--cc-ink))}
.dpt-tb-frag{font-size:12px;line-height:18px;padding:0 6px;border-radius:6px;background:color-mix(in srgb,var(--cc-warn) 12%,transparent);overflow-wrap:anywhere}
.dpt-tb-status{padding:0 14px}
.dpt-tb[data-compact]{margin-top:6px;animation:none}
@keyframes dpt-pulse{50%{opacity:.25}}
.dpt-cc-body{display:flex;flex-direction:column;gap:12px;padding:8px 14px 12px}
.dpt-cc-cap{display:flex;justify-content:space-between;gap:8px;margin:0 0 6px;font-size:11.5px;line-height:16px;color:var(--cc-ink-3)}
.dpt-cc-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:8px}
.dpt-cc-stat{display:flex;flex-direction:column;gap:2px;min-width:0;padding:10px 12px;border-radius:10px;background:var(--cc-raised);border:.5px solid var(--cc-line);box-shadow:inset 2px 0 0 var(--cc-tone,transparent)}
.dpt-cc-stat[data-tone="success"]{--cc-tone:var(--cc-good)}.dpt-cc-stat[data-tone="warn"]{--cc-tone:var(--cc-warn)}.dpt-cc-stat[data-tone="danger"]{--cc-tone:var(--cc-bad)}
.dpt-cc-stat-label{font-size:11.5px;line-height:16px;color:var(--cc-ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dpt-cc-stat-value{font-size:20px;line-height:26px;font-weight:600;letter-spacing:-.01em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.dpt-cc-stat-foot{display:flex;flex-wrap:wrap;gap:6px;align-items:baseline;font-size:11.5px;line-height:16px;color:var(--cc-ink-3)}
.dpt-cc-delta{font-weight:500;color:var(--cc-ink-2)}
.dpt-cc-delta[data-tone="success"]{color:var(--cc-good)}.dpt-cc-delta[data-tone="danger"]{color:var(--cc-bad)}
.dpt-cc-rows{display:grid;grid-template-columns:minmax(64px,max-content) 1fr;gap:4px 14px;margin:0}
.dpt-cc-rows>dt{color:var(--cc-ink-3);font-size:12.5px}.dpt-cc-rows>dd{margin:0;min-width:0;overflow-wrap:anywhere;font-size:12.5px}
.dpt-cc-meter+.dpt-cc-meter{margin-top:8px}
.dpt-cc-meter-head{display:flex;justify-content:space-between;gap:8px;font-size:12px;line-height:18px;margin-bottom:4px}
.dpt-cc-meter-head>span:last-child{color:var(--cc-ink-2);font-variant-numeric:tabular-nums}
.dpt-cc-track{position:relative;height:6px;border-radius:999px;background:var(--cc-track);overflow:hidden}
.dpt-cc-fill{position:absolute;inset:0 auto 0 0;border-radius:inherit;background:var(--cc-fill,var(--cc-s1));transform-origin:left;animation:dpt-grow 520ms var(--dpt-ease,ease) both}
.dpt-cc [data-tone="success"]{--cc-fill:var(--cc-good)}.dpt-cc [data-tone="warn"]{--cc-fill:var(--cc-warn)}.dpt-cc [data-tone="danger"]{--cc-fill:var(--cc-bad)}.dpt-cc [data-tone="neutral"]{--cc-fill:color-mix(in srgb,var(--cc-ink) 38%,transparent)}
@keyframes dpt-grow{from{transform:scaleX(0)}}
.dpt-cc-bars{display:grid;grid-template-columns:minmax(56px,max-content) 1fr max-content;gap:6px 10px;align-items:center;margin:0;padding:0;list-style:none}
.dpt-cc-bars>li{display:contents}
.dpt-cc-bar-label{font-size:12px;color:var(--cc-ink-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:160px}
.dpt-cc-bar-track{position:relative;height:14px}
.dpt-cc-bar{position:absolute;inset:0 auto 0 0;min-width:3px;border-radius:2px 4px 4px 2px;background:var(--cc-fill,var(--cc-s1));transform-origin:left;animation:dpt-grow 520ms var(--dpt-ease,ease) both;transition:filter 120ms}
.dpt-cc-bars>li:hover .dpt-cc-bar{filter:brightness(1.12)}
.dpt-cc-bars>li:hover .dpt-cc-bar-label{color:var(--cc-ink)}
.dpt-cc-bar-value{font-size:12px;color:var(--cc-ink);font-variant-numeric:tabular-nums;text-align:right}
.dpt-cc-chart{position:relative}
.dpt-cc-chart svg{display:block;width:100%;height:96px;overflow:visible}
.dpt-cc-grid{stroke:var(--cc-line);stroke-width:1;vector-effect:non-scaling-stroke}
.dpt-cc-line{fill:none;stroke:var(--cc-s1);stroke-width:2;stroke-linejoin:round;stroke-linecap:round;vector-effect:non-scaling-stroke}
.dpt-cc-area{fill:var(--cc-s1);opacity:.1}
.dpt-cc-cross{stroke:var(--cc-ink-3);stroke-width:1;stroke-dasharray:2 3;vector-effect:non-scaling-stroke}
.dpt-cc-dot{position:absolute;width:8px;height:8px;margin:-4px 0 0 -4px;border-radius:50%;background:var(--cc-s1);box-shadow:0 0 0 2px var(--cc-surface);pointer-events:none}
.dpt-cc-axis{display:flex;justify-content:space-between;margin-top:4px;font-size:11px;line-height:14px;color:var(--cc-ink-3)}
.dpt-cc-tip{position:absolute;z-index:2;transform:translate(-50%,calc(-100% - 10px));padding:4px 8px;border-radius:6px;background:var(--cc-ink);color:var(--cc-surface);font-size:11.5px;line-height:16px;white-space:nowrap;pointer-events:none;box-shadow:0 4px 14px rgba(0,0,0,.18)}
.dpt-cc-donut{display:flex;align-items:center;gap:16px;flex-wrap:wrap}
.dpt-cc-donut svg{flex:none;width:104px;height:104px}
.dpt-cc-seg{fill:none;stroke-width:14;transition:stroke-width 140ms var(--dpt-ease,ease),opacity 140ms}
.dpt-cc-donut[data-hover] .dpt-cc-seg{opacity:.35}.dpt-cc-donut .dpt-cc-seg[data-on]{opacity:1;stroke-width:17}
.dpt-cc-total{font-size:16px;font-weight:600;fill:var(--cc-ink)}.dpt-cc-total-sub{font-size:9px;fill:var(--cc-ink-3)}
.dpt-cc-legend{flex:1;min-width:150px;display:flex;flex-direction:column;gap:3px;margin:0;padding:0;list-style:none}
.dpt-cc-legend>li{display:grid;grid-template-columns:10px 1fr max-content max-content;gap:8px;align-items:center;padding:2px 6px;margin:0 -6px;border-radius:6px;font-size:12px;cursor:default}
.dpt-cc-legend>li[data-on]{background:var(--cc-track)}
.dpt-cc-swatch{width:10px;height:10px;border-radius:3px}
.dpt-cc-legend .dpt-cc-pct{min-width:38px;text-align:right;color:var(--cc-ink-3);font-variant-numeric:tabular-nums}
.dpt-cc-steps{margin:0;padding:0;list-style:none;display:flex;flex-direction:column}
.dpt-cc-step{position:relative;display:grid;grid-template-columns:18px 1fr;gap:10px;padding-bottom:10px}
.dpt-cc-step:last-child{padding-bottom:0}
.dpt-cc-step:not(:last-child)::after{content:"";position:absolute;left:8.5px;top:20px;bottom:2px;width:1px;background:var(--cc-line)}
.dpt-cc-step[data-state="done"]:not(:last-child)::after{background:color-mix(in srgb,var(--cc-good) 45%,var(--cc-line))}
.dpt-cc-mark{display:grid;place-items:center;width:18px;height:18px;margin-top:1px;border-radius:50%;box-sizing:border-box;border:1.5px dashed color-mix(in srgb,var(--cc-ink-3) 70%,transparent);color:#fff}
:is([data-state="done"],[data-state="failed"],[data-state="active"])>.dpt-cc-mark{border-style:solid}
[data-state="done"]>.dpt-cc-mark{border-color:var(--cc-good);background:var(--cc-good)}
[data-state="failed"]>.dpt-cc-mark{border-color:var(--cc-bad);background:var(--cc-bad)}
[data-state="active"]>.dpt-cc-mark{border-color:var(--cc-s1);box-shadow:0 0 0 3px color-mix(in srgb,var(--cc-s1) 18%,transparent)}
[data-state="active"]>.dpt-cc-mark::after{content:"";width:6px;height:6px;border-radius:50%;background:var(--cc-s1);animation:dpt-pulse 1.4s ease-in-out infinite}
.dpt-cc-step-text{display:flex;flex-wrap:wrap;gap:2px 8px;align-items:baseline;min-width:0}
.dpt-cc-step-label{font-size:12.5px}[data-state="todo"] .dpt-cc-step-label{color:var(--cc-ink-2)}[data-state="active"] .dpt-cc-step-label{font-weight:600}
.dpt-cc-step-value{font-size:11.5px;color:var(--cc-ink-3)}
.dpt-cc-table-wrap{overflow-x:auto;border:.5px solid var(--cc-line);border-radius:10px;background:var(--cc-raised)}
.dpt-cc-table{width:100%;border-collapse:collapse;font-size:12.5px;line-height:18px}
.dpt-cc-table th{text-align:left;font-weight:500;font-size:11.5px;color:var(--cc-ink-3);padding:7px 10px;border-bottom:.5px solid var(--cc-line);white-space:nowrap}
.dpt-cc-table td{padding:7px 10px;border-bottom:.5px solid var(--cc-line);font-variant-numeric:tabular-nums}
.dpt-cc-table tr:last-child td{border-bottom:0}.dpt-cc-table tbody tr:hover td{background:var(--cc-track)}
.dpt-cc-table td:first-child{font-weight:500}
.dpt-explorer,.dpt-explore-view{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;min-width:0}
.dpt-explore-tabs{display:flex;flex-wrap:wrap;gap:4px;padding:4px;border-radius:12px;background:var(--cc-track)}
.dpt-explore-tabs button,.dpt-explorer th button{appearance:none;cursor:pointer;border:none;background:none;color:var(--cc-ink-2);font:inherit}
.dpt-explore-tabs button{flex:1 1 auto;min-width:0;padding:7px 10px;border-radius:9px;overflow-wrap:anywhere}
.dpt-explore-tabs button[aria-pressed="true"]{color:var(--cc-ink);background:var(--cc-raised);box-shadow:0 1px 4px #1020501a;font-weight:600}
.dpt-explore-tabs button:hover,.dpt-explorer th button:hover{color:var(--cc-ink);text-decoration:underline}
.dpt-explore-range{display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:10px 12px;background:var(--cc-raised);border-radius:10px;font-variant-numeric:tabular-nums}
.dpt-explore-range input{flex:1 1 95px;min-width:0;accent-color:var(--cc-accent)}
.dpt-explorer .dpt-cc-input{margin-bottom:8px;width:100%;box-sizing:border-box}
.dpt-explorer th button{padding:2px 0;text-align:left}
@media (prefers-reduced-motion:no-preference){.dpt-explore-view{animation:dpt-rise 160ms ease-out both}}
@media (pointer:coarse){.dpt-explore-tabs button,.dpt-explorer th button,.dpt-explore-range input{min-height:42px}}
.dpt-cc-tags{display:flex;flex-wrap:wrap;gap:6px}
.dpt-cc-tag{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 9px;border-radius:999px;border:.5px solid var(--cc-line);background:var(--cc-raised);font-size:11.5px;color:var(--cc-ink-2)}
.dpt-cc-tag[data-tone]::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--cc-fill)}
.dpt-cc-text{margin:0;font-size:13px;line-height:20px;color:var(--cc-ink-2)}
.dpt-cc-callout{--cc-fill:var(--cc-s1);display:grid;grid-template-columns:16px 1fr;gap:9px;align-items:start;padding:9px 12px;border-radius:10px;background:color-mix(in srgb,var(--cc-fill) 10%,transparent);border:.5px solid color-mix(in srgb,var(--cc-fill) 28%,transparent);font-size:12.5px;line-height:19px}
.dpt-cc-callout>svg{margin-top:2px;color:var(--cc-fill)}
.dpt-cc-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:8px 14px 10px;border-top:.5px solid var(--cc-line);font-size:11.5px;line-height:16px;color:var(--cc-ink-3)}
.dpt-direct{box-sizing:border-box;margin:0;padding:6px 14px 10px;font-size:12px;line-height:16px;color:var(--dsw-alias-label-tertiary,#667085);overflow-wrap:anywhere}
.dpt-cc-note{flex:1;min-width:140px;margin:0;overflow-wrap:anywhere}
.dpt-cc-actions{display:flex;gap:6px;margin-left:auto;flex-wrap:wrap;justify-content:flex-end}
.dpt-cc-btn{height:28px;padding:0 12px;border-radius:8px;border:.5px solid var(--dsw-alias-border-l3,#c9d0db);background:var(--cc-raised);color:var(--cc-ink);font:inherit;font-size:12px;font-weight:500;cursor:pointer;transition:background-color 120ms var(--dpt-ease,ease),opacity 120ms}
.dpt-cc-btn:hover:not(:disabled){background:var(--cc-track)}
.dpt-cc-btn[data-primary]{border-color:transparent;background:var(--cc-ink);color:var(--cc-surface)}
.dpt-cc-btn[data-primary]:hover:not(:disabled){background:color-mix(in srgb,var(--cc-ink) 86%,var(--cc-surface))}
.dpt-cc-btn[data-ghost]{border-color:transparent;background:transparent;color:var(--cc-ink-3)}
.dpt-cc-btn:disabled{opacity:.5;cursor:default}
.dpt-cc-btn:focus-visible{outline:2px solid var(--cc-s1);outline-offset:1px}
.dpt-cc-close{flex:none;display:grid;place-items:center;width:26px;height:26px;margin:-2px -6px 0 0;padding:0;border:0;border-radius:7px;background:transparent;color:var(--cc-ink-3);cursor:pointer;opacity:.7;transition:opacity 120ms,background-color 120ms}
.dpt-cc:hover .dpt-cc-close,.dpt-cc-close:focus-visible{opacity:1}.dpt-cc-close:hover:not(:disabled){background:var(--cc-track);color:var(--cc-ink)}.dpt-cc-close:focus-visible{outline:2px solid var(--cc-s1);outline-offset:1px}.dpt-cc-close:disabled{cursor:default}
.dpt-cc-options{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}
.dpt-cc-option{display:flex;align-items:flex-start;gap:9px;min-width:0;padding:9px 11px;border-radius:10px;border:.5px solid var(--cc-line);background:var(--cc-raised);color:var(--cc-ink);font:inherit;text-align:left;cursor:pointer;transition:border-color 120ms,background-color 120ms,box-shadow 120ms}
.dpt-cc-option:hover:not(:disabled){border-color:color-mix(in srgb,var(--cc-s1) 45%,var(--cc-line))}
.dpt-cc-option[aria-checked="true"]{border-color:var(--cc-s1);background:color-mix(in srgb,var(--cc-s1) 8%,var(--cc-raised));box-shadow:0 0 0 1px var(--cc-s1) inset}
.dpt-cc-option:disabled{cursor:default;opacity:.7}
.dpt-cc-option:focus-visible{outline:2px solid var(--cc-s1);outline-offset:1px}
.dpt-cc-option-mark{flex:none;width:14px;height:14px;margin-top:3px;box-sizing:border-box;border-radius:50%;border:1.5px solid var(--cc-ink-3);display:grid;place-items:center}
.dpt-cc-option[data-multiple] .dpt-cc-option-mark{border-radius:4px}
.dpt-cc-option[aria-checked="true"] .dpt-cc-option-mark{border-color:var(--cc-s1);background:var(--cc-s1);box-shadow:inset 0 0 0 2px var(--cc-raised)}
.dpt-cc-option[data-multiple][aria-checked="true"] .dpt-cc-option-mark{box-shadow:none;background:var(--cc-s1) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='m3.5 8.3 3 3 6-6.3' fill='none' stroke='white' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/10px no-repeat}
.dpt-cc-option-text{display:flex;flex-direction:column;min-width:0}
.dpt-cc-option-label{font-size:12.5px;line-height:18px;font-weight:500;overflow-wrap:anywhere}
.dpt-cc-option-hint{font-size:11.5px;line-height:16px;color:var(--cc-ink-3)}
.dpt-cc-field{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.dpt-cc-field>label{font-size:12.5px;color:var(--cc-ink-2)}
.dpt-cc-input-wrap{display:inline-flex;align-items:center;gap:6px}
.dpt-cc-input{height:30px;box-sizing:border-box;padding:0 10px;border-radius:8px;border:.5px solid var(--dsw-alias-border-l3,#c9d0db);background:var(--cc-raised);color:var(--cc-ink);font:inherit;font-size:13px;font-variant-numeric:tabular-nums;color-scheme:light dark}
.dpt-cc-input:focus{outline:2px solid color-mix(in srgb,var(--cc-s1) 60%,transparent);outline-offset:0;border-color:var(--cc-s1)}
.dpt-cc-input:disabled{opacity:.6}
.dpt-cc-input-unit{font-size:12px;color:var(--cc-ink-3)}
.dpt-cc-btn[data-danger]{color:var(--cc-bad);border-color:color-mix(in srgb,var(--cc-bad) 40%,transparent)}
.dpt-cc-btn[data-danger]:hover:not(:disabled){background:color-mix(in srgb,var(--cc-bad) 10%,transparent)}
.dpt-cards{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;box-sizing:border-box;width:100%;margin:4px 0 6px;container-type:inline-size}
.dpt-cards>.dpt-cc{grid-column:span 6;display:flex;flex-direction:column}
.dpt-cards>.dpt-cc[data-size="half"]{grid-column:span 3}
.dpt-cards>.dpt-cc[data-size="third"]{grid-column:span 2}
.dpt-cc>.dpt-cc-body{flex:1}
.dpt-cc[data-size="third"] .dpt-cc-stats{grid-template-columns:repeat(auto-fit,minmax(76px,1fr));gap:6px}
.dpt-cc[data-size="third"] .dpt-cc-stat{padding:8px 10px}
.dpt-cc[data-size="third"] .dpt-cc-stat-value{font-size:18px;line-height:24px}
@container (max-width:620px){.dpt-cards>.dpt-cc[data-size="third"]{grid-column:span 3}}
@container (max-width:579px){.dpt-cards>.dpt-cc[data-size]{grid-column:span 6}}
.dpt-pv{--cc-surface:var(--dsw-static-neutral-50,#f8f9fb);--cc-raised:var(--dsw-alias-bg-base,#fff);--cc-line:var(--dsw-alias-border-l1,#e6e9ef);--cc-ink:var(--dsw-alias-label-primary,#101828);--cc-ink-2:var(--dsw-alias-label-secondary,#4a5565);--cc-ink-3:var(--dsw-alias-label-tertiary,#667085);--cc-track:color-mix(in srgb,var(--cc-ink) 7%,transparent);--cc-s1:#2a78d6;--cc-good:#0ca30c;--cc-warn:#c98500;--cc-bad:#d03b3b;box-sizing:border-box;width:100%;align-self:stretch;flex:1 1 auto;min-height:0;overflow:auto;max-width:920px;margin:0 auto;padding:20px 20px 40px;color:var(--cc-ink);font-size:13px;line-height:20px;container-type:inline-size}
${DARK} .dpt-pv{--cc-surface:var(--dsw-static-neutral-850,#1b1f27);--cc-raised:color-mix(in srgb,#fff 4%,var(--cc-surface));--cc-track:color-mix(in srgb,#fff 9%,transparent);--cc-s1:#3987e5}
.dpt-pv-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap}
.dpt-pv-title{margin:0;font-size:18px;line-height:26px;font-weight:600;letter-spacing:-.01em}
.dpt-pv-sub{margin:2px 0 0;font-size:12px;color:var(--cc-ink-3);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.dpt-pv-intro{margin:10px 0 0;max-width:640px;font-size:12.5px;line-height:19px;color:var(--cc-ink-2)}
.dpt-pv-warn{margin:10px 0 0;font-size:12px;color:var(--cc-warn)}
.dpt-pv-group{margin-top:22px;display:flex;flex-direction:column;gap:10px}
.dpt-pv-tally{font-weight:400;color:var(--cc-ink-3);font-variant-numeric:tabular-nums}
.dpt-pv-cats{display:flex;flex-wrap:wrap;gap:6px}
.dpt-pv-cat{height:24px;padding:0 10px;border-radius:999px;border:.5px solid var(--cc-line);background:var(--cc-raised);color:var(--cc-ink-2);font:inherit;font-size:11.5px;cursor:pointer}
.dpt-pv-cat[aria-checked="true"]{border-color:var(--cc-s1);color:var(--cc-ink);box-shadow:0 0 0 .5px var(--cc-s1) inset}
.dpt-pv-cat:focus-visible{outline:2px solid var(--cc-s1);outline-offset:1px}
.dpt-pv-group-title{display:flex;align-items:center;gap:8px;margin:0;font-size:12px;font-weight:600;letter-spacing:.02em;color:var(--cc-ink-2)}
.dpt-pv-count{display:inline-grid;place-items:center;min-width:18px;height:18px;padding:0 5px;box-sizing:border-box;border-radius:999px;background:var(--cc-s1);color:#fff;font-size:11px}
.dpt-pv-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-items:start}
@container (max-width:640px){.dpt-pv-grid{grid-template-columns:minmax(0,1fr)}}
.dpt-pv-card:not(.dpt-cc),.dpt-pv-proposal{box-sizing:border-box;display:flex;flex-direction:column;gap:10px;padding:14px 16px;border:.5px solid var(--dsw-alias-border-l2,#d9dee7);border-radius:12px;background:var(--cc-surface)}
.dpt-pv-proposal{background:var(--cc-raised);border-color:color-mix(in srgb,var(--cc-s1) 40%,var(--cc-line))}
.dpt-pv-card[data-kind="features"],.dpt-pv-card[data-kind="requirements"]{background:var(--cc-raised)}
.dpt-pv-grid>.dpt-pv-card:only-child{grid-column:1/-1}
.dpt-pv-card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.dpt-pv-card-titles{display:flex;flex-direction:column;gap:1px;min-width:0}
.dpt-pv-card-title{font-size:14px;font-weight:600;line-height:20px;overflow-wrap:anywhere}
.dpt-pv-meta{font-size:11.5px;line-height:16px;color:var(--cc-ink-3)}
.dpt-pv-card-actions{display:flex;gap:12px;flex:none}
.dpt-pv-link{padding:0;border:0;background:none;color:var(--cc-ink-3);font:inherit;font-size:12px;cursor:pointer}
.dpt-pv-link:hover{color:var(--cc-ink)}
.dpt-pv-link:focus-visible,.dpt-pv-add:focus-visible,.dpt-pv-version:focus-visible{outline:2px solid var(--cc-s1);outline-offset:2px;border-radius:4px}
.dpt-pv-items{margin:0;padding:0;list-style:none;display:flex;flex-direction:column}
.dpt-pv-item{display:grid;grid-template-columns:34px minmax(0,1fr) auto;gap:8px;align-items:start;padding:6px 0;border-top:.5px solid var(--cc-line)}
.dpt-pv-item:first-child{border-top:0;padding-top:0}
.dpt-pv-item .dpt-pv-link{opacity:0;transition:opacity 120ms}
.dpt-pv-item:hover .dpt-pv-link,.dpt-pv-item .dpt-pv-link:focus-visible{opacity:1}
.dpt-pv-id{padding-top:1px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;line-height:19px;color:var(--cc-ink-3)}
.dpt-pv-id[data-new]{color:var(--cc-s1)}
.dpt-pv-item-main{display:flex;flex-direction:column;gap:4px;min-width:0}
.dpt-pv-item-text{font-size:13px;line-height:20px;overflow-wrap:anywhere}
.dpt-pv-item[data-status="superseded"] .dpt-pv-item-text,.dpt-pv-item[data-status="done"] .dpt-pv-item-text{color:var(--cc-ink-3)}
.dpt-pv-status{align-self:flex-start;padding:0 7px;border-radius:999px;background:var(--cc-track);font-size:11px;line-height:18px;color:var(--cc-ink-2)}
.dpt-pv-item[data-diff="added"]{box-shadow:inset 2px 0 0 var(--cc-good)}
.dpt-pv-item[data-diff="changed"]{box-shadow:inset 2px 0 0 var(--cc-s1)}
.dpt-pv-item[data-diff="removed"]{box-shadow:inset 2px 0 0 var(--cc-bad)}
.dpt-pv-item[data-diff] .dpt-pv-id{padding-left:8px}
.dpt-pv-item[data-diff="removed"] .dpt-pv-item-text,.dpt-pv-old{color:var(--cc-ink-3);text-decoration:line-through;text-decoration-color:color-mix(in srgb,var(--cc-bad) 60%,transparent)}
.dpt-pv-old{font-size:12px;line-height:18px}
.dpt-pv-ask{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.dpt-pv-ask .dpt-cc-input{flex:1;min-width:160px}
.dpt-pv-editor{display:flex;flex-direction:column;gap:10px}
.dpt-pv-title-input{width:100%;font-weight:600}
.dpt-pv-textarea{box-sizing:border-box;width:100%;min-height:30px;padding:5px 9px;border-radius:8px;border:.5px solid var(--dsw-alias-border-l3,#c9d0db);background:var(--cc-raised);color:var(--cc-ink);font:inherit;font-size:13px;line-height:19px;resize:vertical}
.dpt-pv-textarea:focus{outline:2px solid color-mix(in srgb,var(--cc-s1) 55%,transparent);outline-offset:0;border-color:var(--cc-s1)}
.dpt-pv-editor .dpt-pv-item .dpt-pv-link{opacity:1;font-size:15px;line-height:28px}
.dpt-pv-add{align-self:flex-start;padding:4px 0;border:0;background:none;color:var(--cc-s1);font:inherit;font-size:12.5px;cursor:pointer}
.dpt-pv-editor-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-top:8px;border-top:.5px solid var(--cc-line)}
.dpt-pv-check{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--cc-ink-2);cursor:pointer}
.dpt-pv-check input{accent-color:var(--cc-s1)}
.dpt-pv-history{display:flex;flex-direction:column;gap:10px}
.dpt-pv-versions{display:flex;gap:6px;flex-wrap:wrap}
.dpt-pv-version{display:inline-flex;gap:6px;align-items:baseline;height:24px;padding:0 9px;border-radius:999px;border:.5px solid var(--cc-line);background:var(--cc-raised);color:var(--cc-ink-2);font:inherit;font-size:11.5px;cursor:pointer}
.dpt-pv-version span{color:var(--cc-ink-3)}
.dpt-pv-version[aria-selected="true"]{border-color:var(--cc-s1);color:var(--cc-ink)}
.dpt-pv-empty{margin-top:20px;padding:28px 24px;border:.5px dashed var(--dsw-alias-border-l3,#c9d0db);border-radius:12px;display:flex;flex-direction:column;align-items:flex-start;gap:4px}
.dpt-pv-empty .dpt-cc-actions{margin:12px 0 0}
.dpt-pv-empty-title{margin:0;font-size:14px;font-weight:600}
.dpt-pv-empty-line{margin:0;font-size:12.5px;color:var(--cc-ink-3)}
.dpt-pv .dpt-cc-actions{margin-left:0}
.dpt-sortable{position:relative;transition:opacity 120ms}
.dpt-sortable+.dpt-sortable>.dpt-side-section{border-top:1px solid var(--dpt-line)}
.dpt-sortable>.dpt-side-section>.dpt-side-label{padding-left:20px}
.dpt-sortable>.dpt-side-agents>.dpt-side-label{padding-left:24px}
.dpt-sortable[data-collapsed]>.dpt-side-section{padding-top:6px;padding-bottom:6px}
.dpt-sortable[data-collapsed]>.dpt-side-section>.dpt-side-label{margin-bottom:0}
.dpt-sortable[data-collapsed]>.dpt-side-section>:not(.dpt-side-label){display:none}
.dpt-sortable[data-dragging]{opacity:.45}
.dpt-sortable[data-dragging] .dpt-grip{cursor:grabbing;opacity:1}
.dpt-sortable[data-drop]::before{content:"";position:absolute;left:10px;right:10px;height:2px;border-radius:2px;background:var(--dpt-accent,#3370ff);z-index:2}
.dpt-sortable[data-drop="before"]::before{top:-1px}
.dpt-sortable[data-drop="after"]::before{bottom:-1px}
.dpt-grip{position:absolute;left:1px;top:9px;z-index:1;display:grid;place-items:center;width:12px;height:18px;padding:0;border:0;border-radius:3px;background:none;color:var(--dsw-alias-label-tertiary,#667085);cursor:grab;opacity:.22;touch-action:none;transition:opacity 120ms,background-color 120ms}
.dpt-sortable[data-collapsed]>.dpt-grip{top:7px}
.dpt-sortable:hover>.dpt-grip,.dpt-grip:focus-visible{opacity:.85}
.dpt-grip:hover{opacity:1;background:var(--dpt-hover-bg,rgba(16,24,40,.05))}
.dpt-grip:active{cursor:grabbing}
.dpt-grip:focus-visible,.dpt-fold-btn:focus-visible{outline:2px solid var(--dpt-accent,#3370ff);outline-offset:1px}
.dpt-fold-btn{position:absolute;left:13px;top:9px;z-index:1;display:grid;place-items:center;width:16px;height:18px;padding:0;border:0;border-radius:3px;background:none;color:var(--dsw-alias-label-tertiary,#667085);cursor:pointer;transition:color 120ms,background-color 120ms}
.dpt-sortable[data-collapsed]>.dpt-fold-btn{top:7px}
.dpt-fold-btn:hover{color:var(--dsw-alias-label-primary,#101828);background:var(--dpt-hover-bg,rgba(16,24,40,.05))}
.dpt-fold-btn svg{transition:transform 150ms var(--dpt-ease,ease)}
.dpt-sortable[data-collapsed]>.dpt-fold-btn svg{transform:rotate(-90deg)}
.dpt-panel-foot{display:flex;justify-content:center;padding:8px 12px 4px;border-top:1px solid var(--dpt-line);font-size:11px}
.dpt-cc-errors{margin:0;padding:8px 14px 10px;border-top:.5px solid var(--cc-line);font-size:12px;line-height:18px;color:var(--cc-bad);list-style:none}
.dpt-cc-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.dpt-cc[data-family="task"]{--cc-accent:var(--cc-s3)}
.dpt-cc[data-family="project"]{--cc-accent:var(--cc-s2)}
.dpt-cc[data-tone="neutral"]{--cc-accent:var(--cc-ink-3)}
.dpt-cc[data-family][data-tone="success"]{--cc-accent:var(--cc-good)}
button.dpt-cc-pill{border:0;font:inherit;font-size:11px;font-weight:500;cursor:pointer}
button.dpt-cc-pill:hover{color:var(--cc-ink)}
button.dpt-cc-pill:focus-visible{outline:2px solid var(--cc-s1);outline-offset:1px}
.dpt-cc-pill[data-phase="task"]{color:var(--cc-s3);background:color-mix(in srgb,var(--cc-s3) 12%,transparent)}
.dpt-tb-check{display:grid;place-items:center;align-self:center;width:15px;height:15px;padding:0;border-radius:4px;border:1.5px solid var(--cc-ink-3);background:transparent;color:#fff;cursor:pointer}
.dpt-tb-check[aria-checked="true"]{border-color:var(--cc-s3);background:var(--cc-s3)}
.dpt-tb-check:disabled{cursor:default;opacity:.6}
.dpt-tb-check:focus-visible,.dpt-tb-more:focus-visible{outline:2px solid var(--cc-s1);outline-offset:1px}
.dpt-tb-item[data-check] .dpt-tb-id{align-self:center}
.dpt-tb-tail{display:inline-flex;align-items:center;gap:4px}
.dpt-tb-more{width:22px;height:20px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--cc-ink-3);font:inherit;font-size:13px;line-height:20px;letter-spacing:1px;cursor:pointer;opacity:0;transition:opacity 120ms}
.dpt-tb-item:hover .dpt-tb-more,.dpt-tb-item:focus-within .dpt-tb-more,.dpt-tb-more[aria-expanded="true"]{opacity:1}
.dpt-tb-more:hover{background:var(--cc-track);color:var(--cc-ink)}
@media (hover:none){.dpt-tb-more{opacity:1}}
.dpt-tb-basis[data-chip="done"]{background:color-mix(in srgb,var(--cc-s3) 14%,transparent);color:var(--cc-s3)}
.dpt-tb-basis[data-chip="pending"]{background:color-mix(in srgb,var(--cc-s1) 12%,transparent);color:var(--cc-s1)}
.dpt-tb-basis[data-chip="inferred"]{background:color-mix(in srgb,var(--cc-warn) 16%,transparent);color:color-mix(in srgb,var(--cc-warn) 55%,var(--cc-ink))}
.dpt-tb-basis[data-chip="declined"]{background:var(--cc-track);color:var(--cc-ink-3)}
.dpt-tb-item[data-outcome="declined"] .dpt-tb-text{color:var(--cc-ink-3);text-decoration:line-through}
.dpt-tb-meter{display:block;height:4px;margin:6px 14px 0;border-radius:999px;background:var(--cc-track);overflow:hidden}
.dpt-tb-meter>span{display:block;height:100%;border-radius:inherit;background:var(--cc-s3);transition:width 220ms var(--dpt-ease,ease)}
.dpt-tb-prog{display:flex;gap:3px}
.dpt-tb-prog>i{flex:1;height:4px;border-radius:2px;background:var(--cc-track)}
.dpt-tb-prog>i[data-s="ok"]{background:var(--cc-s3)}.dpt-tb-prog>i[data-s="no"]{background:color-mix(in srgb,var(--cc-ink-3) 45%,transparent)}
.dpt-tb-prog>i[data-s="now"]{background:var(--cc-s1)}.dpt-tb-prog>i[data-s="back"]{background:var(--cc-warn)}
.dpt-tb-focus{display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:12px;background:var(--cc-raised);border:.5px solid color-mix(in srgb,var(--cc-s1) 40%,var(--cc-line))}
.dpt-tb-focus-meta{font-size:11.5px;line-height:16px;color:var(--cc-ink-3)}
.dpt-tb-quote-block{margin:0;padding-left:10px;border-left:2px solid var(--cc-line);font-size:12px;line-height:18px;color:var(--cc-ink-3);overflow-wrap:anywhere}
.dpt-tb-focus-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-top:2px;font-size:11.5px;line-height:16px;color:var(--cc-ink-3)}
.dpt-tb-chips{flex-direction:row;flex-wrap:wrap;gap:6px;padding-top:2px}
.dpt-tb-chips .dpt-cc-tag{display:inline-block;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:21px}
.dpt-tb-sources>summary{cursor:pointer;font-size:11.5px;line-height:18px;color:var(--cc-ink-3)}
.dpt-tb-sources[open]>summary{margin-bottom:6px}
.dpt-tb-sources .dpt-tb-msgs{border-top:0;padding-top:0}
.dpt-cards>.dpt-cc-stub,.dpt-cc-stub{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dpt-cc.dpt-pv-card .dpt-cc-body{gap:8px}
.dpt-cc.dpt-pv-card .dpt-pv-card-actions{margin-left:auto;padding-top:3px}
.dpt-cc.dpt-pv-editing{padding:14px 16px;gap:10px}
.dpt-cc.dpt-pv-editing::before{display:none}
.dpt-pv-single{grid-template-columns:minmax(0,1fr)}
.dpt-pv-status[data-state="done"]{background:color-mix(in srgb,var(--cc-good) 13%,transparent);color:var(--cc-good)}
.dpt-pv-item[data-status="dropped"] .dpt-pv-item-text{color:var(--cc-ink-3)}
.dpt-pv-group>.dpt-tb{margin-top:0}`;
}
