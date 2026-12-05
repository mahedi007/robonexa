/** Widget CSS, scoped by the Shadow DOM. Colours come from CSS variables set per bot. */
export const WIDGET_CSS = `
:host{all:initial}
*{box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Bengali","Hind Siliguri",sans-serif}
.wrap{--bg:#fff;--fg:#111827;--muted:#6b7280;--line:#e5e7eb;--bot:#f3f4f6;color:var(--fg);font-size:14px;line-height:1.45}
.theme-dark{--bg:#111827;--fg:#f9fafb;--muted:#9ca3af;--line:#374151;--bot:#1f2937}
@media (prefers-color-scheme:dark){.theme-auto{--bg:#111827;--fg:#f9fafb;--muted:#9ca3af;--line:#374151;--bot:#1f2937}}
.floating{position:fixed;bottom:20px;z-index:2147483000}
.floating.right{right:20px}.floating.left{left:20px}
.inline{position:relative;height:100%;min-height:480px}
.panel{display:flex;flex-direction:column;background:var(--bg);border:1px solid var(--line);border-radius:var(--radius);overflow:hidden;box-shadow:0 12px 40px rgba(0,0,0,.18)}
.floating .panel{position:absolute;bottom:72px;width:370px;height:560px;max-height:calc(100vh - 110px)}
.floating.right .panel{right:0}.floating.left .panel{left:0}
.inline .panel{height:100%;min-height:480px;box-shadow:none}
.panel[hidden]{display:none}
.header{display:flex;align-items:center;gap:6px;padding:12px 14px;background:var(--header);color:var(--header-text)}
.title{flex:1;font-weight:600;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.icon{background:transparent;border:0;color:inherit;font-size:20px;line-height:1;cursor:pointer;padding:4px 6px;border-radius:6px}
.icon:hover,.icon:focus-visible{background:rgba(255,255,255,.15);outline:none}
.log{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px}
.msg{display:flex;flex-direction:column;max-width:86%}
.msg.user{align-self:flex-end;align-items:flex-end}
.msg.assistant,.msg.system{align-self:flex-start}
.bubble{padding:9px 12px;border-radius:14px;white-space:normal;word-wrap:break-word;overflow-wrap:anywhere}
.user .bubble{background:var(--brand);color:var(--brand-text);border-bottom-right-radius:4px}
.assistant .bubble{background:var(--bot);border-bottom-left-radius:4px}
.system .bubble{background:transparent;color:var(--muted);font-size:13px;border:1px dashed var(--line)}
.bubble p{margin:0 0 6px}.bubble p:last-child{margin:0}
.bubble ul{margin:4px 0;padding-left:18px}
.typing .bubble{letter-spacing:2px;color:var(--muted);animation:pulse 1.2s infinite}
@keyframes pulse{50%{opacity:.4}}
@media (prefers-reduced-motion:reduce){.typing .bubble{animation:none}}
.sources{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.source{font-size:12px;padding:3px 8px;border:1px solid var(--line);border-radius:999px;color:var(--fg);text-decoration:none;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
a.source:hover,a.source:focus-visible{border-color:var(--brand);outline:none}
.chips{display:flex;flex-wrap:wrap;gap:6px;padding:0 14px 8px}
.chips:empty{display:none}
.chip{border:1px solid var(--brand);color:var(--fg);background:transparent;border-radius:999px;padding:5px 10px;font-size:13px;cursor:pointer}
.chip:hover,.chip:focus-visible{background:var(--brand);color:var(--brand-text);outline:none}
.composer{display:flex;gap:8px;padding:10px;border-top:1px solid var(--line)}
textarea,input{font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:8px 10px;width:100%}
.composer textarea{resize:none;max-height:120px}
textarea:focus,input:focus{outline:2px solid var(--brand);outline-offset:0;border-color:transparent}
.send,.primary{background:var(--brand);color:var(--brand-text);border:0;border-radius:10px;padding:0 14px;cursor:pointer;font-weight:600}
.send{min-width:44px}
.send:disabled,.primary:disabled{opacity:.5;cursor:default}
.send:focus-visible,.primary:focus-visible,.ghost:focus-visible{outline:2px solid var(--fg);outline-offset:2px}
.ghost{background:transparent;border:1px solid var(--line);color:var(--fg);border-radius:10px;padding:8px 12px;cursor:pointer}
.disclaimer{font-size:11px;color:var(--muted);text-align:center;padding:0 10px 8px}
.lead{align-self:stretch;border:1px solid var(--line);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:6px;background:var(--bg)}
.lead p{margin:0;color:var(--muted);font-size:13px}
.lead label{font-size:12px;color:var(--muted)}
.lead .consent{display:flex;gap:8px;align-items:flex-start}
.lead .consent input{width:auto;margin-top:3px}
.lead .consent label{color:var(--fg);font-size:12.5px}
.lead .actions{display:flex;gap:8px;margin-top:4px}
.lead .primary{padding:8px 14px}
.error{color:#dc2626;font-size:12.5px;min-height:0}
.error:empty{display:none}
.launcher{display:flex;align-items:center;gap:8px;justify-content:center;background:var(--brand);color:var(--brand-text);border:0;cursor:pointer;box-shadow:0 6px 24px rgba(0,0,0,.2);font-size:24px;height:56px}
.launcher.circle{width:56px;border-radius:50%}
.launcher.square{width:56px;border-radius:14px}
.launcher.pill{border-radius:999px;padding:0 20px}
.launcher .label{font-size:15px;font-weight:600}
.launcher:focus-visible{outline:3px solid var(--fg);outline-offset:3px}
.launcher.hidden{display:none}
.notice{font:14px system-ui,sans-serif;color:#991b1b;background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:12px}
@media (max-width:480px){
  .floating .panel{position:fixed;inset:0;width:auto;height:auto;max-height:none;border-radius:0}
  .floating{bottom:16px}.floating.right{right:16px}.floating.left{left:16px}
}
`;
