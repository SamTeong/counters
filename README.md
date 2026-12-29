# Counters

A local unpacked MV3 extension for Microsoft Edge and Chrome that tracks named counters grouped into collapsible groups.

## Features

Manage counters organized by groups. Add, increment, decrement, and delete counters; create, rename, collapse, and delete groups. Drag counters to reorder within a group or move across groups. Click any name to rename it inline. Minimum counter value is 1.

Optionally give a counter a **root URL** (e.g. `https://my.url.com/ep-`). Press **Alt+U** on a page whose URL begins with that root and the extension prompts to set the counter to the number that follows the root in the URL (root `https://my.url.com/ep-`, page `https://my.url.com/ep-4` → counter becomes 4). If the counter is already at or past that number, a toast says `<name> has value <value> that is equal or greater` instead. The most specific root wins when several counters share a prefix.

Press **Alt+Y** to query instead: the popup opens and a toast shows the matching counter's name and current value, without changing it. Trailing digits are not required, so this works on any page under the root.

When no counter's root matches the page at all, either shortcut opens the popup with the tab URL (stripped of `?query`, `#hash`, and trailing slash) pre-filled in the first group's "Root URL" field and the name field focused, and toasts `Counter not found for this URL. Add new counter.` — so the page you are on can become a counter in one step.

## Load in Edge

1. Open `edge://extensions`
2. Toggle "Developer mode" (bottom-left corner)
3. Click "Load unpacked" and select the `c:\git\counters` folder
4. Pin the extension: click the puzzle-piece Extensions button next to the address bar, then use the pin icon

**Chrome** uses the same steps, but Developer mode toggle is in the top-right at `chrome://extensions`.

After editing any file, click the reload (circular arrow) icon on the extension card.

## Keyboard Shortcut

- `Alt+T` opens the popup. Declared as `suggested_key` via `commands._execute_action`.
- `Alt+U` bumps the counter whose root URL matches the active tab (see URL-linked counters above). Declared via the `bump-counter-for-url` command.
- `Alt+Y` queries the counter whose root URL matches the active tab. Declared via the `query-counter-for-url` command.

Edge may silently drop a binding if another extension claimed the combo. Verify and rebind both at `edge://extensions/shortcuts` (or `chrome://extensions/shortcuts` in Chrome).

## Side Panel

The "Dock ⇥" button calls `chrome.sidePanel.open()` (requires Edge 114+). The popup closes when the panel opens; this is expected, as the API requires a user gesture and focus shifts to the panel. Both popup and panel display the same `panel.html` UI and data. In the side panel, pressing Escape hides it (unless you are mid-edit, where Escape cancels the rename or value edit first).

## Data Storage

All state lives in `chrome.storage.local` under the key `state`:

```json
{ "title": "Counters", "groups": [ { "id": "...", "name": "...", "collapsed": false, "counters": [ { "id": "...", "name": "...", "value": 1, "root": "" } ] } ] }
```

Data never leaves the machine or syncs to any account, but `storage.local` writes to disk in the browser profile directory — it survives browser restarts and extension reloads. Removing the extension deletes it. The "Clear all" button wipes it on demand.

## JSON Import and Export

**Export** — the `Export` button writes the entire state (title and all groups with their counters) as pretty-printed JSON, `<title>-YYYY-MM-DD.json`, via a Blob object URL and a synthetic anchor click. No `downloads` permission is involved. Works in both the popup and the side panel.

**Import** — the `Import` button opens a file picker. It is **hidden in the popup and available only in the side panel**, because opening a file dialog from a browser-action popup dismisses the popup on Windows, which kills the page before the file's `change` event can fire. Users should click `Dock` first, then import from the panel.

**Format** — a single JSON object with the same shape as the stored `state`: a `title` string and a `groups` array, each group holding `id`, `name`, `collapsed`, and a `counters` array of `{ id, name, value, root }`. Missing `id`s are generated, non-integer values are clamped to the minimum of 1, a missing `root` defaults to `""`, and a legacy file using a `sets` array instead of `groups` is accepted and migrated.

```json
{
  "title": "Counters",
  "groups": [
    { "id": "a1b2c3d4", "name": "Work", "collapsed": false, "counters": [
      { "id": "e5f6g7h8", "name": "Episodes", "value": 12, "root": "https://my.url.com/ep-" },
      { "id": "i9j0k1l2", "name": "Meetings, ad-hoc", "value": 3 }
    ] }
  ]
}
```

**Replace semantics** — import replaces the entire current state with the file's contents; it does not merge. The imported title and groups become the active state, and the change syncs to any other open surface.

The result (`Imported 3 counters`) appears in the footer status line.

## Development

The extension itself is vanilla JS with no build step. Tooling (tests, lint, CI) uses pnpm + Node.

```
pnpm install
pnpm test      # node:test unit tests in state/state.test.mjs
pnpm lint      # eslint
```

Unit tests cover `state/state.mjs` — the pure data logic (seed, migrate, import normalization, counter/group mutations, drag reorder) extracted from `panel/panel.js` so it can be exercised without a browser. `panel/panel.js` imports it as an ES module (`<script type="module">`); the UI is still verified manually by reloading the unpacked extension.

## Permissions

- `storage` — counter data
- `sidePanel` — docking
- `activeTab` — read the active tab's URL for Alt+U and Alt+Y; granted only while the shortcuts fire

A minimal background service worker (`background.js`) catches the Alt+U and Alt+Y commands and reads the tab URL. No `host_permissions` or content script; the extension cannot read page contents.
