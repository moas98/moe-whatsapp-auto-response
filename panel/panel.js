'use strict';
const $ = (id) => document.getElementById(id);
const WA_URL = 'https://web.whatsapp.com/*';

const S = {
  groups: [], chats: [], lists: [], file: null, compat: null, testing: false, draft: '', view: 'groups', selected: new Set(), connected: false, loadedOnce: false,
  settings: { delaySec: 15, override: false }, history: [], run: null,
};

/* ---------- storage ---------- */
async function loadStore() {
  const d = await chrome.storage.local.get(['settings', 'history', 'lists', 'draft']);
  S.lists = d.lists || []; S.draft = d.draft || '';
  if (d.settings) Object.assign(S.settings, d.settings);
  S.history = d.history || [];
  // A broadcast that was still "running" when the panel closed is never resumed automatically.
  let changed = false;
  for (const h of S.history) if (h.status === 'running') { h.status = 'interrupted'; changed = true;
    h.groups.forEach((g) => { if (g.status === 'pending' || g.status === 'sending') g.status = 'skipped'; }); }
  if (changed) await saveHistory();
}
const saveHistory = () => chrome.storage.local.set({ history: S.history.slice(0, 100) });
const saveSettings = () => chrome.storage.local.set({ settings: S.settings });

/* ---------- page bridge ---------- */
async function waTab() {
  const tabs = await chrome.tabs.query({ url: WA_URL });
  return tabs.find((t) => t.active) || tabs[0] || null;
}
async function call(cmd, args) {
  const tab = await waTab();
  if (!tab) return { ok: false, error: 'NO_TAB' };
  try {
    const r = await chrome.tabs.sendMessage(tab.id, { target: 'wa-page', cmd, args });
    return r || { ok: false, error: 'NO_RESPONSE' };
  } catch (e) { return { ok: false, error: 'NO_CONTENT_SCRIPT' }; }
}

/* ---------- connection ---------- */
function setPill(on, text) { const p = $('pill'); p.textContent = text; p.className = 'pill ' + (on ? 'pill-on' : 'pill-off'); }
async function checkStatus() {
  const r = await call('status');
  let on = false, text;
  if (!r.ok && r.error === 'NO_TAB') text = 'Open WhatsApp Web';
  else if (!r.ok) text = 'Reload the WhatsApp Web tab';
  else if (!r.data.injected) text = 'Reload the WhatsApp Web tab';
  else if (!r.data.ready) text = 'Waiting for login: scan the QR in WhatsApp Web';
  else { on = true; text = 'Connected'; }
  const needsUpdate = on && S.compat && !S.compat.ok;
  setPill(on && !needsUpdate, needsUpdate ? 'Connected · update needed' : text);
  const was = S.connected; S.connected = on;
  if (on && (!was || !S.loadedOnce)) loadGroups();
  if (on && (!was || !S.compat)) runSelfTest();
  return on;
}

/* ---------- groups ---------- */
async function loadGroups() {
  $('count').textContent = 'Loading groups…';
  const r = await call('groups');
  if (!r.ok) { $('count').textContent = 'Could not load groups'; return; }
  S.groups = r.data; S.loadedOnce = true;
  const rc = await call('chats');
  S.chats = rc.ok ? rc.data : [];
  const ids = new Set([...S.groups, ...S.chats].map((g) => g.id));
  S.selected = new Set([...S.selected].filter((id) => ids.has(id)));
  renderGroups();
}
function ago(ms) {
  if (!ms) return 'no activity';
  const m = Math.floor((Date.now() - ms) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return m + ' min ago';
  const h = Math.floor(m / 60); if (h < 24) return h + ' h ago';
  const d = Math.floor(h / 24); return d < 60 ? d + ' d ago' : new Date(ms).toLocaleDateString();
}
const baseList = () => (S.view === 'chats' ? S.chats : S.view === 'mix' ? [...S.groups, ...S.chats] : S.groups);
function visibleGroups() {
  const q = $('search').value.trim().toLowerCase();
  const sort = $('sort').value;
  const list = baseList().filter((g) => !q || g.name.toLowerCase().includes(q));
  list.sort((a, b) => sort === 'members' ? b.participantCount - a.participantCount
    : sort === 'recent' ? (b.lastMessageDate || 0) - (a.lastMessageDate || 0)
    : a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return list;
}
function renderGroups() {
  const ul = $('groups'); ul.textContent = '';
  const list = visibleGroups();
  if (!list.length) {
    const li = document.createElement('li'); li.className = 'empty muted';
    const base = baseList();
    li.textContent = base.length ? 'Nothing matches your search.' : (S.connected ? 'Nothing found on this account.' : 'Connect WhatsApp Web to see your chats.');
    ul.appendChild(li);
  }
  for (const g of list) {
    const li = document.createElement('li'); if (!g.canSend) li.className = 'disabled';
    const lab = document.createElement('label');
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.disabled = !g.canSend || !!S.run;
    cb.checked = S.selected.has(g.id);
    cb.addEventListener('change', () => toggle(g.id, cb.checked));
    const t = document.createElement('span'); t.className = 'gtext';
    const n = document.createElement('div'); n.className = 'gname'; n.dir = 'auto'; n.textContent = g.name; n.title = g.name;
    const m = document.createElement('div'); m.className = 'gmeta';
    m.textContent = g.kind === 'user' ? `Personal chat · ${ago(g.lastMessageDate)}` : `${g.participantCount} members · ${g.isAdmin ? 'admin · ' : ''}${g.canSend ? ago(g.lastMessageDate) : 'only admins can send'}`;
    t.append(n, m); lab.append(cb, t); li.appendChild(lab); ul.appendChild(li);
  }
  updateCounts();
}
function toggle(id, on) {
  if ($('testMode').checked && on) S.selected.clear();
  on ? S.selected.add(id) : S.selected.delete(id);
  renderGroups();
}
function updateCounts() {
  const n = baseList().length;
  $('count').textContent = n ? `${n} ${S.view === 'chats' ? 'chats' : S.view === 'mix' ? 'groups and chats' : 'groups'}` : 'Nothing loaded';
  $('selCount').textContent = S.selected.size;
  $('chars').textContent = $('msg').value.length;
  const test = $('testMode').checked;
  const ok = S.connected && ($('msg').value.trim() || S.file) && S.selected.size > 0 && (!test || S.selected.size === 1) && !S.run && !compatBlocked();
  $('send').disabled = !ok;
  $('send').textContent = test ? 'Review and send test message' : 'Review and send';
}

/* ---------- confirm + broadcast ---------- */
async function openConfirm() {
  if (!(await ensureCompat())) return;
  const items = [...S.groups, ...S.chats].filter((g) => S.selected.has(g.id) && g.canSend);
  if (!items.length) return;
  $('confirmMode').textContent = $('testMode').checked ? 'Test mode: one group only.' : '';
  $('confirmMsg').textContent = $('msg').value.trim() ? $('msg').value : '(no text)';
  const cf = $('confirmFile'); cf.hidden = !S.file;
  if (S.file) cf.textContent = `Attachment: ${S.file.name} (${fmtSize(S.file.size)}), sent as ${sendAsLabel()}`;
  $('confirmDelay').textContent = `Wait ${S.settings.delaySec} s between messages.`;
  $('confirmTotal').textContent = items.length;
  const ul = $('confirmGroups'); ul.textContent = '';
  items.forEach((g) => { const li = document.createElement('li'); li.dir = 'auto'; li.textContent = g.name + (g.kind === 'user' ? ' (personal chat)' : ''); ul.appendChild(li); });
  $('confirm').dataset.ids = JSON.stringify(items.map((g) => g.id));
  $('confirm').showModal();
}
$('confirm').addEventListener('close', () => {
  if ($('confirm').returnValue !== 'ok') return;
  const ids = JSON.parse($('confirm').dataset.ids || '[]');
  startBroadcast(ids);
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FATAL = /NOT_READY|NO_TAB|NO_CONTENT_SCRIPT|TIMEOUT|NO_RESPONSE/;
const RESTRICT = /spam|restrict|banned|blocked|too many|rate|limit/i;

function banner(msg, err) { const b = $('banner'); b.hidden = !msg; b.textContent = msg || ''; b.className = 'banner' + (err ? ' err' : ''); }

async function startBroadcast(ids) {
  const text = $('msg').value;
  const test = $('testMode').checked;
  const items = ids.map((id) => { const g = [...S.groups, ...S.chats].find((x) => x.id === id); return { id, name: g ? g.name + (g.kind === 'user' ? ' (chat)' : '') : id, status: 'pending', error: '' }; });
  const rec = { id: crypto.randomUUID(), date: Date.now(), preview: text.trim().slice(0, 80), file: S.file ? S.file.name : '', test, status: 'running',
    groups: items.map((i) => ({ id: i.id, name: i.name, status: 'pending', error: '' })) };
  S.history.unshift(rec); await saveHistory();
  S.run = { rec, items, text, file: S.file, asDoc: $('asDoc').checked, staged: false, restage: 0, sentKeys: new Set(), paused: false, cancelled: false, fails: 0, wake: null };
  banner(''); showRun(); renderRun(); runQueue();
}
function persist() {
  const r = S.run; r.rec.groups = r.items.map((i) => ({ id: i.id, name: i.name, status: i.status, error: i.error }));
  return saveHistory();
}
async function waitWhilePaused() { while (S.run.paused && !S.run.cancelled) await sleep(300); }
async function interruptibleWait(sec) {
  const end = Date.now() + sec * 1000;
  while (Date.now() < end && !S.run.cancelled && !S.run.paused) {
    $('runWait').textContent = `Next group in ${Math.ceil((end - Date.now()) / 1000)} s`; await sleep(250);
  }
  $('runWait').textContent = '';
}
async function ensureConnected() {
  for (let i = 0, d = 2; i < 5; i++, d *= 2) {
    if (S.run.cancelled) return false;
    if (await checkStatus()) return true;
    banner(`WhatsApp disconnected. Reconnecting (attempt ${i + 1} of 5)…`);
    await sleep(d * 1000);
  }
  return false;
}
function pauseWith(msg, err) { S.run.paused = true; banner(msg, err); $('pause').textContent = 'Resume'; }

async function runQueue() {
  const r = S.run; let first = true;
  for (const item of r.items) {
    if (r.cancelled) break;
    if (item.status !== 'pending') continue;
    for (;;) {
      await waitWhilePaused(); if (r.cancelled) break;
      if (!first) { await interruptibleWait(S.settings.delaySec); if (r.paused) continue; if (r.cancelled) break; }
      first = false;
      if (!(await ensureConnected())) { pauseWith('Paused: WhatsApp is not connected. Reconnect in the WhatsApp Web tab, then press Resume.', true); continue; }
      banner('');
      const key = r.rec.id + ':' + item.id;
      if (r.sentKeys.has(key)) { item.status = 'skipped'; item.error = 'Already sent in this broadcast'; break; }
      if (r.file && !r.staged) {
        const sr = await call('stageFile', { id: r.file.id, name: r.file.name, mime: r.file.mime, b64: r.file.b64 });
        if (!sr.ok) { pauseWith('Paused: could not prepare the file (' + (sr.error || 'error') + '). Press Resume to retry or Cancel.', true); continue; }
        r.staged = true;
      }
      item.status = 'sending'; renderRun();
      const res = await call('send', { chatId: item.id, text: r.text, fileId: r.file ? r.file.id : null, asDocument: r.asDoc });
      if (res.ok) { r.sentKeys.add(key); item.status = 'sent'; r.fails = 0; break; }
      const err = res.error || 'Unknown error';
      // WhatsApp Web's internals changed: stop at the FIRST occurrence instead of failing every recipient.
      if (res.compat) {
        item.status = 'pending'; item.error = ''; first = true; renderRun(); await persist();
        pauseWith(`Paused: WhatsApp Web changed and the sending library can no longer send (${err.slice(0, 90)}). Nothing more will be sent. See Settings > Compatibility.`, true);
        runSelfTest(); continue;
      }
      if (err === 'FILE_NOT_STAGED' && ++r.restage <= 3) { r.staged = false; item.status = 'pending'; first = true; continue; }
      if (FATAL.test(err)) { item.status = 'pending'; renderRun(); pauseWith('Paused: lost connection to WhatsApp Web. Press Resume when it is back.', true); continue; }
      item.status = 'failed'; item.error = err.slice(0, 120); r.fails++;
      if (RESTRICT.test(err)) { renderRun(); await persist(); pauseWith('Paused: WhatsApp reported a restriction. Stop and wait before sending again.', true); r.cancelled = false; break; }
      if (r.fails >= 3) { renderRun(); await persist(); pauseWith('Paused after 3 failures in a row. Check WhatsApp Web, then Resume or Cancel.', true); }
      break;
    }
    renderRun(); await persist();
  }
  finishRun();
}
function finishRun() {
  const r = S.run; if (!r) return;
  if (r.file) call('unstageFile');
  r.items.forEach((i) => { if (i.status === 'pending' || i.status === 'sending') { i.status = 'skipped'; if (r.cancelled) i.error = 'Cancelled'; } });
  const sent = r.items.filter((i) => i.status === 'sent').length;
  r.rec.status = r.cancelled ? 'cancelled' : sent === r.items.length ? 'completed' : sent ? 'partial' : 'failed';
  persist(); renderRun(); renderHistory();
  $('runTitle').textContent = { completed: 'Broadcast completed', partial: 'Finished with some failures', cancelled: 'Broadcast cancelled', failed: 'Broadcast failed' }[r.rec.status];
  $('pause').hidden = true; $('cancel').hidden = true; $('done').hidden = false; $('runWait').textContent = '';
}
const LABEL = { pending: 'Pending', sending: 'Sending…', sent: 'Sent', failed: 'Failed', skipped: 'Skipped' };
function renderRun() {
  const r = S.run; if (!r) return;
  const done = r.items.filter((i) => ['sent', 'failed', 'skipped'].includes(i.status)).length;
  $('barFill').style.width = (r.items.length ? done / r.items.length * 100 : 0) + '%';
  $('runCount').textContent = `${done} / ${r.items.length} groups done`;
  const ul = $('runList'); ul.textContent = '';
  for (const i of r.items) {
    const li = document.createElement('li'); li.dataset.s = i.status;
    const t = document.createElement('span'); t.className = 'gtext';
    const n = document.createElement('div'); n.className = 'gname'; n.dir = 'auto'; n.textContent = i.name;
    t.appendChild(n);
    if (i.error) { const m = document.createElement('div'); m.className = 'gmeta'; m.textContent = i.error; t.appendChild(m); }
    const st = document.createElement('span'); st.className = 'st'; st.textContent = LABEL[i.status];
    li.append(t, st); ul.appendChild(li);
  }
}
function showRun() {
  $('pick').hidden = true; $('run').hidden = false;
  $('runTitle').textContent = 'Sending'; $('pause').hidden = false; $('pause').textContent = 'Pause';
  $('cancel').hidden = false; $('done').hidden = true;
}

/* ---------- history ---------- */
function renderHistory() {
  const ul = $('history'); ul.textContent = '';
  $('historyEmpty').hidden = S.history.length > 0;
  for (const h of S.history) {
    const li = document.createElement('li'); const d = document.createElement('details');
    const s = document.createElement('summary');
    const when = document.createElement('span'); when.className = 'muted'; when.textContent = new Date(h.date).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
    const m = document.createElement('span'); m.className = 'hm'; m.dir = 'auto'; m.textContent = (h.test ? '[test] ' : '') + (h.file ? '[file] ' : '') + (h.preview || h.file || '(empty)');
    const st = document.createElement('b'); st.textContent = `${h.groups.length} · ${h.status}`;
    s.append(when, m, st); d.appendChild(s);
    const tb = document.createElement('table');
    for (const g of h.groups) {
      const tr = document.createElement('tr'); const a = document.createElement('td'); a.dir = 'auto'; a.textContent = g.name;
      const b = document.createElement('td'); b.textContent = LABEL[g.status] || g.status; if (g.error) b.title = g.error;
      tr.append(a, b); tb.appendChild(tr);
    }
    d.appendChild(tb);
    const unsent = h.groups.filter((g) => g.id && g.status !== 'sent');
    if (unsent.length) {
      const rb = document.createElement('button'); rb.className = 'link'; rb.type = 'button';
      rb.textContent = `Retry unsent (${unsent.length})`; rb.disabled = !!S.run;
      rb.addEventListener('click', () => retryUnsent(unsent.map((g) => g.id)));
      d.appendChild(rb);
    }
    li.appendChild(d); ul.appendChild(li);
  }
}

/* ---------- attachment ---------- */
const MAX_FILE = 20 * 1024 * 1024;
const fmtSize = (n) => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
const isMedia = (f) => f && /^(image|video)\//.test(f.mime);
function sendAsLabel() {
  const f = S.file; if (!f) return '';
  if ($('asDoc').checked || !isMedia(f)) return 'a file';
  return f.mime.startsWith('image/') ? 'an image' : 'a video';
}
function renderFile() {
  const f = S.file;
  $('fileInfo').textContent = f ? `${f.name} · ${fmtSize(f.size)}` : 'No file attached';
  $('fileInfo').title = f ? f.name : '';
  $('fileRemove').hidden = !f;
  $('attachBtn').textContent = f ? 'Change file' : 'Attach file or image';
  $('asDocRow').hidden = !isMedia(f); if (!isMedia(f)) $('asDoc').checked = false;
  $('msg').placeholder = f ? 'Optional caption' : 'Write the message to send to the selected recipients';
  updateCounts();
}
const toB64 = (file) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.onerror = () => rej(fr.error); fr.readAsDataURL(file); });
$('attachBtn').addEventListener('click', () => $('file').click());
$('fileRemove').addEventListener('click', () => { S.file = null; renderFile(); });
$('file').addEventListener('change', async () => {
  const f = $('file').files[0]; $('file').value = ''; if (!f) return;
  if (f.size === 0) { banner('That file is empty.', true); return; }
  if (f.size > MAX_FILE) { banner(`That file is ${fmtSize(f.size)}. The limit here is ${fmtSize(MAX_FILE)}.`, true); return; }
  try { S.file = { id: crypto.randomUUID(), name: f.name, mime: f.type || 'application/octet-stream', size: f.size, b64: await toB64(f) }; banner(''); }
  catch (e) { banner('Could not read that file.', true); }
  renderFile();
});

/* ---------- saved lists ---------- */
const allItems = () => [...S.groups, ...S.chats];
const kindOf = (items) => items.every((i) => i.kind === 'group') ? 'groups' : items.every((i) => i.kind === 'user') ? 'chats' : 'mix';
const saveLists = () => chrome.storage.local.set({ lists: S.lists });
function renderLists() {
  const sel = $('listSel'); const cur = sel.value; sel.textContent = '';
  sel.add(new Option(S.lists.length ? 'Saved lists…' : 'No saved lists yet', ''));
  S.lists.forEach((l) => sel.add(new Option(`${l.name} (${l.items.length}, ${l.kind})`, l.id)));
  sel.value = S.lists.some((l) => l.id === cur) ? cur : '';
  $('listLoad').disabled = $('listDel').disabled = !sel.value;
}
$('listSel').addEventListener('change', () => { $('listLoad').disabled = $('listDel').disabled = !$('listSel').value; });
let pendingSave = [];
$('listSave').addEventListener('click', () => {
  pendingSave = allItems().filter((g) => S.selected.has(g.id));
  if (!pendingSave.length) { banner('Select some recipients first, then save them as a list.', true); return; }
  const cur = S.lists.find((l) => l.id === $('listSel').value);
  $('saveListName').value = cur ? cur.name : '';
  $('saveListInfo').textContent = `${pendingSave.length} selected (${kindOf(pendingSave)}).`;
  $('saveListDlg').showModal();
});
$('saveListDlg').addEventListener('close', () => {
  if ($('saveListDlg').returnValue !== 'ok') return;
  const name = $('saveListName').value.trim(); if (!name || !pendingSave.length) return;
  const old = S.lists.find((l) => l.name.toLowerCase() === name.toLowerCase());
  const entry = { id: old ? old.id : crypto.randomUUID(), name, kind: kindOf(pendingSave), updated: Date.now(),
    items: pendingSave.map((i) => ({ id: i.id, name: i.name, kind: i.kind || 'group' })) };
  S.lists = old ? S.lists.map((l) => (l.id === old.id ? entry : l)) : [entry, ...S.lists].slice(0, 100);
  saveLists(); renderLists(); $('listSel').value = entry.id; $('listLoad').disabled = $('listDel').disabled = false;
  banner(`Saved "${name}" (${entry.items.length}).`);
});
$('listLoad').addEventListener('click', () => {
  const l = S.lists.find((x) => x.id === $('listSel').value); if (!l) return;
  if (!S.loadedOnce) { banner('Connect WhatsApp Web first so the list can be matched to your chats.', true); return; }
  if ($('testMode').checked && l.items.length > 1) { banner('Turn off test mode to load a list with more than one recipient.', true); return; }
  const known = new Map(allItems().map((g) => [g.id, g]));
  const found = l.items.filter((i) => known.has(i.id) && known.get(i.id).canSend);
  S.selected = new Set(found.map((i) => i.id));
  setView(l.kind);
  const missing = l.items.length - found.length;
  banner(missing ? `Loaded ${found.length} of ${l.items.length}. ${missing} no longer found or not allowed to receive messages.` : `Loaded "${l.name}" (${found.length}).`);
});
$('listDel').addEventListener('click', () => {
  const l = S.lists.find((x) => x.id === $('listSel').value); if (!l) return;
  $('delListInfo').textContent = `"${l.name}" will be removed. Your chats are not affected.`; $('delListDlg').showModal();
});
$('delListDlg').addEventListener('close', () => {
  if ($('delListDlg').returnValue !== 'ok') return;
  S.lists = S.lists.filter((x) => x.id !== $('listSel').value); saveLists(); renderLists();
});
$('clearLists').addEventListener('click', () => { S.lists = []; saveLists(); renderLists(); });

/* ---------- compatibility ---------- */
function compatBlocked() { return !!(S.compat && !S.compat.ok && !S.settings.override); }
async function runSelfTest() {
  if (S.testing) return S.compat;
  S.testing = true;
  try {
    const r = await call('selfTest');
    if (r.ok) S.compat = r.data;
    else if (r.error === 'UNKNOWN_CMD') S.compat = { ok: false, version: '', wa: '', checks: [{ name: 'Page bridge', ok: false, critical: true, detail: 'Reload the WhatsApp Web tab so the new extension version loads.' }] };
    else S.compat = null;
  } finally { S.testing = false; }
  renderCompat(); updateCounts();
  if (S.compat && !S.compat.ok) libUpdateCheck();
  return S.compat;
}
async function ensureCompat() {
  await runSelfTest();
  if (compatBlocked()) { banner('Sending is turned off because the compatibility check failed. See Settings > Compatibility.', true); return false; }
  return true;
}
function renderCompat() {
  const c = S.compat, bar = $('compatBar'), ul = $('compatList'); ul.textContent = '';
  if (!c) { $('compatSummary').textContent = 'Not checked yet. Connect WhatsApp Web first.'; bar.hidden = true; return; }
  $('compatSummary').textContent = (c.ok ? 'All checks passed. ' : 'Problem found. ') + `Library wa-js ${c.version || '?'}` + (c.wa ? ` · WhatsApp Web ${c.wa}` : '');
  for (const k of c.checks) {
    const li = document.createElement('li');
    const m = document.createElement('span'); m.className = k.ok ? 'ok' : 'bad'; m.textContent = k.ok ? '✓' : (k.critical ? '✗' : '!');
    const t = document.createElement('span'); t.textContent = k.name;
    li.append(m, t);
    if (k.detail) { const d = document.createElement('span'); d.className = 'd'; d.textContent = '· ' + k.detail; li.appendChild(d); }
    ul.appendChild(li);
  }
  if (S.connected) setPill(c.ok, c.ok ? 'Connected' : 'Connected · update needed');
  bar.hidden = c.ok;
  $('compatMsg').textContent = S.settings.override
    ? 'Compatibility check failed, but sending is allowed by your override.'
    : 'WhatsApp Web changed and the sending library is out of date. Sending is turned off so messages do not fail one by one.';
}
const cmpVer = (a, b) => { const p = (s) => String(s).split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0); const x = p(a), y = p(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
async function libUpdateCheck() {
  const el = $('libInfo'); el.textContent = 'Checking for a newer library…';
  try {
    const r = await fetch('https://registry.npmjs.org/@wppconnect/wa-js/latest', { cache: 'no-store' });
    const latest = (await r.json()).version; const cur = S.compat && S.compat.version;
    if (!cur) el.textContent = `Latest wa-js: ${latest}.`;
    else if (cmpVer(latest, cur) > 0) el.textContent = `A newer wa-js ${latest} is available (installed ${cur}). Run update-wa-js.bat in the extension folder, then reload the extension on the extensions page and reload the WhatsApp Web tab.`;
    else el.textContent = `The library is up to date (${cur}). If sending still fails, WhatsApp changed again and the library team has not released a fix yet. Check again in a day or two.`;
  } catch (e) { el.textContent = 'Could not reach the npm registry to check for updates.'; }
}
function retryUnsent(ids) {
  if (S.run) return;
  if (!S.loadedOnce) { banner('Connect WhatsApp Web first so the recipients can be matched.', true); document.querySelector('.tabs [data-tab=broadcast]').click(); return; }
  const known = new Map(allItems().map((g) => [g.id, g]));
  const found = ids.filter((id) => known.has(id) && known.get(id).canSend);
  S.selected = new Set(found);
  document.querySelector('.tabs [data-tab=broadcast]').click();
  setView('mix');
  banner(`Loaded ${found.length} of ${ids.length} unsent recipients. Check your message, then review and send.`);
}
$('compatRun').addEventListener('click', () => { if (!S.connected) { $('compatSummary').textContent = 'Connect WhatsApp Web first.'; return; } runSelfTest(); });
$('libCheck').addEventListener('click', libUpdateCheck);
$('compatGo').addEventListener('click', () => document.querySelector('.tabs [data-tab=settings]').click());
$('override').addEventListener('change', () => { S.settings.override = $('override').checked; saveSettings(); renderCompat(); updateCounts(); });

/* ---------- wiring ---------- */
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach((x) => x.setAttribute('aria-selected', x === b));
  ['broadcast', 'history', 'settings'].forEach((t) => { $('tab-' + t).hidden = t !== b.dataset.tab; });
}));
function setView(v) {
  S.view = v;
  $('viewGroups').setAttribute('aria-selected', v === 'groups'); $('viewChats').setAttribute('aria-selected', v === 'chats'); $('viewMix').setAttribute('aria-selected', v === 'mix');
  $('sort').querySelector('[value=members]').hidden = v === 'chats';
  if (v === 'chats' && $('sort').value === 'members') $('sort').value = 'name';
  renderGroups();
}
$('viewGroups').addEventListener('click', () => setView('groups'));
$('viewChats').addEventListener('click', () => setView('chats'));
$('viewMix').addEventListener('click', () => setView('mix'));
$('search').addEventListener('input', renderGroups);
$('sort').addEventListener('change', renderGroups);
$('selAll').addEventListener('click', () => {
  if ($('testMode').checked) return;
  visibleGroups().forEach((g) => { if (g.canSend) S.selected.add(g.id); }); renderGroups();
});
$('selNone').addEventListener('click', () => { S.selected.clear(); renderGroups(); });
$('refresh').addEventListener('click', loadGroups);
$('testMode').addEventListener('change', () => { if ($('testMode').checked && S.selected.size > 1) S.selected = new Set([...S.selected].slice(0, 1)); renderGroups(); });
let draftT;
$('msg').addEventListener('input', () => { updateCounts(); clearTimeout(draftT); draftT = setTimeout(() => chrome.storage.local.set({ draft: $('msg').value }), 400); });
$('send').addEventListener('click', openConfirm);
$('pause').addEventListener('click', () => { const r = S.run; r.paused = !r.paused; $('pause').textContent = r.paused ? 'Resume' : 'Pause'; if (!r.paused) banner(''); });
$('cancel').addEventListener('click', () => { if (S.run) { S.run.cancelled = true; S.run.paused = false; } });
$('done').addEventListener('click', () => { S.run = null; $('run').hidden = true; $('pick').hidden = false; banner(''); renderGroups(); });
function setDelayInputs() { document.querySelectorAll('.delayin').forEach((i) => { i.value = S.settings.delaySec; }); }
document.querySelectorAll('.delayin').forEach((i) => i.addEventListener('change', () => {
  const v = Math.min(600, Math.max(3, parseInt(i.value, 10) || 15)); S.settings.delaySec = v; setDelayInputs(); saveSettings();
}));
$('clearHistory').addEventListener('click', async () => { S.history = S.history.filter((h) => h.status === 'running'); await saveHistory(); renderHistory(); });
$('logout').addEventListener('click', () => $('confirmLogout').showModal());
$('confirmLogout').addEventListener('close', async () => {
  if ($('confirmLogout').returnValue !== 'ok') return;
  const r = await call('logout'); S.groups = []; S.selected.clear(); S.loadedOnce = false; renderGroups();
  banner(r.ok ? 'Logged out of WhatsApp Web.' : 'Could not log out: ' + r.error, !r.ok);
});
window.addEventListener('beforeunload', (e) => { if (S.run && S.run.rec.status === 'running') { e.preventDefault(); e.returnValue = ''; } });

(async function init() {
  await loadStore();
  setDelayInputs();
  $('msg').value = S.draft; $('override').checked = !!S.settings.override;
  renderLists(); renderFile(); renderCompat();
  renderHistory(); renderGroups();
  await checkStatus();
  setInterval(() => { if (!S.run || S.run.paused) checkStatus(); }, 5000);
})();
