import type { Editor } from 'grapesjs';
import type { PluginFn, PluginInfo, PluginRecord, PluginRef, PluginRepository } from '../types';
import type { ResolvedOptions } from '../options';
import { StateStore } from './state';
import { getRegistry, isSelf, legacyIds, resolvePluginId, type PluginRegistry } from './builtin';
import { PRELOAD_ERROR, PRELOADED_ID, getMeta } from './meta';
import { PluginsManagerError, fullMessage } from './errors';
import { IdbRepository, normalizeRecord } from '../storage/repository';
import { toBytes, unzip, type ArchiveInput } from '../archive/unzip';
import { readPluginPackage } from '../archive/package';
import { evaluatePlugin } from '../runtime/loader';
import { getControls, type PluginMeta, type SetOptionsResult } from '../contract';
import { officialSchema } from '../schemas/official';
import {
  cloneOptions,
  mergeOptions,
  parseSettingsFile,
  readOverrides,
  sameValue,
  writeOverrides,
  SETTINGS_FORMAT,
  type Options,
  type Overrides,
  type SettingsFile,
} from './pluginOptions';

/** A plugin's options as the Settings form shows them. */
export interface PluginOptionsInfo {
  id: string;
  /** The plugin's own schema (`fn.meta`), a built-in one for official plugins, or none. */
  meta?: PluginMeta;
  /** Where the schema comes from. */
  schema: 'plugin' | 'official' | 'none';
  /** Options from the editor config (`pluginsOpts`), before the manager's changes. */
  base: Options;
  /** What the user changed in the manager. */
  override: Options;
  /** What the plugin reports it runs with (live plugins), else base + override as of start. */
  current: Options;
  /** The plugin takes some options without a reload (`setOptions`). */
  live: boolean;
  /** Keys changed since start that wait for a reload. */
  pending: string[];
  /** The plugin ran before the manager: its changed options apply only with `configure()`. */
  early: boolean;
}

/** Editor events the manager triggers (`editor.on(EVENTS.change, ...)`). */
export const EVENTS = {
  /** Installed plugins are loaded; payload: `PluginInfo[]`. */
  ready: 'plugins-manager:ready',
  /** Anything in the list changed; payload: `PluginInfo[]`. */
  change: 'plugins-manager:change',
  /** payload: `PluginInfo` */
  install: 'plugins-manager:install',
  /** payload: `{ id }` */
  remove: 'plugins-manager:remove',
  /** payload: `{ id, enabled }` */
  toggle: 'plugins-manager:toggle',
  /** payload: `{ id, error }` */
  error: 'plugins-manager:error',
  /** A plugin's options changed in the manager; payload: `{ id, values, result }`. */
  options: 'plugins-manager:options',
} as const;

interface Item {
  id: string;
  kind: 'builtin' | 'installed';
  enabled: boolean;
  running: boolean;
  controllable: boolean;
  present: boolean;
  error?: string;
  rec?: PluginRecord;
}

const noop: PluginFn = () => undefined;

/**
 * The manager core: state of built-in and installed plugins, installing,
 * removing, enabling. No DOM here — the UI (src/ui) only renders `list()`
 * and calls these methods.
 */
export class PluginsManager {
  readonly state: StateStore;
  /** Resolves when installed plugins are loaded (or failed to). */
  readonly ready: Promise<void>;

  /** Options from the config before overrides, by id. */
  private readonly baseOpts = new Map<string, Options>();
  /** The effective options each plugin started with, by id. */
  private readonly startOpts = new Map<string, Options>();
  /** Plugin functions by id (for `fn.meta`). */
  private readonly fns = new Map<string, unknown>();
  /** Plugins that ran before the manager (their overrides wait for `configure()`). */
  private readonly early = new Set<string>();
  /** Option keys changed since start that need a reload: id → keys. */
  private readonly pendingOpts = new Map<string, Set<string>>();

  private readonly builtins: Item[] = [];
  private readonly installed: Item[] = [];
  /** Plugins whose old code still runs: removed or reinstalled while active. */
  private readonly stale = new Set<string>();
  /** Wrappers `loadPlugins()` put into `config.plugins`: installed id → wrapper. */
  private readonly preloaded = new Map<string, Record<string, unknown>>();
  private readonly registry: PluginRegistry | null;
  private readonly repo: PluginRepository | null;
  private destroyed = false;

  constructor(
    readonly editor: Editor,
    readonly options: ResolvedOptions
  ) {
    this.state = new StateStore(options.storage, options.storageKey);
    const cfg = editor.getConfig() as { grapesjs?: unknown };
    this.registry = getRegistry(cfg.grapesjs);
    this.repo =
      options.repository === null ? null : options.repository || (typeof indexedDB !== 'undefined' ? new IdbRepository() : null);
    this.scanBuiltins();
    this.ready = this.loadInstalled();
  }

  // ---------------------------------------------------------------- builtins

  /**
   * Reads `config.plugins`. When the manager stands in the array, entries
   * AFTER it have not run yet (GrapesJS calls them in order from the same
   * array), so disabled ones are swapped for a no-op right here.
   */
  private scanBuiltins(): void {
    const list = ((this.editor.getConfig() as { plugins?: PluginRef[] }).plugins || []) as PluginRef[];
    const meta = getMeta(list);
    this.migrateIds(list, meta);
    const disabled = this.state.getDisabled();
    const selfIdx = list.findIndex(isSelf);
    const presentIds: string[] = [];
    const overrides = this.overrides();

    list.forEach((p, i) => {
      if (isSelf(p)) return;
      const preId = typeof p === 'function' ? (p as unknown as Record<string, unknown>)[PRELOADED_ID] : undefined;
      if (typeof preId === 'string') {
        this.preloaded.set(preId, p as unknown as Record<string, unknown>);
        return;
      }
      const id = meta?.ids.get(p) || resolvePluginId(p, i, this.registry, this.options.resolveId);
      if (presentIds.includes(id)) return;
      presentIds.push(id);
      this.fns.set(id, typeof p === 'string' ? this.registry?.get(p) || (globalThis as Record<string, unknown>)[p] : p);
      this.prepareOptions(p, id, meta?.baseOptions, selfIdx >= 0 && i > selfIdx, overrides);
      const inPlace = this.options.disableInPlace && selfIdx >= 0 && i > selfIdx;
      const off = disabled.has(id);
      if (off && inPlace) list[i] = noop;
      this.builtins.push({ id, kind: 'builtin', enabled: !off, running: !(off && inPlace), controllable: inPlace, present: true });
    });

    (meta?.filtered || []).forEach((id) => {
      if (presentIds.includes(id)) return;
      presentIds.push(id);
      this.builtins.push({ id, kind: 'builtin', enabled: !disabled.has(id), running: false, controllable: true, present: true });
    });

    this.state.remember(presentIds);
    this.state.getKnown().forEach((id) => {
      if (presentIds.includes(id)) return;
      this.builtins.push({ id, kind: 'builtin', enabled: !disabled.has(id), running: false, controllable: true, present: false });
    });

    // Keep the order of the stored "known" list (the order users are used to).
    const order = this.state.getKnown();
    this.builtins.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  }

  /**
   * Plugins that now name themselves (`fn.meta.id`) were remembered under a
   * window global or function name: move those entries (known list,
   * "disabled", changed options) to the new id. For a string entry the
   * registered function is checked.
   */
  private migrateIds(list: PluginRef[], meta: ReturnType<typeof getMeta>): void {
    const known = this.state.getKnown();
    const overrides = this.overrides();
    let optionsMoved = false;
    list.forEach((p, i) => {
      if (isSelf(p)) return;
      const fn = typeof p === 'string' ? (this.registry?.get(p) as PluginRef | undefined) : p;
      if (!fn) return;
      const id = meta?.ids.get(p) || resolvePluginId(p, i, this.registry, this.options.resolveId);
      legacyIds(fn)
        .filter((old) => old !== id && (known.includes(old) || overrides[old]))
        .forEach((old) => {
          this.state.rename(old, id);
          if (overrides[old]) {
            overrides[id] = { ...overrides[old], ...(overrides[id] || {}) };
            delete overrides[old];
            optionsMoved = true;
          }
        });
    });
    if (optionsMoved) writeOverrides(this.options.storage, this.options.storageKey, overrides);
  }

  /**
   * Merges the user's changes into `pluginsOpts` of a plugin that has not
   * run yet (GrapesJS reads `pluginsOpts[entry]` right before calling each
   * plugin, from the very object we hold). Options given by id
   * (`pluginsOpts['my-plugin']`) also reach a plugin listed as a function.
   */
  private prepareOptions(entry: PluginRef, id: string, preset: Map<string, Options> | undefined, notRunYet: boolean, overrides: Overrides): void {
    const all = this.pluginsOpts();
    const key = entry as unknown as string;
    if (preset?.has(id)) {
      this.baseOpts.set(id, cloneOptions(preset.get(id)!));
      this.startOpts.set(id, cloneOptions((all[key] as Options) || {}));
      return;
    }
    const own = all[key] as Options | undefined;
    const byId = typeof entry !== 'string' ? (all[id] as Options | undefined) : undefined;
    const base = own || byId ? mergeOptions(byId, own) : {};
    this.baseOpts.set(id, cloneOptions(base));
    if (!notRunYet) {
      this.startOpts.set(id, cloneOptions(base));
      if (overrides[id]) this.early.add(id);
      return;
    }
    const effective = mergeOptions(base, overrides[id]);
    if (overrides[id] || (byId && !own)) all[key] = effective;
    this.startOpts.set(id, cloneOptions(effective));
  }

  private pluginsOpts(): Record<string, unknown> {
    const cfg = this.editor.getConfig() as { pluginsOpts?: Record<string, unknown> };
    if (!cfg.pluginsOpts) cfg.pluginsOpts = {};
    return cfg.pluginsOpts;
  }

  private overrides(): Overrides {
    return readOverrides(this.options.storage, this.options.storageKey);
  }

  /** Options an installed plugin runs with: `pluginsOpts[id]` + the user's changes. */
  private installedOptions(id: string): Options {
    const all = this.pluginsOpts();
    const base = (all[id] as Options) || {};
    if (!this.baseOpts.has(id)) this.baseOpts.set(id, cloneOptions(base));
    const effective = mergeOptions(base, this.overrides()[id]);
    this.startOpts.set(id, cloneOptions(effective));
    return effective;
  }

  // --------------------------------------------------------------- installed

  private async loadInstalled(): Promise<void> {
    if (this.repo) {
      let records: PluginRecord[] = [];
      try {
        records = (await this.repo.getAll()).map(normalizeRecord);
      } catch (e) {
        console.error('[plugins-manager] cannot read installed plugins', e);
      }
      records.sort((a, b) => a.installedAt - b.installedAt);
      const meta = getMeta((this.editor.getConfig() as { plugins?: unknown }).plugins);
      const disabled = this.state.getDisabled();
      for (const rec of records) {
        if (this.destroyed) return;
        const item: Item = {
          id: rec.id,
          kind: 'installed',
          enabled: !disabled.has(rec.id),
          running: false,
          controllable: true,
          present: true,
          rec,
        };
        this.installed.push(item);
        const wrapper = this.preloaded.get(rec.id);
        const caught = wrapper?.[PRELOAD_ERROR];
        const preloadError = typeof caught === 'string' ? caught : meta?.preloadErrors[rec.id];
        if (wrapper || meta?.preloaded.includes(rec.id)) {
          item.running = !preloadError;
          item.error = preloadError;
        } else if (preloadError) {
          item.error = preloadError;
        } else if (item.enabled && this.options.loadInstalled) {
          await this.activate(item);
        }
      }
    }
    if (this.destroyed) return;
    this.emit(EVENTS.ready, this.list());
    this.emit(EVENTS.change, this.list());
  }

  /** Runs an installed plugin in the current editor. */
  private async activate(item: Item): Promise<void> {
    if (!item.rec) return;
    try {
      const fn = await evaluatePlugin(item.rec, this.registry);
      fn(this.editor, this.installedOptions(item.id));
      item.running = true;
      item.error = undefined;
    } catch (e) {
      item.error = fullMessage(e);
      this.emit(EVENTS.error, { id: item.id, error: e });
      console.error(`[plugins-manager] ${item.id}`, e);
    }
  }

  // --------------------------------------------------------------------- API

  list(): PluginInfo[] {
    const info = (i: Item): PluginInfo => {
      const out: PluginInfo = {
        id: i.id,
        name: i.rec?.name || i.id,
        kind: i.kind,
        enabled: i.enabled,
        running: i.running,
        controllable: i.controllable,
        present: i.present,
      };
      if (i.rec) {
        out.version = i.rec.version;
        out.description = i.rec.description;
        out.storagePrefix = i.rec.storagePrefix;
      }
      if (i.error) out.error = i.error;
      return out;
    };
    return [...this.builtins, ...this.installed].map(info);
  }

  get(id: string): PluginInfo | undefined {
    return this.list().find((p) => p.id === id);
  }

  isEnabled(id: string): boolean {
    return !this.state.isDisabled(id);
  }

  /** Installed records (with code), e.g. for export/backup. */
  getRecord(id: string): PluginRecord | undefined {
    const rec = this.installed.find((i) => i.id === id)?.rec;
    return rec ? { ...rec } : undefined;
  }

  /**
   * True when what runs now differs from what the user chose and a page
   * reload would fix it.
   */
  get needsReload(): boolean {
    if (this.stale.size) return true;
    if ([...this.pendingOpts.values()].some((s) => s.size)) return true;
    return [...this.builtins, ...this.installed].some(
      (i) => i.present && i.controllable && !i.error && i.enabled !== i.running
    );
  }

  /**
   * Switches a plugin on/off (persisted). An installed plugin switched on
   * runs right away; everything else takes effect after a reload.
   */
  async setEnabled(id: string, enabled: boolean): Promise<void> {
    const item = this.find(id);
    if (!item) return;
    this.state.setDisabled(id, !enabled);
    item.enabled = enabled;
    if (item.kind === 'installed' && enabled && !item.running && this.options.loadInstalled) await this.activate(item);
    this.emit(EVENTS.toggle, { id, enabled });
    this.emit(EVENTS.change, this.list());
  }

  /** Installs (or updates) a plugin from a zip archive. */
  async install(input: ArchiveInput, fileName = 'plugin.zip'): Promise<PluginInfo> {
    if (!this.repo) throw new PluginsManagerError('storage', 'Installing is turned off (repository: null)');
    const bytes = await toBytes(input);
    const rec = readPluginPackage(unzip(bytes, this.options.maxArchiveSize), fileName);
    return this.installRecord(rec);
  }

  /** Installs an already parsed record (e.g. restored from a backup). */
  async installRecord(input: PluginRecord): Promise<PluginInfo> {
    if (!this.repo) throw new PluginsManagerError('storage', 'Installing is turned off (repository: null)');
    const rec = normalizeRecord(input);
    if (this.builtins.some((b) => b.id === rec.id && b.present) || isSelf(rec.id)) {
      throw new PluginsManagerError('conflict', `"${rec.id}" is already used by a built-in plugin`);
    }
    await this.repo.put(rec);
    this.state.setDisabled(rec.id, false);

    let item = this.installed.find((i) => i.id === rec.id);
    if (item) {
      item.rec = rec;
      item.enabled = true;
      // Old code keeps running until reload; a plugin cannot be "un-run".
      if (item.running) this.stale.add(rec.id);
      else await this.activate(item);
    } else {
      item = { id: rec.id, kind: 'installed', enabled: true, running: false, controllable: true, present: true, rec };
      this.installed.push(item);
      if (this.options.loadInstalled) await this.activate(item);
    }
    const info = this.get(rec.id)!;
    this.emit(EVENTS.install, info);
    this.emit(EVENTS.change, this.list());
    return info;
  }

  /** Deletes an installed plugin. */
  async remove(id: string): Promise<void> {
    const item = this.installed.find((i) => i.id === id);
    if (!item || !this.repo) return;
    await this.repo.delete(id);
    this.installed.splice(this.installed.indexOf(item), 1);
    this.state.setDisabled(id, false);
    if (item.running) this.stale.add(id);
    this.emit(EVENTS.remove, { id });
    this.emit(EVENTS.change, this.list());
  }

  /** Forgets a built-in plugin that is no longer in `config.plugins`. */
  forget(id: string): void {
    const item = this.builtins.find((b) => b.id === id);
    if (!item || item.present) return;
    this.state.forget(id);
    this.builtins.splice(this.builtins.indexOf(item), 1);
    this.emit(EVENTS.change, this.list());
  }

  // ----------------------------------------------------------------- options

  /** A plugin's options: schema, values from the config, the user's changes. */
  optionsInfo(id: string): PluginOptionsInfo | undefined {
    if (!this.find(id)) return undefined;
    const control = getControls(this.editor).get(id);
    const fn = this.fns.get(id) as { meta?: PluginMeta; default?: { meta?: PluginMeta } } | undefined;
    const own = control?.meta || fn?.meta || fn?.default?.meta;
    const official = own ? undefined : officialSchema(id);
    const base = this.baseOpts.get(id) || {};
    const override = this.overrides()[id] || {};
    let current: Options;
    try {
      current = control ? control.getOptions() : this.startOpts.get(id) || mergeOptions(base, override);
    } catch {
      current = this.startOpts.get(id) || {};
    }
    return {
      id,
      meta: own || official,
      schema: own ? 'plugin' : official ? 'official' : 'none',
      base: cloneOptions(base),
      override: cloneOptions(override),
      current: cloneOptions(current),
      live: !!control && (control.meta.options || []).some((f) => f.live),
      pending: [...(this.pendingOpts.get(id) || [])],
      early: this.early.has(id),
    };
  }

  /**
   * Changes options of a plugin (top-level keys). A value equal to the
   * config's drops the change; `undefined` drops it too. Applied right away
   * when the plugin takes it live, otherwise after a reload.
   */
  setPluginOptions(id: string, values: Options): SetOptionsResult {
    const result: SetOptionsResult = { applied: [], reload: [] };
    if (!this.find(id)) return result;
    const all = this.overrides();
    // What the plugin gets without the user's change: the config's value, else the schema default.
    const base: Options = { ...this.defaultsOf(id), ...(this.baseOpts.get(id) || {}) };
    const start: Options = { ...this.defaultsOf(id), ...(this.startOpts.get(id) || {}) };
    const next: Options = { ...(all[id] || {}) };
    const changed: Options = {};
    Object.keys(values).forEach((k) => {
      const v = values[k];
      const before = k in next ? next[k] : base[k];
      if (v === undefined || sameValue(v, base[k])) delete next[k];
      else next[k] = cloneOptions(v);
      const after = k in next ? next[k] : base[k];
      if (!sameValue(before, after)) changed[k] = after;
    });
    all[id] = next;
    writeOverrides(this.options.storage, this.options.storageKey, all);
    if (!Object.keys(changed).length) return result;

    const control = getControls(this.editor).get(id);
    let res: SetOptionsResult = { applied: [], reload: Object.keys(changed) };
    if (control) {
      try {
        res = control.setOptions(changed);
      } catch (e) {
        console.error(`[plugins-manager] ${id}: setOptions failed`, e);
      }
    }
    const pending = this.pendingOpts.get(id) || new Set<string>();
    res.applied.forEach((k) => pending.delete(k));
    res.reload.forEach((k) => {
      // Back to what the plugin started with: nothing to reload.
      if (sameValue(start[k], k in next ? next[k] : base[k])) pending.delete(k);
      else pending.add(k);
    });
    this.pendingOpts.set(id, pending);
    result.applied.push(...res.applied);
    result.reload.push(...res.reload.filter((k) => pending.has(k)));
    this.emit(EVENTS.options, { id, values: changed, result });
    this.emit(EVENTS.change, this.list());
    return result;
  }

  /** `{ key: default }` from the plugin's schema. */
  private defaultsOf(id: string): Options {
    const out: Options = {};
    (this.optionsMeta(id)?.options || []).forEach((f) => {
      if (f.default !== undefined) out[f.key] = f.default;
    });
    return out;
  }

  private optionsMeta(id: string): PluginMeta | undefined {
    const control = getControls(this.editor).get(id);
    const fn = this.fns.get(id) as { meta?: PluginMeta; default?: { meta?: PluginMeta } } | undefined;
    return control?.meta || fn?.meta || fn?.default?.meta || officialSchema(id);
  }

  /** Drops the user's changes of a plugin (all, or the given keys). */
  resetPluginOptions(id: string, keys?: string[]): SetOptionsResult {
    const override = this.overrides()[id] || {};
    const drop: Options = {};
    (keys || Object.keys(override)).forEach((k) => (drop[k] = undefined));
    return this.setPluginOptions(id, drop);
  }

  /** Everything the user set in the manager: plugin options and switched-off plugins. */
  exportSettings(): SettingsFile {
    return { format: SETTINGS_FORMAT, version: 1, options: this.overrides(), disabled: [...this.state.getDisabled()] };
  }

  /**
   * Replaces the settings with a file from `exportSettings()` (object or JSON
   * text). Takes effect after a reload, except what plugins apply live.
   */
  importSettings(input: unknown): void {
    const file = parseSettingsFile(input);
    const ids = new Set([...Object.keys(this.overrides()), ...Object.keys(file.options)]);
    ids.forEach((id) => {
      const wanted = file.options[id] || {};
      const now = this.overrides()[id] || {};
      const patch: Options = { ...wanted };
      Object.keys(now).forEach((k) => {
        if (!(k in wanted)) patch[k] = undefined;
      });
      if (this.find(id)) this.setPluginOptions(id, patch);
      else {
        const all = this.overrides();
        all[id] = wanted;
        writeOverrides(this.options.storage, this.options.storageKey, all);
      }
    });
    const disabled = new Set(file.disabled);
    [...this.state.getDisabled(), ...file.disabled].forEach((id) => {
      const off = disabled.has(id);
      if (this.state.isDisabled(id) === off) return;
      this.state.setDisabled(id, off);
      const item = this.find(id);
      if (item) item.enabled = !off;
    });
    this.emit(EVENTS.change, this.list());
  }

  /** Storage prefixes declared by installed plugins (Settings tab groups). */
  storagePrefixes(): { id: string; name: string; prefix: string }[] {
    return this.installed
      .filter((i) => i.rec?.storagePrefix)
      .map((i) => ({ id: i.id, name: i.rec!.name, prefix: i.rec!.storagePrefix }));
  }

  reload(): void {
    this.options.reload();
  }

  destroy(): void {
    this.destroyed = true;
    if (this.repo instanceof IdbRepository) this.repo.close();
  }

  get isDestroyed(): boolean {
    return this.destroyed;
  }

  private find(id: string): Item | undefined {
    return this.builtins.find((i) => i.id === id) || this.installed.find((i) => i.id === id);
  }

  private emit(event: string, payload: unknown): void {
    if (this.destroyed) return;
    try {
      this.editor.trigger(event, payload);
    } catch (e) {
      console.error(`[plugins-manager] listener of ${event} failed`, e);
    }
  }
}
