import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  seed, migrate, normalizeImport, parseCounterValue,
  incCounter, decCounter, addCounter, deleteCounter,
  addGroup, deleteGroup, reorderCounter, setTitle,
  matchCounterForUrl, findCounterForUrl, setCounterValue
} from './state.mjs';

function stateWith(groups) {
  return { title: 'Counters', groups };
}

function group(id, counters = []) {
  return { id, name: id, collapsed: false, counters };
}

function counter(id, value = 1) {
  return { id, name: id, value };
}

test('seed has one Default group with no counters', () => {
  const s = seed();
  assert.equal(s.title, 'Counters');
  assert.equal(s.groups.length, 1);
  assert.equal(s.groups[0].name, 'Default');
  assert.deepEqual(s.groups[0].counters, []);
});

test('migrate: sets -> groups, drops sets', () => {
  const s = { title: 'T', sets: [group('g1')] };
  const changed = migrate(s);
  assert.equal(changed, true);
  assert.equal(Array.isArray(s.sets), false);
  assert.equal(s.groups.length, 1);
  assert.equal(s.groups[0].id, 'g1');
});

test('migrate: missing groups -> []', () => {
  const s = { title: 'T' };
  assert.equal(migrate(s), true);
  assert.deepEqual(s.groups, []);
});

test('migrate: missing title -> Counters', () => {
  const s = { groups: [] };
  assert.equal(migrate(s), true);
  assert.equal(s.title, 'Counters');
});

test('migrate: already-valid state -> no change', () => {
  const s = { title: 'T', groups: [] };
  assert.equal(migrate(s), false);
});

test('normalizeImport rejects non-objects', () => {
  assert.throws(() => normalizeImport(null), /Invalid file/);
  assert.throws(() => normalizeImport('x'), /Invalid file/);
  assert.throws(() => normalizeImport(42), /Invalid file/);
});

test('normalizeImport rejects missing groups', () => {
  assert.throws(() => normalizeImport({ title: 'T' }), /Not a Counters file/);
  assert.throws(() => normalizeImport({ groups: 'nope' }), /Not a Counters file/);
});

test('normalizeImport accepts legacy sets', () => {
  const s = normalizeImport({ sets: [group('g1', [counter('c1')])] });
  assert.equal(Array.isArray(s.sets), false);
  assert.equal(s.groups[0].id, 'g1');
});

test('normalizeImport clamps non-integer / <1 values to 1', () => {
  const s = normalizeImport({ groups: [group('g', [
    { id: 'a', name: 'a', value: 0 },
    { id: 'b', name: 'b', value: -3 },
    { id: 'c', name: 'c', value: 1.5 },
    { id: 'd', name: 'd', value: 'x' },
    { id: 'e', name: 'e' }
  ])] });
  assert.deepEqual(s.groups[0].counters.map((c) => c.value), [1, 1, 1, 1, 1]);
});

test('normalizeImport generates missing ids and defaults collapsed', () => {
  const s = normalizeImport({ groups: [{ name: 'g', counters: [{ name: 'c', value: 2 }] }] });
  assert.ok(s.groups[0].id);
  assert.equal(s.groups[0].collapsed, false);
  assert.ok(s.groups[0].counters[0].id);
});

test('normalizeImport defaults title', () => {
  const s = normalizeImport({ groups: [] });
  assert.equal(s.title, 'Counters');
});

test('parseCounterValue accepts positive integers (with whitespace)', () => {
  assert.deepEqual(parseCounterValue('12'), { ok: true, value: 12 });
  assert.deepEqual(parseCounterValue('  3  '), { ok: true, value: 3 });
});

test('parseCounterValue rejects 0, negatives, fractions, empty, non-numeric', () => {
  assert.equal(parseCounterValue('0').ok, false);
  assert.equal(parseCounterValue('-1').ok, false);
  assert.equal(parseCounterValue('1.5').ok, false);
  assert.equal(parseCounterValue('').ok, false);
  assert.equal(parseCounterValue('abc').ok, false);
});

test('incCounter increments; decCounter decrements and floors at 1', () => {
  const s = stateWith([group('g', [counter('c', 1)])]);
  assert.equal(incCounter(s, 'g', 'c'), true);
  assert.equal(s.groups[0].counters[0].value, 2);
  assert.equal(decCounter(s, 'g', 'c'), true);
  assert.equal(s.groups[0].counters[0].value, 1);
  // At the floor: dec is a no-op, value stays 1.
  assert.equal(decCounter(s, 'g', 'c'), false);
  assert.equal(s.groups[0].counters[0].value, 1);
});

test('inc/dec on missing references return false, no mutation', () => {
  const s = stateWith([group('g', [counter('c', 1)])]);
  assert.equal(incCounter(s, 'nope', 'c'), false);
  assert.equal(incCounter(s, 'g', 'nope'), false);
  assert.equal(s.groups[0].counters[0].value, 1);
});

test('addCounter pushes a value-1 counter and returns it', () => {
  const s = stateWith([group('g')]);
  const c = addCounter(s, 'g', 'Emails');
  assert.ok(c.id);
  assert.equal(c.name, 'Emails');
  assert.equal(c.value, 1);
  assert.equal(s.groups[0].counters.length, 1);
});

test('addCounter on a missing group returns null', () => {
  const s = stateWith([]);
  assert.equal(addCounter(s, 'nope', 'x'), null);
});

test('deleteCounter removes by id', () => {
  const s = stateWith([group('g', [counter('a'), counter('b')])]);
  assert.equal(deleteCounter(s, 'g', 'a'), true);
  assert.equal(s.groups[0].counters.length, 1);
  assert.equal(s.groups[0].counters[0].id, 'b');
  assert.equal(deleteCounter(s, 'g', 'missing'), false);
});

test('addGroup appends a New group', () => {
  const s = stateWith([]);
  const g = addGroup(s);
  assert.equal(s.groups.length, 1);
  assert.equal(g.name, 'New group');
  assert.deepEqual(g.counters, []);
});

test('deleteGroup: last group clears its counters, stays', () => {
  const s = stateWith([group('g', [counter('c')])]);
  assert.equal(deleteGroup(s, 'g'), true);
  assert.equal(s.groups.length, 1);
  assert.deepEqual(s.groups[0].counters, []);
});

test('deleteGroup: non-last group is removed', () => {
  const s = stateWith([group('a'), group('b')]);
  assert.equal(deleteGroup(s, 'a'), true);
  assert.equal(s.groups.length, 1);
  assert.equal(s.groups[0].id, 'b');
});

test('reorderCounter: within-group, before target', () => {
  const s = stateWith([group('g', [counter('a'), counter('b'), counter('c')])]);
  reorderCounter(s, { fromGroupId: 'g', id: 'c', toGroupId: 'g', targetId: 'a', before: true });
  assert.deepEqual(s.groups[0].counters.map((c) => c.id), ['c', 'a', 'b']);
});

test('reorderCounter: within-group, after target', () => {
  const s = stateWith([group('g', [counter('a'), counter('b'), counter('c')])]);
  reorderCounter(s, { fromGroupId: 'g', id: 'a', toGroupId: 'g', targetId: 'b', before: false });
  assert.deepEqual(s.groups[0].counters.map((c) => c.id), ['b', 'a', 'c']);
});

test('reorderCounter: cross-group move', () => {
  const s = stateWith([group('g1', [counter('a'), counter('b')]), group('g2', [counter('c')])]);
  reorderCounter(s, { fromGroupId: 'g1', id: 'b', toGroupId: 'g2', targetId: 'c', before: true });
  assert.deepEqual(s.groups[0].counters.map((x) => x.id), ['a']);
  assert.deepEqual(s.groups[1].counters.map((x) => x.id), ['b', 'c']);
});

test('reorderCounter: null target appends to end of target group', () => {
  const s = stateWith([group('g1', [counter('a')]), group('g2', [counter('b')])]);
  reorderCounter(s, { fromGroupId: 'g1', id: 'a', toGroupId: 'g2', targetId: null, before: false });
  assert.deepEqual(s.groups[1].counters.map((x) => x.id), ['b', 'a']);
});

test('reorderCounter: missing id is a no-op — no data loss (audit fix)', () => {
  const s = stateWith([group('g', [counter('a'), counter('b'), counter('c')])]);
  const before = s.groups[0].counters.map((c) => c.id);
  assert.equal(reorderCounter(s, { fromGroupId: 'g', id: 'missing', toGroupId: 'g', targetId: 'a', before: true }), false);
  assert.deepEqual(s.groups[0].counters.map((c) => c.id), before);
});

test('reorderCounter: missing fromGroup is a no-op', () => {
  const s = stateWith([group('g', [counter('a')])]);
  assert.equal(reorderCounter(s, { fromGroupId: 'nope', id: 'a', toGroupId: 'g', targetId: null, before: false }), false);
  assert.equal(s.groups[0].counters.length, 1);
});

test('reorderCounter: missing toGroup rolls back the removal', () => {
  const s = stateWith([group('g', [counter('a'), counter('b')])]);
  assert.equal(reorderCounter(s, { fromGroupId: 'g', id: 'a', toGroupId: 'nope', targetId: null, before: false }), false);
  assert.deepEqual(s.groups[0].counters.map((c) => c.id), ['a', 'b']);
});

test('setTitle trims and assigns; rejects empty/whitespace', () => {
  const s = stateWith([]);
  assert.equal(setTitle(s, '  My list  '), true);
  assert.equal(s.title, 'My list');
  assert.equal(setTitle(s, '   '), false);
  assert.equal(s.title, 'My list');
});

test('matchCounterForUrl: prefix match extracts target digits', () => {
  const s = stateWith([group('g', [{ id: 'c', name: 'Ep', value: 3, root: 'https://my.url.com/ep-' }])]);
  const m = matchCounterForUrl(s, 'https://my.url.com/ep-4');
  assert.equal(m.groupId, 'g');
  assert.equal(m.counter.id, 'c');
  assert.equal(m.target, 4);
});

test('matchCounterForUrl: longest root wins', () => {
  const s = stateWith([group('g', [
    { id: 'a', name: 'A', value: 1, root: 'https://x/show/' },
    { id: 'b', name: 'B', value: 9, root: 'https://x/show/2/' }
  ])]);
  const m = matchCounterForUrl(s, 'https://x/show/2/3');
  assert.equal(m.counter.id, 'b');
  assert.equal(m.target, 3);
});

test('matchCounterForUrl: strips query/hash, case-insensitive, trailing slash', () => {
  const s = stateWith([group('g', [{ id: 'c', name: 'C', value: 1, root: 'https://My.URL.com/EP-' }])]);
  const m = matchCounterForUrl(s, 'https://my.url.com/ep-7?utm=1#top');
  assert.equal(m.counter.id, 'c');
  assert.equal(m.target, 7);
  const m2 = matchCounterForUrl(s, 'HTTPS://MY.URL.COM/EP-7/');
  assert.equal(m2.target, 7);
});

test('matchCounterForUrl: root without separator parses remainder digits', () => {
  const s = stateWith([group('g', [{ id: 'c', name: 'C', value: 1, root: 'https://x/episodes' }])]);
  const m = matchCounterForUrl(s, 'https://x/episodes/12');
  assert.equal(m.target, 12);
});

test('matchCounterForUrl: no digit after root -> null', () => {
  const s = stateWith([group('g', [{ id: 'c', name: 'C', value: 1, root: 'https://x/ep-' }])]);
  assert.equal(matchCounterForUrl(s, 'https://x/ep-'), null);
  assert.equal(matchCounterForUrl(s, 'https://x/ep-latest'), null);
});

test('matchCounterForUrl: root without a token boundary does not match a longer token', () => {
  const s = stateWith([group('g', [{ id: 'c', name: 'C', value: 1, root: 'https://x/ep' }])]);
  assert.equal(matchCounterForUrl(s, 'https://x/epic-5'), null);
});

test('matchCounterForUrl: numeric root without a token boundary does not match a longer number', () => {
  const s = stateWith([group('g', [{ id: 'c', name: 'C', value: 1, root: 'https://x/show/2' }])]);
  assert.equal(matchCounterForUrl(s, 'https://x/show/23'), null);
});

test('matchCounterForUrl: no match or empty root -> null', () => {
  const s = stateWith([group('g', [
    { id: 'a', name: 'A', value: 1, root: '' },
    { id: 'b', name: 'B', value: 1, root: 'https://y/foo-' }
  ])]);
  assert.equal(matchCounterForUrl(s, 'https://x/anything'), null);
  assert.equal(matchCounterForUrl(s, 'https://y/bar-1'), null);
});

test('setCounterValue sets integer >= 1', () => {
  const s = stateWith([group('g', [counter('c', 1)])]);
  assert.equal(setCounterValue(s, 'g', 'c', 7), true);
  assert.equal(s.groups[0].counters[0].value, 7);
});

test('setCounterValue rejects <1, non-integer, missing refs (no mutation)', () => {
  const s = stateWith([group('g', [counter('c', 2)])]);
  assert.equal(setCounterValue(s, 'g', 'c', 0), false);
  assert.equal(setCounterValue(s, 'g', 'c', 1.5), false);
  assert.equal(setCounterValue(s, 'g', 'nope', 3), false);
  assert.equal(setCounterValue(s, 'nope', 'c', 3), false);
  assert.equal(s.groups[0].counters[0].value, 2);
});

test('addCounter stores root (trimmed), empty by default', () => {
  const s = stateWith([group('g')]);
  const c = addCounter(s, 'g', 'Ep', '  https://x/ep-  ');
  assert.equal(c.root, 'https://x/ep-');
  assert.equal(addCounter(s, 'g', 'Plain').root, '');
});

test('normalizeImport defaults missing/non-string root to empty', () => {
  const s = normalizeImport({ groups: [group('g', [
    { id: 'a', name: 'a', value: 1 },
    { id: 'b', name: 'b', value: 1, root: 42 },
    { id: 'c', name: 'c', value: 1, root: ' https://x/ ' }
  ])] });
  assert.equal(s.groups[0].counters[0].root, '');
  assert.equal(s.groups[0].counters[1].root, '');
  assert.equal(s.groups[0].counters[2].root, 'https://x/');
});

test('findCounterForUrl: prefix match returns groupId/counter with no target', () => {
  const s = stateWith([group('g', [{ id: 'c', name: 'Ep', value: 3, root: 'https://my.url.com/ep-' }])]);
  const m = findCounterForUrl(s, 'https://my.url.com/ep-4');
  assert.equal(m.groupId, 'g');
  assert.equal(m.counter.id, 'c');
  assert.equal('target' in m, false);
});

test('findCounterForUrl: matches with no digits after root, unlike matchCounterForUrl', () => {
  const s = stateWith([group('g', [{ id: 'c', name: 'C', value: 1, root: 'https://x/ep-' }])]);
  assert.equal(matchCounterForUrl(s, 'https://x/ep-'), null);
  assert.equal(matchCounterForUrl(s, 'https://x/ep-latest'), null);
  assert.equal(findCounterForUrl(s, 'https://x/ep-').counter.id, 'c');
  assert.equal(findCounterForUrl(s, 'https://x/ep-latest').counter.id, 'c');
});

test('findCounterForUrl: reports the stored counter value, not a number in the URL', () => {
  const s = stateWith([group('g', [{ id: 'c', name: 'Ep', value: 5, root: 'https://my.url.com/ep-' }])]);
  const m = findCounterForUrl(s, 'https://my.url.com/ep-9');
  assert.equal(m.counter.value, 5);
});

test('findCounterForUrl: longest root wins', () => {
  const s = stateWith([group('g', [
    { id: 'a', name: 'A', value: 1, root: 'https://x/show/' },
    { id: 'b', name: 'B', value: 9, root: 'https://x/show/2/' }
  ])]);
  const m = findCounterForUrl(s, 'https://x/show/2/3');
  assert.equal(m.counter.id, 'b');
});

test('findCounterForUrl: strips query/hash, case-insensitive, trailing slash', () => {
  const s = stateWith([group('g', [{ id: 'c', name: 'C', value: 1, root: 'https://My.URL.com/EP-' }])]);
  const m = findCounterForUrl(s, 'https://my.url.com/ep-7?utm=1#top');
  assert.equal(m.counter.id, 'c');
  const m2 = findCounterForUrl(s, 'HTTPS://MY.URL.COM/EP-7/');
  assert.equal(m2.counter.id, 'c');
});

test('findCounterForUrl: root without a token boundary does not match a longer token', () => {
  const s = stateWith([group('g', [{ id: 'c', name: 'C', value: 1, root: 'https://x/ep' }])]);
  assert.equal(findCounterForUrl(s, 'https://x/epic-5'), null);
});

test('findCounterForUrl: no match or empty root -> null', () => {
  const s = stateWith([group('g', [
    { id: 'a', name: 'A', value: 1, root: '' },
    { id: 'b', name: 'B', value: 1, root: 'https://y/foo-' }
  ])]);
  assert.equal(findCounterForUrl(s, 'https://x/anything'), null);
  assert.equal(findCounterForUrl(s, 'https://y/bar-1'), null);
});