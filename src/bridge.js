// Runs in the WhatsApp Web page context (MAIN world), next to wa-js (window.WPP).
(() => {
  const REQ = 'moe-wa-req', RES = 'moe-wa-res';

  // Errors that mean "WhatsApp Web's internals changed", as opposed to a normal per-chat failure.
  const isCompatError = (e) => e instanceof TypeError ||
    /is not a function|is not a constructor|is not defined|undefined \(reading|Cannot read prop|Cannot destructure|account LID is unavailable/i.test(String((e && e.message) || e));

  // Best-effort shim: WhatsApp renames internal getters from time to time. If the one the library
  // expects is missing but a known sibling exists, bridge the gap instead of failing every send.
  function applyShims() {
    try {
      const up = window.WPP && WPP.whatsapp && WPP.whatsapp.UserPrefs;
      if (up && typeof up.getMeLidUserOrThrow !== 'function') {
        const alt = ['getMaybeMeLidUser', 'getMeUserLid', 'getMaybeMeLid'].find((n) => typeof up[n] === 'function');
        if (alt) up.getMeLidUserOrThrow = function () {
          const v = up[alt]();
          if (!v) throw new Error('The account LID is unavailable');
          return v;
        };
      }
    } catch (e) { /* shims are optional */ }
  }

  const waVersion = () => { try { return (window.Debug && window.Debug.VERSION) || ''; } catch (e) { return ''; } };
  const summarize = (checks) => ({
    ok: checks.every((c) => c.ok || !c.critical),
    version: (window.WPP && WPP.version) || '',
    wa: waVersion(),
    checks,
  });

  const ready = () => !!(window.WPP && WPP.isReady && WPP.conn && WPP.conn.isMainReady && WPP.conn.isMainReady());

  async function listGroups() {
    const chats = await WPP.chat.list({ onlyGroups: true });
    const out = [];
    for (const c of chats) {
      // Only real, joined groups: no communities' parent chats, no private chats.
      if (!c.isGroup || c.isParentGroup) continue;
      const id = c.id && c.id._serialized;
      if (!id || !id.endsWith('@g.us')) continue;
      const parts = c.groupMetadata && c.groupMetadata.participants;
      if (parts && parts.iAmMember && !parts.iAmMember()) continue;
      let isAdmin = false;
      try { isAdmin = parts && parts.iAmAdmin ? !!parts.iAmAdmin() : await WPP.group.iAmAdmin(id); } catch (e) {}
      const adminsOnly = !!(c.isAnnounceGrpRestrict || (c.groupMetadata && c.groupMetadata.announce));
      out.push({
        id,
        kind: 'group',
        name: c.name || c.formattedTitle || id,
        participantCount: parts ? parts.length : 0,
        isAdmin,
        canSend: !adminsOnly || isAdmin,
        lastMessageDate: c.t ? c.t * 1000 : null,
      });
    }
    return out;
  }

  async function listChats() {
    const chats = await WPP.chat.list({ onlyUsers: true });
    const out = [];
    for (const c of chats) {
      const id = c.id && c.id._serialized;
      // One-to-one chats only: no groups, status, broadcast lists or channels.
      if (!id || !(id.endsWith('@c.us') || id.endsWith('@lid'))) continue;
      const ct = c.contact || {};
      const name = c.name || c.formattedTitle || ct.name || ct.pushname || ct.verifiedName || (id.split('@')[0]);
      out.push({ id, name, kind: 'user', participantCount: 0, isAdmin: false, canSend: true, lastMessageDate: c.t ? c.t * 1000 : null });
    }
    return out;
  }

  const staged = new Map();

  const handlers = {
    async stageFile({ id, name, mime, b64 }) {
      if (typeof b64 !== 'string' || !b64) throw new Error('EMPTY_FILE');
      const bin = atob(b64); const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      staged.clear(); // keep only the file for the current broadcast
      staged.set(id, new File([u8], name || 'file', { type: mime || 'application/octet-stream' }));
      return { size: u8.length };
    },
    async unstageFile() { staged.clear(); return true; },
    // Dry run: exercises the same internals a send uses, without sending anything.
    async selfTest() {
      const checks = [];
      const add = (name, ok, detail, critical = true) => checks.push({ name, ok: !!ok, detail: detail || '', critical });
      add('Library loaded', !!window.WPP, window.WPP ? '' : 'wa-js is not loaded in this tab. Reload the WhatsApp Web tab.');
      if (!window.WPP) return summarize(checks);
      applyShims();
      const isReady = ready();
      add('WhatsApp Web ready', isReady, isReady ? '' : 'Still loading, or not logged in yet.');
      const need = [['chat.list', true], ['chat.sendTextMessage', true], ['chat.sendFileMessage', false], ['conn.getMyUserWid', true], ['conn.getMyUserLid', true]];
      for (const [path, crit] of need) {
        const fn = path.split('.').reduce((o, k) => (o ? o[k] : undefined), window.WPP);
        add('API ' + path, typeof fn === 'function', typeof fn === 'function' ? '' : 'Missing in this library build', crit);
      }
      if (isReady) {
        for (const k of ['getMyUserWid', 'getMyUserLid']) {
          try { const v = WPP.conn[k](); add('Account identity (' + k + ')', !!v, v ? '' : 'Returned nothing'); }
          catch (e) { add('Account identity (' + k + ')', false, String((e && e.message) || e).slice(0, 140)); }
        }
        try { const l = await WPP.chat.list({ onlyGroups: true }); add('Chat list', true, l.length + ' groups'); }
        catch (e) { add('Chat list', false, String((e && e.message) || e).slice(0, 140)); }
      }
      return summarize(checks);
    },
    async status() {
      applyShims();
      return { injected: !!window.WPP, ready: ready(), authenticated: ready() ? !!WPP.conn.isAuthenticated() : false };
    },
    async groups() {
      if (!ready()) throw new Error('NOT_READY');
      return listGroups();
    },
    async chats() {
      if (!ready()) throw new Error('NOT_READY');
      return listChats();
    },
    async send({ chatId, text, fileId, asDocument }) {
      applyShims();
      if (!ready()) throw new Error('NOT_READY');
      if (typeof chatId !== 'string' || !/@(g\.us|c\.us|lid)$/.test(chatId)) throw new Error('NOT_A_CHAT');
      if (fileId) {
        const f = staged.get(fileId);
        if (!f) throw new Error('FILE_NOT_STAGED');
        const t = f.type || '';
        const type = asDocument ? 'document' : t.startsWith('image/') ? 'image' : t.startsWith('video/') ? 'video' : 'document';
        const opts = { type, filename: f.name, mimetype: t || 'application/octet-stream', createChat: false };
        if (typeof text === 'string' && text.trim()) opts.caption = text;
        const r = await WPP.chat.sendFileMessage(chatId, f, opts);
        const ack = await r.sendMsgResult;
        return { id: r.id, result: String(ack && (ack.messageSendResult || ack)) };
      }
      if (typeof text !== 'string' || !text.trim()) throw new Error('EMPTY_MESSAGE');
      const r = await WPP.chat.sendTextMessage(chatId, text, { createChat: false });
      const ack = await r.sendMsgResult;
      return { id: r.id, result: String(ack && (ack.messageSendResult || ack)) };
    },
    async logout() {
      if (!ready()) throw new Error('NOT_READY');
      return WPP.conn.logout();
    },
  };

  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || !ev.data || ev.data.source !== REQ) return;
    const { id, cmd, args } = ev.data;
    try {
      if (!handlers[cmd]) throw new Error('UNKNOWN_CMD');
      const data = await handlers[cmd](args || {});
      window.postMessage({ source: RES, id, ok: true, data }, '*');
    } catch (e) {
      window.postMessage({ source: RES, id, ok: false, error: String((e && e.message) || e), compat: isCompatError(e) }, '*');
    }
  });
})();
