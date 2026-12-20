export const capsuleCss = `
.dpt-capsule-row{display:flex;flex-direction:column;align-items:flex-end;padding:4px 2px 0}
.dpt-capsule{display:inline-flex;align-items:center;gap:8px;max-width:100%;height:26px;padding:0 11px;box-sizing:border-box;border-radius:999px;border:1px solid var(--dpt-line);background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#4a5565);font:inherit;font-size:12px;cursor:pointer;transition:border-color 120ms,color 120ms}
.dpt-capsule>span:last-child{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dpt-capsule:hover,.dpt-capsule[aria-expanded="true"]{color:var(--dsw-alias-label-primary,#101828);border-color:color-mix(in srgb,var(--dpt-accent) 40%,transparent)}
.dpt-capsule .dpt-agent-dot{margin-top:0}
.dpt-capsule-row>.dpt-panel{align-self:stretch}
.dpt-capsule-row:not([data-placement="dock"]){display:none}
.dpt-capsule[data-compact]{height:28px;max-width:200px;padding:0 10px;gap:6px;flex:none}
.dpt-sidecar{position:fixed;z-index:20;display:flex;flex-direction:column;box-sizing:border-box;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#101828);border-left:1px solid var(--dpt-line);overflow:hidden}
.dpt-sidecar[data-floating]{border:1px solid var(--dpt-border-strong,var(--dpt-line));border-radius:10px;box-shadow:0 8px 28px rgba(16,24,40,.14),0 2px 6px rgba(16,24,40,.06)}
.dpt-sidecar-head{display:flex;align-items:center;justify-content:space-between;min-height:36px;padding:6px 12px;border-bottom:1px solid var(--dpt-line);font-size:12.5px}
.dpt-sidecar-head h3{margin:0;font:inherit;font-weight:600}
.dpt-sidebar-panel{box-sizing:border-box;display:flex;flex-direction:column;height:100%;min-height:0;padding:0}
.dpt-sidebar-panel .dpt-panel{flex:1;height:auto;overflow:hidden}
.dpt-sidecar .dpt-panel{flex:1;height:auto;overflow:hidden}
.dpt-sidecar .dpt-side-body{padding-bottom:var(--dpt-inset-bottom,0px)}
.dpt-native-panel{min-width:0;outline-offset:2px}
.dpt-native-panel .dpt-panel{height:auto}
.dpt-native-panel .dpt-side-body{overflow:visible;padding:0}
.dpt-native-panel .dpt-side-section{padding:7px 8px 9px 12px}
.dpt-native-panel .dpt-side-label,.dpt-native-panel .dpt-access-head{flex-wrap:wrap;row-gap:4px}
.dpt-resize{position:absolute;left:0;top:0;bottom:0;z-index:1;width:6px;cursor:col-resize;touch-action:none;-webkit-app-region:no-drag;outline:none}
.dpt-resize::after{content:"";position:absolute;left:0;top:0;bottom:0;width:2px;background:transparent;transition:background-color 120ms}
.dpt-resize:hover::after,.dpt-resize:focus-visible::after,.dpt-resize[data-active]::after{background:color-mix(in srgb,var(--dpt-accent,#3370ff) 55%,transparent)}
body[data-dpt-resizing],body[data-dpt-resizing] *{cursor:col-resize!important;user-select:none!important}
[data-conversation-region="chat"][data-dpt-panel-open]{margin-right:var(--dpt-panel-width,280px)!important}
.dpt-tab-title{display:inline-flex;align-items:center;gap:6px}
.dpt-tab-title::before,.dpt-panel-mark::before{content:"";width:8px;height:8px;border-radius:50%;background:linear-gradient(135deg,var(--dpt-brand-light,#7fb0ff),var(--dpt-accent,#3370ff))}`;
