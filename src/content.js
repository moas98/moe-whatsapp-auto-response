// Isolated-world relay: side panel <-> page bridge.
const pending = new Map();
let seq = 0;
window.addEventListener('message', (ev) => {
  if (ev.source !== window || !ev.data || ev.data.source !== 'moe-wa-res') return;
  const p = pending.get(ev.data.id);
  if (!p) return;
  pending.delete(ev.data.id);
  clearTimeout(p.t);
  p.resolve(ev.data);
});
function call(cmd, args, timeout = 60000) {
  return new Promise((resolve) => {
    const id = ++seq;
    const t = setTimeout(() => { pending.delete(id); resolve({ ok: false, error: 'TIMEOUT' }); }, timeout);
    pending.set(id, { resolve, t });
    window.postMessage({ source: 'moe-wa-req', id, cmd, args }, '*');
  });
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target !== 'wa-page') return;
  const big = msg.cmd === 'stageFile' || (msg.args && msg.args.fileId);
  call(msg.cmd, msg.args, big ? 180000 : 60000).then(sendResponse);
  return true;
});
