// Settings presentation owner; preserve native cascade and activation lifecycle.
window.__ModuleLoader__.load({
  id: 'dsh-vision-router',
  chunk: 'client.settings.styles.js',
  factory() {
const SETTINGS_IA_STYLE = String.raw`
.vr-settings-ia-root{width:100%;min-width:0}.vr-ia-title{margin:0 0 4px;font-size:18px}.vr-ia-card{margin-bottom:12px}.vr-ia-toggle-row,.vr-ia-backend-head,.vr-ia-diag-row{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:10px 0}.vr-ia-diag-row+.vr-ia-diag-row,.vr-ia-toggle-row+.vr-ia-toggle-row{border-top:1px solid color-mix(in srgb,currentColor 10%,transparent)}.vr-ia-grow{min-width:0;flex:1}.vr-ia-status strong{font-size:15px}.vr-ia-subtitle{margin:12px 0 8px;font-size:14px}.vr-ia-subgrid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.vr-ia-textarea{min-height:88px;resize:vertical}.vr-ia-field-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:5px}.vr-ia-badges{display:flex;align-items:center;gap:6px}.vr-ia-badge{font-size:10px;opacity:.65}.vr-ia-readonly{margin:0 0 10px;padding:8px 10px;border-radius:9px;background:color-mix(in srgb,currentColor 7%,transparent);font-size:12px}.vr-ia-save-actions,.vr-ia-actions{display:flex;gap:8px;flex-wrap:wrap}.vr-ia-toast{margin-top:10px;font-size:12px;opacity:.75}.vr-ia-dev{margin-top:12px}.vr-ia-manual{display:flex;flex-direction:column;gap:7px;margin-top:10px}.vr-ia-code{display:block;overflow:auto;white-space:pre;padding:8px 10px;border:1px solid color-mix(in srgb,currentColor 12%,transparent);border-radius:8px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:11px}.vr-settings-ia-root .vr-chain-row{align-items:center}.vr-settings-ia-root .vr-field{margin-bottom:10px}
@media (max-width:760px){.vr-ia-subgrid{grid-template-columns:1fr}}
`
const SETTINGS_NATIVE_CARD_STYLE = String.raw`
.vr-settings-ia-root{width:100%;min-width:0;color:var(--dsw-alias-label-primary)}
.vr-ia-page-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin:0 0 10px}
.vr-ia-page-title{margin:0 0 4px;font-size:20px;color:var(--dsw-alias-label-primary)}
.vr-ia-guide-button{flex:0 0 auto}
.vr-ia-card-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
.vr-ia-plugin-card{list-style:none;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-3);transition:border-color .16s,background .16s}
.vr-ia-plugin-card:hover{border-color:var(--dsw-alias-label-dimmed)}
.vr-ia-plugin-card-open{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-label-dimmed)}
.vr-ia-plugin-card-header{width:100%;box-sizing:border-box;appearance:none;border:0;background:none;font:inherit;color:inherit;text-align:left;cursor:pointer;display:flex;align-items:center;gap:10px;padding:11px 14px;border-radius:12px}
.vr-ia-fixed-header{cursor:default!important}.vr-ia-fixed-header:hover{background:transparent!important}
.vr-ia-plugin-card-header:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.vr-ia-plugin-card-headtext{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.vr-ia-plugin-card-name{font-size:15px;font-weight:600;line-height:1.4;color:var(--dsw-alias-label-primary)}
.vr-ia-plugin-card-description{font-size:13px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}
.vr-ia-pending{flex:none;border-radius:999px;padding:1px 8px;font-size:11px;line-height:17px;font-weight:500;white-space:nowrap;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary)}
.vr-ia-chevron{flex:none;color:var(--dsw-alias-label-tertiary);transition:transform .16s}
.vr-ia-chevron-open{transform:rotate(180deg)}
.vr-ia-plugin-card-body{border-top:1px solid var(--dsw-alias-border-l2);margin:0 14px;padding-bottom:6px;min-width:0}.vr-ia-plugin-card[data-vr-settings-card="strategy"] .vr-ia-plugin-card-body{border-top:0}.vr-ia-plugin-card[data-vr-settings-card="strategy"] .vr-ia-plugin-card-description{display:none}
.vr-ia-card-readonly{margin:12px 0 0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}

.vr-ia-subcard{padding:8px 0}
.vr-ia-subcard+.vr-ia-subcard{border-top:1px solid var(--dsw-alias-border-l2)}
.vr-ia-card-footer{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:12px 0 4px;border-top:1px solid var(--dsw-alias-border-l2)}
.vr-ia-card-footer>.vr-hint,.vr-ia-card-footer>.vr-failed{flex:1;min-width:0;margin:0}
.vr-ia-card-footer .vr-btn{padding:5px 14px}
.vr-ia-discard{border-color:var(--dsw-alias-border-l2);background:none;color:var(--dsw-alias-label-secondary)}
.vr-ia-discard:hover:not(:disabled){color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-dimmed)}
.vr-ia-save{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-layer-3);border-color:transparent}
.vr-guide-callout{margin:0 0 16px;padding:0 0 12px;border:0;border-bottom:1px solid var(--dsw-alias-border-l2);border-radius:0;background:transparent}
.vr-ia-guide-models{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}.vr-ia-guide-models>strong,.vr-ia-guide-models>p{flex-basis:100%;margin:0}.vr-ia-guide-models>button{max-width:100%;overflow-wrap:anywhere;white-space:normal}
.vr-guide-callout-title{margin:0;font-size:14px;font-weight:500;color:var(--dsw-alias-label-primary)}
.vr-guide-callout-body{margin:0 0 10px;font-size:12.5px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
.vr-ia-toggle-row,.vr-ia-backend-head,.vr-ia-diag-row{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:10px 0}
.vr-ia-diag-row+.vr-ia-diag-row,.vr-ia-toggle-row+.vr-ia-toggle-row{border-top:1px solid var(--dsw-alias-border-l2)}
.vr-ia-grow{min-width:0;flex:1}
.vr-ia-status strong{font-size:15px}
.vr-ia-model-summary{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:12px;margin:6px 0;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-3)}
.vr-ia-model-summary .vr-ia-grow{flex:1 1 140px}.vr-ia-model-summary .vr-btn{flex:none;white-space:nowrap}.vr-ia-model-summary:has([data-vr-capability-control]) .vr-ia-model-test{display:none}
.vr-onboarding-dialog>.vr-onboarding-text:first-child{font-size:11px;font-weight:600;letter-spacing:.06em;padding:0 0 10px;border-bottom:2px solid var(--vr-solid-line);position:relative}.vr-onboarding-dialog>.vr-onboarding-text:first-child:after{content:"";position:absolute;height:2px;bottom:-2px;left:0;width:var(--vr-page-progress,25%);background:var(--vr-ux-accent);border-radius:4px}
.vr-onboarding-dialog[data-vr-onboarding-page="2"]{--vr-page-progress:50%}.vr-onboarding-dialog[data-vr-onboarding-page="3"]{--vr-page-progress:75%}.vr-onboarding-dialog[data-vr-onboarding-page="4"],.vr-onboarding-dialog[data-vr-onboarding-final="1"]{--vr-page-progress:100%}
.vr-onboarding-dialog .vr-onboarding-title{font-size:22px;line-height:1.35}.vr-onboarding-dialog .vr-onboarding-text{font-size:13px;line-height:1.6}.vr-onboarding-dialog[data-vr-onboarding-page="1"] .vr-onboarding-steps,.vr-onboarding-dialog[data-vr-onboarding-page="2"] .vr-onboarding-steps{grid-template-columns:repeat(2,minmax(0,1fr))}.vr-onboarding-dialog[data-vr-onboarding-page="3"] .vr-onboarding-steps{grid-template-columns:repeat(3,minmax(0,1fr))}.vr-onboarding-dialog .vr-onboarding-actions{align-items:center}
.vr-ia-model-picker{box-sizing:border-box;width:min(520px,calc(100vw - 28px));max-height:min(620px,calc(100dvh - 32px));overflow:auto;padding:18px;border:1px solid var(--dsw-alias-border-l2);border-radius:16px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);box-shadow:0 18px 60px #0005}.vr-ia-model-picker:not([open]){display:none}.vr-ia-model-picker::backdrop{background:#0006}.vr-ia-picker-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:14px}.vr-ia-picker-head h3{margin:0 0 5px;font-size:18px}.vr-ia-model-picker>input{box-sizing:border-box;width:100%;margin:6px 0 10px}.vr-ia-picker-footer{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;margin-top:14px}.vr-ia-model-search{margin:10px 0 12px;display:grid;gap:6px}.vr-ia-model-search>input{width:100%;min-width:0;box-sizing:border-box}.vr-ia-model-search-results{display:grid;gap:4px;max-height:min(320px,44vh);overflow:auto}.vr-ia-model-search-results>.vr-btn{text-align:left;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;white-space:normal;overflow-wrap:anywhere}.vr-ia-model-search-results>.vr-btn .vr-ia-grow{display:grid;gap:3px}.vr-ia-model-search-results>.vr-btn[aria-pressed="true"]{border-color:var(--vr-ux-accent);background:color-mix(in srgb,var(--vr-ux-accent) 8%,transparent)}.vr-ia-model-search-results>.vr-btn:disabled{opacity:.55}.vr-ia-model-search-results>.vr-btn:hover{background:var(--dsw-alias-bg-module-platform)}
.vr-ia-model-summary strong{font-size:14px;line-height:1.35;overflow-wrap:anywhere}.vr-ia-model-summary p{margin:3px 0 0;overflow-wrap:anywhere}
[data-vr-home-model-list] .vr-ia-actions{margin:10px 0 2px}.vr-ia-add-model{margin-top:12px}.vr-ia-add-model>summary{cursor:pointer;font-weight:600;color:var(--dsw-alias-label-primary);padding:10px 12px;border:1px dashed var(--dsw-alias-border-l2);border-radius:12px;text-align:center;list-style:none}.vr-ia-add-model>summary::-webkit-details-marker{display:none}.vr-ia-add-model[open]>summary{border-style:solid}.vr-ia-add-model .vr-ia-actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr))}.vr-ia-add-model .vr-btn{white-space:normal;text-align:left;padding:10px}
.vr-ia-privacy{padding:6px 0}.vr-ia-privacy>summary{cursor:pointer;color:var(--dsw-alias-label-secondary)}
.vr-ia-local-test{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.vr-ia-local-test>span{overflow-wrap:anywhere}

.vr-ia-mode-header{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px}
.vr-ia-mode-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.vr-ia-mode-option{display:flex;align-items:flex-start;gap:8px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;padding:10px;cursor:pointer;min-width:0;box-sizing:border-box}
.vr-ia-mode-select{display:flex;gap:8px;align-items:flex-start;flex:1;min-width:0;cursor:pointer}.vr-ia-mode-help{position:relative;flex:none}.vr-ia-mode-help summary{list-style:none;cursor:pointer;font-size:16px;color:var(--dsw-alias-label-secondary);line-height:1.2}.vr-ia-mode-help summary::-webkit-details-marker{display:none}.vr-ia-mode-help summary:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);border-radius:4px} .vr-ia-mode-help:not([open]) .vr-ia-mode-tooltip{display:none}.vr-ia-mode-tooltip{position:absolute;right:0;top:calc(100% + 6px);width:min(240px,60vw);box-sizing:border-box;padding:10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;box-shadow:0 8px 24px #0003;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-size:12px;line-height:1.6;z-index:5;cursor:default}
.vr-ia-mode-option input{margin:3px 0 0;flex:none;accent-color:var(--dsw-alias-brand-primary)}
.vr-ia-mode-selected{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-3)}
.vr-ia-mode-option:focus-within{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.vr-ia-mode-copy{display:flex;flex-direction:column;gap:5px;min-width:0}.vr-ia-mode-copy strong{font-size:14px;line-height:1.35;overflow-wrap:anywhere}.vr-ia-mode-copy .vr-hint{margin:0;line-height:1.5}
.vr-ia-subtitle{margin:12px 0 8px;font-size:14px;color:var(--dsw-alias-label-primary)}
.vr-ia-subgrid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.vr-ia-textarea{min-height:88px;resize:vertical}
.vr-ia-field-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:5px}
.vr-ia-badges{display:flex;align-items:center;gap:6px}
.vr-ia-badge{font-size:10px;color:var(--dsw-alias-label-tertiary)}
.vr-ia-save-actions,.vr-ia-actions{display:flex;gap:8px;flex-wrap:wrap}
.vr-ia-toast{margin-top:10px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.vr-ia-dev{margin-top:12px}
.vr-ia-manual{display:flex;flex-direction:column;gap:7px;margin-top:10px}
.vr-ia-code{display:block;overflow:auto;white-space:pre;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-primary);font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:11px}
.vr-settings-ia-root .vr-chain-row{align-items:center;flex-wrap:wrap;gap:6px}.vr-settings-ia-root .vr-chain-row .vr-input{flex:1 1 135px;min-width:0;max-width:100%;text-overflow:ellipsis}.vr-settings-ia-root .vr-chain-row:focus-within{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:4px;border-radius:8px}.vr-settings-ia-root .vr-btn{min-height:30px}.vr-settings-ia-root input[role="switch"]{appearance:none;flex:none;width:32px;height:19px;border-radius:999px;background:var(--dsw-alias-bg-module-platform);border:1px solid var(--dsw-alias-border-l2);position:relative;cursor:pointer;margin:2px 0}.vr-settings-ia-root input[role="switch"]:before{content:"";position:absolute;top:2px;left:2px;width:13px;height:13px;border-radius:50%;background:var(--dsw-alias-label-secondary)}.vr-settings-ia-root input[role="switch"]:checked{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}.vr-settings-ia-root input[role="switch"]:checked:before{left:15px;background:var(--dsw-alias-bg-layer-3)}.vr-settings-ia-root input[role="switch"]:disabled{opacity:.5;cursor:default}.vr-settings-ia-root input[role="switch"]:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
 .vr-settings-ia-root .vr-field{margin-bottom:10px}
.vr-settings-ia-root .vr-owned-add-intro{font-size:14px;line-height:22px;margin:0 0 12px;overflow-wrap:anywhere}
.vr-settings-ia-root .vr-owned-benchmark-running{display:grid;gap:4px;margin:8px 0}.vr-settings-ia-root .vr-owned-benchmark-running progress{width:100%;height:6px}.vr-settings-ia-root .vr-owned-benchmark-running .vr-owned-text-action{justify-self:start}
.vr-settings-ia-root .vr-owned-add-footer{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:12px;margin-top:8px;padding-top:8px}
.vr-owned-text-action{font:inherit;color:var(--vr-ux-accent);border:0;background:none;padding:4px 0;cursor:pointer;white-space:nowrap}.vr-owned-muted-action{color:var(--dsw-alias-label-secondary)}.vr-owned-text-action:hover{text-decoration:underline}

.vr-settings-ia-root [data-vr-egress-notice]{padding:10px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px}.vr-settings-ia-root [data-vr-egress-notice] p{margin:0 0 8px;line-height:1.6}
/* Native Desktop vibrancy can make Host layer tokens translucent.
   Floating UI must use an opaque surface in both actual Host palettes. */
.vr-settings-ia-root,.vr-onboarding-backdrop,.vr-onboarding-dialog,.vr-guide-prompt,.vr-guide-spot{--vr-solid-panel:#fff;--vr-solid-subtle:#f4f5f7;--vr-solid-text:#202124;--vr-solid-muted:#5c626c;--vr-solid-line:#dedfe3;--vr-ux-accent:#2468c9}
body[data-ds-dark-theme] .vr-settings-ia-root,body[data-ds-dark-theme] .vr-onboarding-backdrop,body[data-ds-dark-theme] .vr-onboarding-dialog,body[data-ds-dark-theme] .vr-guide-prompt,body[data-ds-dark-theme] .vr-guide-spot{--vr-solid-panel:#242529;--vr-solid-subtle:#303137;--vr-solid-text:#f1f2f4;--vr-solid-muted:#b2b5bf;--vr-solid-line:#41434a;--vr-ux-accent:#8bb9ff}
.vr-onboarding-dialog,.vr-guide-prompt,.vr-ia-model-picker,.vr-ia-mode-tooltip{background:var(--vr-solid-panel,#fff)!important;color:var(--vr-solid-text,#202124)!important;border-color:var(--vr-solid-line,#dedfe3)!important}
.vr-onboarding-dialog{width:min(520px,100%)!important;gap:18px!important;padding:26px!important}
.vr-onboarding-dialog .vr-onboarding-text,.vr-guide-prompt-body,.vr-ia-model-picker .vr-hint{color:var(--vr-solid-muted,#5c626c)!important}
.vr-onboarding-dialog .vr-onboarding-steps>div{border:0;background:var(--vr-solid-subtle);display:flex;flex-direction:column;align-items:center;gap:10px;justify-content:center;min-height:78px;border-radius:12px;font-weight:500}

/* Vector pictograms replace decorative Unicode glyphs in the four-page guide. */
.vr-onboarding-dialog[data-vr-onboarding-page="1"] .vr-onboarding-steps>div:first-child{--vr-onboarding-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Crect%20x%3D%223%22%20y%3D%223%22%20width%3D%2218%22%20height%3D%2218%22%20rx%3D%223%22%2F%3E%3Ccircle%20cx%3D%228.5%22%20cy%3D%228.5%22%20r%3D%221.5%22%2F%3E%3Cpath%20d%3D%22m21%2015-5-5L5%2021%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="1"] .vr-onboarding-steps>div:last-child{--vr-onboarding-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22m12%203%201.8%205.2L19%2010l-5.2%201.8L12%2017l-1.8-5.2L5%2010l5.2-1.8L12%203Z%22%2F%3E%3Cpath%20d%3D%22m19%2015%20.9%202.1L22%2018l-2.1.9L19%2021l-.9-2.1L16%2018l2.1-.9L19%2015Z%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="2"] .vr-onboarding-steps>div:first-child{--vr-onboarding-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M2%2012s4-7%2010-7%2010%207%2010%207-4%207-10%207S2%2012%202%2012Z%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%223%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="2"] .vr-onboarding-steps>div:last-child{--vr-onboarding-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22m12%203%209%205-9%205-9-5%209-5Z%22%2F%3E%3Cpath%20d%3D%22m3%2012%209%205%209-5M3%2016l9%205%209-5%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="3"] .vr-onboarding-steps>div:nth-child(1) button{--vr-onboarding-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M7%2018h11a4%204%200%200%200%200-8%206%206%200%200%200-11-1%204.5%204.5%200%200%200%200%209Z%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="3"] .vr-onboarding-steps>div:nth-child(2) button{--vr-onboarding-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22m12%203%209%205v8l-9%205-9-5V8l9-5Z%22%2F%3E%3Cpath%20d%3D%22m3%208%209%205%209-5m-9%205v8%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="3"] .vr-onboarding-steps>div:nth-child(3) button{--vr-onboarding-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Crect%20x%3D%224%22%20y%3D%224%22%20width%3D%2216%22%20height%3D%2212%22%20rx%3D%222%22%2F%3E%3Cpath%20d%3D%22M2%2020h20l-2-4H4l-2%204Z%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog:not([data-vr-onboarding-page="4"]) .vr-onboarding-steps button:before{content:"";display:block;flex:none;width:38px;height:38px;border-radius:10px;background-color:var(--vr-ux-accent);mask:var(--vr-onboarding-icon) center/24px 24px no-repeat}
.vr-onboarding-dialog:not([data-vr-onboarding-page="4"]) .vr-onboarding-steps>div{padding:0;min-height:0;background:none}
.vr-onboarding-dialog[data-vr-onboarding-page="1"] .vr-onboarding-steps>div{padding:14px 10px;min-height:88px;background:var(--vr-solid-subtle);border:1px solid var(--vr-solid-line);border-radius:8px;text-align:center;font-size:14px;line-height:22px}
.vr-onboarding-dialog[data-vr-onboarding-page="1"] .vr-onboarding-steps>div::before{content:"";display:block;width:24px;height:24px;background:var(--vr-solid-muted);mask:var(--vr-onboarding-icon) center/20px 20px no-repeat}
.vr-onboarding-save-error:not([hidden]){margin:0;color:var(--dsw-alias-semantic-warning,#b36b27);font-size:12px;line-height:18px}
.vr-onboarding-dialog:not([data-vr-onboarding-page="4"]) .vr-onboarding-steps button{display:flex;flex-direction:column;align-items:center;gap:8px;justify-content:center;appearance:none;font:inherit;color:inherit;cursor:pointer;padding:12px 6px;width:100%;min-height:110px;border:1px solid var(--vr-solid-line);border-radius:12px;background:var(--vr-solid-subtle)}
.vr-onboarding-dialog:not([data-vr-onboarding-page="4"]) .vr-onboarding-steps button[aria-pressed="true"]{border-color:var(--vr-ux-accent);background:color-mix(in srgb,var(--vr-ux-accent) 8%,var(--vr-solid-subtle));box-shadow:inset 0 0 0 1px var(--vr-ux-accent)}
.vr-onboarding-dialog:not([data-vr-onboarding-page="4"]) .vr-onboarding-steps button:focus-visible{outline:2px solid var(--vr-ux-accent);outline-offset:2px}

/* Approved composer reference: attachment and access on the left,
   flexible empty middle, compact Vision / model / mic / send on the right. */
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps{grid-template-columns:auto auto minmax(8px,1fr) auto auto auto auto;align-items:center;gap:8px;padding:14px;border:1px solid var(--vr-solid-line);border-radius:16px;background:var(--vr-solid-subtle);min-width:0}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div{min-width:0;min-height:0;padding:0;border:0;border-radius:6px;background:none;display:flex;flex-direction:row;align-items:center;justify-content:center;gap:4px;white-space:nowrap;font-size:12px;line-height:1.4;font-weight:500;color:var(--vr-solid-muted)}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:first-child{grid-column:1/-1;justify-content:flex-start;align-items:flex-start;min-height:54px;white-space:normal;padding:0;text-align:left;font-size:13px;font-weight:400}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(2){grid-column:1;font-size:0}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(3){grid-column:2}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(4){grid-column:4;border:1px solid var(--vr-ux-accent);color:var(--vr-ux-accent);background:color-mix(in srgb,var(--vr-ux-accent) 12%,transparent);padding:5px 7px}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(5){grid-column:5;color:var(--vr-solid-text)}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(6){grid-column:6;font-size:0}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:last-child{grid-column:7;background:var(--vr-solid-text);color:var(--vr-solid-panel);width:26px;height:26px;box-sizing:border-box;border-radius:50%;font-size:0}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:not(:first-child):before{flex:none}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(2):before,.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(3):before,.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(4):before,.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(6):before,.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:last-child:before{content:"";width:15px;height:15px;background:currentColor;mask:var(--vr-composer-icon) center/contain no-repeat}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(2){--vr-composer-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M12%205v14M5%2012h14%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(3){--vr-composer-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M12%203%204%206v5c0%205%203%208%208%2010%205-2%208-5%208-10V6Z%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(4){--vr-composer-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M2%2012s4-7%2010-7%2010%207%2010%207-4%207-10%207S2%2012%202%2012Z%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%223%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(6){--vr-composer-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Crect%20x%3D%229%22%20y%3D%222%22%20width%3D%226%22%20height%3D%2212%22%20rx%3D%223%22%2F%3E%3Cpath%20d%3D%22M5%2010v2a7%207%200%200%200%2014%200v-2M12%2019v3m-3%200h6%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:last-child{--vr-composer-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M12%2019V5m-6%206%206-6%206%206%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(3):after,.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(5):after{content:"";display:block;flex:none;width:10px;height:10px;background:currentColor;mask:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22m6%209%206%206%206-6%22%2F%3E%3C%2Fsvg%3E") center/contain no-repeat}
.vr-onboarding-actions .vr-onboarding-secondary{border:0;padding:8px 10px;color:var(--vr-solid-muted)}
.vr-onboarding-actions .vr-onboarding-primary,.vr-onboarding-actions .vr-onboarding-next,.vr-guide-prompt .vr-btn-save,.vr-settings-ia-root .vr-btn-save:not(:disabled){background:var(--vr-action-blue,#356ac3);color:#fff;border-color:transparent}
.vr-guide-prompt{border-radius:10px;padding:12px;gap:8px;transition:none;box-shadow:0 4px 16px #0002}
.vr-guide-prompt .vr-btn{min-height:30px;padding:4px 10px;font-size:13px;line-height:20px;font-weight:500}
.vr-guide-prompt .vr-btn:not(.vr-btn-save){border:0;background:transparent;color:var(--vr-solid-muted)}
.vr-guide-spot-ring{box-sizing:border-box;transition:none;animation:none;box-shadow:none}
.vr-guide-spot-ring{border:1.5px solid var(--vr-ux-accent)}
.vr-ia-model-picker{padding:22px;overscroll-behavior:contain}.vr-ia-model-picker::backdrop{background:#0008}
.vr-ia-model-picker input{background:var(--vr-solid-subtle);color:var(--vr-solid-text);border:1px solid var(--vr-solid-line)}
.vr-ia-model-search-results{overscroll-behavior:contain;max-height:min(320px,38vh);gap:2px}
.vr-ia-model-search-results>.vr-btn{border:0;border-radius:8px;padding:10px 12px;color:var(--vr-solid-text);background:var(--vr-solid-panel)}
.vr-ia-model-search-results>.vr-btn:hover,.vr-ia-model-search-results>.vr-btn:focus-visible{background:var(--vr-solid-subtle)}
.vr-ia-mode-help>button{appearance:none;background:none;border:0;padding:2px;color:var(--dsw-alias-label-secondary);font:inherit;font-size:0;line-height:1;width:20px;height:20px;display:grid;place-items:center;cursor:help}.vr-ia-mode-help>button:before{content:"";display:block;width:16px;height:16px;background:currentColor;mask:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%229%22%2F%3E%3Cpath%20d%3D%22M12%2011v5m0-8h.01%22%2F%3E%3C%2Fsvg%3E") center/contain no-repeat}
.vr-ia-mode-help>button:focus-visible{outline:2px solid var(--vr-ux-accent);border-radius:4px}
.vr-ia-mode-help .vr-ia-mode-tooltip{display:none;top:auto;bottom:calc(100% + 6px);pointer-events:none}
.vr-ia-mode-help:hover .vr-ia-mode-tooltip,.vr-ia-mode-help:has(button:focus-visible) .vr-ia-mode-tooltip{display:block}
@media(hover:none){.vr-ia-mode-help:focus-within .vr-ia-mode-tooltip{display:block}}
.vr-ia-mode-option:focus-within{outline:none}.vr-ia-mode-option:has(input:focus-visible){outline:2px solid var(--vr-ux-accent);outline-offset:2px}
/* The native card UI already mounts collapsed editors lazily. Avoid the
   legacy offscreen-paint heuristic in this surface: its estimated intrinsic
   height can shift when a field enters the viewport in Electron. */
.vr-settings-ia-root,.vr-settings-ia-root .vr-field,.vr-settings-ia-root .vr-group,.vr-settings-ia-root .vr-ia-plugin-card,.vr-settings-ia-root .vr-ia-plugin-card-body{content-visibility:visible;contain-intrinsic-size:none}
/* Host owns the settings surface, including translucency. Keep layout stability without a competing background layer. */
.vr-settings-ia-root{background:transparent;overflow-anchor:none}
.vr-ia-plugin-card{transition:none}.vr-ia-mode-option{border-radius:10px}.vr-ia-mode-selected{border-color:var(--vr-ux-accent);box-shadow:inset 0 0 0 1px var(--vr-ux-accent)}

/* A flat task-first home instead of nesting disclosure cards in cards. */
.vr-ia-card-list{gap:0}
.vr-settings-ia-root .vr-ia-plugin-card{border:0;border-radius:0;background:transparent}
.vr-settings-ia-root .vr-ia-plugin-card+.vr-ia-plugin-card{border-top:1px solid var(--dsw-alias-border-l2);padding-top:6px;margin-top:12px}
.vr-settings-ia-root .vr-ia-plugin-card-header{padding:12px 0}
.vr-settings-ia-root .vr-ia-plugin-card-body{margin:0;border-top:0}
.vr-settings-ia-root .vr-ia-plugin-card-name{font-size:15px}
.vr-ia-mode-option{border-color:transparent;background:var(--dsw-alias-bg-module-platform);padding:14px 12px}
.vr-ia-mode-option.vr-ia-mode-selected{border-color:var(--vr-ux-accent);background:color-mix(in srgb,var(--vr-ux-accent) 9%,transparent);box-shadow:none}
.vr-ia-mode-option .vr-ia-mode-copy strong{font-size:15px}
.vr-ia-model-summary{padding:11px 12px;border:0;background:var(--dsw-alias-bg-module-platform)}
.vr-ia-model-summary .vr-btn{border:0;padding:6px 9px}
.vr-ia-add-model>summary{border:0;background:var(--dsw-alias-bg-module-platform);text-align:left;color:var(--dsw-alias-label-primary)}
.vr-ia-egress-flow{display:flex;flex-direction:column;gap:7px;padding:10px 12px;margin:12px 0;border-radius:10px;background:var(--dsw-alias-bg-module-platform)}
.vr-ia-flow-row{display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-size:12px;font-weight:600}
.vr-ia-flow-node{display:flex;align-items:center;gap:6px}
.vr-ia-flow-node::before{content:"";display:block;width:17px;height:17px;background:currentColor;mask:var(--vr-flow-icon) center/contain no-repeat}
.vr-ia-flow-image{--vr-flow-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.7'%3E%3Crect x='3' y='3' width='18' height='18' rx='3'/%3E%3Cpath d='m3 17 6-6 4 4 3-3 5 5'/%3E%3Ccircle cx='15.5' cy='8' r='1.5'/%3E%3C/svg%3E")}
.vr-ia-flow-cloud{--vr-flow-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.7'%3E%3Cpath d='M7 18h11a4 4 0 0 0 0-8 6 6 0 0 0-11-1 4.5 4.5 0 0 0 0 9Z'/%3E%3C/svg%3E")}
.vr-ia-flow-local{--vr-flow-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.7'%3E%3Crect x='3' y='4' width='18' height='13' rx='2'/%3E%3Cpath d='M8 21h8m-4-4v4'/%3E%3C/svg%3E")}
.vr-ia-flow-arrow{color:var(--dsw-alias-label-tertiary)}
.vr-ia-egress-flow p{margin:0!important}
.vr-ia-flow-details>summary{font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer}
.vr-ia-flow-details[open]>p{margin-top:8px!important}

/* Maintainer home hierarchy: a single model list with source icons, not stacked panels. */
.vr-settings-ia-root .vr-ia-page-head{align-items:center;margin:0 0 14px}
.vr-settings-ia-root .vr-ia-page-head .vr-hint{margin:3px 0 0}
.vr-settings-ia-root .vr-ia-guide-button{min-height:28px;padding:4px 8px;border:0;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px}
.vr-settings-ia-root .vr-ia-plugin-card+.vr-ia-plugin-card{padding-top:5px;margin-top:8px}
.vr-settings-ia-root .vr-ia-plugin-card-header{padding:9px 0}
.vr-settings-ia-root .vr-ia-subcard{padding:4px 0}
.vr-settings-ia-root .vr-ia-mode-option{padding:12px;min-height:70px}
.vr-settings-ia-root [data-vr-model-status]{margin:0 0 4px}
.vr-settings-ia-root [data-vr-model-status] strong{font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary)}
.vr-settings-ia-root [data-vr-home-routing]{align-items:center;padding:8px 0 12px}
.vr-settings-ia-root [data-vr-home-routing] .vr-hint{margin:2px 0 0}
.vr-settings-ia-root [data-vr-home-model-list]{border:1px solid var(--dsw-alias-border-l2);border-radius:12px;padding:0 12px}
.vr-settings-ia-root [data-vr-home-model-list] .vr-ia-model-summary{display:flex;align-items:center;gap:10px;margin:0;padding:12px 0;border:0;border-radius:0;background:transparent;min-width:0}
.vr-settings-ia-root [data-vr-home-model-list] .vr-ia-model-summary+.vr-ia-model-summary{border-top:1px solid var(--dsw-alias-border-l2)}
.vr-settings-ia-root [data-vr-model-source]::before{content:"";display:block;flex:0 0 30px;height:30px;border-radius:8px;background:var(--dsw-alias-label-secondary);mask:var(--vr-source-icon) center/22px 22px no-repeat}
.vr-settings-ia-root [data-vr-model-source="dsh"]{--vr-source-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.6' stroke-linejoin='round'%3E%3Cpath d='m12 3 9 5-9 5-9-5 9-5Zm9 5v8l-9 5-9-5V8m9 5v8'/%3E%3C/svg%3E")}
.vr-settings-ia-root [data-vr-model-source="local"]{--vr-source-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.6' stroke-linecap='round'%3E%3Crect x='3' y='4' width='18' height='13' rx='2'/%3E%3Cpath d='M8 21h8m-4-4v4'/%3E%3C/svg%3E")}
.vr-settings-ia-root [data-vr-model-source="free"]{--vr-source-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.6' stroke-linejoin='round'%3E%3Cpath d='M7 18h11a4 4 0 0 0 0-8 6 6 0 0 0-11-1 4.5 4.5 0 0 0 0 9Z'/%3E%3C/svg%3E")}
.vr-settings-ia-root [data-vr-home-model-list] .vr-ia-model-summary .vr-ia-grow{flex:1 1 100px}
.vr-settings-ia-root .vr-ia-add-model{margin:0;border-top:1px solid var(--dsw-alias-border-l2)}
.vr-settings-ia-root .vr-ia-add-model>summary{padding:11px 0;background:transparent;font-size:13px;border-radius:0;color:var(--dsw-alias-brand-primary)}
.vr-settings-ia-root .vr-ia-add-model>summary:focus-visible{outline:2px solid var(--vr-ux-accent);outline-offset:2px}
.vr-settings-ia-root .vr-ia-egress-flow[data-vr-egress-notice]{border:0;border-radius:0;background:transparent;padding:10px 0 2px;margin:8px 0 0}
.vr-settings-ia-root .vr-ia-flow-row{font-size:12px}
.vr-settings-ia-root .vr-ia-flow-details>summary,.vr-settings-ia-root .vr-ia-privacy>summary{font-size:12px}
@media(max-width:480px){.vr-settings-ia-root [data-vr-home-model-list]{padding:0 8px}.vr-settings-ia-root [data-vr-model-source]::before{flex-basis:22px}.vr-settings-ia-root .vr-ia-page-head{align-items:flex-start}}


/* Approved mockup: aligned model/source/capability/action columns; responsive stacking. */
.vr-settings-ia-root .vr-ia-section-toolbar{display:flex;align-items:center;justify-content:space-between;gap:10px;position:relative}
.vr-settings-ia-root .vr-ia-section-toolbar>.vr-ia-plugin-card-header{flex:1;min-width:0}
.vr-settings-ia-root .vr-ia-section-toolbar>.vr-ia-add-model{flex:none;position:relative;border:0;margin:0}
.vr-settings-ia-root .vr-ia-section-toolbar>.vr-ia-add-model>summary{background:var(--dsw-alias-brand-primary);color:var(--vr-solid-panel);border-radius:8px;padding:7px 12px;font-weight:600}
.vr-settings-ia-root .vr-ia-section-toolbar>.vr-ia-add-model>.vr-ia-actions{position:absolute;right:0;top:calc(100% + 6px);z-index:12;min-width:220px;display:grid;gap:4px;margin:0;padding:8px;border:1px solid var(--vr-solid-line);border-radius:10px;background:var(--vr-solid-panel);color:var(--vr-solid-text);box-shadow:0 8px 24px #0004}
.vr-settings-ia-root [data-vr-model-table]{padding:0;overflow:visible;--vr-table-columns:minmax(0,1.4fr) minmax(0,1fr) minmax(0,1.05fr) minmax(54px,auto) minmax(46px,auto)}
.vr-settings-ia-root .vr-ia-table-head,.vr-settings-ia-root [data-vr-model-table] .vr-ia-model-summary{display:grid;grid-template-columns:var(--vr-table-columns);gap:8px;align-items:center;padding:10px 12px}
.vr-settings-ia-root .vr-ia-table-head{background:var(--dsw-alias-bg-module-platform);border-radius:11px 11px 0 0;border-bottom:1px solid var(--dsw-alias-border-l2);font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary)}
.vr-settings-ia-root .vr-ia-table-head span:last-child{grid-column:4/6}
.vr-settings-ia-root [data-vr-model-source]::before{display:none}
.vr-settings-ia-root [data-vr-model-source]>.vr-ia-grow{grid-column:1;grid-row:1;display:flex;align-items:center;gap:8px}
.vr-settings-ia-root [data-vr-model-source]>.vr-ia-grow::before{content:"";flex:0 0 20px;height:20px;background:var(--dsw-alias-label-secondary);mask:var(--vr-source-icon) center/19px 19px no-repeat}
.vr-settings-ia-root .vr-ia-model-origin{grid-column:2;grid-row:1;font-size:12px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;min-width:0}
.vr-settings-ia-root .vr-ia-capability-placeholder,.vr-settings-ia-root .vr-ia-free-status{grid-column:3;grid-row:1;font-size:12px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.vr-settings-ia-root .vr-ia-model-test{grid-column:4;grid-row:1}
.vr-settings-ia-root .vr-ia-model-edit{grid-column:5;grid-row:1}
.vr-settings-ia-root .vr-ia-model-menu{position:relative;min-width:0}
.vr-settings-ia-root .vr-ia-model-menu>summary{list-style:none;display:flex;justify-content:center;align-items:center;box-sizing:border-box;min-height:32px;border:0;background:transparent;padding:4px;font-size:12px;line-height:18px}
.vr-settings-ia-root .vr-ia-model-menu>summary::marker{content:""}
.vr-settings-ia-root .vr-ia-model-menu-actions{position:absolute;right:0;top:calc(100% + 4px);z-index:15;min-width:168px;display:grid;gap:2px;padding:6px;background:var(--vr-solid-panel);border:1px solid var(--vr-solid-line);border-radius:8px;box-shadow:0 4px 14px #0003}
.vr-settings-ia-root .vr-ia-model-menu-actions>.vr-btn{display:flex;align-items:center;gap:8px;border:0;text-align:left;padding:6px 8px;min-height:32px}
.vr-settings-ia-root .vr-ia-model-menu-actions>[data-vr-model-action="remove"]{color:var(--vr-status-danger);border-top:1px solid var(--vr-solid-line);border-radius:0 0 4px 4px;margin-top:2px}
.vr-settings-ia-root .vr-ia-model-menu-actions>.vr-hint{padding:4px 8px;margin:0;white-space:normal}
.vr-settings-ia-root .vr-ia-free-actions{grid-column:4/6;grid-row:1;display:flex;gap:5px;align-items:center;justify-content:flex-end}
.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-control]{display:contents!important}
.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-status]{grid-column:3;grid-row:1;overflow-wrap:anywhere}
.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-primary]{grid-column:4;grid-row:1;min-width:0;white-space:nowrap;padding:4px 7px!important}
.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-progress]{grid-column:1/-1;grid-row:2}
.vr-settings-ia-root [data-vr-model-table] .vr-ia-model-summary:has([data-vr-capability-control]) .vr-ia-capability-placeholder{display:none}
.vr-settings-ia-root [data-vr-model-table] .vr-ia-model-summary>.vr-btn{border:1px solid var(--dsw-alias-border-l2);padding:4px 8px;min-height:28px}
.vr-settings-ia-root .vr-ia-privacy{margin-top:16px;padding:14px 0 0;border-top:1px solid var(--dsw-alias-border-l2)}
.vr-settings-ia-root .vr-ia-privacy-heading{font-size:15px;margin:0 0 8px;font-weight:600}
.vr-settings-ia-root .vr-ia-privacy-grid{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:16px;align-items:start}
.vr-settings-ia-root .vr-ia-privacy-grid>.vr-ia-egress-flow{margin:0;padding:0}
.vr-settings-ia-root .vr-ia-privacy-grid>.vr-ia-toggle-row{padding:0 0 0 14px;border-left:1px solid var(--dsw-alias-border-l2);align-items:flex-start}
@container dvr-settings (max-width:540px){.vr-settings-ia-root [data-vr-model-table]{--vr-table-columns:minmax(0,1.2fr) minmax(0,1fr) 104px 56px}.vr-settings-ia-root .vr-ia-table-head{display:none}.vr-settings-ia-root [data-vr-model-source]>.vr-ia-grow{grid-column:1/3}.vr-settings-ia-root .vr-ia-model-origin{grid-column:1;grid-row:2}.vr-settings-ia-root .vr-ia-capability-placeholder,.vr-settings-ia-root .vr-ia-free-status,.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-status]{grid-column:2/5;grid-row:2}.vr-settings-ia-root .vr-ia-model-edit{grid-column:4}.vr-settings-ia-root .vr-ia-model-test,.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-primary]{grid-column:3}.vr-settings-ia-root .vr-ia-free-actions{grid-column:3/5}.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-progress]{grid-row:3}.vr-settings-ia-root .vr-ia-privacy-grid{grid-template-columns:1fr;gap:10px}.vr-settings-ia-root .vr-ia-privacy-grid>.vr-ia-toggle-row{border-left:0;padding:4px 0}}


/* Final approved home details. Container width matters inside the Host settings dialog. */
.vr-settings-ia-root{container-type:inline-size;container-name:dvr-settings}
.vr-settings-ia-root .vr-ia-page-title{display:flex;align-items:center;gap:9px;font-size:22px;line-height:1.25}
.vr-settings-ia-root .vr-ia-page-title>.vr-ia-section-icon{width:25px;height:25px}
.vr-settings-ia-root .vr-ia-section-icon{flex:none;color:var(--dsw-alias-label-primary)}
.vr-settings-ia-root .vr-ia-guide-button{border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:6px 10px}
.vr-settings-ia-root [data-vr-settings-card="local"],.vr-settings-ia-root [data-vr-settings-card="advanced"],.vr-settings-ia-root [data-vr-settings-card="diagnostics"]{margin-top:0;padding-top:0}
.vr-settings-ia-root [data-vr-settings-card="local"]{margin-top:9px}
.vr-settings-ia-root [data-vr-settings-card="local"] .vr-ia-plugin-card-header,.vr-settings-ia-root [data-vr-settings-card="advanced"] .vr-ia-plugin-card-header,.vr-settings-ia-root [data-vr-settings-card="diagnostics"] .vr-ia-plugin-card-header{min-height:40px;padding:10px 1px}
.vr-settings-ia-root .vr-ia-flow-node{padding:6px 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-module-platform)}
.vr-settings-ia-root .vr-ia-table-head,.vr-settings-ia-root [data-vr-model-table] .vr-ia-model-summary{grid-template-columns:var(--vr-table-columns)}
.vr-settings-ia-root [data-vr-model-table]{--vr-table-columns:minmax(0,1.65fr) minmax(0,1fr) minmax(0,1fr) 104px 60px}
.vr-settings-ia-root [data-vr-model-table] .vr-ia-model-summary>.vr-btn{justify-self:stretch}
.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-primary]{justify-self:stretch}
@container dvr-settings (max-width:540px){.vr-settings-ia-root [data-vr-model-table]{--vr-table-columns:minmax(0,1.2fr) minmax(0,1fr) 104px 56px}.vr-settings-ia-root .vr-ia-mode-options{gap:6px}.vr-settings-ia-root .vr-ia-mode-option{padding:9px 7px}}
@container dvr-settings (max-width:370px){.vr-settings-ia-root .vr-ia-mode-options{grid-template-columns:1fr}.vr-settings-ia-root .vr-ia-page-title{font-size:18px}.vr-settings-ia-root .vr-ia-page-title>.vr-ia-section-icon{width:20px;height:20px}}


/* Actual macOS review at 8b57d6e: the Host brand token is white in dark mode,
   and verbose capability status inflated a single row. Keep the approved blue
   control accent and compact row while retaining full status in the tooltip. */
.vr-settings-ia-root{--vr-action-blue:#2d65bf;--vr-status-danger:#aa2a2a;--vr-status-warning:#79520b;--vr-status-success:#18794e}
body[data-ds-dark-theme] .vr-settings-ia-root{--vr-action-blue:#386dcc;--vr-status-danger:#f88b8b;--vr-status-warning:#f3c579;--vr-status-success:#83d7ad}
.vr-settings-ia-root .vr-ia-section-toolbar>.vr-ia-add-model>summary{background:var(--vr-action-blue);color:#fff}
.vr-settings-ia-root input[role="switch"]:checked{background:var(--vr-action-blue);border-color:var(--vr-action-blue)}
.vr-settings-ia-root input[role="switch"]:checked:before{background:#fff}
.vr-settings-ia-root .vr-ia-mode-option input{accent-color:var(--vr-action-blue)}
.vr-settings-ia-root [data-vr-model-status]:empty{display:none}
.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-status]{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.4}
.vr-settings-ia-root [data-vr-settings-card="strategy"] [data-vr-strategy-expert]:not([open]){padding:0;margin:0;border:0}

.vr-settings-ia-root [data-vr-settings-card="strategy"] .vr-ia-plugin-card-body{padding-bottom:0}

@media (max-width:560px){.vr-ia-mode-options{grid-template-columns:1fr}.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps{gap:4px;padding:10px}.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div{font-size:11px}.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(2),.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(6),.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:last-child{font-size:0}.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(4){padding:4px}.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(3):before{display:none}.vr-onboarding-dialog{padding:16px!important}.vr-onboarding-dialog[data-vr-onboarding-page="3"] .vr-onboarding-steps{grid-template-columns:1fr}}
@media (max-width:760px){.vr-ia-page-head{align-items:stretch;flex-direction:column}.vr-ia-guide-button{align-self:flex-start}.vr-ia-subgrid{grid-template-columns:1fr}.vr-ia-card-footer{align-items:flex-start;flex-direction:column}.vr-ia-save-actions{width:100%;justify-content:flex-end}}

/* DVR settings visual contract: see docs/architecture/dvr-settings-design.md.
   Productive UI: native text roles, 4px spatial rhythm, deliberate group gaps.
   One final home layout block owns density instead of incremental overrides. */
.vr-settings-ia-root{
  --vr-type-title:18px;--vr-line-title:28px;
  --vr-type-section:14px;--vr-line-section:22px;
  --vr-type-body:14px;--vr-line-body:22px;
  --vr-type-caption:12px;--vr-line-caption:18px;
  --vr-space-1:4px;--vr-space-2:8px;--vr-space-3:12px;--vr-space-4:16px;--vr-space-section:24px;
  --vr-disclosure-hover:color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent);--vr-disclosure-active:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent);
  --vr-weight-heading:600;--vr-weight-body:400;
  --vr-action-height:28px;
}
.vr-settings-ia-root .vr-ia-page-head{flex-direction:row;align-items:center;gap:var(--vr-space-3);margin:0 0 var(--vr-space-4)}
.vr-settings-ia-root .vr-ia-page-title{margin:0;font-size:var(--vr-type-title);line-height:var(--vr-line-title);font-weight:500;gap:var(--vr-space-2)}
.vr-settings-ia-root .vr-ia-page-title>.vr-ia-section-icon{width:18px;height:18px}
.vr-settings-ia-root .vr-ia-guide-button{box-sizing:border-box;height:var(--vr-action-height);min-height:var(--vr-action-height);padding:0 var(--vr-space-2);font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);border-radius:var(--dsw-radius-sm,6px)}
.vr-settings-ia-root .vr-ia-card-list{gap:0;padding:0;margin:0}
.vr-settings-ia-root .vr-ia-plugin-card+.vr-ia-plugin-card{margin-top:var(--vr-space-section);padding-top:0;border-top:0}
.vr-settings-ia-root .vr-ia-plugin-card-header{min-height:24px;padding:0;gap:var(--vr-space-2)}
.vr-settings-ia-root .vr-ia-plugin-card-name,.vr-settings-ia-root .vr-ia-privacy-heading{font-size:var(--vr-type-section);line-height:var(--vr-line-section);font-weight:var(--vr-weight-heading)}
.vr-settings-ia-root .vr-ia-plugin-card-body{padding:0;margin:0}
.vr-settings-ia-root [data-vr-settings-card="strategy"] .vr-ia-subcard,.vr-settings-ia-root [data-vr-settings-card="general"] .vr-ia-subcard{margin:0;padding:0}
.vr-settings-ia-root .vr-ia-mode-options{gap:var(--vr-space-3);margin-top:var(--vr-space-2)}
.vr-settings-ia-root .vr-ia-mode-option{min-height:64px;padding:var(--vr-space-3);gap:var(--vr-space-1);border-radius:var(--dsw-radius-md,8px);border-color:var(--dsw-alias-border-l2);background:transparent}
.vr-settings-ia-root .vr-ia-mode-option.vr-ia-mode-selected{border-color:var(--vr-ux-accent);background:color-mix(in srgb,var(--vr-ux-accent) 9%,transparent)}
.vr-settings-ia-root .vr-ia-mode-select{gap:var(--vr-space-2);align-items:flex-start}
.vr-settings-ia-root .vr-ia-mode-option input{margin:var(--vr-space-1) 0 0}
.vr-settings-ia-root .vr-ia-mode-copy{gap:0}
.vr-settings-ia-root .vr-ia-mode-option .vr-ia-mode-copy strong{font-size:var(--vr-type-body);line-height:var(--vr-line-body);font-weight:500}
.vr-settings-ia-root .vr-ia-mode-copy .vr-hint{font-size:var(--vr-type-caption);line-height:var(--vr-line-caption)}

.vr-settings-ia-root [data-vr-settings-card="strategy"] [data-vr-strategy-expert][open]{padding:var(--vr-space-1) 0 var(--vr-space-2)}
.vr-settings-ia-root [data-vr-settings-card="strategy"] [data-vr-strategy-expert][open] .vr-ia-subcard{padding:var(--vr-space-1) 0}
.vr-settings-ia-root [data-vr-settings-card="strategy"] .vr-ia-mode-header{justify-content:flex-end;min-height:0;margin:0 0 var(--vr-space-1)}
.vr-settings-ia-root [data-vr-home-routing]{padding:var(--vr-space-1) 0 var(--vr-space-2);gap:var(--vr-space-2)}
.vr-settings-ia-root [data-vr-home-routing] .vr-ia-field-head{margin:0}
.vr-settings-ia-root [data-vr-home-routing] .vr-label,.vr-settings-ia-root .vr-ia-privacy-grid .vr-label{font-size:var(--vr-type-body);line-height:var(--vr-line-body);font-weight:500}
.vr-settings-ia-root [data-vr-home-routing] .vr-hint{margin:0;font-size:var(--vr-type-caption);line-height:var(--vr-line-caption)}
.vr-settings-ia-root .vr-ia-section-toolbar{gap:var(--vr-space-2)}
.vr-settings-ia-root .vr-ia-section-toolbar>.vr-ia-add-model>summary{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:var(--vr-action-height);min-height:var(--vr-action-height);padding:0 var(--vr-space-2);font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);font-weight:500;white-space:nowrap;text-align:center}
.vr-settings-ia-root .vr-ia-table-head{padding:var(--vr-space-1) var(--vr-space-3);font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);font-weight:500;gap:var(--vr-space-2)}
.vr-settings-ia-root [data-vr-model-table] .vr-ia-model-summary{padding:var(--vr-space-2) var(--vr-space-3);gap:var(--vr-space-2);min-height:44px;box-sizing:border-box}
.vr-settings-ia-root [data-vr-model-source]>.vr-ia-grow{gap:var(--vr-space-2);min-width:0}
.vr-settings-ia-root [data-vr-model-source]>.vr-ia-grow::before{flex-basis:16px;height:16px;mask-size:16px 16px}
.vr-settings-ia-root .vr-ia-model-summary strong{font-size:var(--vr-type-body);line-height:var(--vr-line-body);font-weight:500;min-width:0;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.vr-settings-ia-root .vr-ia-model-origin,.vr-settings-ia-root .vr-ia-free-status,.vr-settings-ia-root .vr-ia-capability-placeholder,.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-status]{font-size:var(--vr-type-caption);line-height:var(--vr-line-caption)}
.vr-settings-ia-root [data-vr-model-table] .vr-ia-model-summary>.vr-btn,.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-primary]{box-sizing:border-box;min-height:var(--vr-action-height);font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);padding:var(--vr-space-1) var(--vr-space-1)!important;font-weight:400}
.vr-settings-ia-root .vr-ia-privacy{margin-top:var(--vr-space-3);padding:var(--vr-space-3) 0 0}
.vr-settings-ia-root .vr-ia-privacy-heading{margin:0 0 var(--vr-space-2)}
.vr-settings-ia-root .vr-ia-privacy-grid{grid-template-columns:minmax(0,1.8fr) minmax(0,1fr);gap:var(--vr-space-4);align-items:start}
.vr-settings-ia-root .vr-ia-privacy-grid>.vr-ia-egress-flow{gap:var(--vr-space-1)}
.vr-settings-ia-root .vr-ia-flow-row{gap:var(--vr-space-1);font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);font-weight:500}
.vr-settings-ia-root .vr-ia-flow-node{padding:2px var(--vr-space-1);gap:var(--vr-space-1)}
.vr-settings-ia-root .vr-ia-flow-node::before{width:14px;height:14px}
.vr-settings-ia-root .vr-ia-privacy-grid>.vr-ia-toggle-row{gap:var(--vr-space-2);padding:0 0 0 var(--vr-space-4);border-left:0}
.vr-settings-ia-root .vr-ia-privacy-grid .vr-ia-field-head{margin:0;flex-direction:column;align-items:flex-start;gap:2px}.vr-settings-ia-root .vr-ia-privacy-grid .vr-ia-field-head>.vr-label{white-space:nowrap}.vr-settings-ia-root .vr-ia-privacy-grid .vr-ia-badges{flex-wrap:wrap;max-width:100%}.vr-settings-ia-root .vr-ia-privacy-grid>.vr-ia-toggle-row>input{flex-shrink:0}
.vr-settings-ia-root .vr-ia-privacy-grid .vr-hint{font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);margin:0}
.vr-settings-ia-root .vr-ia-flow-details>summary{line-height:var(--vr-line-caption)}
.vr-settings-ia-root .vr-ia-model-origin{overflow-wrap:anywhere;white-space:normal;min-width:0}
.vr-settings-ia-root .vr-free-pending-label{display:block;color:var(--vr-solid-muted);font-size:11px;line-height:16px}
.vr-settings-ia-root .vr-ia-status:empty{display:none}
.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-primary]{max-width:100%;white-space:nowrap;overflow-wrap:normal}
.vr-settings-ia-root [data-vr-model-table] .vr-ia-free-actions{justify-content:flex-start;flex-wrap:wrap;min-width:0;gap:var(--vr-space-1)}
.vr-settings-ia-root [data-vr-model-table] .vr-ia-free-actions .vr-ia-badges{flex-basis:100%;order:1;gap:var(--vr-space-1);font-size:11px}
.vr-settings-ia-root .vr-ia-mode-help>button{width:24px;height:24px}
@container dvr-settings (max-width:340px){.vr-settings-ia-root [data-vr-model-table]{--vr-table-columns:minmax(0,1.2fr) minmax(0,1fr) 100px 52px}}
.vr-settings-ia-root .vr-ia-plugin-card+.vr-ia-plugin-card:is([data-vr-settings-card="local"],[data-vr-settings-card="advanced"],[data-vr-settings-card="diagnostics"]){margin:0;padding:0;border-top:1px solid var(--dsw-alias-border-l2)}
.vr-settings-ia-root .vr-ia-plugin-card+.vr-ia-plugin-card[data-vr-settings-card="local"]{margin-top:var(--vr-space-section)}
.vr-settings-ia-root [data-vr-settings-card="local"] .vr-ia-plugin-card-header,.vr-settings-ia-root [data-vr-settings-card="advanced"] .vr-ia-plugin-card-header,.vr-settings-ia-root [data-vr-settings-card="diagnostics"] .vr-ia-plugin-card-header{min-height:44px;padding:var(--vr-space-2) var(--vr-space-1);gap:var(--vr-space-2);border-radius:6px}
.vr-settings-ia-root .vr-ia-section-icon{width:16px;height:16px}
@container dvr-settings (max-width:540px){.vr-settings-ia-root .vr-ia-privacy-grid{grid-template-columns:1fr;gap:var(--vr-space-2)}.vr-settings-ia-root .vr-ia-privacy-grid>.vr-ia-toggle-row{border-left:0;padding:0}}
@container dvr-settings (max-width:340px){.vr-settings-ia-root .vr-ia-page-head{flex-wrap:wrap}}


/* Shared presentation finish: guide, chooser, editors and disclosure stack.
   Keep native typography and the same 4/8/12/16 rhythm without host zoom. */
.vr-settings-ia-root .vr-ia-card-footer{padding:8px 0 0;gap:8px;flex-wrap:wrap}
.vr-settings-ia-root .vr-ia-card-footer .vr-btn{box-sizing:border-box;min-height:28px;padding:4px 10px;font-size:12px;line-height:18px}
.vr-settings-ia-root .vr-ia-plugin-card[data-vr-settings-card="general"] .vr-ia-section-toolbar>.vr-ia-plugin-card-header .vr-ia-chevron{margin-right:4px}
.vr-settings-ia-root .vr-ia-plugin-card:is([data-vr-settings-card="local"],[data-vr-settings-card="advanced"],[data-vr-settings-card="diagnostics"]) .vr-ia-plugin-card-header[aria-expanded="false"] .vr-ia-chevron{transform:rotate(-90deg)}
.vr-settings-ia-root .vr-ia-plugin-card:is([data-vr-settings-card="local"],[data-vr-settings-card="advanced"],[data-vr-settings-card="diagnostics"]) .vr-ia-plugin-card-header[aria-expanded="true"] .vr-ia-chevron{transform:none}
.vr-settings-ia-root button.vr-ia-plugin-card-header,.vr-settings-ia-root button.vr-ia-plugin-card-header[aria-expanded="true"]{background:transparent;border-radius:6px}
.vr-settings-ia-root button.vr-ia-plugin-card-header:hover{background:var(--vr-disclosure-hover)}
.vr-settings-ia-root button.vr-ia-plugin-card-header:active{background:var(--vr-disclosure-active)}
.vr-settings-ia-root button.vr-ia-plugin-card-header:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.vr-settings-ia-root .vr-ia-plugin-card:is([data-vr-settings-card="local"],[data-vr-settings-card="advanced"],[data-vr-settings-card="diagnostics"]).vr-ia-plugin-card-open .vr-ia-plugin-card-body{padding:var(--vr-space-3) 4px var(--vr-space-4)}
.vr-settings-ia-root .vr-ia-subcard .vr-field{gap:4px;padding:12px 0}
.vr-settings-ia-root .vr-ia-subcard .vr-field .vr-label{font-size:13px;line-height:20px;font-weight:500}
.vr-settings-ia-root .vr-ia-subcard .vr-field .vr-hint{font-size:12px;line-height:18px}
.vr-settings-ia-root .vr-ia-subcard .vr-input{box-sizing:border-box;min-height:32px;font-size:14px;line-height:22px}
.vr-settings-ia-root [data-vr-local-model-editor]{margin:auto;max-height:min(80vh,680px);overflow-y:auto;border:1px solid var(--dsw-alias-border-l2);border-radius:8px}
.vr-settings-ia-root [data-vr-local-model-editor]>.vr-ia-subcard{padding:8px 0}
.vr-settings-ia-root [data-vr-local-model-editor] .vr-ia-backend-head{padding:8px 0 4px;gap:8px}
.vr-settings-ia-root [data-vr-local-model-editor] .vr-ia-backend-head strong{font-size:14px;line-height:22px;font-weight:500}
.vr-settings-ia-root #vr-vision-backend-chain{margin-top:8px;padding:12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px}
.vr-settings-ia-root #vr-vision-backend-chain .vr-ia-field-head{gap:8px}
.vr-settings-ia-root #vr-vision-backend-chain .vr-chain-row{gap:8px}
.vr-settings-ia-root .vr-ia-model-picker{padding:16px;border-radius:8px;background:var(--vr-solid-panel,#fff)!important;color:var(--vr-solid-text,#202124)!important;border-color:var(--vr-solid-line,#dedfe3)!important;box-shadow:0 18px 60px #0005}
.vr-settings-ia-root .vr-ia-model-picker::backdrop{background:rgb(0 0 0 / 32%);-webkit-backdrop-filter:var(--dsw-mask-blur,blur(12px));backdrop-filter:var(--dsw-mask-blur,blur(12px))}
.vr-settings-ia-root .vr-owned-benchmark-dialog{width:min(440px,calc(100vw - 32px));padding:16px}
.vr-settings-ia-root .vr-owned-benchmark-dialog>section{min-width:0;margin:12px 0}
.vr-settings-ia-root .vr-owned-benchmark-dialog .vr-hint{margin:4px 0;overflow-wrap:anywhere}
.vr-settings-ia-root .vr-owned-benchmark-result{margin-top:8px;background:transparent;border:0;padding:0}
.vr-settings-ia-root .vr-owned-benchmark-result .vr-failed{color:var(--vr-status-danger);background:transparent;border:0;padding:0;margin:4px 0;font-size:12px;line-height:18px;overflow-wrap:anywhere}
.vr-settings-ia-root .vr-owned-dialog-close:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,var(--vr-ux-accent));outline-offset:2px}
.vr-settings-ia-root .vr-owned-benchmark-dialog .vr-ia-picker-head{margin-bottom:12px}
.vr-settings-ia-root .vr-owned-benchmark-dialog .vr-ia-picker-head h3{font-size:18px;line-height:28px;font-weight:500}
.vr-settings-ia-root .vr-owned-benchmark-dialog .vr-ia-picker-head .vr-hint{overflow-wrap:anywhere}
.vr-settings-ia-root .vr-owned-dialog-close{display:inline-flex;align-items:center;justify-content:center;flex:none;width:28px;min-width:28px;height:28px;border:0;background:transparent;color:var(--vr-solid-muted);border-radius:6px;cursor:pointer}
.vr-settings-ia-root .vr-owned-dialog-close:hover{background:var(--vr-solid-subtle)}
.vr-owned-benchmark-state{display:flex;align-items:center;gap:8px;font-size:12px;line-height:18px;margin:0 0 8px}
.vr-owned-status-dot{width:6px;height:6px;border-radius:50%;background:var(--vr-solid-muted);flex:none}
.vr-owned-status-dot[data-state="unknown"]{background:#b68a42}
.vr-owned-status-dot[data-state="rejected"]{background:#b95c5c}
.vr-settings-ia-root .vr-owned-benchmark-row{display:flex;align-items:center;gap:12px;min-height:44px;padding:8px 0;border-top:1px solid var(--dsw-alias-border-l2,var(--vr-solid-line))}
.vr-owned-benchmark-row .vr-btn{flex:none;white-space:nowrap;min-height:32px}
.vr-settings-ia-root .vr-ui-glyph{flex:none;vertical-align:middle}
.vr-owned-benchmark-row>.vr-ui-glyph{color:var(--vr-solid-muted)}
.vr-owned-benchmark-state[data-state="verified"]{color:var(--vr-status-success)}
.vr-owned-benchmark-state[data-state="error"]{color:var(--vr-status-danger);align-items:flex-start}
.vr-owned-benchmark-state[data-state="error"] .vr-owned-status-dot{background:var(--vr-status-danger);margin-top:6px}
.vr-settings-ia-root [data-vr-egress-pending]{color:var(--vr-status-warning);font-weight:500}
.vr-settings-ia-root .vr-free-pending-label{color:var(--vr-status-warning)}
.vr-settings-ia-root .vr-owned-benchmark-dialog .vr-owned-test-disclosure{padding-top:8px;border-top:1px solid var(--vr-solid-line);margin-top:4px}
.vr-settings-ia-root .vr-owned-benchmark-dialog .vr-owned-add-footer{padding-top:4px;margin-top:4px}
.vr-settings-ia-root .vr-owned-benchmark-dialog .vr-owned-add-footer>.vr-btn{min-height:32px}
.vr-owned-benchmark-row .vr-hint{margin:2px 0 0}
.vr-owned-benchmark-label{font-size:14px;line-height:22px}
.vr-owned-benchmark-detail{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,var(--vr-solid-muted));padding:4px 0;overflow-wrap:anywhere}
.vr-owned-benchmark-detail>summary{cursor:pointer}
.vr-settings-ia-root .vr-owned-benchmark-dialog .vr-btn-save:not(:disabled){background:var(--vr-action-blue);color:#fff;border-color:transparent}
@media(max-width:400px){.vr-settings-ia-root .vr-owned-benchmark-row{align-items:flex-start;flex-wrap:wrap}}
.vr-settings-ia-root .vr-ia-picker-head{margin-bottom:12px;gap:12px;align-items:flex-start}
.vr-settings-ia-root .vr-ia-picker-head h3{font-size:18px;line-height:28px;font-weight:500;margin:0 0 4px}
.vr-settings-ia-root .vr-ia-picker-head .vr-hint,.vr-settings-ia-root .vr-ia-model-picker .vr-hint{font-size:12px;line-height:18px}
.vr-settings-ia-root .vr-ia-picker-head>button{min-width:28px;height:28px;padding:0;font-size:18px;line-height:24px}
.vr-settings-ia-root .vr-ia-model-picker>input{min-height:36px;margin:4px 0 8px;font-size:14px;line-height:22px}
.vr-settings-ia-root .vr-ia-model-search-results{gap:2px}
.vr-settings-ia-root .vr-ia-model-search-results>.vr-btn{min-height:44px;padding:8px;border-radius:6px;font-size:14px;line-height:22px}
.vr-settings-ia-root .vr-ia-model-search-results>.vr-btn[aria-pressed="true"]{background:color-mix(in srgb,var(--vr-ux-accent) 12%,var(--vr-solid-panel));box-shadow:inset 0 0 0 1px var(--vr-ux-accent)}
.vr-settings-ia-root .vr-ia-picker-check{display:grid;place-items:center;width:20px;height:20px;flex:none;color:var(--vr-ux-accent)}
.vr-settings-ia-root .vr-ia-picker-secondary{margin-inline-end:auto}
.vr-settings-ia-root .vr-visually-hidden{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
.vr-settings-ia-root .vr-ia-model-search-results>.vr-btn .vr-ia-grow{gap:0}
.vr-settings-ia-root .vr-ia-picker-footer{margin-top:12px;align-items:center;gap:8px;padding-top:12px;border-top:1px solid var(--vr-solid-line)}
.vr-settings-ia-root .vr-ia-picker-footer>.vr-owned-text-action{font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);min-height:30px;padding:4px 6px}
.vr-settings-ia-root .vr-ia-picker-footer>.vr-owned-text-action:focus-visible{outline:2px solid var(--vr-ux-accent);outline-offset:1px;border-radius:4px}
.vr-settings-ia-root .vr-owned-local-editor{width:min(440px,calc(100vw - 32px))}
.vr-settings-ia-root .vr-owned-local-editor .vr-ia-subcard{padding:0;margin:12px 0 0;border:0;background:transparent}
.vr-settings-ia-root .vr-owned-local-editor .vr-ia-subcard .vr-field{padding:0;margin:0 0 12px;border:0}
.vr-settings-ia-root .vr-owned-local-editor .vr-ia-backend-head{align-items:center;padding:0 0 12px}
.vr-settings-ia-root .vr-local-advanced{display:flex;align-items:center;gap:6px;border:0;background:transparent;color:var(--vr-solid-muted);font:inherit;font-size:12px;min-height:32px;padding:4px 0;cursor:pointer}
.vr-settings-ia-root .vr-local-advanced .vr-ia-chevron:not(.vr-ia-chevron-open){transform:rotate(-90deg)}

.vr-settings-ia-root .vr-owned-text-action:disabled{opacity:.45;cursor:default;text-decoration:none}
.vr-settings-ia-root .vr-owned-benchmark-state[data-state="running"] .vr-owned-status-dot{background:var(--vr-ux-accent)}
.vr-settings-ia-root .vr-routing-expert{margin:0;padding:0}.vr-settings-ia-root .vr-routing-expert[open]>.vr-owned-routing-group{margin-top:12px}
.vr-settings-ia-root .vr-ia-diagnostic-report{margin:12px 0;font-size:12px;line-height:18px}.vr-settings-ia-root .vr-ia-diagnostic-report textarea{display:block;box-sizing:border-box;width:100%;margin-top:8px;resize:vertical;font-family:monospace;font-size:12px;line-height:18px}
.vr-onboarding-dialog{box-sizing:border-box;gap:12px!important;padding:20px!important}
.vr-onboarding-dialog .vr-onboarding-title{font-size:18px;line-height:28px;font-weight:500}
.vr-onboarding-dialog .vr-onboarding-text{font-size:13px;line-height:20px}
.vr-onboarding-dialog>.vr-onboarding-text:first-child{font-size:12px;line-height:18px;font-weight:500;letter-spacing:0;padding-bottom:8px}
.vr-onboarding-dialog .vr-onboarding-steps{gap:8px}
.vr-onboarding-dialog:not([data-vr-onboarding-page="4"]) .vr-onboarding-steps button{box-sizing:border-box;min-height:88px;height:100%;gap:8px;padding:12px 8px;font-size:14px;line-height:22px;font-weight:500;border-radius:8px}
.vr-onboarding-dialog:not([data-vr-onboarding-page="4"]) .vr-onboarding-steps button:before{width:24px;height:24px;mask-size:20px 20px}
.vr-onboarding-dialog .vr-onboarding-actions{gap:8px;padding-top:4px}
.vr-onboarding-dialog .vr-onboarding-actions button{box-sizing:border-box;min-height:32px;padding:4px 12px;font-size:13px;line-height:20px;font-weight:500}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps{padding:12px;border-radius:12px}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:first-child{min-height:48px;font-size:13px;line-height:20px}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(4){padding:4px 6px}
@media(max-width:560px){.vr-onboarding-dialog{padding:16px!important}.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps{padding:8px;gap:4px}}


/* Optical alignment: use actual centered content boxes, not a text plus glyph
   or fixed-height boxes with asymmetric padding. */
.vr-settings-ia-root .vr-ia-add-icon,.vr-settings-ia-root .vr-ia-section-icon,.vr-settings-ia-root .vr-ia-chevron{display:block;flex:none;align-self:center}
.vr-settings-ia-root .vr-ia-add-label{display:block;line-height:18px}
.vr-settings-ia-root .vr-ia-add-model>summary::marker{content:""}
.vr-settings-ia-root .vr-ia-section-toolbar>.vr-ia-plugin-card-header{align-items:center}
.vr-settings-ia-root .vr-ia-guide-button,.vr-settings-ia-root [data-vr-model-table] .vr-ia-model-summary>.vr-btn,.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-primary],.vr-settings-ia-root .vr-ia-card-footer .vr-btn,.vr-settings-ia-root .vr-ia-picker-head>button{display:inline-flex;justify-content:center;align-items:center;text-align:center}
.vr-settings-ia-root .vr-ia-mode-help>button{box-sizing:border-box;padding:0;align-items:center;justify-items:center}
.vr-settings-ia-root .vr-ia-flow-arrow{display:inline-flex;align-items:center;justify-content:center;min-width:14px;height:18px;line-height:18px}
.vr-settings-ia-root :is(summary.vr-settings-disclosure,button.vr-settings-disclosure){display:flex;box-sizing:border-box;width:100%;min-height:32px;align-items:center;justify-content:flex-start;gap:8px;margin:0;padding:4px 0;list-style:none;cursor:pointer;font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);font-weight:400;color:var(--dsw-alias-label-secondary);background:transparent;border:0;border-radius:6px}
.vr-settings-ia-root .vr-settings-disclosure>span{font:inherit;color:inherit}
.vr-settings-ia-root .vr-settings-disclosure:hover{background:var(--vr-disclosure-hover)}
.vr-settings-ia-root .vr-settings-disclosure:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.vr-settings-ia-root .vr-settings-disclosure::-webkit-details-marker,.vr-settings-ia-root .vr-ia-flow-details>summary::-webkit-details-marker{display:none}
.vr-settings-ia-root .vr-settings-disclosure::marker{content:""}
.vr-settings-ia-root .vr-settings-disclosure::before,.vr-settings-ia-root .vr-ia-flow-details>summary::before{content:"";box-sizing:border-box;width:7px;height:7px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(-45deg);flex:none;margin-left:3px}
.vr-settings-ia-root details[open]>.vr-settings-disclosure::before,.vr-settings-ia-root .vr-settings-disclosure[aria-expanded="true"]::before,.vr-settings-ia-root .vr-ia-flow-details[open]>summary::before{transform:rotate(45deg)}
.vr-settings-ia-root .vr-ia-flow-details>summary{display:flex;align-items:center;gap:5px;list-style:none}
.vr-settings-ia-root .vr-ia-save-dock{position:sticky;bottom:0;z-index:6;box-sizing:border-box;margin-top:12px;padding:8px 12px;border:1px solid var(--vr-solid-line);border-radius:8px 8px 0 0;background:var(--vr-solid-panel,#fff);color:var(--vr-solid-text,#202124);box-shadow:0 -4px 16px #0002;max-height:40vh;overflow:auto}
.vr-settings-ia-root .vr-ia-save-dock .vr-ia-card-footer{align-items:center;flex-direction:row;justify-content:flex-end;gap:8px;flex-wrap:wrap;padding:6px 0;border-top:1px solid var(--vr-solid-line)}
.vr-settings-ia-root .vr-ia-save-dock .vr-ia-card-footer:first-child{border-top:0}
.vr-settings-ia-root .vr-ia-save-dock .vr-ia-save-section{font-size:12px;line-height:18px;flex:none;color:var(--vr-solid-text)}
.vr-settings-ia-root .vr-ia-save-dock .vr-ia-save-actions{width:auto;margin-left:auto;justify-content:flex-end}
.vr-settings-ia-root .vr-ia-save-dock .vr-hint{color:var(--vr-solid-muted)}

.vr-onboarding-dialog .vr-onboarding-actions button{display:inline-flex;align-items:center;justify-content:center;text-align:center}

.vr-settings-ia-root .vr-ia-picker-manual-fields{display:grid;gap:8px;margin-top:12px}
.vr-settings-ia-root .vr-ia-picker-manual-fields label{display:grid;gap:4px;min-width:0}
.vr-settings-ia-root .vr-ia-picker-manual-fields .vr-input{width:100%;box-sizing:border-box}
.vr-settings-ia-root .vr-ia-picker-manual-fields>.vr-btn{justify-self:end}

.vr-settings-ia-root .vr-owned-routing-group{margin:10px 0}
.vr-settings-ia-root .vr-routing-segment{display:flex;gap:6px;flex-wrap:wrap;margin-top:5px}
.vr-settings-ia-root .vr-routing-choice{font:inherit;font-size:12px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;padding:6px 10px;background:transparent;color:inherit}
.vr-settings-ia-root .vr-routing-choice[data-active="1"]{border-color:var(--dsw-alias-label-dimmed);background:var(--dsw-alias-bg-layer-2)}
.vr-settings-ia-root .vr-routing-choice:disabled{opacity:.5}
.vr-settings-ia-root .vr-owned-capability-table{width:100%;border-collapse:collapse;font-size:12px;margin:10px 0}
.vr-settings-ia-root .vr-owned-capability-table td,.vr-settings-ia-root .vr-owned-capability-table th{padding:6px 4px;text-align:left;border-bottom:1px solid var(--dsw-alias-border-l2)}
/* OCR follows the same flat settings-row rhythm. Only actionable operations
   compete for space; offline import remains accessible in a native disclosure. */
.vr-settings-ia-root .vr-ia-ocr-panel{display:flex;flex-direction:column;gap:var(--vr-space-3);padding:0 0 var(--vr-space-3)}
.vr-settings-ia-root .vr-ia-ocr-heading{display:flex;align-items:center;justify-content:space-between;gap:var(--vr-space-2)}
.vr-settings-ia-root .vr-ia-ocr-heading .vr-ia-subtitle{margin:0;font-size:var(--vr-type-section);line-height:var(--vr-line-section)}
.vr-settings-ia-root .vr-ia-ocr-refresh{display:inline-flex;align-items:center;justify-content:center;min-width:32px;min-height:32px;padding:0;background:transparent;color:var(--dsw-alias-label-secondary);border:0;border-radius:6px}
.vr-settings-ia-root .vr-ia-ocr-refresh:hover:not(:disabled),.vr-settings-ia-root .vr-ia-ocr-more>summary:hover{background:var(--vr-disclosure-hover)}
.vr-settings-ia-root .vr-ia-ocr-engine+.vr-ia-ocr-engine{border-top:1px solid var(--dsw-alias-border-l2);padding-top:var(--vr-space-3)}
.vr-settings-ia-root .vr-ia-ocr-engine-row{display:flex;align-items:center;justify-content:space-between;gap:var(--vr-space-3);min-height:44px;min-width:0}
.vr-settings-ia-root .vr-ia-ocr-copy{flex:1;min-width:0;display:flex;flex-direction:column;gap:var(--vr-space-1)}
.vr-settings-ia-root .vr-ia-ocr-copy>strong{font-size:var(--vr-type-body);line-height:var(--vr-line-body);font-weight:500}
.vr-settings-ia-root .vr-ia-ocr-copy>.vr-hint,.vr-settings-ia-root .vr-ia-ocr-fallback{margin:0;font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);color:var(--dsw-alias-label-secondary)}
.vr-settings-ia-root .vr-ia-ocr-status{display:flex;align-items:baseline;gap:6px;margin:0;font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.vr-settings-ia-root .vr-ia-ocr-dot{flex:none;align-self:center;width:7px;height:7px;border-radius:50%;background:currentColor}
.vr-settings-ia-root [data-vr-ocr-status="ready"] .vr-ia-ocr-dot{color:var(--dsw-alias-semantic-success,#269b67)}
.vr-settings-ia-root [data-vr-ocr-status="warning"]{color:var(--dsw-alias-semantic-warning,#bb8439)}
.vr-settings-ia-root .vr-ia-ocr-actions{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:var(--vr-space-2);min-width:0;max-width:100%}
.vr-settings-ia-root .vr-ia-ocr-actions .vr-btn{min-height:32px;max-width:100%;padding:5px 10px;white-space:normal;font-size:var(--vr-type-caption);line-height:var(--vr-line-caption)}
.vr-settings-ia-root .vr-ia-ocr-meta{font-size:var(--vr-type-caption);color:var(--dsw-alias-label-secondary)}
.vr-settings-ia-root .vr-ia-ocr-more{margin-top:var(--vr-space-2);min-width:0}
.vr-settings-ia-root .vr-ia-ocr-more>summary{cursor:pointer;color:var(--dsw-alias-label-secondary);font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);padding:6px 0;border-radius:6px}
.vr-settings-ia-root .vr-ia-ocr-offline-body{display:flex;flex-direction:column;gap:var(--vr-space-2);padding:var(--vr-space-2) 0 0;min-width:0}
.vr-settings-ia-root .vr-ia-ocr-offline-body .vr-hint{margin:0}
.vr-settings-ia-root .vr-ia-ocr-offline-body input[type="file"]{max-width:100%;width:100%;min-width:0}
.vr-settings-ia-root .vr-ia-ocr-offline-body .vr-ia-ocr-actions{justify-content:flex-start}
.vr-settings-ia-root .vr-ia-subcard .vr-ia-ocr-default{display:grid;grid-template-columns:minmax(0,1fr) minmax(112px,auto);align-items:center;gap:var(--vr-space-1) var(--vr-space-3)}
.vr-settings-ia-root .vr-ia-ocr-default>.vr-ia-field-head{margin:0}
.vr-settings-ia-root .vr-ia-ocr-default>.vr-hint{grid-column:1/-1;margin:0}
@container dvr-settings (max-width:400px){.vr-settings-ia-root .vr-ia-ocr-engine-row{flex-wrap:wrap;align-items:flex-start}.vr-settings-ia-root .vr-ia-ocr-copy{flex-basis:100%}.vr-settings-ia-root .vr-ia-ocr-actions{justify-content:flex-start}.vr-settings-ia-root .vr-ia-subcard .vr-ia-ocr-default{grid-template-columns:1fr}}

`

function installSettingsStyles() {
  if (typeof document === 'undefined' || !document.head) return () => {}
  const style = document.createElement('style')
  style.setAttribute('data-vision-router-settings-direct-style', '')
  style.textContent = SETTINGS_IA_STYLE + '\n' + SETTINGS_NATIVE_CARD_STYLE
  document.head.appendChild(style)
  return () => style.remove()
}
  return { installSettingsStyles }
  },
})
