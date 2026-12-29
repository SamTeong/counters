// Pure data logic for Counters — no DOM, no chrome. Imported by panel.js and
// exercised directly by state.test.mjs. Keeping this side-effect-free is what
// makes the state mutations (seed, migrate, import normalize, reorder) unit-
// testable without a browser.

export const uid = () => Math.random().toString(36).slice(2, 10);

export const seed = () => ({
  title: 'Counters',
  groups: [{ id: uid(), name: 'Default', collapsed: false, counters: [] }]
});

// Forward migration for legacy state shapes. Returns true if it changed anything.
export function migrate(state) {
  let changed = false;
  if (Array.isArray(state.sets) && !Array.isArray(state.groups)) {
    state.groups = state.sets;
    delete state.sets;
    changed = true;
  }
  if (!Array.isArray(state.groups)) {
    state.groups = [];
    changed = true;
  }
  if (!state.title) {
    state.title = 'Counters';
    changed = true;
  }
  return changed;
}

// Validate + normalize an imported object into a usable state. Throws on
// shapes that aren't a Counters file. Mirrors the inline normalization that
// used to live in the import handler.
export function normalizeImport(data) {
  if (!data || typeof data !== 'object') throw new Error('Invalid file');
  if (Array.isArray(data.sets) && !Array.isArray(data.groups)) { data.groups = data.sets; delete data.sets; }
  if (!Array.isArray(data.groups)) throw new Error('Not a Counters file');
  data.title = data.title || 'Counters';
  data.groups.forEach((g) => {
    if (!g.id) g.id = uid();
    if (typeof g.collapsed !== 'boolean') g.collapsed = false;
    if (!Array.isArray(g.counters)) g.counters = [];
    g.counters.forEach((c) => {
      if (!c.id) c.id = uid();
      if (!Number.isInteger(c.value) || c.value < 1) c.value = 1;
      c.root = typeof c.root === 'string' ? c.root.trim() : '';
    });
  });
  return data;
}

// Parse a raw value-edit input. Integer >= 1 only; everything else is rejected
// (the caller shows "Invalid value"). Whitespace is trimmed.
export function parseCounterValue(raw) {
  const v = String(raw).trim();
  const n = Number(v);
  if (v !== '' && Number.isInteger(n) && n >= 1) return { ok: true, value: n };
  return { ok: false };
}

// Normalize a URL for root-prefix matching: drop query/hash, lowercase, and
// tolerate a trailing slash. Pure string work so matching is testable here.
function normalizeUrlForMatch(url) {
  return String(url).split(/[?#]/)[0].toLowerCase().replace(/\/+$/, '');
}

// A prefix hit only counts if it lands on a token boundary — otherwise root
// `ep` would match `epic-5`. OK if the root already ends off-token, or the
// URL continues with a non-alnum char right after it.
function isBoundaryMatch(clean, root) {
  const alnum = /[0-9a-z]/;
  return !alnum.test(root.slice(-1)) || !alnum.test(clean.charAt(root.length));
}

// Shared longest-root-wins prefix search: find the counter whose root URL
// prefix-matches the given URL, preferring the longest root. Returns the
// group/counter plus the leftover URL text after the root, or null when
// nothing matches.
function bestRootMatch(state, url) {
  const clean = normalizeUrlForMatch(url);
  let best = null, bestRoot = null, bestGroup = null;
  for (const g of state.groups) {
    for (const c of g.counters) {
      const root = normalizeUrlForMatch(c.root || '');
      if (!root || !clean.startsWith(root) || !isBoundaryMatch(clean, root)) continue;
      if (!best || root.length > bestRoot.length) {
        best = c; bestRoot = root; bestGroup = g;
      }
    }
  }
  if (!best) return null;
  return { groupId: bestGroup.id, counter: best, rest: clean.slice(bestRoot.length) };
}

// Find the counter whose root URL prefix-matches the given URL, preferring
// the longest root. Returns the counter plus the integer that follows the
// root in the URL (the target value), or null when nothing matches or no
// digits follow the root.
export function matchCounterForUrl(state, url) {
  const hit = bestRootMatch(state, url);
  if (!hit) return null;
  const m = hit.rest.match(/\d+/);
  if (!m) return null;
  return { groupId: hit.groupId, counter: hit.counter, target: Number(m[0]) };
}

// Same longest-root-wins search as matchCounterForUrl, but for querying a
// counter's current value rather than bumping it — so it drops the
// trailing-digit requirement and returns no target.
export function findCounterForUrl(state, url) {
  const hit = bestRootMatch(state, url);
  if (!hit) return null;
  return { groupId: hit.groupId, counter: hit.counter };
}

function findGroup(state, groupId) {
  return state.groups.find((g) => g.id === groupId);
}

export function incCounter(state, groupId, id) {
  const g = findGroup(state, groupId);
  const c = g && g.counters.find((x) => x.id === id);
  if (c) { c.value++; return true; }
  return false;
}

export function decCounter(state, groupId, id) {
  const g = findGroup(state, groupId);
  const c = g && g.counters.find((x) => x.id === id);
  if (c && c.value > 1) { c.value--; return true; }
  return false;
}

// Set a counter to an explicit value (the URL-parsed target). Same validity
// rule as parseCounterValue: integer >= 1 only.
export function setCounterValue(state, groupId, id, value) {
  const g = findGroup(state, groupId);
  const c = g && g.counters.find((x) => x.id === id);
  if (c && Number.isInteger(value) && value >= 1) { c.value = value; return true; }
  return false;
}

export function addCounter(state, groupId, name, root = '') {
  const g = findGroup(state, groupId);
  if (!g) return null;
  const c = { id: uid(), name, value: 1, root: String(root).trim() };
  g.counters.push(c);
  return c;
}

export function deleteCounter(state, groupId, id) {
  const g = findGroup(state, groupId);
  if (!g) return false;
  const before = g.counters.length;
  g.counters = g.counters.filter((c) => c.id !== id);
  return g.counters.length !== before;
}

export function addGroup(state, name = 'New group') {
  const g = { id: uid(), name, collapsed: false, counters: [] };
  state.groups.push(g);
  return g;
}

// Deleting the last group clears its counters rather than leaving the doc empty.
export function deleteGroup(state, groupId) {
  const g = findGroup(state, groupId);
  if (!g) return false;
  if (state.groups.length === 1) {
    g.counters = [];
    return true;
  }
  state.groups = state.groups.filter((x) => x.id !== groupId);
  return true;
}

// Reorder (or move) a counter. `before` means insert ahead of `targetId`; a
// null `targetId` appends to the end of the target group. Returns false without
// mutating on any missing reference — the guard that prevents the old
// splice(-1, 1) path from silently deleting the wrong counter.
export function reorderCounter(state, { fromGroupId, id, toGroupId, targetId, before }) {
  const fromGroup = findGroup(state, fromGroupId);
  if (!fromGroup) return false;
  const idx = fromGroup.counters.findIndex((c) => c.id === id);
  if (idx < 0) return false;
  const [counter] = fromGroup.counters.splice(idx, 1);
  const toGroup = findGroup(state, toGroupId);
  if (!toGroup) {
    // Roll back the removal so a missing target can't lose the counter.
    fromGroup.counters.splice(idx, 0, counter);
    return false;
  }
  let insertIdx;
  if (targetId) {
    const targetIdx = toGroup.counters.findIndex((c) => c.id === targetId);
    insertIdx = before ? targetIdx : targetIdx + 1;
  } else {
    insertIdx = toGroup.counters.length;
  }
  toGroup.counters.splice(insertIdx, 0, counter);
  return true;
}

export function setTitle(state, title) {
  const v = String(title).trim();
  if (v) { state.title = v; return true; }
  return false;
}