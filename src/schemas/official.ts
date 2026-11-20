import type { OptionField, PluginMeta } from '../contract';

/**
 * Options of the official GrapesJS plugins, for the Settings form. Taken
 * from their READMEs/sources at the versions noted. Only options a form
 * can hold (JSON values) are listed; function options (`block: id => …`,
 * `filename: ed => …`) stay in code. None of these plugins reads its
 * options again after start, so every change applies after a reload.
 */

const s = (key: string, def: string, title: string, description?: string, advanced?: boolean): OptionField => ({
  key,
  type: 'string',
  default: def,
  title,
  ...(description ? { description } : {}),
  ...(advanced ? { advanced } : {}),
});
const b = (key: string, def: boolean, title: string, description?: string): OptionField => ({ key, type: 'boolean', default: def, title, ...(description ? { description } : {}) });
const n = (key: string, def: number, title: string): OptionField => ({ key, type: 'number', default: def, title });
const j = (key: string, def: unknown, title: string, description?: string, advanced = true): OptionField => ({
  key,
  type: 'json',
  default: def,
  title,
  ...(description ? { description } : {}),
  advanced,
});
const l = (key: string, def: string[], title: string, description?: string): OptionField => ({ key, type: 'list', default: def, title, ...(description ? { description } : {}) });

const blockHint = 'Object to extend the block, e.g. { "category": "Extra" }; false — no block.';

export const OFFICIAL_SCHEMAS: PluginMeta[] = [
  {
    id: 'grapesjs-preset-webpage',
    version: '1.0.3',
    title: 'Preset Webpage',
    options: [
      l('blocks', ['link-block', 'quote', 'text-basic'], 'Blocks', 'Which blocks to add.'),
      s('modalImportTitle', 'Import', 'Import modal title'),
      s('modalImportButton', 'Import', 'Import button'),
      s('modalImportLabel', '', 'Import description'),
      s('modalImportContent', '', 'Import default content', 'Shown when the import modal opens.', true),
      j('importViewerOptions', {}, 'Import code viewer options', 'CodeMirror options.'),
      s('textCleanCanvas', 'Are you sure to clean the canvas?', 'Clean canvas confirmation'),
      b('showStylesOnChange', true, 'Show styles on select', 'Open the Style Manager when a component is selected.'),
      b('useCustomTheme', true, 'Preset theme', 'Load the preset theme (colors of the editor).'),
    ],
  },
  {
    id: 'gjs-blocks-basic',
    version: '1.0.2',
    title: 'Blocks Basic',
    options: [
      l('blocks', ['column1', 'column2', 'column3', 'column3-7', 'text', 'link', 'image', 'video', 'map'], 'Blocks', 'Which blocks to add.'),
      s('category', 'Basic', 'Category'),
      b('flexGrid', false, 'Flexbox grid', 'Use flexbox for the column blocks.'),
      s('stylePrefix', 'gjs-', 'Class prefix', undefined, true),
      b('addBasicStyle', true, 'Basic styles', 'Add basic CSS for the blocks.'),
      s('labelColumn1', '1 Column', '"1 Column" label'),
      s('labelColumn2', '2 Columns', '"2 Columns" label'),
      s('labelColumn3', '3 Columns', '"3 Columns" label'),
      s('labelColumn37', '2 Columns 3/7', '"3/7 Columns" label'),
      s('labelText', 'Text', '"Text" label'),
      s('labelLink', 'Link', '"Link" label'),
      s('labelImage', 'Image', '"Image" label'),
      s('labelVideo', 'Video', '"Video" label'),
      s('labelMap', 'Map', '"Map" label'),
      n('rowHeight', 75, 'Row height, px'),
    ],
  },
  {
    id: 'grapesjs-plugin-forms',
    version: '2.0.6',
    title: 'Forms',
    options: [
      l('blocks', ['form', 'input', 'textarea', 'select', 'button', 'label', 'checkbox', 'radio'], 'Blocks', 'Which blocks to add.'),
      s('category', 'Forms', 'Category'),
    ],
  },
  {
    id: 'grapesjs-navbar',
    version: '1.0.2',
    title: 'Navbar',
    options: [
      s('id', 'navbar', 'Block and component id', undefined, true),
      s('label', 'Navbar', 'Label'),
      j('block', {}, 'Block', blockHint, false),
      s('style', '', 'CSS (replaces the default)', undefined, true),
      s('styleAdditional', '', 'Additional CSS', undefined, true),
      s('classPrefix', 'navbar', 'Class prefix', undefined, true),
    ],
  },
  {
    id: 'grapesjs-tabs',
    version: '1.0.6',
    title: 'Tabs',
    options: [
      j('tabsBlock', {}, 'Block', blockHint, false),
      j('tabsProps', {}, 'Tabs component properties'),
      j('tabContainerProps', {}, 'Tab container properties'),
      j('tabProps', {}, 'Tab properties'),
      j('tabContentProps', {}, 'Tab content properties'),
      j('tabContentsProps', {}, 'Tab contents properties'),
      s('classTab', 'tab', 'Tab class', undefined, true),
      s('classTabContainer', 'tab-container', 'Tab container class', undefined, true),
      s('classTabActive', 'tab-active', 'Active tab class', undefined, true),
      s('classTabContent', 'tab-content', 'Tab content class', undefined, true),
      s('classTabContents', 'tab-contents', 'Tab contents class', undefined, true),
      s('selectorTab', 'aria-controls', 'Tab → content attribute', undefined, true),
    ],
  },
  {
    id: 'grapesjs-component-countdown',
    version: '1.0.2',
    title: 'Countdown',
    options: [
      s('id', 'countdown', 'Block and component id', undefined, true),
      s('label', 'Countdown', 'Label'),
      j('block', {}, 'Block', blockHint, false),
      j('props', {}, 'Component properties'),
      s('style', '', 'CSS (replaces the default)', undefined, true),
      s('styleAdditional', '', 'Additional CSS', undefined, true),
      s('startTime', '', 'Default end date', 'e.g. 2030-01-25 00:00'),
      s('endText', 'EXPIRED', 'Text when ended'),
      {
        key: 'dateInputType',
        type: 'select',
        default: 'date',
        title: 'Date input',
        choices: [{ value: 'date' }, { value: 'datetime-local' }],
      },
      s('labelDays', 'days', '"days" label'),
      s('labelHours', 'hours', '"hours" label'),
      s('labelMinutes', 'minutes', '"minutes" label'),
      s('labelSeconds', 'seconds', '"seconds" label'),
      s('classPrefix', 'countdown', 'Class prefix', undefined, true),
    ],
  },
  {
    id: 'grapesjs-custom-code',
    version: '1.0.2',
    title: 'Custom Code',
    options: [
      j('blockCustomCode', {}, 'Block', blockHint, false),
      j('propsCustomCode', {}, 'Component properties'),
      j('toolbarBtnCustomCode', {}, 'Toolbar button', 'Object to extend the button; false — no button.'),
      s('placeholderScript', '', 'Placeholder for code with <script>', 'Empty — the plugin default.', true),
      s('modalTitle', 'Insert your code', 'Modal title'),
      j('codeViewOptions', {}, 'Code viewer options', 'CodeMirror options, e.g. { "theme": "hopscotch" }.'),
      s('buttonLabel', 'Save', 'Save button'),
    ],
  },
  {
    id: 'grapesjs-tooltip',
    version: '0.1.8',
    title: 'Tooltip',
    options: [
      s('id', 'tooltip', 'Block and component id', undefined, true),
      s('labelTooltip', 'Tooltip', 'Label'),
      j('blockTooltip', {}, 'Block', blockHint, false),
      j('propsTooltip', {}, 'Component properties'),
      s('attrTooltip', 'data-tooltip', 'Attribute prefix', undefined, true),
      s('classTooltip', 'tooltip-component', 'Class prefix', undefined, true),
      s('style', '', 'CSS (replaces the default)', undefined, true),
      s('styleAdditional', '', 'Additional CSS', undefined, true),
      b('privateClasses', true, 'Private classes', 'Hide the tooltip classes from the Selector Manager.'),
      b('showTooltipOnStyle', true, 'Show while styling'),
      j('stylableTooltip', undefined, 'Stylable properties', 'true/false or a list, e.g. ["color", "background-color"].'),
    ],
  },
  {
    id: 'grapesjs-typed',
    version: '2.0.1',
    title: 'Typed',
    options: [
      s('script', 'https://cdn.jsdelivr.net/npm/typed.js@2.0.11', 'Typed.js URL', 'Loaded when Typed is not on the page.', true),
      j('block', {}, 'Block', blockHint, false),
    ],
  },
  {
    id: 'grapesjs-parser-postcss',
    version: '1.0.3',
    title: 'PostCSS parser',
    description: 'Parses CSS with PostCSS. No options.',
    options: [],
  },
  {
    id: 'grapesjs-style-gradient',
    version: '3.0.3',
    title: 'Style Gradient',
    options: [
      j('grapickOpts', {}, 'Grapick options'),
      b('selectEdgeStops', true, 'Select edge stops'),
      s('styleType', 'gradient', 'Property type id', undefined, true),
      s('builtInType', 'background-image', 'Built-in property', undefined, true),
    ],
  },
  {
    id: 'grapesjs-style-bg',
    version: '2.0.2',
    title: 'Style Background',
    options: [j('styleGradientOpts', {}, 'Gradient options', 'Options of grapesjs-style-gradient used inside.')],
  },
  {
    id: 'grapesjs-style-filter',
    version: '1.0.2',
    title: 'Style Filter',
    description: 'A "filter" property for the Style Manager. No options.',
    options: [],
  },
  {
    id: 'grapesjs-plugin-export',
    version: '1.0.12',
    title: 'Export ZIP',
    options: [
      b('addExportBtn', true, 'Button in the export dialog'),
      s('btnLabel', 'Export to ZIP', 'Button label'),
      s('filenamePfx', 'grapesjs_template', 'File name prefix'),
    ],
  },
  {
    id: 'grapesjs-tui-image-editor',
    version: '1.0.2',
    title: 'TUI Image Editor',
    options: [
      j('config', {}, 'TOAST UI options'),
      s('labelImageEditor', 'Image Editor', 'Modal title'),
      s('labelApply', 'Apply', 'Apply button'),
      s('height', '650px', 'Height'),
      s('width', '100%', 'Width'),
      s('commandId', 'tui-image-editor', 'Command id', undefined, true),
      b('hideHeader', true, 'Hide the header'),
      b('addToAssets', true, 'Add the result to assets'),
      b('upload', false, 'Upload the result', 'Send the edited image to the Asset Manager uploader.'),
      j('script', undefined, 'Scripts', 'URLs loaded when TOAST UI is not on the page.'),
      j('style', undefined, 'Styles', 'CSS loaded with the scripts.'),
    ],
  },
];

/** Schema of an official plugin by its id (the window/registry name). */
export function officialSchema(id: string): PluginMeta | undefined {
  return OFFICIAL_SCHEMAS.find((m) => m.id === id);
}
