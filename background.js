// Background service worker — the only surface that can catch the global
// Alt+Y command. Reads the active tab's URL (activeTab is granted by the
// shortcut invocation), finds the counter whose root URL matches, and parks
// a pending action in storage for the popup to render. Pure matching lives
// in state.mjs so it stays unit-testable.

import { matchCounterForUrl } from './state/state.mjs';

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'bump-counter-for-url') return;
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
});
