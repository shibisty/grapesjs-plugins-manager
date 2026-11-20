# Plugin contract v1

A small agreement between GrapesJS plugins and grapesjs-plugins-manager. It
needs no dependency: a plugin copies [`src/contract.ts`](../src/contract.ts)
(about 150 lines) and keeps the copy identical. All lookups go through
`Symbol.for(...)` keys, so separate bundles see each other.

## What a plugin does

```ts
import { definePlugin, registerControl, type PluginMeta } from './contract';

export const META: PluginMeta = {
  id: 'grapesjs-my-plugin',          // npm name = id in grapesjs.plugins and pluginsOpts
  version: '1.2.0',                  // keep in sync with package.json (test it)
  title: 'My plugin',
  options: [
    { key: 'labels', type: 'json', default: {}, title: 'Texts', live: true },
    { key: 'button', type: 'json', default: { panel: 'options' }, title: 'Toolbar button', aliases: ['panelId'] },
    { key: 'delay', type: 'number', default: 300, title: 'Delay, ms', live: true },
    { key: 'apiKey', type: 'string', default: '', title: 'API key', secret: true },
  ],
};

function myPlugin(editor, opts = {}) {
  const options = resolveOptions(opts);
  // … the plugin …
  registerControl(
    editor,
    META,
    () => ({ labels: options.labels, button: options.button, delay: options.delay }), // JSON-able view
    (patch) => {                                       // only keys marked `live`
      Object.assign(options, patch);
      if ('labels' in patch) rerender();
    }
  );
}

export default definePlugin(myPlugin, META);
```

`definePlugin` sets `fn.meta` and, when `grapesjs` is a global, registers the
function as `grapesjs.plugins.add(META.id, fn)`. With a UMD bundle on the page
the plugin can then be listed like an official one:

```js
grapesjs.init({
  plugins: ['grapesjs-my-plugin'],
  pluginsOpts: { 'grapesjs-my-plugin': { delay: 500 } },
});
```

## Option fields

| Field | Meaning |
| --- | --- |
| `key` | Option name (top level). |
| `type` | `boolean`, `string`, `number`, `select` (with `choices`), `list` (array of strings), `json`, `object`. |
| `default` | Value without the option. |
| `title`, `description` | English texts for the form. |
| `live` | `setOptions` applies it at once; otherwise it is stored and works after a reload. |
| `secret` | Masked input (keys, tokens). |
| `advanced` | Folded under "Advanced". |
| `aliases` | Older names still accepted (`applyAliases(opts, fields)`). |

Functions and class instances (stores, providers, `fetch`) stay in code: they
cannot be saved by a form, so they are not in the schema.

## Common option names

Plugins of this family use the same names for the same things:

| Option | Meaning |
| --- | --- |
| `labels` | Overrides of UI texts (`Partial<Labels>`). |
| `injectCss` | Add the plugin's stylesheet (`false` when you ship your own). |
| `button` | Toolbar button: `false` or `{ panel, id }`. |
| `container` | CSS selector of the element the plugin's panel goes into (instead of the default place). |
| `storageKey` | Where the plugin keeps its data: a localStorage prefix, or its key in the project data. |

## The manager's side

- `configure(config)` (or the manager placed first in `plugins`) merges the
  options changed in the manager into `pluginsOpts` before the plugins run.
  Options may be keyed by plugin id even when the plugin is listed as a function.
- `getPluginsManager(editor).options(id)` — schema, config values, changes;
  `.setOptions(id, values)` → `{ applied, reload }`; `.resetOptions(id, keys?)`;
  `.exportSettings()` / `.importSettings(file)`.
- Official GrapesJS plugins have built-in schemas (`OFFICIAL_SCHEMAS`); their
  options always apply after a reload. Plugins with no schema are edited as JSON.
- Event `plugin:options` `{ id, patch, result }` after a plugin's `setOptions`;
  `plugins-manager:options` `{ id, values, result }` after a change in the manager.

## Plugins following it

| Package | Id | Live options | Common names added |
| --- | --- | --- | --- |
| grapesjs-plugins-manager 1.1 | `grapesjs-plugins-manager` | — | `button` (= `panel` + `buttonId`) |
| grapesjs-context-menu 1.3 | `grapesjs-context-menu` | menus, `blocks`, `fontsMenu`, `viewStylesCommand`, `labels` | — |
| grapesjs-fonts 0.3 | `grapesjs-fonts` | `proxy`, `timeout`, `labels` | `storageKey` (= `storagePrefix`) |
| grapesjs-export-jsx 1.1 | `grapesjs-export-jsx` | all JSX options, `labels`, `injectCss` | — |
| grapesjs-cloud-assets 0.10 | `grapesjs-cloud-assets` | — | `providers` by id: `'dropbox'`, `{ type: 'box', tokenEndpoint }` |
| grapesjs-storage 0.3 | `grapesjs-storage` | `ownsDesign` | `container` (= `sidebarContainer`) |
| grapesjs-sidebar-tools 2.3 | `grapesjs-sidebar-tools` | — | UMD global also has `.default` |
| grapesjs-site-pages 2.8 | `grapesjs-site-pages` | — | `container` (= `sidebarContainer`) |
| grapesjs-blueprints 0.3 | `grapesjs-blueprints` | — | `container` (= `sidebarContainer`) |
| grapesjs-ruler 0.3 | `grapesjs-ruler` | `crosshair`, `cursorLabel`, `distances`, `labels` | — |
