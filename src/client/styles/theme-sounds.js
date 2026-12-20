export function themeSounds() {
  return `
@media (prefers-reduced-motion:reduce){.dpt-cc,.dpt-cc *,.dpt-cc *::after,.dpt-cc *::before{animation:none!important;transition:none!important}}
@media (prefers-reduced-motion:reduce){
}
.dpt-range{width:100%;accent-color:var(--dpt-accent,#3370ff)}
.dpt-sound-settings{display:flex;flex-direction:column;gap:12px}
.dpt-sound-settings[data-disabled]>.dpt-side-section,.dpt-sound-settings[data-disabled]>.dpt-sound-sources{opacity:.48}
.dpt-sound-off-note{margin:0;padding:6px 10px;border-radius:7px;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#b45309) 9%,transparent);color:var(--dsw-alias-state-warn-primary,#b45309)}
.dpt-sound-sources{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
@media (max-width:520px){.dpt-sound-sources{grid-template-columns:minmax(0,1fr)}}
.dpt-sound-source{padding:0;display:flex;flex-direction:column;gap:5px}
.dpt-sound-source-row{display:flex;gap:6px;align-items:center}
.dpt-sound-select{flex:1;min-width:0;height:28px;border-radius:7px;border:1px solid var(--dpt-line,#e3e7ee);background:var(--dsw-alias-bg-base,#fff);color:inherit;font:inherit;font-size:12px;padding:0 8px}
.dpt-sound-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.dpt-sound-item{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 8px;border-radius:7px;border:.5px solid var(--dpt-line,#e3e7ee);background:var(--dsw-alias-bg-base,#fff)}
.dpt-sound-name{font-size:12px;font-weight:500;min-width:80px;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dpt-sound-upload{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:8px}
.dpt-sound-progress{margin-top:8px;display:flex;flex-direction:column;gap:4px}
.dpt-sound-progress-track{height:6px;border-radius:999px;background:var(--dpt-line,#e3e7ee);overflow:hidden}
.dpt-sound-progress-fill{height:100%;background:var(--dpt-accent,#3370ff);transition:width 120ms linear}
.dpt-sound-draft{margin-top:10px;padding:10px 12px;border:1px solid var(--dpt-line,#e3e7ee);border-radius:8px;background:var(--dsw-alias-bg-base,#fff);display:flex;flex-direction:column;gap:8px}
.dpt-sound-draft-head{display:flex;flex-direction:column;gap:2px}
.dpt-wave{position:relative;display:flex;align-items:center;gap:1px;height:64px;padding:4px;border-radius:8px;background:color-mix(in srgb,var(--dpt-accent,#3370ff) 5%,transparent);overflow:hidden}
.dpt-wave-bar{flex:1;min-width:1px;background:color-mix(in srgb,var(--dpt-accent,#3370ff) 45%,transparent);border-radius:1px}
.dpt-wave-sel{position:absolute;top:0;bottom:0;background:color-mix(in srgb,var(--dpt-accent,#3370ff) 18%,transparent);border-left:2px solid var(--dpt-accent,#3370ff);border-right:2px solid var(--dpt-accent,#3370ff);pointer-events:none}
.dpt-sound-field{display:flex;flex-direction:column;gap:4px;font-size:12px}
.dpt-sound-input{height:26px;border-radius:8px;border:1px solid var(--dpt-line,#e3e7ee);background:var(--dsw-alias-bg-base,#fff);color:inherit;font:inherit;font-size:12px;padding:0 8px}
.dpt-sound-actions{display:flex;gap:8px;flex-wrap:wrap}
.dpt-btn-primary{background:var(--dpt-accent,#3370ff)!important;color:#fff!important;border-color:transparent!important}
.dpt-btn-danger{border-color:color-mix(in srgb,#e5484d 45%,transparent)!important;color:#e5484d!important}`;
}
