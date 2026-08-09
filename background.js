// Background service worker — the only surface that can catch the global
// Alt+U and Alt+Y commands. Both read the active tab's URL (activeTab is
// granted by the shortcut invocation): Alt+U finds the counter whose root
// URL matches and parks a bump/confirm action for the popup to render;
// Alt+Y finds the same kind of match and just reports the counter's current
// value as a notification, or — on no match — parks a prefill action so the
// popup can offer to add one. Pure matching lives in state.mjs so it stays
// unit-testable.

import { matchCounterForUrl, findCounterForUrl } from './state/state.mjs';

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'bump-counter-for-url') {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.url) return; // no tab, or activeTab not granted
    const { state } = await chrome.storage.local.get('state');
    if (!state) return;
    const m = matchCounterForUrl(state, tab.url);
    if (!m) return; // no matching counter / no digit after the root — silent

    const pending = m.target <= m.counter.value
      ? { type: 'toast', message: `${m.counter.name} has value ${m.counter.value} that is equal or greater`, at: Date.now() }
      : { type: 'confirm', groupId: m.groupId, counterId: m.counter.id, name: m.counter.name, from: m.counter.value, to: m.target, at: Date.now() };

    await chrome.storage.local.set({ pendingUrlBump: pending });
    try { await chrome.action.openPopup(); }
    catch { /* also throws when unsupported or there's no focused window, not just "already open" — the pending just waits for the next open */ }
    return;
  }

  if (command === 'query-counter-for-url') {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.url) return; // no tab, or activeTab not granted
    const { state } = await chrome.storage.local.get('state');
    if (!state) return;
    const found = findCounterForUrl(state, tab.url);
    if (found) {
      chrome.notifications.create({
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/counter-128.png'),
        title: found.counter.name,
        message: `Current value: ${found.counter.value}`
      });
      return;
    }

    // Strip query/hash and trailing slashes but keep case — the user edits
    // this string, so it should still look like the URL they were on.
    const cleaned = tab.url.split(/[?#]/)[0].replace(/\/+$/, '');
    // Reusing pendingUrlBump (rather than a new key) rides the popup's
    // existing consume plumbing for free; the name is bump-specific but
    // renaming it would churn every call site for no behaviour change.
    await chrome.storage.local.set({ pendingUrlBump: { type: 'addForUrl', url: cleaned, at: Date.now() } });
    try { await chrome.action.openPopup(); }
    catch { /* also throws when unsupported or there's no focused window, not just "already open" — the pending just waits for the next open */ }
  }
});
