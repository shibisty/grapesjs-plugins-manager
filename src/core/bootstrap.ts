import type { Editor } from 'grapesjs';
import type { PluginFn, PluginRef, PluginRepository } from '../types';
import { DEFAULT_STORAGE_KEY, defaultStorage } from '../options';
import { getRegistry, isSelf, readDisabled, resolvePluginId } from './builtin';
import { PRELOAD_ERROR, PRELOADED_ID, emptyMeta, getMeta, setMeta } from './meta';
import { errorMessage, fullMessage } from './errors';
import { IdbRepository } from '../storage/repository';
import { evaluatePlugin } from '../runtime/loader';
import { cloneOptions, mergeOptions, readOverrides, type Options } from './pluginOptions';

export interface BootstrapOptions {
  /** Same as the plugin option. Default `gjs-plugin-manager`. */
  storageKey?: string;
  storage?: Storage | null;
  /** The grapesjs object (for its plugin registry). Default `window.grapesjs`. */
  grapesjs?: unknown;
  resolveId?: (plugin: PluginRef, index: number) => string | undefined | null;
}

export interface LoadPluginsOptions extends BootstrapOptions {
  /** Default: IndexedDB database `gjs-plugin-manager`. */
  repository?: PluginRepository;
}

/**
 * Removes the plugins the user switched off from a `plugins` array —
 * BEFORE `grapesjs.init`, so they never run. The manager itself is kept.
 *
 *   grapesjs.init({ plugins: filterPlugins([pluginsManager, a, b]) })
 */
export function filterPlugins(plugins: PluginRef[], opts: BootstrapOptions | string = {}): PluginRef[] {
  const o: BootstrapOptions = typeof opts === 'string' ? { storageKey: opts } : opts;
  const storage = o.storage !== undefined ? o.storage : defaultStorage();
  const disabled = readDisabled(storage, o.storageKey || DEFAULT_STORAGE_KEY);
  const registry = getRegistry(o.grapesjs);
  const meta = emptyMeta();
  const prev = getMeta(plugins);
  const out: PluginRef[] = [];
  plugins.forEach((p, i) => {
    if (isSelf(p)) {
      out.push(p);
      return;
    }
    const id = prev?.ids.get(p) || resolvePluginId(p, i, registry, o.resolveId);
    meta.ids.set(p, id);
    if (disabled.has(id)) meta.filtered.push(id);
    else out.push(p);
  });
  return setMeta(out, meta);
}

/**
 * The full bootstrap: `filterPlugins()` + installed plugins loaded from
 * IndexedDB and appended to the array, so they run DURING init like any
 * other plugin (their `editor.on('load')` handlers fire, components and
 * blocks exist before the project loads).
 *
 *   const plugins = await loadPlugins([pluginsManager, a, b]);
 *   grapesjs.init({ plugins, pluginsOpts: { 'my-installed-id': {...} } });
 *
 * Installed plugins get their options from `pluginsOpts[<installed id>]`.
 * Failures are not thrown: the manager shows them in the list.
 */
export async function loadPlugins(plugins: PluginRef[], opts: LoadPluginsOptions = {}): Promise<PluginRef[]> {
  const out = filterPlugins(plugins, opts);
  const meta = getMeta(out)!;
  const storage = opts.storage !== undefined ? opts.storage : defaultStorage();
  const disabled = readDisabled(storage, opts.storageKey || DEFAULT_STORAGE_KEY);
  const registry = getRegistry(opts.grapesjs);
  let records;
  try {
    records = await (opts.repository || new IdbRepository()).getAll();
  } catch (e) {
    console.error('[plugins-manager] cannot read installed plugins', e);
    return out;
  }
  records.sort((a, b) => a.installedAt - b.installedAt);
  for (const rec of records) {
    if (disabled.has(rec.id)) continue;
    try {
      const fn = await evaluatePlugin(rec, registry);
      // The wrapper itself carries the id (and a caught error): the manager
      // recognises it even if the array was copied and lost its metadata.
      const wrapper = ((editor: Editor) => {
        const all = (editor.getConfig() as { pluginsOpts?: Record<string, unknown> }).pluginsOpts || {};
        try {
          fn(editor, mergeOptions(all[rec.id] as Options, readOverrides(storage, opts.storageKey || DEFAULT_STORAGE_KEY)[rec.id]));
        } catch (e) {
          // One broken installed plugin must not break the whole editor init.
          meta.preloadErrors[rec.id] = errorMessage(e);
          wrapper[PRELOAD_ERROR] = errorMessage(e);
          console.error(`[plugins-manager] ${rec.id}`, e);
        }
      }) as PluginFn & Record<string, unknown>;
      wrapper[PRELOADED_ID] = rec.id;
      out.push(wrapper);
      meta.preloaded.push(rec.id);
    } catch (e) {
      meta.preloadErrors[rec.id] = fullMessage(e);
      console.error(`[plugins-manager] ${rec.id}`, e);
    }
  }
  return out;
}

/** A GrapesJS config: what `configure()` reads and returns. */
export interface ConfigLike {
  plugins?: PluginRef[];
  pluginsOpts?: Record<string, unknown>;
  [key: string]: unknown;
}

/**
 * Prepares a whole `grapesjs.init` config: `filterPlugins()` on `plugins`,
 * plus the options the user changed in the manager merged into
 * `pluginsOpts` — also for plugins listed before the manager. Options may
 * be given by plugin id even for plugins listed as functions:
 *
 *   grapesjs.init(configure({
 *     plugins: [pluginsManager, 'grapesjs-navbar', myPlugin],
 *     pluginsOpts: { 'grapesjs-navbar': {…}, 'my-plugin': {…} },
 *   }))
 */
export function configure<T extends ConfigLike>(config: T, opts: BootstrapOptions | string = {}): T {
  const o: BootstrapOptions = typeof opts === 'string' ? { storageKey: opts } : opts;
  const storage = o.storage !== undefined ? o.storage : defaultStorage();
  const overrides = readOverrides(storage, o.storageKey || DEFAULT_STORAGE_KEY);
  const plugins = filterPlugins(config.plugins || [], o);
  const meta = getMeta(plugins)!;
  const given = config.pluginsOpts || {};
  const pluginsOpts: Record<string, unknown> = { ...given };
  const base = new Map<string, Options>();
  plugins.forEach((p, i) => {
    if (isSelf(p)) return;
    const id = meta.ids.get(p) || resolvePluginId(p, i, getRegistry(o.grapesjs), o.resolveId);
    const key = p as unknown as string;
    const own = given[key] as Options | undefined;
    const byId = typeof p !== 'string' ? (given[id] as Options | undefined) : undefined;
    const b = mergeOptions(byId, own);
    base.set(id, cloneOptions(b));
    pluginsOpts[key] = mergeOptions(b, overrides[id]);
  });
  meta.baseOptions = base;
  return { ...config, plugins, pluginsOpts };
}
