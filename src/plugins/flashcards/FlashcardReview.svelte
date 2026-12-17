<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { noteTitle } from '../../lib/paths';
  import { templateDate } from '../../lib/templates';
  import { defaultFlashcards } from '../../lib/built-in-settings';
  import type { FlashcardSettings } from '../../lib/built-in-settings';
  import type { Workspace } from '../../lib/workspace.svelte';
  import { FlashcardIndex } from './cards';
  import type { Flashcard } from './cards';
  import { loadReviews, recordReview, reviewActivity } from './reviews';
  import { dueFlashcards, intervalLabel, ratings, reviewInterval } from './schedule';
  import type { Rating, Review } from './schedule';

  let { model, project, initialTag, settings = defaultFlashcards, onopen }: {
    model: Workspace; project: string | null; initialTag?: string; onopen: (card: Flashcard) => void;
    settings?: FlashcardSettings;
  } = $props();
  const index = new FlashcardIndex();
  const time = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const deck = $derived(index.read(model.searchCorpus));
  let tag = $state(untrack(() => initialTag ?? ''));
  const tags = $derived([...model.tagIndex].sort(([, a], [, b]) => a.name.localeCompare(b.name)));
  const cards = $derived.by(() => {
    if (!tag) return deck.cards;
    const paths = new Set(model.tagIndex.get(tag)?.paths);
    return deck.cards.filter((card) => paths.has(card.path));
  });
  let reviews = $state.raw(new Map<string, Review>());
  let now = $state(Date.now());
  let activity = $state.raw({ day: '', fresh: 0, repeat: 0 });
  const today = $derived(templateDate(new Date(now)));
  let loading = $state(true);
  let ready = $state(false);
  let saving = $state(false);
  let error = $state('');
  let notice = $state('');
  let revealed = $state.raw<Flashcard>();
  let revealButton = $state<HTMLButtonElement>();
  let gradeButtons = $state<HTMLDivElement>();
  let mounted = false;

  const allDue = $derived(dueFlashcards(cards, reviews, now));
  const due = $derived.by(() => {
    let fresh = activity.day === today ? activity.fresh : 0;
    let repeat = activity.day === today ? activity.repeat : 0;
    return allDue.filter(({ id }) => reviews.has(id)
      ? !settings.reviewLimit || repeat++ < settings.reviewLimit : !settings.newLimit || fresh++ < settings.newLimit);
  });
  const card = $derived(due.find(({ id }) => id === revealed?.id) ?? due[0]);
  const showingAnswer = $derived(Boolean(card && revealed?.id === card.id && revealed.question === card.question && revealed.answer === card.answer));
  const nextDue = $derived.by(() => {
    let earliest = Infinity;
    for (const { id } of cards) {
      const review = reviews.get(id);
      if (review && review.dueAt > now) earliest = Math.min(earliest, review.dueAt);
    }
    return earliest;
  });

  function updateClock() { now = Date.now(); }

  $effect(() => {
    const day = today;
    const current = project;
    let active = true;
    void reviewActivity(current, day).then((counts) => {
      if (active) activity = { day, ...counts };
    }).catch(() => {});
    return () => { active = false; };
  });

  async function load() {
    loading = true;
    error = '';
    try {
      const saved = await loadReviews(project);
      if (!mounted) return;
      reviews = saved;
      updateClock();
      ready = true;
    } catch { if (mounted) error = 'Could not read saved reviews.'; }
    finally { if (mounted) loading = false; }
  }

  onMount(() => {
    mounted = true;
    void load();
    const timer = setInterval(updateClock, 15_000);
    return () => { mounted = false; clearInterval(timer); };
  });

  async function reveal() {
    if (!card) return;
    revealed = card;
    notice = '';
    await tick();
    gradeButtons?.querySelector('button')?.focus();
  }

  async function grade(rating: Rating) {
    if (!card || !showingAnswer || saving) return;
    const { id } = card;
    saving = true;
    error = '';
    notice = '';
    try {
      const result = await recordReview(project, id, reviews.get(id)?.reviews ?? 0, rating, Date.now(), settings);
      if (!mounted) return;
      const updated = new Map(reviews);
      if (result.review) updated.set(id, result.review);
      else updated.delete(id);
      reviews = updated;
      activity = { day: result.day, fresh: result.activity.fresh, repeat: result.activity.repeat };
      revealed = undefined;
      updateClock();
      if (!result.saved) notice = result.limited ? 'You reached today’s limit.' : 'The card schedule changed in another window.';
    } catch { if (mounted) error = 'Could not save the review. Try rating this card again.'; }
    finally { if (mounted) saving = false; }
    await tick();
    revealButton?.focus();
  }
</script>

<svelte:window onfocus={updateClock} />

<div class="modal-form review">
  {#if loading}
    <p role="status">Loading review schedule…</p>
  {:else if !ready}
    <p class="modal-error" role="alert">{error}</p>
    <button class="secondary" onclick={load}>Retry</button>
  {:else}
    <label for="flashcard-tag">Review tag</label>
    <select id="flashcard-tag" bind:value={tag} disabled={saving} onchange={() => { revealed = undefined; notice = ''; }}>
      <option value="">All tags</option>
      {#each tags as [key, { name }] (key)}<option value={key}>#{name}</option>{/each}
    </select>
    <p class="muted" role="status">{due.length} due · {cards.length} {cards.length === 1 ? 'card' : 'cards'}{model.indexing ? ' · Indexing notes…' : ''}</p>
    {#if deck.conflicts}
      <p class="muted">{deck.conflicts} {deck.conflicts === 1 ? 'card ID has' : 'card IDs have'} conflicting copies. Remove the copied marker to save a separate card.</p>
    {/if}
    {#if notice}<p role="status">{notice}</p>{/if}
    {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
    {#if card}
      <article class="flashcard" aria-label="Current flashcard">
        <h3>{card.question}</h3>
        {#if showingAnswer}<p class="answer">{card.answer}</p>{/if}
      </article>
      {#if showingAnswer}
        <div class="grades" role="group" aria-label="Rate your recall" bind:this={gradeButtons}>
          {#each ratings as rating (rating)}
            <button type="button" class:primary={rating === 'Good'} class:secondary={rating !== 'Good'} disabled={saving} onclick={() => grade(rating)}>
              {rating} <small>{intervalLabel(reviewInterval(rating, reviews.get(card.id)?.interval, settings.preset))}</small>
            </button>
          {/each}
        </div>
      {:else}
        <button class="primary" type="button" bind:this={revealButton} onclick={reveal}>Reveal answer</button>
      {/if}
      <button class="source muted" type="button" disabled={saving} title={card.path} onclick={() => onopen(card)}>Open {noteTitle(card.path)}</button>
    {:else if !model.indexing && !deck.cards.length}
      <p>On a note line, run <strong>Turn line into flashcard</strong>.</p>
    {:else if allDue.length}
      <p>You reached today’s limit. More cards will be available tomorrow.</p>
    {:else if Number.isFinite(nextDue)}
      <p>No cards are due. Next review {time.format(nextDue)}.</p>
    {/if}
  {/if}
</div>

<style>
  .flashcard { border: 1px solid var(--line); border-radius: var(--lode-control-radius); padding: 16px; overflow-wrap: anywhere; }
  h3 { margin: 0; font-size: 1.15rem; }
  .flashcard .answer { border-top: 1px solid var(--line); margin-top: 12px; padding-top: 12px; }
  .grades { display: grid; grid-template-columns: repeat(auto-fit, minmax(5rem, 1fr)); gap: 6px; }
  .grades button { display: grid; justify-self: stretch; justify-items: center; gap: 2px; }
  .grades small { font-size: .75rem; }
  .source { max-width: 100%; overflow-wrap: anywhere; text-align: start; }
  .source:hover { text-decoration: underline; }
</style>
