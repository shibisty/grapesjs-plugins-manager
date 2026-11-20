import type { OptionField } from '../contract';
import type { PluginsManager, PluginOptionsInfo } from '../core/manager';
import { sameValue, type Options } from '../core/pluginOptions';
import type { Translate } from '../i18n';
import { h } from './dom';

type Reader = () => { ok: true; value: unknown } | { ok: false };

const show = (v: unknown): string => {
  if (v === undefined) return '—';
  if (typeof v === 'string') return v === '' ? '""' : v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
};

const json = (v: unknown): string => {
  if (v === undefined) return '';
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return '';
  }
};

/**
 * The options of one plugin: a form built from its schema (`fn.meta.options`
 * or a built-in schema of an official plugin), or a JSON editor when the
 * plugin describes nothing. Saving calls `manager.setPluginOptions`.
 */
export class OptionsForm {
  readonly el = h('div', { class: 'gjs-pm-options' });
  private readers = new Map<string, Reader>();
  private shown = new Map<string, unknown>();
  private status = h('div', { class: 'gjs-pm-status', role: 'status' });

  constructor(
    private readonly manager: PluginsManager,
    private readonly t: Translate,
    readonly id: string,
    private readonly onBack: () => void
  ) {
    this.render();
  }

  render(message?: { text: string; kind?: 'ok' | 'warn' | 'err' }): void {
    const t = this.t;
    const info = this.manager.optionsInfo(this.id);
    this.readers = new Map();
    this.shown = new Map();
    this.status = h('div', { class: `gjs-pm-status${message?.kind ? ` ${message.kind}` : ''}`, role: 'status' }, message?.text || '');
    const back = h('button', { class: 'gjs-pm-btn', 'data-action': 'back', onClick: () => this.onBack() }, `← ${t('back')}`);
    if (!info) {
      this.el.replaceChildren(back);
      return;
    }
    const meta = info.meta;
    const head = h(
      'div',
      { class: 'gjs-pm-options-head' },
      back,
      h(
        'div',
        { class: 'gjs-pm-name' },
        meta?.title || info.id,
        meta?.title ? h('code', { class: 'gjs-pm-key' }, info.id) : null,
        info.live ? h('span', { class: 'gjs-pm-badge ok' }, t('live')) : null
      )
    );
    const parts: Array<HTMLElement | null> = [head];
    if (meta?.description) parts.push(h('div', { class: 'gjs-pm-desc' }, meta.description));
    if (info.early && Object.keys(info.override).length) parts.push(h('div', { class: 'gjs-pm-warn' }, t('earlyHint')));

    const fields = meta?.options || [];
    if (info.schema === 'none') {
      parts.push(h('div', { class: 'gjs-pm-hint' }, t('jsonOnly')), this.jsonEditor(info));
    } else if (!fields.length) {
      parts.push(h('div', { class: 'gjs-pm-hint' }, t('noOptions')));
    } else {
      const main = fields.filter((f) => !f.advanced);
      const extra = fields.filter((f) => f.advanced);
      parts.push(h('div', { class: 'gjs-pm-fields' }, ...main.map((f) => this.field(f, info))));
      if (extra.length) {
        const changed = extra.some((f) => f.key in info.override);
        const details = h(
          'details',
          { class: 'gjs-pm-advanced', open: changed ? true : null },
          h('summary', null, t('advanced')),
          h('div', { class: 'gjs-pm-fields' }, ...extra.map((f) => this.field(f, info)))
        );
        parts.push(details);
      }
    }
    const canSave = info.schema === 'none' || fields.length > 0;
    parts.push(
      h(
        'div',
        { class: 'gjs-pm-actions' },
        canSave ? h('button', { class: 'gjs-pm-btn primary', 'data-action': 'save', onClick: () => this.save() }, t('save')) : null,
        Object.keys(info.override).length
          ? h('button', { class: 'gjs-pm-btn', 'data-action': 'reset-all', onClick: () => this.after(this.manager.resetPluginOptions(this.id)) }, t('resetAll'))
          : null
      ),
      this.status
    );
    this.el.replaceChildren(...parts.filter((p): p is HTMLElement => !!p));
  }

  /** Current value of a field: the user's change, else the config, else the plugin's own value, else the default. */
  private valueOf(f: OptionField, info: PluginOptionsInfo): unknown {
    if (f.key in info.override) return info.override[f.key];
    if (f.key in info.base) return info.base[f.key];
    if (f.key in info.current) return info.current[f.key];
    return f.default;
  }

  private field(f: OptionField, info: PluginOptionsInfo): HTMLElement {
    const t = this.t;
    const value = this.valueOf(f, info);
    this.shown.set(f.key, value);
    const id = `gjs-pm-opt-${this.id}-${f.key}`.replace(/[^\w-]/g, '_');
    let control: HTMLElement;
    let read: Reader;
    const bad = (el: HTMLElement): { ok: false } => {
      el.classList.add('invalid');
      el.setAttribute('aria-invalid', 'true');
      return { ok: false };
    };

    switch (f.type) {
      case 'boolean': {
        const input = h('input', { type: 'checkbox', id, checked: !!value });
        control = h('label', { class: 'gjs-pm-switch' }, input, h('span'));
        read = () => ({ ok: true, value: input.checked });
        break;
      }
      case 'number': {
        const input = h('input', { class: 'gjs-pm-input', type: 'number', id, value: value == null ? '' : String(value) });
        control = input;
        read = () => {
          if (input.value.trim() === '') return { ok: true, value: undefined };
          const n = Number(input.value);
          return Number.isFinite(n) ? { ok: true, value: n } : bad(input);
        };
        break;
      }
      case 'select': {
        const choices = f.choices || [];
        const sel = h(
          'select',
          { class: 'gjs-pm-input', id },
          ...choices.map((c, i) => h('option', { value: String(i), selected: sameValue(c.value, value) ? true : null }, c.label || show(c.value)))
        );
        control = sel;
        read = () => ({ ok: true, value: choices[Number(sel.value)]?.value });
        break;
      }
      case 'list': {
        const area = h('textarea', { class: 'gjs-pm-input', id, rows: 3 });
        area.value = Array.isArray(value) ? value.map(String).join('\n') : '';
        control = area;
        read = () => ({
          ok: true,
          value: area.value
            .split(/\n|,/)
            .map((x) => x.trim())
            .filter(Boolean),
        });
        break;
      }
      case 'json':
      case 'object': {
        const area = h('textarea', { class: 'gjs-pm-input gjs-pm-code', id, rows: 3, spellcheck: 'false' });
        area.value = json(value);
        control = area;
        read = () => {
          if (!area.value.trim()) return { ok: true, value: undefined };
          try {
            return { ok: true, value: JSON.parse(area.value) };
          } catch {
            return bad(area);
          }
        };
        break;
      }
      default: {
        const input = h('input', { class: 'gjs-pm-input', type: f.secret ? 'password' : 'text', id, value: value == null ? '' : String(value), autocomplete: 'off' });
        control = input;
        read = () => ({ ok: true, value: input.value });
      }
    }
    this.readers.set(f.key, read);
    const changed = f.key in info.override;
    const pending = info.pending.includes(f.key);
    return h(
      'div',
      { class: `gjs-pm-field${changed ? ' changed' : ''}`, 'data-key': f.key, 'data-type': f.type },
      h(
        'div',
        { class: 'gjs-pm-field-head' },
        h('label', { for: id }, f.title || f.key),
        f.title ? h('code', { class: 'gjs-pm-key' }, f.key) : null,
        f.live ? h('span', { class: 'gjs-pm-badge ok', title: t('live') }, t('live')) : null,
        changed ? h('span', { class: 'gjs-pm-badge' }, t('changed')) : null,
        pending ? h('span', { class: 'gjs-pm-badge warn' }, '↻') : null,
        changed
          ? h('button', { class: 'gjs-pm-link', 'data-action': 'reset', onClick: () => this.after(this.manager.resetPluginOptions(this.id, [f.key])) }, t('reset'))
          : null
      ),
      control,
      f.description ? h('div', { class: 'gjs-pm-desc' }, f.description) : null,
      f.type !== 'boolean' && f.default !== undefined && !f.secret
        ? h('div', { class: 'gjs-pm-hint' }, t('byDefault', { value: show(f.default) }))
        : null
    );
  }

  /** No schema: the whole options object as JSON. */
  private jsonEditor(info: PluginOptionsInfo): HTMLElement {
    const area = h('textarea', { class: 'gjs-pm-input gjs-pm-code', rows: 10, spellcheck: 'false', 'data-key': '*' });
    const value = { ...info.base, ...info.override };
    area.value = json(value);
    this.readers.set('*', () => {
      try {
        const v: unknown = area.value.trim() ? JSON.parse(area.value) : {};
        if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object');
        return { ok: true, value: v };
      } catch {
        area.classList.add('invalid');
        return { ok: false };
      }
    });
    this.shown.set('*', value);
    return area;
  }

  private save(): void {
    const values: Options = {};
    let invalid = false;
    this.readers.forEach((read, key) => {
      const r = read();
      if (!r.ok) {
        invalid = true;
        return;
      }
      if (key === '*') {
        const next = r.value as Options;
        const before = this.shown.get('*') as Options;
        new Set([...Object.keys(before), ...Object.keys(next)]).forEach((k) => {
          if (!sameValue(before[k], next[k])) values[k] = next[k];
        });
      } else if (!sameValue(r.value, this.shown.get(key))) values[key] = r.value;
    });
    if (invalid) {
      this.status.textContent = this.t('badJson');
      this.status.className = 'gjs-pm-status err';
      return;
    }
    this.after(this.manager.setPluginOptions(this.id, values));
  }

  private after(res: { applied: string[]; reload: string[] }): void {
    const t = this.t;
    if (res.reload.length) this.render({ text: t('afterReload'), kind: 'warn' });
    else if (res.applied.length) this.render({ text: t('applied'), kind: 'ok' });
    else this.render();
  }
}
