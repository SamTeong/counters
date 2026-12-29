import { seed, migrate, normalizeImport, parseCounterValue, incCounter, decCounter, addCounter, deleteCounter, addGroup, deleteGroup, reorderCounter, setTitle, setCounterValue } from '../state/state.mjs';

(function () {
  const groupsEl = document.getElementById('groups');
  const titleEl = document.getElementById('title');
  const addGroupBtn = document.getElementById('addGroup');
  const dockBtn = document.getElementById('dock');
  const clearBtn = document.getElementById('clear');
  const moreEl = document.getElementById('more');
  const moreBtn = document.getElementById('more-btn');
  const moreMenu = document.getElementById('more-menu');
  const statusEl = document.getElementById('status');
  const exportBtn = document.getElementById('export');
  const importBtn = document.getElementById('import');
  const fileInput = document.getElementById('file');
  const toastEl = document.getElementById('toast');
  const confirmEl = document.getElementById('confirm');
  const confirmMsg = document.getElementById('confirm-msg');
  const confirmOk = document.getElementById('confirm-ok');
  const confirmCancel = document.getElementById('confirm-cancel');

  let state = null, armedGroup = null, armedClear = false, dragData = null;
  let pendingState = null, renaming = false, isPopup = true, pendingHandled = false;

  // Escape an id for safe interpolation into a CSS [attr="..."] selector.
  const cssEsc = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const save = () => chrome.storage.local.set({ state }).catch(() => setStatus('Save failed'));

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
    const btn = groupsEl.querySelector('section.group[data-group="' + cssEsc(armedGroup) + '"] > header > button.x');
    if (btn) { btn.classList.remove('armed'); btn.replaceChildren(icon('close')); }
    armedGroup = null;
  }

  function disarmAll() {
    disarmGroupButton();
    if (armedClear) { armedClear = false; clearBtn.classList.remove('armed'); clearBtn.textContent = 'Clear all'; }
  }

  // Closing the menu also disarms "Clear all" — an armed button the user can
  // no longer see must not stay armed for the next time the menu opens.
  function closeMore() {
    if (moreMenu.hidden) return;
    moreMenu.hidden = true;
    moreBtn.setAttribute('aria-expanded', 'false');
    disarmAll();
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

  // Shared inline editor for a counter/group name or a counter value. One code
  // path replaces the former beginRename/beginValueEdit pair; cfg carries the
  // per-field differences (class, input mode, read/write, next-focus selector).
  function inlineEdit(span, obj, cfg) {
    const input = el('input', cfg.cls);
    if (cfg.inputMode) { input.type = 'text'; input.inputMode = cfg.inputMode; }
    input.value = cfg.read(obj);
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
        if (cfg.write(obj, input.value)) save();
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
          const targetLi = groupsEl.querySelector('li.counter[data-id="' + cssEsc(targetId) + '"]');
          if (targetLi) {
            const groupObj = state.groups.find((s) => s.id === targetLi.closest('.group').dataset.group);
            const targetObj = groupObj && groupObj.counters.find((c) => c.id === targetId);
            const targetSpan = targetLi.querySelector(cfg.nextSelector);
            if (targetSpan && targetObj) inlineEdit(targetSpan, targetObj, cfg);
          }
        }
      }
    });
    input.addEventListener('blur', () => finish(true));
  }

  const EDIT_NAME = {
    cls: 'edit',
    read: (obj) => obj.name,
    write: (obj, raw) => { const v = raw.trim(); if (v) { obj.name = v; return true; } return false; },
    nextSelector: 'span.name'
  };
  const EDIT_VALUE = {
    cls: 'val-edit',
    inputMode: 'numeric',
    read: (obj) => obj.value,
    write: (obj, raw) => {
      const parsed = parseCounterValue(raw);
      if (parsed.ok) { obj.value = parsed.value; return true; }
      if (String(raw).trim() !== '') setStatus('Invalid value');
      return false;
    },
    nextSelector: 'span.val'
  };
  const EDIT_ROOT = {
    cls: 'edit',
    read: (obj) => obj.root || '',
    write: (obj, raw) => { obj.root = raw.trim(); return true; }, // empty clears the link
    nextSelector: 'span.root'
  };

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
    const col = el('span', 'col');
    col.append(nameSpan(c, 'rename'));
    const root = el('span', 'root', 'edit-root', c.root || '+ root URL');
    root.tabIndex = 0;
    root.title = 'Edit root URL';
    if (!c.root) root.classList.add('empty');
    col.append(root);
    li.append(
      grip,
      col,
      dec,
      val,
      inc,
      del
    );
    return li;
  }

  // Update a counter row in place after inc/dec, without a full re-render.
  function paintCounter(li, c) {
    const val = li.querySelector('span.val');
    if (val) val.textContent = c.value;
    const dec = li.querySelector('button.step[data-act="dec"]');
    if (dec) dec.disabled = c.value <= 1;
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
    const rootInput = el('input');
    rootInput.placeholder = 'Root URL (e.g. https://site/ep-)';
    rootInput.dataset.field = 'root';
    form.append(input, rootInput, el('button', null, null, '+'));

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
        if (setTitle(state, input.value)) save();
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

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }

  // Render an Alt+U or Alt+Y result parked in storage by the background worker.
  function handlePending(p) {
    if (p.type === 'toast') showToast(p.message);
    else if (p.type === 'addForUrl') prefillAddForUrl(p.url);
    else askConfirm(p);
  }

  // Alt+Y found no counter for the current tab. Open the first group's add
  // form, pre-fill the root URL, and focus the name field so the user can
  // finish adding a counter in one motion.
  function prefillAddForUrl(url) {
    const group = state.groups[0];
    if (!group) { showToast('No group to add a counter to'); return; }
    if (group.collapsed) {
      group.collapsed = false;
      save();
      render();
    }
    const form = groupsEl.querySelector('section.group[data-group="' + cssEsc(group.id) + '"] form.add');
    if (!form) return;
    const rootInput = form.querySelector('input[data-field="root"]');
    if (rootInput) rootInput.value = url;
    const nameInput = form.querySelector('input');
    if (nameInput) nameInput.focus();
    showToast('Counter not found for this URL. Add new counter.');
  }

  function askConfirm({ groupId, counterId, name, from, to }) {
    confirmMsg.textContent = `Update ${name} from ${from} to ${to}?`;
    confirmOk.textContent = `${from} → ${to}`;
    confirmEl.showModal();
    confirmOk.focus();
    confirmOk.onclick = () => {
      confirmEl.close();
      if (setCounterValue(state, groupId, counterId, to)) {
        save();
        render();
        showToast(`${name} updated to ${to}`);
      } else {
        showToast(`Could not update — ${name} is gone`);
      }
    };
    confirmCancel.onclick = () => { confirmEl.close(); };
  }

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
        deleteGroup(state, group.id);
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
    else if (act === 'rename-group') inlineEdit(t, group, EDIT_NAME);
    else if (act === 'rename') inlineEdit(t, counter, EDIT_NAME);
    else if (act === 'edit-val' && counter) inlineEdit(t, counter, EDIT_VALUE);
    else if (act === 'edit-root' && counter) inlineEdit(t, counter, EDIT_ROOT);
    else if (act === 'inc') { if (incCounter(state, group.id, counter.id)) { save(); paintCounter(li, counter); } }
    else if (act === 'dec') { if (decCounter(state, group.id, counter.id)) { save(); paintCounter(li, counter); } }
    else if (act === 'del') { if (deleteCounter(state, group.id, counter.id)) { save(); render(); } }
  });

  groupsEl.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const span = e.target.closest && e.target.closest('span[data-act]');
    if (!span) return;
    e.preventDefault();
    const group = state.groups.find((s) => s.id === span.closest('.group').dataset.group);
    const li = span.closest('.counter');
    const counter = li ? group.counters.find((c) => c.id === li.dataset.id) : null;
    if (span.dataset.act === 'edit-val') { if (counter) inlineEdit(span, counter, EDIT_VALUE); }
    else if (span.dataset.act === 'edit-root') { if (counter) inlineEdit(span, counter, EDIT_ROOT); }
    else inlineEdit(span, counter || group, EDIT_NAME);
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
    const rootInput = form.querySelector('input[data-field="root"]');
    addCounter(state, group.id, value, rootInput ? rootInput.value.trim() : '');
    save();
    render();
    const next = groupsEl.querySelector('section.group[data-group="' + cssEsc(group.id) + '"] form.add input');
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

    let before = true;
    if (li) {
      const rect = li.getBoundingClientRect();
      before = e.clientY < rect.top + rect.height / 2;
    }
    reorderCounter(state, {
      fromGroupId: dragData.fromGroup,
      id: dragData.id,
      toGroupId: toGroupEl.dataset.group,
      targetId: li ? li.dataset.id : null,
      before
    });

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
    addGroup(state);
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
      save();
      closeMore(); // disarms the button on the way out
      render();
    } else {
      armedClear = true;
      clearBtn.classList.add('armed');
      clearBtn.textContent = 'sure?';
    }
  });

  moreBtn.addEventListener('click', () => {
    if (!moreMenu.hidden) { closeMore(); return; }
    statusEl.textContent = '';
    disarmAll();
    moreMenu.hidden = false;
    moreBtn.setAttribute('aria-expanded', 'true');
  });

  document.addEventListener('click', (e) => {
    if (!moreEl.contains(e.target)) closeMore();
  });

  dockBtn.addEventListener('click', async () => {
    try {
      if (isPopup) {
        const w = await chrome.windows.getCurrent();
        await chrome.sidePanel.open({ windowId: w.id });
      }
      window.close();
    } catch {
      setStatus('Could not open side panel');
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    // An open menu is the innermost thing Escape should dismiss — only once
    // it is closed does Escape fall through to hiding the side panel.
    if (!moreMenu.hidden) { e.preventDefault(); closeMore(); moreBtn.focus(); return; }
    if (isPopup || renaming) return;
    e.preventDefault();
    window.close();
  }, true);

  exportBtn.addEventListener('click', () => {
    closeMore();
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
    closeMore();
    fileInput.click();
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file) return;
    try {
      const data = normalizeImport(JSON.parse(await file.text()));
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
    if (area !== 'local') return;
    // Alt+U or Alt+Y parked a result while this surface was already open (side panel).
    // Not gated on pendingHandled: every press must show its own prompt.
    if (changes.pendingUrlBump) {
      const p = changes.pendingUrlBump.newValue;
      if (p) {
        pendingHandled = true; // so the startup read (if still pending) won't re-handle this one
        handlePending(p);
        chrome.storage.local.remove('pendingUrlBump'); // so a later popup open doesn't re-show it
      }
      return;
    }
    if (!changes.state) return;
    const next = changes.state.newValue;
    if (!next || JSON.stringify(next) === JSON.stringify(state)) return; // our own write
    pendingState = next;
    if (renaming || dragData) return; // hold it; flushed when the interaction ends
    flushPending();
  });

  (async () => {
    const stored = await chrome.storage.local.get('state');
    state = stored.state || seed();
    if (migrate(state)) save();

    try { isPopup = chrome.extension.getViews({ type: 'popup' }).includes(window); } catch { isPopup = true; }
    if (isPopup) { document.body.classList.add('popup'); importBtn.hidden = true; }
    else { dockBtn.lastChild.nodeValue = 'Hide'; dockBtn.title = 'Hide side panel'; }

    render();

    // Consume an Alt+U or Alt+Y result that arrived while no surface was open. Guarded
    // on pendingHandled in case the onChanged listener already claimed it
    // between registration and this read.
    const { pendingUrlBump } = await chrome.storage.local.get('pendingUrlBump');
    if (pendingUrlBump && !pendingHandled) {
      pendingHandled = true;
      await chrome.storage.local.remove('pendingUrlBump');
      // Drop a pending that's gone stale (parked, but nothing opened for 5+ min).
      if (Date.now() - pendingUrlBump.at < 5 * 60 * 1000) handlePending(pendingUrlBump);
    }
  })();
})();
