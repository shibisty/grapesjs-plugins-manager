import type { PluginInfo } from '../types';
import type { PluginsManager } from '../core/manager';
import type { Translate } from '../i18n';
import { clear, h } from './dom';
import { OptionsForm } from './optionsForm';

export function switchEl(checked: boolean, label: string, onChange: (on: boolean) => void): HTMLLabelElement {
  const input = h('input', { type: 'checkbox', checked, 'aria-label': label });
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: 'gjs-pm-switch' }, input, h('span'));
}

/** "Plugins" tab: built-in + installed plugins with on/off switches. */
export class PluginsTab {
  readonly el = h('div', { class: 'gjs-pm-pane', role: 'tabpanel' });
  /** The open options form (instead of the list). */
  form: OptionsForm | null = null;
  private message: { text: string; kind: 'ok' | 'err' } | null = null;

  constructor(
    private readonly manager: PluginsManager,
    private readonly t: Translate,
    private readonly confirm: (message: string) => boolean | Promise<boolean>
  ) {
    this.render();
  }

  render(): void {
    // The form keeps what is typed in it; it re-renders itself after saving.
    if (this.form) {
      if (this.form.el.parentNode !== this.el) this.el.replaceChildren(this.form.el);
      return;
    }
    clear(this.el);
    const rows = this.manager.list().map((p) => (p.kind === 'builtin' ? this.builtinRow(p) : this.installedRow(p)));
    if (!rows.length) rows.push(h('div', { class: 'gjs-pm-hint' }, this.t('empty')));
    rows.forEach((r) => this.el.appendChild(r));
    this.el.appendChild(this.toolbar());
  }

  /** Opens the options form of a plugin (`null` — back to the list). */
  openOptions(id: string | null): void {
    this.form = id ? new OptionsForm(this.manager, this.t, id, () => this.openOptions(null)) : null;
    this.render();
  }

  /** The plugin's own title (`fn.meta.title` or a built-in schema). */
  private titleOf(id: string): string {
    return this.manager.optionsInfo(id)?.meta?.title || '';
  }

  private optionsButton(id: string, name: string): HTMLElement {
    const changed = Object.keys(this.manager.optionsInfo(id)?.override || {}).length > 0;
    return h(
      'button',
      {
        class: `gjs-pm-btn${changed ? ' changed' : ''}`,
        'data-action': 'options',
        title: this.t('options'),
        'aria-label': `${this.t('options')}: ${name}`,
        onClick: () => this.openOptions(id),
      },
      '⚙'
    );
  }

  /** Export / import of the manager's settings (plugin options + switched-off plugins). */
  private toolbar(): HTMLElement {
    const t = this.t;
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      file.value = '';
      if (!f) return;
      try {
        this.manager.importSettings(await readText(f));
        this.message = { text: t('imported'), kind: 'ok' };
      } catch {
        this.message = { text: t('badSettings'), kind: 'err' };
      }
      this.render();
    });
    const exportBtn = h('button', { class: 'gjs-pm-btn', 'data-action': 'export-settings', onClick: () => this.download() }, t('exportSettings'));
    const importBtn = h('button', { class: 'gjs-pm-btn', 'data-action': 'import-settings', onClick: () => file.click() }, t('importSettings'));
    const msg = this.message;
    this.message = null;
    return h(
      'div',
      { class: 'gjs-pm-toolbar' },
      exportBtn,
      importBtn,
      file,
      msg ? h('span', { class: `gjs-pm-status ${msg.kind}`, role: 'status' }, msg.text) : null
    );
  }

  private download(): void {
    const data = JSON.stringify(this.manager.exportSettings(), null, 2);
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    const a = h('a', { href: url, download: 'grapesjs-plugins-settings.json' });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private builtinRow(p: PluginInfo): HTMLElement {
    const t = this.t;
    // Disabled, but it already ran and the manager cannot stop it next time either.
    const uncontrolled = p.present && !p.controllable && !p.enabled && p.running;
    return h(
      'div',
      { class: 'gjs-pm-row', 'data-id': p.id, 'data-kind': 'builtin' },
      h(
        'div',
        { class: 'gjs-pm-info' },
        h(
          'div',
          { class: 'gjs-pm-name' },
          this.titleOf(p.id) || p.id,
          this.titleOf(p.id) ? h('code', { class: 'gjs-pm-key' }, p.id) : null,
          h('span', { class: 'gjs-pm-badge' }, t('builtin')),
          !p.present && h('span', { class: 'gjs-pm-badge warn' }, t('missing')),
          uncontrolled && h('span', { class: 'gjs-pm-badge warn' }, t('uncontrolled'))
        ),
        uncontrolled && h('div', { class: 'gjs-pm-warn' }, t('uncontrolledHint'))
      ),
      !p.present &&
        h('button', { class: 'gjs-pm-btn', 'data-action': 'forget', title: t('forget'), onClick: () => this.manager.forget(p.id) }, t('forget')),
      p.present && this.optionsButton(p.id, p.id),
      switchEl(p.enabled, p.id, (on) => void this.manager.setEnabled(p.id, on))
    );
  }

  private installedRow(p: PluginInfo): HTMLElement {
    const t = this.t;
    return h(
      'div',
      { class: 'gjs-pm-row', 'data-id': p.id, 'data-kind': 'installed' },
      h(
        'div',
        { class: 'gjs-pm-info' },
        h(
          'div',
          { class: 'gjs-pm-name' },
          p.name,
          p.version ? ` ${p.version}` : '',
          p.error ? h('span', { class: 'gjs-pm-badge err' }, t('error')) : h('span', { class: 'gjs-pm-badge' }, t('installed'))
        ),
        p.description && h('div', { class: 'gjs-pm-desc' }, p.description),
        p.error && h('div', { class: 'gjs-pm-err' }, p.error)
      ),
      h(
        'button',
        {
          class: 'gjs-pm-btn',
          'data-action': 'remove',
          title: t('remove'),
          'aria-label': `${t('remove')}: ${p.name}`,
          onClick: async () => {
            if (await this.confirm(t('confirmRemove', { name: p.name }))) await this.manager.remove(p.id);
          },
        },
        '✕'
      ),
      this.optionsButton(p.id, p.name),
      switchEl(p.enabled, p.name, (on) => void this.manager.setEnabled(p.id, on))
    );
  }
}

/** File text (`Blob.text()` is missing in some environments). */
function readText(f: Blob): Promise<string> {
  if (typeof f.text === 'function') return f.text();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(r.error);
    r.readAsText(f);
  });
}
