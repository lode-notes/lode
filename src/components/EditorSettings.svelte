<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { newFootnotePlacements, normalizeNewFootnotePlacement, type NewFootnotePlacement } from '../lib/footnote-placement';
  import type { OrderedListSettings as OrderedListPreferences } from '../lib/ordered-list-style';
  import OrderedListSettings from './OrderedListSettings.svelte';
  import { settingsSwitch } from './SettingsSwitch.svelte';

  let {
    rememberFoldedSections, onrememberfoldedsections,
    showPasteOptions, autoCloseMarkdown, orderedLists, newFootnotePlacement, showFootnotePrompt, markdownLint,
    onpasteoptions, onautoclosemarkdown, onorderedlists, onfootnoteplacement, onfootnoteprompt, onmarkdownlint, ondateformats,
  }: {
    showPasteOptions: boolean;
    autoCloseMarkdown: boolean;
    rememberFoldedSections: boolean;
    onrememberfoldedsections: (checked: boolean) => void;
    orderedLists: OrderedListPreferences;
    newFootnotePlacement: NewFootnotePlacement;
    showFootnotePrompt: boolean;
    markdownLint: boolean;
    onpasteoptions: (checked: boolean) => void;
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
  <OrderedListSettings settings={orderedLists} onchange={onorderedlists} />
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
