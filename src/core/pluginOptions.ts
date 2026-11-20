/**
 * Plugin options the user changed in the manager ("overrides"): kept in
 * localStorage under `<prefix>:options` as `{ [pluginId]: { key: value } }`
 * and merged into `pluginsOpts` before the plugins run.
 */

export type Options = Record<string, unknown>;
export type Overrides = Record<string, Options>;

export function isPlainObject(v: unknown): v is Options {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/** A JSON-safe deep copy (functions and class instances are kept by reference). */
export function cloneOptions<T>(v: T): T {
  if (Array.isArray(v)) return v.map(cloneOptions) as unknown as T;
  if (isPlainObject(v)) {
    const out: Options = {};
    Object.keys(v).forEach((k) => (out[k] = cloneOptions(v[k])));
    return out as T;
  }
  return v;
}

/** `extra` over `base`: plain objects merge key by key, anything else replaces. */
export function mergeOptions(base: Options | undefined | null, extra: Options | undefined | null): Options {
  const out: Options = isPlainObject(base) ? { ...base } : {};
  if (!isPlainObject(extra)) return out;
  Object.keys(extra).forEach((k) => {
    const a = out[k];
    const b = extra[k];
    out[k] = isPlainObject(a) && isPlainObject(b) ? mergeOptions(a, b) : cloneOptions(b);
  });
  return out;
}

export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

export function readOverrides(storage: Storage | null, prefix: string): Overrides {
  try {
    const v: unknown = JSON.parse(storage?.getItem(`${prefix}:options`) || '{}');
    if (!isPlainObject(v)) return {};
    const out: Overrides = {};
    Object.keys(v).forEach((id) => {
      if (isPlainObject(v[id]) && Object.keys(v[id] as Options).length) out[id] = v[id] as Options;
    });
    return out;
  } catch {
    return {};
  }
}

export function writeOverrides(storage: Storage | null, prefix: string, all: Overrides): void {
  try {
    const clean: Overrides = {};
    Object.keys(all).forEach((id) => {
      if (all[id] && Object.keys(all[id]).length) clean[id] = all[id];
    });
    if (Object.keys(clean).length) storage?.setItem(`${prefix}:options`, JSON.stringify(clean));
    else storage?.removeItem(`${prefix}:options`);
  } catch {
    /* storage full or disabled: not persisted */
  }
}

/** The file "Export settings" writes and "Import" reads. */
export const SETTINGS_FORMAT = 'grapesjs-plugins-manager/settings';

export interface SettingsFile {
  format: typeof SETTINGS_FORMAT;
  version: 1;
  /** Plugin options changed in the manager. */
  options: Overrides;
  /** Plugins switched off. */
  disabled: string[];
}

export function parseSettingsFile(input: unknown): SettingsFile {
  const v = typeof input === 'string' ? (JSON.parse(input) as unknown) : input;
  if (!isPlainObject(v) || v.format !== SETTINGS_FORMAT) throw new Error('Not a plugins-manager settings file');
  const options: Overrides = {};
  if (isPlainObject(v.options)) {
    Object.keys(v.options).forEach((id) => {
      const o = (v.options as Options)[id];
      if (isPlainObject(o)) options[id] = o;
    });
  }
  const disabled = Array.isArray(v.disabled) ? v.disabled.filter((x): x is string => typeof x === 'string') : [];
  return { format: SETTINGS_FORMAT, version: 1, options, disabled };
}
