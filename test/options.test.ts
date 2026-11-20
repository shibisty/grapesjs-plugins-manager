import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import grapesjs, { type Editor } from 'grapesjs';
import pluginsManager, {
  EVENTS,
  META,
  VERSION,
  configure,
  definePlugin,
  getControls,
  getPluginsManager,
  officialSchema,
  registerControl,
  type PluginMeta,
} from '../src/index';
import { createEditor, destroyEditor } from './helpers/editor';
import pkg from '../package.json';

let editor: Editor | undefined;
beforeEach(() => localStorage.clear());
afterEach(async () => {
  await destroyEditor(editor);
  editor = undefined;
  document.body.innerHTML = '';
});

let n = 0;
/** A plugin following the contract: `size` is live, `mode` needs a reload. */
function contractPlugin(seen: Array<Record<string, unknown>> = []) {
  const id = `demo-plugin-${++n}`;
  const meta: PluginMeta = {
    id,
    version: '1.0.0',
    title: 'Demo',
    options: [
      { key: 'size', type: 'number', default: 10, live: true },
      { key: 'mode', type: 'select', default: 'a', choices: [{ value: 'a' }, { value: 'b' }] },
      { key: 'title', type: 'string', default: 'Hi' },
    ],
  };
  const applied: Array<Record<string, unknown>> = [];
  const fn = definePlugin((ed: Editor, opts: Record<string, unknown> = {}) => {
    seen.push(opts);
    const o = { size: 10, mode: 'a', title: 'Hi', ...opts };
    registerControl(ed, meta, () => ({ ...o }), (patch) => {
      Object.assign(o, patch);
      applied.push(patch);
    });
  }, meta);
  return { id, fn, applied, seen };
}

const opts = (key: string) => JSON.parse(localStorage.getItem(`gjs-plugin-manager:${key}`) || 'null');

describe('plugin contract', () => {
  it('definePlugin registers the function by id in grapesjs.plugins and keeps meta', () => {
    const { id, fn } = contractPlugin();
    expect(fn.meta.id).toBe(id);
    expect(grapesjs.plugins.get(id)).toBe(fn);
  });

  it('the manager follows the contract itself; its version matches package.json', async () => {
    const s = await createEditor();
    editor = s.editor;
    expect(VERSION).toBe(pkg.version);
    expect((pluginsManager as unknown as { meta: PluginMeta }).meta).toBe(META);
    expect(getControls(s.editor).get('grapesjs-plugins-manager')?.getOptions()).toMatchObject({ loadInstalled: true, button: { panel: 'options' } });
  });

  it('a plugin listed by function gets its id from meta', async () => {
    const p = contractPlugin();
    const s = await createEditor({ plugins: ['self', p.fn] });
    editor = s.editor;
    expect(s.api.list().map((x) => x.id)).toEqual([p.id]);
  });
});

describe('options of plugins', () => {
  it('overrides from storage are merged into pluginsOpts of plugins after the manager', async () => {
    const p = contractPlugin();
    localStorage.setItem('gjs-plugin-manager:options', JSON.stringify({ [p.id]: { mode: 'b' } }));
    const s = await createEditor({ plugins: ['self', p.fn], pluginsOpts: { [p.fn as unknown as string]: { title: 'Cfg' } } });
    editor = s.editor;
    expect(p.seen[0]).toEqual({ title: 'Cfg', mode: 'b' });
    const info = s.api.options(p.id)!;
    expect(info).toMatchObject({ schema: 'plugin', base: { title: 'Cfg' }, override: { mode: 'b' }, live: true, early: false });
    expect(info.current).toMatchObject({ size: 10, mode: 'b', title: 'Cfg' });
  });

  it('options given by id reach a plugin listed as a function', async () => {
    const p = contractPlugin();
    const s = await createEditor({ plugins: ['self', p.fn], pluginsOpts: { [p.id]: { size: 3 } } });
    editor = s.editor;
    expect(p.seen[0]).toEqual({ size: 3 });
  });

  it('live keys apply at once, others wait for a reload; back to the start value clears it', async () => {
    const p = contractPlugin();
    const s = await createEditor({ plugins: ['self', p.fn] });
    editor = s.editor;
    const events: unknown[] = [];
    s.editor.on(EVENTS.options, (e: unknown) => events.push(e));
    let r = s.api.setOptions(p.id, { size: 20 });
    expect(r).toEqual({ applied: ['size'], reload: [] });
    expect(p.applied).toEqual([{ size: 20 }]);
    expect(s.api.manager.needsReload).toBe(false);
    r = s.api.setOptions(p.id, { mode: 'b' });
    expect(r).toEqual({ applied: [], reload: ['mode'] });
    expect(s.api.manager.needsReload).toBe(true);
    expect(s.api.options(p.id)!.pending).toEqual(['mode']);
    expect(opts('options')).toEqual({ [p.id]: { size: 20, mode: 'b' } });
    // the config value again: the change is dropped, nothing to reload
    r = s.api.setOptions(p.id, { mode: 'a' });
    expect(s.api.manager.needsReload).toBe(false);
    expect(opts('options')).toEqual({ [p.id]: { size: 20 } });
    expect(events.length).toBe(3);
    s.api.resetOptions(p.id);
    expect(opts('options')).toBeNull();
    expect(p.applied[p.applied.length - 1]).toEqual({ size: 10 });
  });

  it('plugins before the manager: overrides wait for configure()', async () => {
    const p = contractPlugin();
    localStorage.setItem('gjs-plugin-manager:options', JSON.stringify({ [p.id]: { mode: 'b' } }));
    const s = await createEditor({ plugins: [p.fn, 'self'] });
    editor = s.editor;
    expect(p.seen[0]).toEqual({});
    expect(s.api.options(p.id)!.early).toBe(true);
  });

  it('configure() merges overrides for every plugin and filters disabled ones', async () => {
    const p = contractPlugin();
    const off = contractPlugin();
    localStorage.setItem('gjs-plugin-manager:options', JSON.stringify({ [p.id]: { mode: 'b' } }));
    localStorage.setItem('gjs-plugin-manager:disabled', JSON.stringify([off.id]));
    const cfg = configure({ plugins: [p.fn, pluginsManager, off.fn], pluginsOpts: { [p.id]: { title: 'X' } } });
    expect(cfg.plugins).toEqual([p.fn, pluginsManager]);
    const container = document.createElement('div');
    document.body.append(container);
    (cfg.pluginsOpts as Record<string, unknown>)[pluginsManager as unknown as string] = { reload: () => undefined };
    editor = grapesjs.init({ container, storageManager: false, ...cfg } as Parameters<typeof grapesjs.init>[0]);
    expect(p.seen[0]).toEqual({ title: 'X', mode: 'b' });
    const info = getPluginsManager(editor)!.options(p.id)!;
    expect(info).toMatchObject({ base: { title: 'X' }, override: { mode: 'b' }, early: false });
  });

  it('official plugins get their built-in schema; unknown ones none (JSON editor)', async () => {
    const s = await createEditor({ plugins: ['self', 'grapesjs-navbar', 'gjs-not-here'], pluginsOpts: { 'grapesjs-navbar': { label: 'Menu' } } });
    editor = s.editor;
    const nav = s.api.options('grapesjs-navbar')!;
    expect(nav.schema).toBe('official');
    expect(nav.meta).toBe(officialSchema('grapesjs-navbar'));
    expect(nav.base).toEqual({ label: 'Menu' });
    expect(s.api.setOptions('grapesjs-navbar', { classPrefix: 'nav' })).toEqual({ applied: [], reload: ['classPrefix'] });
    expect(s.api.options('gjs-not-here')!.schema).toBe('none');
  });

  it('export / import of settings', async () => {
    const p = contractPlugin();
    const s = await createEditor({ plugins: ['self', p.fn] });
    editor = s.editor;
    s.api.setOptions(p.id, { size: 5, title: 'T' });
    s.api.manager.setEnabled(p.id, false);
    const file = s.api.exportSettings();
    expect(file).toEqual({ format: 'grapesjs-plugins-manager/settings', version: 1, options: { [p.id]: { size: 5, title: 'T' } }, disabled: [p.id] });
    s.api.importSettings(JSON.stringify({ ...file, options: { [p.id]: { mode: 'b' } }, disabled: [] }));
    expect(opts('options')).toEqual({ [p.id]: { mode: 'b' } });
    expect(s.api.isDisabled(p.id)).toBe(false);
    expect(p.applied[p.applied.length - 1]).toEqual({ size: 10 });
    expect(() => s.api.importSettings('{"x":1}')).toThrow();
  });
});

describe('ids from older versions', () => {
  it('a plugin remembered under its window global moves to its meta id (known, disabled, options)', async () => {
    const p = contractPlugin();
    (window as unknown as Record<string, unknown>).demoGlobalX = { default: p.fn };
    localStorage.setItem('gjs-plugin-manager:known', JSON.stringify(['demoGlobalX', 'other']));
    localStorage.setItem('gjs-plugin-manager:disabled', JSON.stringify(['other']));
    localStorage.setItem('gjs-plugin-manager:options', JSON.stringify({ demoGlobalX: { title: 'Old' } }));
    try {
      const s = await createEditor({ plugins: ['self', p.id] });
      editor = s.editor;
      expect(opts('known')).toEqual([p.id, 'other']);
      expect(s.api.list().map((x) => x.id)).toEqual([p.id, 'other']);
      expect(opts('options')).toEqual({ [p.id]: { title: 'Old' } });
      expect(p.seen[0]).toEqual({ title: 'Old' });
    } finally {
      delete (window as unknown as Record<string, unknown>).demoGlobalX;
    }
  });
});

describe('options form', () => {
  const open = async (plugins: unknown[], pluginsOpts: Record<string, unknown> = {}) => {
    const s = await createEditor({ plugins: plugins as never, pluginsOpts });
    editor = s.editor;
    s.api.open();
    return s;
  };

  it('opens from the plugin row, saves live and reload changes', async () => {
    const p = contractPlugin();
    const s = await open(['self', p.fn]);
    const row = document.querySelector<HTMLElement>(`.gjs-pm-row[data-id="${p.id}"]`)!;
    row.querySelector<HTMLButtonElement>('[data-action="options"]')!.click();
    const form = () => document.querySelector<HTMLElement>('.gjs-pm-options')!;
    expect(form().textContent).toContain('Demo');
    const size = form().querySelector<HTMLInputElement>('[data-key="size"] input')!;
    expect(size.value).toBe('10');
    size.value = '42';
    form().querySelector<HTMLButtonElement>('[data-action="save"]')!.click();
    expect(p.applied).toEqual([{ size: 42 }]);
    expect(form().querySelector('.gjs-pm-status')!.textContent).toBe('Applied.');
    expect(form().querySelector('[data-key="size"]')!.classList.contains('changed')).toBe(true);
    const mode = form().querySelector<HTMLSelectElement>('[data-key="mode"] select')!;
    mode.value = '1';
    form().querySelector<HTMLButtonElement>('[data-action="save"]')!.click();
    expect(form().querySelector('.gjs-pm-status')!.textContent).toContain('reloaded');
    expect(document.querySelector('.gjs-pm-banner')!.hasAttribute('hidden')).toBe(false);
    // reset one field
    form().querySelector<HTMLButtonElement>('[data-key="mode"] [data-action="reset"]')!.click();
    expect(s.api.options(p.id)!.override).toEqual({ size: 42 });
    form().querySelector<HTMLButtonElement>('[data-action="back"]')!.click();
    expect(document.querySelector(`.gjs-pm-row[data-id="${p.id}"] [data-action="options"]`)!.classList.contains('changed')).toBe(true);
  });

  it('a plugin without a schema is edited as JSON; bad JSON is refused', async () => {
    const s = await open(['self', 'gjs-plain'], { 'gjs-plain': { a: 1 } });
    s.api.view!.plugins.openOptions('gjs-plain');
    const area = document.querySelector<HTMLTextAreaElement>('.gjs-pm-options textarea[data-key="*"]')!;
    expect(JSON.parse(area.value)).toEqual({ a: 1 });
    area.value = '{ broken';
    document.querySelector<HTMLButtonElement>('[data-action="save"]')!.click();
    expect(document.querySelector('.gjs-pm-status')!.textContent).toBe('Invalid JSON');
    document.querySelector<HTMLTextAreaElement>('.gjs-pm-options textarea[data-key="*"]')!.value = '{"a":1,"b":[2]}';
    document.querySelector<HTMLButtonElement>('[data-action="save"]')!.click();
    expect(s.api.options('gjs-plain')!.override).toEqual({ b: [2] });
  });

  it('official schema: advanced fields are folded, lists edit as lines', async () => {
    const s = await open(['self', 'gjs-blocks-basic']);
    s.api.view!.plugins.openOptions('gjs-blocks-basic');
    const f = document.querySelector<HTMLElement>('.gjs-pm-options')!;
    expect(f.querySelector('details.gjs-pm-advanced [data-key="stylePrefix"]')).toBeTruthy();
    const blocks = f.querySelector<HTMLTextAreaElement>('[data-key="blocks"] textarea')!;
    expect(blocks.value.split('\n')[0]).toBe('column1');
    blocks.value = 'text\nimage';
    f.querySelector<HTMLButtonElement>('[data-action="save"]')!.click();
    expect(s.api.options('gjs-blocks-basic')!.override).toEqual({ blocks: ['text', 'image'] });
  });

  it('the list toolbar exports and imports settings', async () => {
    const p = contractPlugin();
    const s = await open(['self', p.fn]);
    expect(document.querySelector('[data-action="export-settings"]')).toBeTruthy();
    const input = document.querySelector<HTMLInputElement>('.gjs-pm-toolbar input[type="file"]')!;
    const file = new File([JSON.stringify({ format: 'grapesjs-plugins-manager/settings', version: 1, options: { [p.id]: { title: 'Z' } }, disabled: [] })], 's.json');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    for (let i = 0; i < 20 && !Object.keys(s.api.options(p.id)!.override).length; i++) await new Promise((r) => setTimeout(r, 5));
    expect(s.api.options(p.id)!.override).toEqual({ title: 'Z' });
    expect(document.querySelector('.gjs-pm-toolbar .gjs-pm-status')!.textContent).toBe('Settings imported.');
  });
});
