const key = 'lode.plugin.flashcards.v1';

export const loadFlashcardTools = () => import('./flashcards/cards');
export const loadFlashcardForm = () => import('./flashcards/FlashcardForm.svelte');
export const loadFlashcardReview = () => import('./flashcards/FlashcardReview.svelte');

export function flashcardsInstalled() {
  try { return localStorage.getItem(key) === 'installed'; }
  catch { return false; }
}

export function setFlashcardsInstalled(installed: boolean) {
  if (installed) localStorage.setItem(key, 'installed');
  else localStorage.removeItem(key);
}
