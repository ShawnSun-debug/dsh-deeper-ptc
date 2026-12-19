export const settingsCss = `
.dpt-settings{display:grid;gap:22px;width:100%;max-width:640px;min-width:0;grid-template-columns:minmax(0,1fr);overflow-wrap:anywhere;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary,#101828)}
.dpt-settings h3{margin:0 0 10px;font-size:14px;line-height:20px;font-weight:600}
.dpt-settings>section,.dpt-settings-panel>section{min-width:0}
.dpt-settings-panel{display:grid;gap:22px;min-width:0}
.dpt-settings-panel[hidden]{display:none}
.dpt-settings .dpt-side-section{padding:0}
.dpt-settings .dpt-side-section+.dpt-side-section{border:0;padding:0}
.dpt-settings-row{display:flex;align-items:center;justify-content:space-between;gap:16px;min-width:0;flex-wrap:wrap}
.dpt-settings-row>*{min-width:0}
.dpt-settings-row p{overflow-wrap:anywhere}
.dpt-diag{margin:8px 0 0;padding:10px 12px;max-height:220px;overflow:auto;border-radius:10px;border:1px solid var(--dpt-line);font:11px/16px var(--ds-font-family-code,ui-monospace,monospace);white-space:pre-wrap;word-break:break-word}`;
