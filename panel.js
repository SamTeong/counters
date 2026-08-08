(function () {
  const groupsEl = document.getElementById('groups');
  const titleEl = document.getElementById('title');
  const addGroupBtn = document.getElementById('addGroup');
  const dockBtn = document.getElementById('dock');
  const clearBtn = document.getElementById('clear');
  const statusEl = document.getElementById('status');
  const exportBtn = document.getElementById('export');
  const importBtn = document.getElementById('import');
  const fileInput = document.getElementById('file');

  let state = null, armedGroup = null, armedClear = false, dragData = null;
  let pendingState = null, renaming = false, isPopup = true;

  const uid = () => Math.random().toString(36).slice(2, 10);
  const seed = () => ({ title: 'Counters', groups: [{ id: uid(), name: 'Default', collapsed: false, counters: [] }] });
  const save = () => chrome.storage.local.set({ state });

  function el(tag, cls, act, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (act) e.dataset.act = act;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const PATHS = {
    chevron: ['M9 5.5l6 6.5-6 6.5'],
    minus:   ['M6 12h12'],
    plus:    ['M12 6v12', 'M6 12h12'],
    close:   ['M7 7l10 10', 'M17 7L7 17'],
    grip:    ['M9.5 6h.01', 'M9.5 12h.01', 'M9.5 18h.01', 'M14.5 6h.01', 'M14.5 12h.01', 'M14.5 18h.01']
  };

  function icon(name) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    PATHS[name].forEach((d) => {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      svg.append(p);
    });
    return svg;
  }

  function disarmGroupButton() {
    if (armedGroup === null) return;
    const btn = groupsEl.querySelector('section.group[data-group="' + armedGroup + '"] > header > button.x');
    if (btn) { btn.classList.remove('armed'); btn.replaceChildren(icon('close')); }
    armedGroup = null;
  }

  function disarmAll() {
    disarmGroupButton();
    if (armedClear) { armedClear = false; clearBtn.classList.remove('armed'); clearBtn.textContent = 'Clear all'; }
  }

  function clearDropMarkers() {
    groupsEl.querySelectorAll('.drop-before, .drop-after, .drop-in')
      .forEach((n) => n.classList.remove('drop-before', 'drop-after', 'drop-in'));
  }

  // Adopt a state snapshot that arrived from the other surface while this one
  // was mid-rename or mid-drag. Returns true if it re-rendered.
  function flushPending() {
    if (!pendingState) return false;
    state = pendingState;
    pendingState = null;
    armedGroup = null;
    render();
    return true;
  }

  function beginRename(span, obj) {
    const input = el('input', 'edit');
    input.value = obj.name;
    span.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    renaming = true;
    const finish = (apply) => {
      if (done) return;
      done = true;
      renaming = false;
      if (apply) {
        const v = input.value.trim();
        if (v) { obj.name = v; save(); }
        pendingState = null; // local edit wins over the snapshot that arrived mid-rename
        render();
      } else if (!flushPending()) {
        render();
      }
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && input.closest('.counter')) {
        const ul = input.closest('.counters');
        const lis = Array.from(ul.children).filter((li) => li.classList.contains('counter'));
        const i = lis.indexOf(input.closest('.counter'));
        if (lis.length > 1) {
          e.preventDefault();
          const tgt = lis[(i + (e.key === 'ArrowDown' ? 1 : -1) + lis.length) % lis.length];
          const targetId = tgt.dataset.id;
          finish(true);
          const targetLi = groupsEl.querySelector('li.counter[data-id="' + targetId + '"]');
          if (targetLi) {
            const groupObj = state.groups.find((s) => s.id === targetLi.closest('.group').dataset.group);
            const targetObj = groupObj && groupObj.counters.find((c) => c.id === targetId);
            const targetSpan = targetLi.querySelector('span.name');
            if (targetSpan && targetObj) beginRename(targetSpan, targetObj);
          }
        }
      }
    });
    input.addEventListener('blur', () => finish(true));
  }

  function beginValueEdit(span, counter) {
    const input = el('input', 'val-edit');
    input.type = 'text';
    input.inputMode = 'numeric';
    input.value = counter.value;
    span.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    renaming = true;
    const finish = (apply) => {
      if (done) return;
      done = true;
      renaming = false;
      if (apply) {
        const v = input.value.trim();
        const n = Number(v);
        if (v !== '' && Number.isInteger(n) && n >= 1) {
          counter.value = n;
          save();
        } else if (v !== '') {
          setStatus('Invalid value');
        }
        pendingState = null; // local edit wins over the snapshot that arrived mid-rename
        render();
      } else if (!flushPending()) {
        render();
      }
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && input.closest('.counter')) {
        const ul = input.closest('.counters');
        const lis = Array.from(ul.children).filter((li) => li.classList.contains('counter'));
        const i = lis.indexOf(input.closest('.counter'));
        if (lis.length > 1) {
          e.preventDefault();
          const tgt = lis[(i + (e.key === 'ArrowDown' ? 1 : -1) + lis.length) % lis.length];
          const targetId = tgt.dataset.id;
          finish(true);
          const targetLi = groupsEl.querySelector('li.counter[data-id="' + targetId + '"]');
          if (targetLi) {
            const groupObj = state.groups.find((s) => s.id === targetLi.closest('.group').dataset.group);
            const targetObj = groupObj && groupObj.counters.find((c) => c.id === targetId);
            const targetSpan = targetLi.querySelector('span.val');
            if (targetSpan && targetObj) beginValueEdit(targetSpan, targetObj);
          }
        }
      }
    });
    input.addEventListener('blur', () => finish(true));
  }

  function nameSpan(obj, act) {
    const s = el('span', 'name', act, obj.name);
    s.tabIndex = 0;
    s.title = obj.name;
    return s;
  }

  function renderCounter(c) {
    const li = el('li', 'counter');
    li.dataset.id = c.id;
    li.draggable = true;
    const grip = el('span', 'grip');
    grip.append(icon('grip'));
    const dec = el('button', 'step', 'dec');
    dec.disabled = c.value <= 1;
    dec.setAttribute('aria-label', 'Decrease');
    dec.append(icon('minus'));
    const inc = el('button', 'step', 'inc');
    inc.setAttribute('aria-label', 'Increase');
    inc.append(icon('plus'));
    const del = el('button', 'x', 'del');
    del.setAttribute('aria-label', 'Delete counter');
    del.append(icon('close'));
    const val = el('span', 'val', 'edit-val', c.value);
    val.tabIndex = 0;
    val.title = 'Edit value';
    li.append(
      grip,
      nameSpan(c, 'rename'),
      dec,
      val,
      inc,
      del
    );
    return li;
  }

  function renderGroup(group) {
    const section = el('section', 'group');
    section.dataset.group = group.id;

    const twisty = el('button', 'twisty', 'toggle');
    twisty.setAttribute('aria-expanded', String(!group.collapsed));
    twisty.setAttribute('aria-label', 'Toggle group');
    twisty.append(icon('chevron'));
    const del = el('button', 'x', 'del-group');
    del.title = 'Delete group';
    del.setAttribute('aria-label', 'Delete group');
    if (armedGroup === group.id) {
      del.classList.add('armed');
      del.append(document.createTextNode('sure?'));
    } else {
      del.append(icon('close'));
    }
    const header = el('header');
    header.append(twisty, nameSpan(group, 'rename-group'), el('span', 'badge', null, group.counters.length), del);

    const body = el('div', 'body' + (group.collapsed ? ' hidden' : ''));
    const ul = el('ul', 'counters');
    group.counters.forEach((c) => ul.append(renderCounter(c)));

    const form = el('form', 'add');
    const input = el('input');
    input.placeholder = 'Name';
    input.required = true;
    form.append(input, el('button', null, null, '+'));

    body.append(ul, form);
    section.append(header, body);
    return section;
  }

  function renderTitle() {
    titleEl.textContent = state.title;
    document.title = state.title;
  }

  function beginTitleRename() {
    if (renaming) return;
    disarmAll();
    statusEl.textContent = '';
    const input = el('input', 'edit');
    input.value = state.title;
    titleEl.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    renaming = true;
    const finish = (apply) => {
      if (done) return;
      done = true;
      renaming = false;
      input.replaceWith(titleEl);
      if (apply) {
        const v = input.value.trim();
        if (v) { state.title = v; save(); }
        pendingState = null; // local edit wins over the snapshot that arrived mid-rename
      } else {
        flushPending();
      }
      renderTitle();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
  }

  function render() {
    groupsEl.textContent = '';
    state.groups.forEach((group) => groupsEl.append(renderGroup(group)));
    renderTitle();
  }

  function setStatus(msg) { statusEl.textContent = msg; }

  function buildJson() {
    const count = state.groups.reduce((n, g) => n + g.counters.length, 0);
    return { json: JSON.stringify(state, null, 2), count };
  }

  groupsEl.addEventListener('click', (e) => {
    statusEl.textContent = '';
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const act = t.dataset.act;
    const group = state.groups.find((s) => s.id === t.closest('.group').dataset.group);

    if (act === 'del-group') {
      const last = state.groups.length === 1;
      if (armedClear) { armedClear = false; clearBtn.classList.remove('armed'); clearBtn.textContent = 'Clear all'; }
      if (armedGroup === group.id) {
        if (last) group.counters = [];
        else state.groups = state.groups.filter((s) => s.id !== group.id);
        armedGroup = null;
        save();
        render();
      } else if (last ? group.counters.length > 0 : true) {
        disarmGroupButton();
        armedGroup = group.id;
        t.classList.add('armed');
        t.replaceChildren(document.createTextNode('sure?'));
      }
      return;
    }

    disarmAll();
    const li = t.closest('.counter');
    const counter = li ? group.counters.find((c) => c.id === li.dataset.id) : null;

    if (act === 'toggle') {
      group.collapsed = !group.collapsed;
      save();
      // In place, not render() — a re-render would mount the chevron already
      // rotated and the transition would never play.
      t.setAttribute('aria-expanded', String(!group.collapsed));
      t.closest('.group').querySelector('.body').classList.toggle('hidden', group.collapsed);
    }
    else if (act === 'rename-group') beginRename(t, group);
    else if (act === 'rename') beginRename(t, counter);
    else if (act === 'edit-val' && counter) beginValueEdit(t, counter);
    else if (act === 'inc') { counter.value++; save(); render(); }
    else if (act === 'dec') { if (counter.value > 1) counter.value--; save(); render(); }
    else if (act === 'del') { group.counters = group.counters.filter((c) => c.id !== counter.id); save(); render(); }
  });

  groupsEl.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const span = e.target.closest && e.target.closest('span[data-act]');
    if (!span) return;
    e.preventDefault();
    const group = state.groups.find((s) => s.id === span.closest('.group').dataset.group);
    const li = span.closest('.counter');
    const counter = li ? group.counters.find((c) => c.id === li.dataset.id) : null;
    if (span.dataset.act === 'edit-val') { if (counter) beginValueEdit(span, counter); }
    else beginRename(span, counter || group);
  });

  groupsEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target;
    if (!form.classList.contains('add')) return;
    disarmAll();
    const group = state.groups.find((s) => s.id === form.closest('.group').dataset.group);
    const input = form.querySelector('input');
    const value = input.value.trim();
    if (!value) return;
    group.counters.push({ id: uid(), name: value, value: 1 });
    save();
    render();
    const next = groupsEl.querySelector('section.group[data-group="' + group.id + '"] form.add input');
    if (next) next.focus();
  });

  groupsEl.addEventListener('dragstart', (e) => {
    const li = e.target.closest('.counter');
    if (!li) return;
    dragData = { fromGroup: li.closest('.group').dataset.group, id: li.dataset.id };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', li.dataset.id);
    li.classList.add('dragging');
  });

  groupsEl.addEventListener('dragover', (e) => {
    if (!dragData) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    clearDropMarkers();
    const li = e.target.closest('.counter');
    const ul = e.target.closest('.counters');
    if (li) {
      const rect = li.getBoundingClientRect();
      li.classList.add(e.clientY < rect.top + rect.height / 2 ? 'drop-before' : 'drop-after');
    } else if (ul) {
      ul.classList.add('drop-in');
    }
  });

  groupsEl.addEventListener('drop', (e) => {
    if (!dragData) return;
    e.preventDefault();
    clearDropMarkers();
    const li = e.target.closest('.counter');
    const ul = e.target.closest('.counters');

    if (li && li.dataset.id === dragData.id) { dragData = null; return; }

    const toGroupEl = li ? li.closest('.group') : ul ? ul.closest('.group') : null;
    if (!toGroupEl) { dragData = null; return; }

    const fromGroup = state.groups.find((s) => s.id === dragData.fromGroup);
    const idx = fromGroup.counters.findIndex((c) => c.id === dragData.id);
    const counter = fromGroup.counters[idx];
    fromGroup.counters.splice(idx, 1);

    const toGroup = state.groups.find((s) => s.id === toGroupEl.dataset.group);
    let insertIdx;
    if (li) {
      const rect = li.getBoundingClientRect();
      const targetIdx = toGroup.counters.findIndex((c) => c.id === li.dataset.id);
      insertIdx = e.clientY < rect.top + rect.height / 2 ? targetIdx : targetIdx + 1;
    } else {
      insertIdx = toGroup.counters.length;
    }
    toGroup.counters.splice(insertIdx, 0, counter);

    dragData = null;
    save();
    render();
    pendingState = null; // this drop is the newer write
  });

  groupsEl.addEventListener('dragend', () => {
    clearDropMarkers();
    groupsEl.querySelectorAll('.dragging').forEach((n) => n.classList.remove('dragging'));
    dragData = null;
    flushPending();
  });

  addGroupBtn.addEventListener('click', () => {
    statusEl.textContent = '';
    disarmAll();
    state.groups.push({ id: uid(), name: 'New group', collapsed: false, counters: [] });
    save();
    render();
  });

  titleEl.addEventListener('click', beginTitleRename);
  titleEl.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    beginTitleRename();
  });

  clearBtn.addEventListener('click', () => {
    statusEl.textContent = '';
    disarmGroupButton();
    if (armedClear) {
      state = seed();
      chrome.storage.local.set({ state });
      armedClear = false;
      clearBtn.classList.remove('armed');
      clearBtn.textContent = 'Clear all';
      render();
    } else {
      armedClear = true;
      clearBtn.classList.add('armed');
      clearBtn.textContent = 'sure?';
    }
  });

  dockBtn.addEventListener('click', async () => {
    if (isPopup) {
      const w = await chrome.windows.getCurrent();
      await chrome.sidePanel.open({ windowId: w.id });
    }
    window.close();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || isPopup || renaming) return;
    e.preventDefault();
    window.close();
  }, true);

  exportBtn.addEventListener('click', () => {
    disarmAll();
    const { json, count } = buildJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safe = (state.title || 'counters').replace(/[^\w.-]+/g, '_').toLowerCase() || 'counters';
    a.download = safe + '-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    // Revoking synchronously can abort the download before Chromium picks it up.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus('Exported ' + count + (count === 1 ? ' counter' : ' counters'));
  });

  importBtn.addEventListener('click', () => {
    disarmAll();
    fileInput.click();
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || typeof data !== 'object') throw new Error('Invalid file');
      if (Array.isArray(data.sets) && !Array.isArray(data.groups)) data.groups = data.sets;
      if (!Array.isArray(data.groups)) throw new Error('Not a Counters file');
      data.title = data.title || 'Counters';
      data.groups.forEach((g) => {
        if (!g.id) g.id = uid();
        if (typeof g.collapsed !== 'boolean') g.collapsed = false;
        if (!Array.isArray(g.counters)) g.counters = [];
        g.counters.forEach((c) => {
          if (!c.id) c.id = uid();
          if (typeof c.value !== 'number' || c.value < 1) c.value = 1;
        });
      });
      state = data;
      save();
      render();
      const count = data.groups.reduce((n, g) => n + g.counters.length, 0);
      setStatus('Imported ' + count + (count === 1 ? ' counter' : ' counters'));
    } catch (err) {
      setStatus('Import failed: ' + err.message);
    } finally {
      fileInput.value = '';
    }
  });

  // The popup and the side panel are separate pages with separate in-memory
  // state. Mirror every write so whichever surfaces are open stay in sync.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.state) return;
    const next = changes.state.newValue;
    if (!next || JSON.stringify(next) === JSON.stringify(state)) return; // our own write
    pendingState = next;
    if (renaming || dragData) return; // hold it; flushed when the interaction ends
    flushPending();
  });

  (async () => {
    const stored = await chrome.storage.local.get('state');
    state = stored.state || seed();
    if (!state.title) state.title = 'Counters';
    let migrated = false;
    if (Array.isArray(state.sets) && !Array.isArray(state.groups)) { state.groups = state.sets; delete state.sets; migrated = true; }
    if (!Array.isArray(state.groups)) { state.groups = []; migrated = true; }
    if (migrated) save();

    try { isPopup = chrome.extension.getViews({ type: 'popup' }).includes(window); } catch (e) { isPopup = true; }
    if (isPopup) { document.body.classList.add('popup'); importBtn.hidden = true; }
    else { dockBtn.lastChild.nodeValue = 'Hide'; dockBtn.title = 'Hide side panel'; }

    render();
  })();
})();
