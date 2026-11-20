import type { PluginMeta } from './contract';
import type { PluginRef, PluginRepository, PluginsManagerLabels, PluginsManagerOptions } from './types';

/** Registry id the manager uses for itself (and the one 0.x used). */
export const PLUGIN_ID = 'grapesjs-plugins-manager';
export const LEGACY_PLUGIN_ID = 'grapesjs-plugin-manager';
export const DEFAULT_STORAGE_KEY = 'gjs-plugin-manager';
export const DEFAULT_DB_NAME = 'gjs-plugin-manager';
export const COMMAND_ID = 'open-plugin-manager';

export interface ResolvedOptions {
  storageKey: string;
  storage: Storage | null;
  /** `undefined` = create the default IndexedDB repository lazily. */
  repository: PluginRepository | null | undefined;
  loadInstalled: boolean;
  disableInPlace: boolean;
  panel: string;
  buttonId: string | false;
  floatingButton: boolean;
  settingsFilter: (key: string) => boolean;
  settingsTab: boolean;
  maxArchiveSize: number;
  resolveId: ((plugin: PluginRef, index: number) => string | undefined | null) | null;
  labels: Partial<PluginsManagerLabels>;
  injectCss: boolean;
  confirm: (message: string) => boolean | Promise<boolean>;
  reload: () => void;
}

export function defaultStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    // Safari private mode / sandboxed iframe: accessing localStorage throws.
    return null;
  }
}

function onlyStrings(labels: unknown): Partial<PluginsManagerLabels> {
  const out: Record<string, string> = {};
  if (labels && typeof labels === 'object') {
    Object.entries(labels as Record<string, unknown>).forEach(([k, v]) => {
      if (typeof v === 'string' && v) out[k] = v;
    });
  }
  return out as Partial<PluginsManagerLabels>;
}

export function resolveOptions(opts: PluginsManagerOptions = {}): ResolvedOptions {
  return {
    storageKey: opts.storageKey || DEFAULT_STORAGE_KEY,
    storage: opts.storage !== undefined ? opts.storage : defaultStorage(),
    repository: opts.repository,
    loadInstalled: opts.loadInstalled !== false,
    disableInPlace: opts.disableInPlace !== false,
    panel: (opts.button && opts.button.panel) || opts.panel || 'options',
    buttonId:
      opts.button === false || opts.buttonId === false ? false : (opts.button && opts.button.id) || opts.buttonId || 'plugin-manager',
    floatingButton: opts.floatingButton !== false,
    settingsFilter: typeof opts.settingsFilter === 'function' ? opts.settingsFilter : () => true,
    settingsTab: opts.settingsTab !== false,
    maxArchiveSize: opts.maxArchiveSize && opts.maxArchiveSize > 0 ? opts.maxArchiveSize : 10 * 1024 * 1024,
    resolveId: typeof opts.resolveId === 'function' ? opts.resolveId : null,
    labels: onlyStrings(opts.labels),
    injectCss: opts.injectCss !== false,
    confirm:
      typeof opts.confirm === 'function'
        ? opts.confirm
        : (message) => (typeof window !== 'undefined' && typeof window.confirm === 'function' ? window.confirm(message) : true),
    reload:
      typeof opts.reload === 'function'
        ? opts.reload
        : () => {
            if (typeof location !== 'undefined') location.reload();
          },
  };
}

/** Version of this package (checked against package.json by a test). */
export const VERSION = '1.1.1';

/** The plugin's options for forms (plugin contract). Changes apply after a reload. */
export const META: PluginMeta = {
  id: PLUGIN_ID,
  version: VERSION,
  title: 'Plugin Manager',
  description: 'Switches plugins on and off, installs plugins from zip archives, edits plugin options.',
  options: [
    {
      key: 'button',
      type: 'json',
      default: { panel: 'options', id: 'plugin-manager' },
      title: 'Toolbar button',
      description: '{ "panel": "options", "id": "plugin-manager" }, or false for none.',
      aliases: ['panel', 'buttonId'],
    },
    { key: 'floatingButton', type: 'boolean', default: true, title: 'Floating button', description: 'When the toolbar has no panel for the button.' },
    { key: 'loadInstalled', type: 'boolean', default: true, title: 'Run installed plugins' },
    { key: 'settingsTab', type: 'boolean', default: true, title: '"Storage" tab', description: 'The localStorage editor.' },
    { key: 'disableInPlace', type: 'boolean', default: true, title: 'Disable plugins listed after the manager', advanced: true },
    { key: 'maxArchiveSize', type: 'number', default: 10 * 1024 * 1024, title: 'Max archive size, bytes', advanced: true },
    { key: 'storageKey', type: 'string', default: DEFAULT_STORAGE_KEY, title: 'localStorage key prefix', advanced: true },
    { key: 'labels', type: 'json', default: {}, title: 'Texts', description: 'Overrides of UI texts, e.g. { "title": "Plugins" }.', advanced: true },
    { key: 'injectCss', type: 'boolean', default: true, title: 'Inject CSS', advanced: true },
  ],
};

/** The options a form can show (no functions or objects like Storage). */
export function publicOptions(o: ResolvedOptions): Record<string, unknown> {
  return {
    button: o.buttonId === false ? false : { panel: o.panel, id: o.buttonId },
    floatingButton: o.floatingButton,
    loadInstalled: o.loadInstalled,
    settingsTab: o.settingsTab,
    disableInPlace: o.disableInPlace,
    maxArchiveSize: o.maxArchiveSize,
    storageKey: o.storageKey,
    labels: { ...o.labels },
    injectCss: o.injectCss,
  };
}
