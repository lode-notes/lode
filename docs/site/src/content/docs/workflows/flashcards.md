---
title: Markdown flashcards
description: Make flashcards from Markdown notes and review them with spaced repetition.
sidebar:
  label: Flashcard Review
---

**Platforms:** Windows, Linux, macOS, Android, and iPhone.

Install and enable [Flashcard Review](https://github.com/lode-notes/official-plugins/tree/main/lode-flashcards) for a local project. Find published releases under **Settings → Official plugins → Browse official**. To test a local build, use **Community plugins → Install from file**. Existing cards, review history, and project review preferences carry over.

Put the cursor on a line and run **Turn line into flashcard**. A line written as `Question :: Answer` fills both fields. Run the same command to edit a card.

## Review cards that are due

Search the palette for **Review flashcards** and a tag to start a review for notes with that tag. You can change the filter with **Review tag** in the review dialog.

Run **Review flashcards**, reveal the answer, and rate your recall. **Again** queues it for ten minutes later. **Hard**, **Good**, and **Easy** schedule progressively longer intervals. An empty queue shows the next due time. Set daily limits and the scheduling preset in the plugin’s settings.

In Flashcard Review 0.3.0 and later, set **Daily time budget (minutes)** to limit scheduled review across all tags in the project. Use `0` for unlimited time. Time counts when you rate a card, including time spent thinking before revealing the answer. You can finish the current card before the time limit takes effect. **Practice by tag** is still available and does not spend the budget.

If you choose the wrong rating, select **Undo last rating** before closing the review dialog. It restores the previous schedule and refunds that rating’s time and daily count.

In Review settings, choose **Oldest due first**, **New cards first**, or **Note order**. Turn off **Show next-review intervals on rating buttons** to rate without scheduling hints.

## Where cards and review progress live

Cards and their IDs live in Markdown. Review history stays in the local app profile per project. Renaming a note preserves its schedule.
