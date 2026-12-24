import { t } from './i18n.svelte';

export function localizedThemeLabel(label: string): string {
  switch (label) {
    case 'Surfaces': return t('Surfaces');
    case 'Editor': return t('Editor');
    case 'File explorer': return t('File explorer');
    case 'Tool rail': return t('Tool rail');
    case 'Right panel': return t('Right panel');
    case 'Toolbar and status': return t('Toolbar and status');
    case 'Dialogs and menus': return t('Dialogs and menus');
    case 'Input fields': return t('Input fields');
    case 'Borders': return t('Borders');
    case 'Text and accents': return t('Text and accents');
    case 'Text': return t('Text');
    case 'Secondary text': return t('Secondary text');
    case 'Accent': return t('Accent');
    case 'Text on accent': return t('Text on accent');
    case 'Hover and active items': return t('Hover and active items');
    case 'Text selection': return t('Text selection');
    case 'Links': return t('Links');
    case 'Quotes and code background': return t('Quotes and code background');
    case 'Inline code': return t('Inline code');
    case 'Warnings and broken links': return t('Warnings and broken links');
    case 'Headings': return t('Headings');
    case 'Heading 1': return t('Heading 1');
    case 'Heading 2': return t('Heading 2');
    case 'Heading 3': return t('Heading 3');
    case 'Heading 4': return t('Heading 4');
    case 'Heading 5': return t('Heading 5');
    case 'Heading 6': return t('Heading 6');
    case 'Interface font': return t('Interface font');
    case 'Note font': return t('Note font');
    case 'Heading font': return t('Heading font');
    case 'Code and source font': return t('Code and source font');
    case 'Interface size': return t('Interface size');
    case 'Note text size': return t('Note text size');
    case 'Code and source size': return t('Code and source size');
    case 'Title size': return t('Title size');
    case 'Heading size': return t('Heading size');
    case 'Note line height': return t('Note line height');
    case 'Curly quotes and apostrophes': return t('Curly quotes and apostrophes');
    case 'En and em dashes (-- and ---)': return t('En and em dashes (-- and ---)');
    case 'Ellipses (...)': return t('Ellipses (...)');
    case 'Arrows (-> and <-)': return t('Arrows (-> and <-)');
    default: return label;
  }
}