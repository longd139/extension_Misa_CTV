// Session resolver: no account IDs, credentials persisted, or cross-company fallbacks.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CTVAuthContext = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  function createResolver({ location, storages }) {
    let observed = {};
    let previousToken = '';
    const company = String(location.hostname || '').toLowerCase().replace(/\.mshopkeeper\.vn$/, '');
    const onMisa = /\.mshopkeeper\.vn$/i.test(location.hostname || '');
    function normalize(k) { return String(k).replace(/[^a-z0-9]/gi, '').toLowerCase(); }
    function text(v) {
      if (typeof v !== 'string') return '';
      try { const parsed = JSON.parse(v); if (typeof parsed === 'string') return parsed.trim(); } catch (_) {}
      return v.trim();
    }
    function stored() {
      const fields = {};
      const aliases = { accesstoken: 'token', token: 'token', currentbranchid: 'branchId',
        branchid: 'branchId', userid: 'userId', username: 'userName' };
      // Higher-priority storage (sessionStorage) wins over localStorage.
      for (const storage of storages) {
        if (!storage) continue;
        let entries = [];
        try {
          for (let i = 0; i < storage.length; i++) {
            const key = storage.key(i);
            if (typeof key !== 'string' || !key.toLowerCase().startsWith(company + '_')) continue;
            entries.push([key.slice(company.length + 1), storage.getItem(key)]);
          }
        } catch (_) { continue; }
        const level = {};
        // Read structured user/branch session objects, then exact scalar keys override them.
        function visit(value, depth) {
          if (!value || typeof value !== 'object' || Array.isArray(value) || depth > 3) return;
          for (const [key, v] of Object.entries(value)) {
            const field = aliases[normalize(key)];
            if (field && typeof v === 'string' && text(v) && !level[field]) level[field] = text(v);
            if (/^(user|userinfo|currentuser|branch|currentbranch|session|data)$/i.test(key)) visit(v, depth + 1);
          }
        }
        for (const [key, raw] of entries) {
          if (/^(user|userinfo|currentuser|branch|currentbranch|session|auth|logininfo)$/i.test(key)) {
            try { visit(JSON.parse(raw), 0); } catch (_) {}
          }
        }
        for (const [key, raw] of entries) {
          const field = aliases[normalize(key)];
          if (field && text(raw)) level[field] = text(raw);
        }
        // Do not combine a new session token with a different/unknown local-storage login.
        if (fields.token && level.token !== fields.token) continue;
        for (const [key, v] of Object.entries(level)) if (!fields[key]) fields[key] = v;
      }
      return fields;
    }
    function resolve() {
      const values = onMisa ? stored() : {};
      const token = values.token || '';
      if (!token || (previousToken && token !== previousToken)) observed = {};
      previousToken = token;
      const route = String(location.pathname || '').match(/salecloudg([12])(?:\/|$)/i);
      const backend = route ? 'backendg' + route[1] : (observed.backend || '');
      const result = { companyCode: onMisa ? company : '', token,
        branchId: observed.branchId || values.branchId || '',
        userId: observed.userId || values.userId || '',
        userName: observed.userId && observed.userId !== values.userId
          ? (observed.userName || '') : (observed.userName || values.userName || ''), backend };
      result.ready = Boolean(result.companyCode && result.token && result.branchId && result.userId && result.backend);
      return result;
    }
    function observe(payload) {
      const current = resolve();
      if (!onMisa || !payload || payload.companyCode !== company || !current.token) return false;
      if (payload.userId && observed.userId && payload.userId !== observed.userId) observed = {};
      for (const field of ['branchId', 'userId', 'userName']) {
        if (typeof payload[field] === 'string' && payload[field].trim() && payload[field].length <= 256) {
          observed[field] = payload[field].trim();
        }
      }
      if (/^backendg[12]$/.test(payload.backend || '')) observed.backend = payload.backend;
      return true;
    }
    return { resolve, observe };
  }
  return { createResolver };
});
