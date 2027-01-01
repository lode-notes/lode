<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { saveTableNavigation, tableMoves, tableNavigation } from '../lib/table-navigation';
  let navigation = $state(tableNavigation());
  const navigationKeys = ['Enter', 'Tab'] as const;
  import { newFootnotePlacements, normalizeNewFootnotePlacement, type NewFootnotePlacement } from '../lib/footnote-placement';
  import type { OrderedListSettings as OrderedListPreferences } from '../lib/ordered-list-style';
  import OrderedListSettings from './OrderedListSettings.svelte';
  import { settingsSwitch } from './SettingsSwitch.svelte';
  import { imageAlignments, normalizeImageAlignment, type ImageAlignment } from '../lib/image-alignment';

  let {
    rememberFoldedSections, onrememberfoldedsections,
    showPasteOptions, autoCloseMarkdown, orderedLists, newFootnotePlacement, showFootnotePrompt, markdownLint, imageAlignment, onimagealignment,
    onpasteoptions, previewTablePastes, onpreviewtablepastes, namePastedImages, onnamepastedimages, onautoclosemarkdown, onorderedlists, onfootnoteplacement, onfootnoteprompt, onmarkdownlint, ondateformats,
  }: {
    showPasteOptions: boolean;
    autoCloseMarkdown: boolean;
    rememberFoldedSections: boolean;
    onrememberfoldedsections: (checked: boolean) => void;
    orderedLists: OrderedListPreferences;
    newFootnotePlacement: NewFootnotePlacement;
    showFootnotePrompt: boolean;
    markdownLint: boolean;
    imageAlignment: ImageAlignment;
    onimagealignment: (alignment: ImageAlignment) => void;
    onpasteoptions: (checked: boolean) => void;
    previewTablePastes: boolean;
    onpreviewtablepastes: (checked: boolean) => void;
    namePastedImages: boolean;
    onnamepastedimages: (checked: boolean) => void;
    onautoclosemarkdown: (checked: boolean) => void;
    onorderedlists: (settings: OrderedListPreferences) => void;
    onfootnoteplacement: (placement: NewFootnotePlacement) => void;
    onfootnoteprompt: (checked: boolean) => void;
    onmarkdownlint: () => void;
    ondateformats: (trigger: HTMLButtonElement) => void;
  } = $props();
</script>

<fieldset class="palette-group">
  <legend>{t('Editor')}</legend>
  {@render settingsSwitch({
    id: 'remember-folded-sections', label: t('Remember folded sections'), checked: rememberFoldedSections,
    description: t('Restore collapsed sections when you reopen a note in the editor.'),
    onchange: onrememberfoldedsections,
  })}
  {@render settingsSwitch({
    id: 'auto-close-markdown', label: t('Auto-close Markdown pairs'), checked: autoCloseMarkdown,
    description: t('Insert matching brackets, quotes, Markdown formatting markers, and code fences as you type.'),
    onchange: onautoclosemarkdown,
  })}
  {@render settingsSwitch({
    id: 'paste-options-setting', label: t('Show paste options'), checked: showPasteOptions,
    descriptionId: 'paste-options-description', description: t('Offer alternate formats next to what you just pasted.'),
    onchange: onpasteoptions,
  })}
  {@render settingsSwitch({
    id: 'preview-table-pastes', label: t('Preview table pastes'), checked: previewTablePastes,
    description: t('Review changes before pasting a grid into a Markdown table.'),
    onchange: onpreviewtablepastes,
  })}
  {#each navigationKeys as key}
    <div class="settings-row">
      <label for={'table-' + key}>{key === 'Enter' ? t('Enter in table cells') : t('Tab in table cells')}</label>
      <select id={'table-' + key} value={navigation[key]} onchange={event => {
        navigation[key] = tableMoves[event.currentTarget.selectedIndex];
        saveTableNavigation(navigation);
      }}>
        <option value="down">{t('Move down')}</option>
        <option value="right">{t('Move right')}</option>
        <option value="stay">{t('Select current cell')}</option>
        <option value="leave">{t('Leave table')}</option>
      </select>
    </div>
  {/each}
  {@render settingsSwitch({
    id: 'table-append', label: t('Add a row when moving past the end of a table'), checked: navigation.append,
    description: t('Use Alt+Enter to insert a line break inside a cell.'),
    onchange: enabled => { navigation.append = enabled; saveTableNavigation(navigation); },
  })}
  {@render settingsSwitch({
    id: 'name-pasted-images', label: t('Name pasted images before saving'), checked: namePastedImages,
    description: t('Preview a single pasted image and choose its file name before saving it as an attachment.'),
    onchange: onnamepastedimages,
  })}
  <OrderedListSettings settings={orderedLists} onchange={onorderedlists} />
  <div class="settings-row">
    <label for="default-image-alignment">{t('Default image alignment')}</label>
    <select id="default-image-alignment" value={imageAlignment} onchange={(event) => onimagealignment(normalizeImageAlignment(event.currentTarget.value))}>
      {#each imageAlignments as alignment (alignment)}
        <option value={alignment}>{alignment === 'left' ? t('Left') : alignment === 'right' ? t('Right') : t('Center')}</option>
      {/each}
    </select>
  </div>
  <div class="settings-row">
    <div>
      <label for="new-footnote-placement">{t('New footnote placement')}</label>
      <p id="new-footnote-placement-description" class="muted setting-description">{t('Where to put new definitions when the note has no footnote placement of its own.')}</p>
    </div>
    <select id="new-footnote-placement" value={newFootnotePlacement} aria-describedby="new-footnote-placement-description" onchange={(event) => onfootnoteplacement(normalizeNewFootnotePlacement(event.currentTarget.value))}>
      {#each newFootnotePlacements as placement (placement)}
        <option value={placement}>{placement === 'document' ? t('End of note') : placement === 'h1' ? t('End of Heading 1 section') : t('End of current heading section')}</option>
      {/each}
    </select>
  </div>
  {@render settingsSwitch({
    id: 'footnote-prompt', label: t('Show footnote editing prompt'), checked: showFootnotePrompt,
    description: t('Offer to jump to the definition after typing a new footnote reference in Live Preview.'),
    onchange: onfootnoteprompt,
  })}
  {@render settingsSwitch({
    id: 'markdown-lint', label: t('Markdown linting'), checked: markdownLint,
    description: t('Off by default. Flags skipped heading levels, mixed bullet markers, and trailing whitespace as you write.'),
    onchange: onmarkdownlint,
  })}
  <div class="settings-row settings-group-row">
    <div><strong>{t('Date and time formats')}</strong><p class="muted setting-description">{t('Set the formats used by the editor’s date and time insertion commands.')}</p></div>
    <button id="configure-date-formats" class="secondary"
      onclick={(event) => ondateformats(event.currentTarget)}>{t('Configure date and time formats')}</button>
  </div>
</fieldset>
