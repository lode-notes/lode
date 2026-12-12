<script lang="ts">
  import { onMount } from 'svelte';
  import { flashcardEdit, flashcardFieldLimit } from './cards';
  import type { FlashcardDraft } from './cards';

  let { draft, onapply }: { draft: FlashcardDraft; onapply: (edit: ReturnType<typeof flashcardEdit>) => boolean } = $props();
  let question = $state('');
  let answer = $state('');
  let questionInput: HTMLInputElement;
  let answerInput: HTMLInputElement;
  let error = $state('');

  onMount(() => {
    ({ question, answer } = draft);
    (question && !answer ? answerInput : questionInput).focus();
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    error = '';
    try {
      if (!onapply(flashcardEdit(draft, { question, answer }))) error = 'The note changed. Reopen the flashcard editor and try again.';
    } catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }
</script>

<form class="modal-form" onsubmit={submit}>
  <label>Question <input bind:this={questionInput} bind:value={question} maxlength={flashcardFieldLimit} required /></label>
  <label>Answer <input bind:this={answerInput} bind:value={answer} maxlength={flashcardFieldLimit} required /></label>
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  <button class="primary" type="submit" disabled={!question.trim() || !answer.trim()}>Save flashcard</button>
</form>
