export function themeDialogs({ DARK }) {
  return `
.dpt-dg-header{position:relative;display:inline-flex;align-items:center}
.dpt-dg-trigger{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1,#d8dee9);background:var(--dsw-alias-bg-base,#fff);color:inherit;font:inherit;font-size:12.5px;font-weight:500;cursor:pointer;transition:background .15s,border-color .15s}
.dpt-dg-trigger:hover{border-color:var(--dpt-accent,#3370ff)}
.dpt-dg-trigger[data-active]{border-color:color-mix(in srgb,var(--dpt-accent,#3370ff) 55%,transparent);background:color-mix(in srgb,var(--dpt-accent,#3370ff) 8%,var(--dsw-alias-bg-base,#fff))}
.dpt-dg-count{min-width:16px;height:16px;padding:0 5px;border-radius:999px;background:var(--dpt-accent,#3370ff);color:#fff;font-size:11px;line-height:16px;text-align:center}
.dpt-dg-alert-dot{min-width:16px;height:16px;padding:0 5px;border-radius:999px;background:#e5484d;color:#fff;font-size:11px;line-height:16px;text-align:center}
.dpt-dg-popover{z-index:9999;max-height:min(76vh,560px);overflow-y:auto;padding:12px;border-radius:12px;border:1px solid var(--dsw-alias-border-l1,#d8dee9);background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-text-primary,#1f2329);box-shadow:0 12px 32px rgba(15,23,42,.16);display:flex;flex-direction:column;gap:12px}
${DARK} .dpt-dg-popover{background:var(--dsw-alias-bg-l2,#1e222b);color:var(--dsw-alias-text-primary,#eceef2);box-shadow:0 14px 36px rgba(0,0,0,.45)}
.dpt-dg-pop-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;border-bottom:1px solid var(--dsw-alias-border-l1,#e5e7eb);padding-bottom:8px}
.dpt-dg-pop-head strong{display:block;font-size:13.5px}
.dpt-dg-pop-sub{display:block;font-size:11.5px;opacity:.7;margin-top:2px}
.dpt-dg-section{display:flex;flex-direction:column;gap:6px}
.dpt-dg-sec-title{font-size:11.5px;font-weight:600;opacity:.75;letter-spacing:.02em}
.dpt-dg-sec-title[data-tone="warn"]{color:var(--dsw-alias-state-warning-primary,#b54708);opacity:1}
.dpt-dg-cli-list,.dpt-dg-auth-list,.dpt-dg-items,.dpt-dg-replies{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.dpt-dg-cli-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:9px;border:1px solid var(--dsw-alias-border-l1,#e5e7eb);background:color-mix(in srgb,var(--dsw-alias-bg-base,#fff) 96%,var(--dpt-accent,#3370ff))}
.dpt-dg-cli-row[data-awake]{border-color:color-mix(in srgb,var(--dpt-accent,#3370ff) 45%,transparent)}
.dpt-dg-cli-info{display:flex;align-items:center;gap:8px;min-width:0}
.dpt-dg-cli-text{display:flex;flex-direction:column;min-width:0}
.dpt-dg-cli-name{font-size:13px;font-weight:600}
.dpt-dg-cli-meta{font-size:11.5px;opacity:.7;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dpt-dg-cli-btns{display:flex;align-items:center;gap:6px;flex-shrink:0}
.dpt-dg-auth-row{display:flex;align-items:center;justify-content:space-between;font-size:12px;padding:5px 8px;border-radius:7px;background:color-mix(in srgb,var(--dpt-accent,#3370ff) 7%,transparent)}
.dpt-dg-card-stack{display:flex;flex-direction:column;gap:8px}
.dpt-dg-card{border:1px solid var(--dsw-alias-border-l1,#dce1ea);border-radius:10px;padding:10px 12px;background:var(--dsw-alias-bg-base,#fff);display:flex;flex-direction:column;gap:6px}
${DARK} .dpt-dg-card{background:var(--dsw-alias-bg-l1,#181b22)}
.dpt-dg-card[data-tone="danger"]{border-left:3px solid #e5484d}
.dpt-dg-card[data-tone="warn"]{border-left:3px solid #d97706}
.dpt-dg-card[data-tone="success"]{border-left:3px solid #16a34a}
.dpt-dg-card[data-tone="info"]{border-left:3px solid var(--dpt-accent,#3370ff)}
.dpt-dg-card-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11.5px}
.dpt-dg-badge{padding:1px 7px;border-radius:999px;font-weight:600;background:color-mix(in srgb,var(--dpt-accent,#3370ff) 14%,transparent);color:var(--dpt-accent,#3370ff)}
.dpt-dg-badge[data-tone="danger"]{background:rgba(229,72,77,.14);color:#e5484d}
.dpt-dg-badge[data-tone="warn"]{background:rgba(217,119,6,.15);color:#b54708}
.dpt-dg-badge[data-tone="success"]{background:rgba(22,163,74,.14);color:#15803d}
.dpt-dg-route{opacity:.8;font-weight:500}
.dpt-dg-status{margin-left:auto;font-size:11px;opacity:.75}
.dpt-dg-card-title{font-size:13.5px;font-weight:600;line-height:1.35}
.dpt-dg-meta{font-size:11.5px;opacity:.75}
.dpt-dg-summary{margin:0;font-size:12.5px;line-height:1.5;white-space:pre-wrap}
.dpt-dg-card>.dpt-cc-callout{display:block;white-space:pre-wrap;overflow-wrap:anywhere}
.dpt-dg-card[data-kind="cli_approval"]>.dpt-cc-callout{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px}
.dpt-dg-item{display:flex;align-items:flex-start;gap:6px;font-size:12.5px;line-height:1.45}
.dpt-dg-item-sec{font-size:10.5px;font-weight:700;padding:1px 5px;border-radius:4px;background:color-mix(in srgb,currentColor 10%,transparent);flex-shrink:0}
.dpt-dg-replies{font-size:12px;opacity:.85;border-top:1px dashed var(--dsw-alias-border-l1,#dce1ea);padding-top:6px}
.dpt-dg-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:2px}
.dpt-dg-reply-form{display:flex;gap:6px;align-items:center;margin-top:4px}
.dpt-dg-blocks{display:flex;flex-direction:column;gap:6px}
.dpt-dg-tags{display:flex;flex-wrap:wrap;gap:5px}
.dpt-dg-tag{font-size:11px;padding:2px 7px;border-radius:999px;background:color-mix(in srgb,currentColor 9%,transparent)}
[data-conversation-scroll]:has([data-dpt-group-chat]){overflow:hidden!important;display:flex!important;flex-direction:column!important}
[data-conversation-scroll]:has([data-dpt-group-chat])>[data-composer-seat]{display:none!important}
[data-conversation-scroll]>[data-slot="conversation.session"]:has([data-dpt-group-chat]),
[data-conversation-scroll]>[data-slot="conversation.session"]>div:has([data-dpt-group-chat]),
[data-slot="conversation.view"]:has([data-dpt-group-chat]){flex:1 1 0%!important;min-height:0!important;height:100%!important;width:100%!important;max-width:none!important;padding:0!important;display:flex!important;flex-direction:column!important;overflow:hidden!important}
[data-phase]:has([data-dpt-group-chat]) [data-conversation-scroll]~[data-side]{display:none!important}
.dpt-dg-chat{flex:1 1 0%;display:flex;flex-direction:column;width:100%;height:100%;min-height:0;max-height:100%;overflow:hidden}
.dpt-dg-chat-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 20px;border-bottom:1px solid var(--dsw-alias-border-l1,#e5e7eb);flex-shrink:0;flex-wrap:wrap}
.dpt-dg-chat-ident{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.dpt-dg-pill{font-size:11px;padding:2px 8px;border-radius:999px;background:color-mix(in srgb,var(--dpt-accent,#3370ff) 12%,transparent);color:var(--dpt-accent,#3370ff);font-weight:500}
.dpt-dg-ws-pill{display:inline-flex;align-items:center;gap:5px;max-width:240px;font-size:11px;padding:2px 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1,#dce1ea);background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#4a5565);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
${DARK} .dpt-dg-ws-pill{background:var(--dsw-alias-bg-l1,#181b22);color:var(--dsw-alias-label-secondary,#a0a8b8)}
.dpt-dg-session-tag{font-size:11px;font-family:monospace;opacity:.65}
.dpt-dg-chat-tools{display:flex;align-items:center;gap:6px}
.dpt-dg-card-composer{max-width:920px;width:calc(100% - 32px);margin:8px auto 0;box-sizing:border-box;padding:10px 14px;border:1px solid var(--dsw-alias-border-l1,#e5e7eb);border-radius:12px;display:flex;flex-direction:column;gap:8px;background:color-mix(in srgb,var(--dpt-accent,#3370ff) 4%,var(--dsw-alias-bg-base,#fff));flex-shrink:0}
.dpt-dg-card-composer-row{display:flex;gap:8px}
.dpt-dg-input,.dpt-dg-textarea{width:100%;box-sizing:border-box;border-radius:8px;border:1px solid var(--dsw-alias-border-l1,#d8dee9);background:var(--dsw-alias-bg-base,#fff);color:inherit;font:inherit;font-size:12.5px;padding:6px 10px}
.dpt-dg-messages{flex:1 1 0%;min-height:0;overflow-y:auto;padding:18px 20px;display:flex;flex-direction:column;gap:12px}
.dpt-dg-messages>*{box-sizing:border-box}
.dpt-dg-thread{width:100%;max-width:920px;margin:0 auto;display:flex;flex-direction:column;gap:12px;flex:1 0 auto}
.dpt-dg-empty{margin:auto;max-width:440px;text-align:center;opacity:.78;display:flex;flex-direction:column;gap:6px}
.dpt-dg-empty p{margin:0;font-size:12.5px;line-height:1.5}
.dpt-dg-msg{max-width:86%;padding:10px 13px;border-radius:12px;border:1px solid var(--dsw-alias-border-l1,#e5e7eb);background:var(--dsw-alias-bg-base,#fff);align-self:flex-start;display:flex;flex-direction:column;gap:5px}
${DARK} .dpt-dg-msg{background:var(--dsw-alias-bg-l1,#181b22)}
.dpt-dg-msg[data-role="user"]{align-self:flex-end;background:color-mix(in srgb,var(--dpt-accent,#3370ff) 11%,var(--dsw-alias-bg-base,#fff));border-color:color-mix(in srgb,var(--dpt-accent,#3370ff) 30%,transparent)}
.dpt-dg-msg[data-streaming]{border-style:dashed}
.dpt-dg-msg-meta{display:flex;align-items:center;gap:8px;font-size:11px;opacity:.7;font-weight:600}
.dpt-dg-tools-used{font-family:monospace;font-weight:400;opacity:.85}
.dpt-dg-streaming-tag{color:var(--dpt-accent,#3370ff)}
.dpt-dg-msg-body{font-size:13px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}
.dpt-dg-msg-card{max-width:92%;width:520px;align-self:stretch}
.dpt-dg-error{max-width:920px;width:calc(100% - 32px);box-sizing:border-box;margin:0 auto 8px;padding:7px 12px;border-radius:10px;background:rgba(229,72,77,.1);color:#e5484d;font-size:12px;flex-shrink:0}
.dpt-dg-composer-wrap{flex-shrink:0;width:100%;box-sizing:border-box;padding:6px 16px 16px}
.dpt-dg-composer{max-width:var(--dsh-composer-card-max-width,920px);width:100%;margin:0 auto;box-sizing:border-box;display:flex;flex-direction:column;gap:6px;padding:10px 12px 8px;border-radius:20px;border:1px solid var(--dsw-alias-border-l2,#d6dce6);background:var(--dsw-alias-bg-base,#fff);box-shadow:0 6px 20px rgba(16,24,40,.06);transition:border-color .16s,box-shadow .16s}
${DARK} .dpt-dg-composer{background:var(--dsw-static-neutral-850,#1a1f29);border-color:var(--dsw-alias-border-l2,#2c3342);box-shadow:0 8px 24px rgba(0,0,0,.35)}
.dpt-dg-composer:focus-within{border-color:color-mix(in srgb,var(--dpt-accent,#3370ff) 55%,var(--dsw-alias-border-l2,#d6dce6));box-shadow:0 0 0 3px color-mix(in srgb,var(--dpt-accent,#3370ff) 12%,transparent),0 8px 24px rgba(16,24,40,.08)}
.dpt-dg-composer-input{width:100%;box-sizing:border-box;resize:none;min-height:46px;max-height:180px;border:0;outline:none;background:transparent;color:inherit;font:inherit;font-size:14px;padding:2px 4px;line-height:1.5}
.dpt-dg-composer-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;min-height:32px}
.dpt-dg-bar-left,.dpt-dg-bar-right{display:inline-flex;align-items:center;gap:8px;min-width:0}
.dpt-dg-bar-right{margin-left:auto}
.dpt-dg-picker-wrap{position:relative;display:inline-flex;align-items:center;min-width:0}
.dpt-dg-picker-btn{display:inline-flex;align-items:center;gap:6px;height:30px;max-width:300px;padding:0 10px;border-radius:999px;border:1px solid transparent;background:color-mix(in srgb,var(--dsw-alias-label-primary,#101828) 5%,transparent);color:var(--dsw-alias-label-primary,#101828);font:inherit;font-size:12.5px;font-weight:500;cursor:pointer;transition:background-color .14s,border-color .14s,color .14s}
${DARK} .dpt-dg-picker-btn{background:rgba(255,255,255,.07);color:var(--dsw-alias-text-primary,#eceef2)}
.dpt-dg-picker-btn:hover:not(:disabled),.dpt-dg-picker-btn[aria-expanded="true"]{background:color-mix(in srgb,var(--dpt-accent,#3370ff) 11%,transparent);border-color:color-mix(in srgb,var(--dpt-accent,#3370ff) 32%,transparent)}
.dpt-dg-picker-btn[data-danger]{color:#e5484d;background:rgba(229,72,77,.1);border-color:rgba(229,72,77,.28)}
.dpt-dg-picker-btn:disabled{opacity:.55;cursor:default}
.dpt-dg-picker-label{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.dpt-dg-effort-chip{flex:none;font-size:11px;line-height:18px;padding:0 6px;border-radius:999px;background:color-mix(in srgb,var(--dpt-accent,#3370ff) 14%,transparent);color:var(--dpt-accent,#3370ff);font-weight:600}
.dpt-dg-picker-chev{flex:none;opacity:.65;transition:transform .15s}
.dpt-dg-picker-btn[aria-expanded="true"] .dpt-dg-picker-chev{transform:rotate(180deg)}
.dpt-dg-send-btn{height:30px!important;padding:0 14px!important;border-radius:999px!important;font-weight:600!important}
.dpt-dg-menu{z-index:10000;box-sizing:border-box;max-height:min(70vh,460px);padding:10px;border-radius:14px;border:1px solid var(--dsw-alias-border-l1,#d8dee9);background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-text-primary,#1f2329);box-shadow:0 14px 36px rgba(15,23,42,.18);display:flex;flex-direction:column;gap:8px;overflow:hidden}
${DARK} .dpt-dg-menu{background:var(--dsw-alias-bg-l2,#1e222b);color:var(--dsw-alias-text-primary,#eceef2);border-color:var(--dsw-alias-border-l2,#2f3646);box-shadow:0 16px 40px rgba(0,0,0,.5)}
.dpt-dg-menu-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 4px 6px;border-bottom:1px solid var(--dsw-alias-border-l1,#e5e7eb);font-size:12px;font-weight:600}
.dpt-dg-menu-sec{font-size:11px;font-weight:600;opacity:.68;padding:2px 4px 0}
.dpt-dg-menu-list{display:flex;flex-direction:column;gap:3px;overflow-y:auto;min-height:0;max-height:250px;padding-right:2px}
.dpt-dg-menu-opt{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;width:100%;box-sizing:border-box;padding:7px 9px;border:1px solid transparent;border-radius:9px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;transition:background-color .12s,border-color .12s}
.dpt-dg-menu-opt:hover:not(:disabled){background:color-mix(in srgb,var(--dpt-accent,#3370ff) 8%,transparent)}
.dpt-dg-menu-opt[aria-checked="true"]{background:color-mix(in srgb,var(--dpt-accent,#3370ff) 11%,transparent);border-color:color-mix(in srgb,var(--dpt-accent,#3370ff) 32%,transparent)}
.dpt-dg-menu-opt[data-danger][aria-checked="true"]{background:rgba(229,72,77,.1);border-color:rgba(229,72,77,.35)}
.dpt-dg-menu-opt-body{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.dpt-dg-menu-opt-title{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;line-height:1.35}
.dpt-dg-menu-opt[data-danger] .dpt-dg-menu-opt-title{color:#e5484d}
.dpt-dg-menu-opt-desc{font-size:11.5px;line-height:1.4;opacity:.72;white-space:normal;overflow-wrap:anywhere}
.dpt-dg-menu-check{flex:none;font-size:13px;font-weight:700;color:var(--dpt-accent,#3370ff);line-height:18px}
.dpt-dg-effort-box{border-top:1px solid var(--dsw-alias-border-l1,#e5e7eb);padding-top:8px;display:flex;flex-direction:column;gap:6px;flex-shrink:0}
.dpt-dg-effort-grid{display:flex;flex-wrap:wrap;gap:5px}
.dpt-dg-effort-pill{height:26px;padding:0 11px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1,#d8dee9);background:transparent;color:inherit;font:inherit;font-size:12px;font-weight:500;cursor:pointer;transition:background-color .12s,border-color .12s,color .12s}
.dpt-dg-effort-pill:hover:not(:disabled){border-color:var(--dpt-accent,#3370ff)}
.dpt-dg-effort-pill[aria-checked="true"]{background:var(--dpt-accent,#3370ff);border-color:var(--dpt-accent,#3370ff);color:#fff;font-weight:600}
.dpt-dg-menu-note{font-size:11.5px;opacity:.7;padding:4px 6px}
.dpt-envctx{display:flex;flex-direction:column;gap:10px}
.dpt-envctx-bar,.dpt-envctx-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dpt-envctx-head-tools{display:inline-flex;align-items:center;gap:10px;flex:none}
.dpt-envctx-title{display:inline-flex;align-items:center;gap:6px;min-width:0}
.dpt-envctx-toggle{font-size:11.5px;font-weight:500}
.dpt-envctx-toggle:disabled{opacity:.45;cursor:default}
.dpt-envctx-items{display:flex;flex-direction:column;gap:6px}
.dpt-envctx-items[data-disabled]{opacity:.52}
.dpt-envctx-item{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border:1px solid var(--dpt-line,#e5e7eb);border-radius:8px;background:var(--dsw-alias-bg-base,#fff)}
.dpt-envctx-item[data-overridden]{border-color:color-mix(in srgb,var(--dpt-accent,#3370ff) 38%,var(--dpt-line,#e5e7eb))}
.dpt-envctx-baseline{margin:0;font-family:var(--ds-font-family-code,ui-monospace,monospace);font-size:11px;line-height:16px;word-break:break-word}
.dpt-envctx-custom-box{border:1px solid var(--dpt-line,#e5e7eb);border-radius:8px;padding:7px 10px;background:var(--dsw-alias-bg-base,#fff);font-size:12px}
.dpt-envctx-custom-box>summary{display:flex;align-items:center;gap:6px;cursor:pointer;font-weight:500;color:var(--dsw-alias-label-secondary,#4a5565)}
.dpt-envctx-custom-box[open]>summary{margin-bottom:6px}
.dpt-envctx-input,.dpt-envctx-textarea{width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid var(--dpt-line,#d8dee9);border-radius:6px;background:var(--dsw-alias-bg-base,#fff);color:inherit;font:inherit;font-size:12px}
.dpt-envctx-textarea{resize:vertical;min-height:56px}
.dpt-envctx-preview{font-size:12px;border:1px solid var(--dpt-line,#e5e7eb);border-radius:8px;padding:7px 10px;background:var(--dsw-alias-bg-base,#fff)}
.dpt-envctx-preview>summary{cursor:pointer;font-weight:500;color:var(--dsw-alias-label-secondary,#4a5565)}
.dpt-envctx-preview pre{margin:6px 0 0;white-space:pre-wrap;word-break:break-word;font-size:11.5px;opacity:.85}
.dpt-envctx-row{display:flex;align-items:center;gap:6px;min-width:0;margin-top:2px}
.dpt-envctx-row .dpt-envctx-input{flex:1;min-width:0;width:auto}
.dpt-envctx-clear{flex:none;border:0;background:transparent;color:var(--dpt-accent,#3370ff);font:inherit;font-size:12px;line-height:18px;padding:2px 6px;border-radius:5px;cursor:pointer}
.dpt-envctx-clear:hover{background:color-mix(in srgb,var(--dpt-accent,#3370ff) 10%,transparent)}`;
}
