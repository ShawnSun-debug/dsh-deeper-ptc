export const settingsCss = `
.dpt-settings{display:grid;gap:16px;width:100%;max-width:680px;min-width:0;grid-template-columns:minmax(0,1fr);overflow-wrap:anywhere;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary,#101828)}
.dpt-settings h3{margin:0 0 12px;font-size:13.5px;line-height:19px;font-weight:600;color:var(--dsw-alias-label-primary,#101828)}
.dpt-settings>section,.dpt-settings-panel>section{min-width:0}
.dpt-settings-panel{display:grid;gap:14px;min-width:0}
.dpt-settings-panel[hidden]{display:none}
.dpt-settings-card{display:flex;flex-direction:column;gap:12px;min-width:0;padding:14px 16px;border:1px solid var(--dpt-line);border-radius:10px;background:var(--dpt-surface-subtle,var(--dsw-static-neutral-50,#f7f8fa))}
.dpt-settings-card>h3{margin:0}
.dpt-settings .dpt-side-section{padding:0}
.dpt-settings .dpt-side-section+.dpt-side-section{border:0;padding:0}
.dpt-settings .dpt-settings-card>.dpt-side-section+.dpt-side-section{padding-top:10px;border-top:.5px solid var(--dpt-line)}
.dpt-settings .dpt-side-label{font-size:12.5px;line-height:18px;color:var(--dsw-alias-label-primary,#101828)}
.dpt-settings .dpt-sound-source{padding:0}
.dpt-settings-row{display:flex;align-items:center;justify-content:space-between;gap:16px;min-width:0;flex-wrap:wrap}
.dpt-settings-row>*{min-width:0}
.dpt-settings-row p{overflow-wrap:anywhere}
.dpt-form-grid{display:grid;gap:12px;min-width:0;max-width:600px}
.dpt-form-field{display:grid;gap:5px;min-width:0}
.dpt-form-label{font-size:12px;line-height:17px;font-weight:600;color:var(--dsw-alias-label-secondary,#4a5565)}
.dpt-form-control{box-sizing:border-box;width:100%;min-width:0;padding:7px 10px;border-radius:7px;color:inherit;background:var(--dsw-alias-bg-base,#fff);border:1px solid var(--dpt-line);font:inherit;font-size:12.5px;line-height:18px;transition:border-color 120ms}
.dpt-form-control:hover:not(:disabled){border-color:var(--dpt-border-strong)}
.dpt-form-control:focus-visible{outline:2px solid var(--dpt-accent,#3370ff);outline-offset:1px}
.dpt-form-control:disabled{opacity:.55;cursor:default}
.dpt-form-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.dpt-diag{margin:4px 0 0;padding:10px 12px;max-height:220px;overflow:auto;border-radius:8px;border:1px solid var(--dpt-line);background:var(--dsw-alias-bg-base,#fff);font:11px/16px var(--ds-font-family-code,ui-monospace,monospace);white-space:pre-wrap;word-break:break-word}`;
