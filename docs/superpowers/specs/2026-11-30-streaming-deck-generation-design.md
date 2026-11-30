# Streaming deck generation (web)

## Intent

Generating cards shows only "Preparing…", "Thinking…" and "Generating cards…", and
cards appear only when the whole reply is done. Users should see what the AI is
doing, and see each card in the table as soon as the model finishes writing it.

## Goals

- A status line that follows the run: getting ready → the model's own thinking
  heading → writing the title → "Writing card 3 of 5 · Pitch" → retrying (only on a retry).
- Each finished card appears as an editable row right away, followed by a placeholder
  row for the card being written.
- A reply that breaks partway keeps its finished cards. The retry runs only when no
  card finished.

## Non-goals

- Mobile (iOS and Android don't stream yet). Planned as a follow-up.
- Changing the fill flow, which already shows "Filling 3/12 cards…".

## Anti-goals

- Rows that appear early and then change or vanish at the end.
- Overwriting edits the user makes to a streamed row while generation continues.

## Approaches

1. **Scan the streamed JSON for finished cards (picked).** The reply stays one JSON
   object with structured output on; a scanner finds each card whose closing `}` has
   arrived and runs the same per-card checks as the final result.
2. One card per line (JSON Lines). Trivial to stream, but loses the structured-output
   constraint that keeps replies valid. Rejected.
3. One request per card. Slow and costly. Rejected.

## Design

- `packages/ai`:
  - `scanDeckStream(text)` returns the finished raw cards, the top-level string fields
    seen so far (title, description, category, subject), whether the cards array has
    started, and the term of the card being written.
  - `latestThoughtHeading(summary)` returns the last `**heading**` in a thought summary.
  - `generateDeck` takes two new handlers: `onStage(stage)` and `onCards(cards)`. Cards
    are already checked by the same per-card rules as `normalizeGeneratedDeck`, so the
    streamed cards are exactly the first cards of the final result.
  - When the final reply isn't valid JSON, the deck is rebuilt from what the scanner
    found. Retry only when there are no usable cards.
- Web editor:
  - Appends streamed cards as rows (removing blank rows when the first one arrives).
    At the end it appends only the cards not streamed yet, so streamed rows are never
    overwritten.
  - Shows a placeholder row while a card is being written, with its term once known.
  - Status text comes from the stage, translated into all five languages.

## Builder's calls

- The thinking status shows the model's heading on its own ("Identifying core
  concepts…") rather than prefixed with "Thinking in the cloud:", to fit the button.
- The title and description are still filled in at the end, not while streaming.
- If the connection drops mid-stream, rows already added stay and the error shows.
