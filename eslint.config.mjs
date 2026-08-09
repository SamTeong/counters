import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/**'] },
  js.configs.recommended,
  // best-effort `try { ... } catch {}` is a deliberate idiom in panel.js
  { rules: { 'no-empty': ['error', { allowEmptyCatch: true }] } },
  // `const { text, ...meta } = obj` is how a key gets omitted — the named
  // sibling is the point, not an oversight.
  { rules: { 'no-unused-vars': ['error', { ignoreRestSiblings: true }] } },
  {
    files: ['*.mjs', 'scripts/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    // panel.js runs in the extension page context: browser globals + chrome.*.
    files: ['panel/panel.js'],
    languageOptions: { globals: { ...globals.browser, chrome: 'readonly' } },
  },
  {
    // background.js is the MV3 service worker: chrome.* only, no DOM.
    files: ['background.js'],
    languageOptions: { globals: { chrome: 'readonly' } },
  },
];