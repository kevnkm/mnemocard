# Streaming Deck Generation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** While a deck generates on web, show a status line that follows the run and add each finished card to the table as soon as the model finishes it.

**Architecture:** A pure scanner in `packages/ai` reads the streamed JSON and finds finished cards. `generateDeck` in `packages/ai/src/web.ts` runs that scanner on every chunk and reports stages and checked cards through two new handlers. The web editor appends the streamed rows, shows a placeholder row and status text, and at the end appends only the cards it hasn't streamed yet.

**Tech Stack:** TypeScript, Vitest, React 19, Firebase AI Logic (`generateContentStream`).

**Spec:** `docs/superpowers/specs/2026-11-30-streaming-deck-generation-design.md`

## Global Constraints

- Web only; iOS and Android are untouched.
- Every new UI string goes in all five locales: `apps/web/src/i18n/locales/{en,es,fr,ja,ko}.json`.
- Streamed cards must be exactly the first cards of the final result (same per-card checks as `normalizeGeneratedDeck`).
- Never overwrite a streamed row after it's added.
- Retry (`DECK_ATTEMPTS = 2`) only when a reply yields no usable cards.
- No co-author trailers in commits.
- Commit steps run only if the user asks for commits: `main` has unrelated uncommitted work.

## Review Focus

1. A card value containing `}`, `]`, `{` or an escaped quote (`"say \"hi\" }"`) must not end the card early. The test goes in Task 1.
2. A reply wrapped in ```` ```json ```` fences or preceded by prose still streams its cards. The test goes in Task 1.
3. A streamed card that fails the checks (e.g. a Korean definition column holding English) never reaches `onCards`, and the streamed cards still equal the start of the final result. The test goes in Task 2.
4. A reply cut off in the middle of card 3 keeps cards 1–2 and makes no second request. The test goes in Task 2.
5. The model writes more cards than asked: the status never says "card 6 of 5". The test goes in Task 2.

---

### Task 1: Stream scanner

**Files:**
- Create: `packages/ai/src/deck-stream.ts`
- Create: `packages/ai/src/deck-stream.test.ts`
- Modify: `packages/ai/src/index.ts` (add `export * from './deck-stream';`)

**Interfaces:**
- Produces:
  ```ts
  export interface DeckStreamScan {
    /** Cards whose closing brace has arrived, as parsed JSON. */
    cards: unknown[];
    /** Top-level string fields seen so far (title, description, category, subject). */
    fields: Record<string, string>;
    /** Whether the top-level "cards" array has started. */
    inCards: boolean;
    /** The first content entry of the card being written, once its closing quote arrived. */
    currentTerm?: string;
  }
  export function scanDeckStream(text: string): DeckStreamScan;
  /** The last `**heading**` in a thought summary, trimmed; undefined when there is none. */
  export function latestThoughtHeading(summary: string): string | undefined;
  ```

- [ ] **Step 1: Write the failing tests** in `deck-stream.test.ts`:
  - `finds finished cards and the term being written`: text `{"title":"Music","cards":[{"content":["tempo","speed"]},{"content":["pitch","hei` → `cards` equals `[{content:['tempo','speed']}]`, `fields` equals `{title:'Music'}`, `inCards` true, `currentTerm` `'pitch'`.
  - `has no cards before the array starts`: `{"title":"Mus` → `cards` `[]`, `inCards` false, `fields` `{}`.
  - `is not fooled by braces and quotes inside values` (Review Focus 1): `{"cards":[{"content":["a } ] {","say \"hi\" }"]},{"content":["b"` → one card with content `['a } ] {', 'say "hi" }']`, `currentTerm` `'b'`.
  - `skips fences and prose before the object` (Review Focus 2): ```` Sure!\n```json\n{"cards":[{"content":["x","y"]}]}\n``` ```` → one card.
  - `ignores a "cards" key that isn't top level`: `{"meta":{"cards":[{"content":["no","no"]}]},"cards":[` → `cards` `[]`, `inCards` true.
  - `latestThoughtHeading`: `'**Scoping**\n\ntext\n\n**Picking core terms**\n\nmore'` → `'Picking core terms'`; `'no heading here'` → `undefined`.

- [ ] **Step 2: Run them to make sure they fail**

  Run: `cd packages/ai && npx vitest run src/deck-stream.test.ts`
  Expected: FAIL, `scanDeckStream is not a function` (module missing).

- [ ] **Step 3: Implement `scanDeckStream` and `latestThoughtHeading`**

  One pass over the characters, starting at the first `{`:
  - Track `depth`, `inString`, `escaped`.
  - At depth 1, track whether the next string is a key (true after `{` or `,`, false after `:`). A string closing at depth 1 is either the current key or, if a value, goes into `fields[key]` (decode the literal with `JSON.parse`).
  - A `[` at depth 1 while the key is `cards` sets `cardsDepth` to the depth after it and sets `inCards`.
  - A `{` at `depth === cardsDepth` records `cardStart`. A `}` that brings depth back to `cardsDepth` slices `cardStart..i`, runs `JSON.parse` (skip it if that throws), and pushes the result.
  - After the loop, if a card is still open, take `currentTerm` from its text with `/"content"\s*:\s*\[\s*("(?:[^"\\]|\\.)*")/` and decode that string literal.

  `latestThoughtHeading`: take the last match of `/\*\*([^*\n]+)\*\*/g`, trim it, and return undefined if it's empty.

- [ ] **Step 4: Run the tests and make sure they pass**

  Run: `cd packages/ai && npx vitest run src/deck-stream.test.ts`
  Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

  `git add packages/ai/src/deck-stream.ts packages/ai/src/deck-stream.test.ts packages/ai/src/index.ts && git commit -m "Add a scanner for finished cards in a streamed deck reply"`

---

### Task 2: Stream stages and cards from `generateDeck`, keep cards from broken replies

**Files:**
- Modify: `packages/ai/src/types.ts` (new types; `HybridAIClient.generateDeck` options type)
- Modify: `packages/ai/src/web.ts` (`runStructuredPrompt`, `generateDeck`)
- Test: `packages/ai/src/web.test.ts`

**Interfaces:**
- Consumes: `scanDeckStream`, `latestThoughtHeading` (Task 1); `normalizeGeneratedDeck`, `InvalidModelReplyError`, `extractJsonObject` (`prompts.ts`).
- Produces (in `types.ts`):
  ```ts
  export type GenerateDeckStage =
    | { stage: 'starting' }
    | { stage: 'thinking'; heading?: string }
    | { stage: 'writing_details' }
    | { stage: 'writing_card'; index: number; total: number; term?: string }
    | { stage: 'retrying' };

  export interface GenerateDeckHandlers extends GenerateStreamHandlers {
    onStage?: (stage: GenerateDeckStage) => void;
    /** Cards finished since the last call, checked the same way as the final result. */
    onCards?: (cards: GeneratedCardDraft[]) => void;
  }
  // HybridAIClient.generateDeck(input: GenerateDeckInput, options?: GenerateDeckHandlers)
  ```
  The final `result.data.cards` starts with every card passed to `onCards`, in order.

- [ ] **Step 1: Write the failing tests** in `web.test.ts` (reuse `createFakeStream`, splitting one reply over several chunks):
  - `streams finished cards and stages as the reply arrives`: three chunks `{"title":"T","cards":[{"content":["tempo","speed"]},` / `{"content":["pitch","height"]},{"content":["ti` / `mbre","colour"]}]}`, `cardCount: 3`. Expect `onCards` calls `[[tempo]], [[pitch]], [[timbre]]` (by content), stages to include `{stage:'starting'}`, `{stage:'writing_card', index:2, total:3}` and `{stage:'writing_card', index:3, total:3, term:'timbre'}`, and `result.data.cards` to deep-equal the concatenated `onCards` output.
  - `reports the thinking heading`: a thought part `**Picking core terms**\n\n…`, then the response. Expect `{stage:'thinking', heading:'Picking core terms'}`.
  - `never streams a card that fails the checks` (Review Focus 3): fields `term (en)`, `definition (ko)`; reply cards `["apple","사과"]`, `["pear","a pear"]`. Expect `onCards` to have received both (pear with `''` as its definition, exactly as the final result), and `result.data.cards` to equal the streamed cards. Second case: reply cards `["사과",""]` then `["plum","자두"]`. The first has every cell empty after the checks and is never streamed; only plum reaches `onCards` and the result.
  - `keeps finished cards when the reply breaks off` (Review Focus 4): one reply `{"title":"T","cards":[{"content":["a","b"]},{"content":["c","d"]},{"content":["e"` with `cardCount: 3`. Expect 1 request, `result.data.cards.length === 2`, `result.data.title === 'T'`.
  - `caps the card number at the count asked for` (Review Focus 5): `cardCount: 1`, reply with 2 cards plus an open third. No stage has `index > 1`.
  - `announces a retry`: first reply `not json`, second a good deck. Expect `{stage:'retrying'}` between the two `{stage:'starting'}` stages.
  - Update the existing `asks again when a deck reply is not valid JSON` test: a truncated reply with no finished card still retries (keep `'{"title":"T","cards":[{"content":["tempo"'`).

- [ ] **Step 2: Run them to make sure they fail**

  Run: `cd packages/ai && npx vitest run src/web.test.ts`
  Expected: the new tests FAIL (no stages or cards are reported; the truncated reply retries).

- [ ] **Step 3: Implement**
  - Split `runStructuredPrompt` into `streamPrompt(...)`, which returns `{ rawText, telemetry }`, and a parsing wrapper that `fillFields` and `evaluateRecall` keep using (same behavior as today).
  - In `generateDeck`, for each attempt:
    - Emit `starting`. Wrap `onThought` to also emit `thinking` with the result of `latestThoughtHeading`.
    - Wrap `onResponseChunk` to run `scanDeckStream`. Emit `writing_details` until `inCards` is true, then `writing_card` with `index = Math.min(cards.length + 1, input.cardCount)`, `total = input.cardCount` and `term = currentTerm`.
    - Raw cards past the last count go through `normalizeGeneratedDeck({ cards: newRaw }, input).cards`, which is passed to `onCards` when non-empty.
  - After the stream, parse with `extractJsonObject`. If that fails, rebuild with `normalizeGeneratedDeck({ ...scan.fields, cards: scan.cards }, input)` from a final scan of `rawText`. Return when there are usable cards; otherwise emit `retrying` (when attempts remain) and loop.
  - Always forward the caller's own `onThought` and `onResponseChunk`.

- [ ] **Step 4: Run the tests and make sure they pass**

  Run: `cd packages/ai && npx vitest run && npx tsc --noEmit`
  Expected: all tests PASS, no type errors.

- [ ] **Step 5: Commit**

  `git add packages/ai/src && git commit -m "Stream deck generation stages and finished cards, keep cards from broken replies"`

---

### Task 3: Editor shows streamed rows, a placeholder row and stage text

**Files:**
- Modify: `apps/web/src/pages/editor-page.tsx` (`handleGenerate`, generate button and panel status, card table)
- Modify: `apps/web/src/i18n/locales/{en,es,fr,ja,ko}.json`

**Interfaces:**
- Consumes: `GenerateDeckStage`, `GenerateDeckHandlers.onStage`, `onCards` (Task 2).

- [ ] **Step 1: Strings.** Add these to `editor` in every locale, and remove `preparing_thoughts` and `generating_cards`, which become unused. Keep `thinking`, which fill still uses.

  | key | en | es | fr | ja | ko |
  |---|---|---|---|---|---|
  | `gen_starting` | Getting the model ready… | Preparando el modelo… | Préparation du modèle… | モデルを準備中… | 모델 준비 중… |
  | `gen_writing_details` | Writing the title… | Escribiendo el título… | Rédaction du titre… | タイトルを作成中… | 제목 작성 중… |
  | `gen_writing_card` | Writing card {{index}} of {{total}} | Escribiendo tarjeta {{index}} de {{total}} | Rédaction de la carte {{index}} sur {{total}} | カード {{index}}/{{total}} を作成中 | 카드 {{index}}/{{total}} 작성 중 |
  | `gen_writing_card_term` | Writing card {{index}} of {{total}} · {{term}} | Escribiendo tarjeta {{index}} de {{total}} · {{term}} | Rédaction de la carte {{index}} sur {{total}} · {{term}} | カード {{index}}/{{total}} を作成中 · {{term}} | 카드 {{index}}/{{total}} 작성 중 · {{term}} |
  | `gen_retrying` | That reply didn't work — trying again… | La respuesta falló; reintentando… | La réponse a échoué ; nouvel essai… | 応答が無効だったため再試行中… | 응답이 잘못되어 다시 시도 중… |

- [ ] **Step 2: Status text.** Replace the `finalResponse` and `thoughtSummary` checks for the button and panel header with a `genStage: GenerateDeckStage | null` state and one `stageText(stage)` helper:
  - `thinking` with a heading → `` `${heading}…` ``; `thinking` without one → `t('editor.thinking')`.
  - `writing_card` → `gen_writing_card_term` when `term` is set, else `gen_writing_card`.
  - A `null` stage while busy → `gen_starting`.
  - The thought panel's expand and collapse behavior stays.

- [ ] **Step 3: Streamed rows.** Move the per-card mapping (field order, mnemonic fallback) into `toDraftRow(card: GeneratedCardDraft, n: number): DraftCard`, with ids unique per run and card.
  - `onCards`: append the rows. On the first batch, also drop blank rows, as the current completion path does.
  - On completion: append only `draft.cards.slice(streamedCount)`. The blank-row drop happens here instead if nothing streamed.
  - Title, description, category and subject handling and the blank-column notice stay as they are, using the full `draft.cards`.

- [ ] **Step 4: Placeholder row.** While `genStage?.stage === 'writing_card'`, render one `aria-hidden` row right after the card `SortableContext`, using the same `gridCols` grid:
  - An empty first and last cell.
  - Per field, a `h-10 rounded-md bg-muted/50 animate-pulse` block.
  - The main-term cell shows `stage.term` in `ai-shimmer-text` when it's set.

- [ ] **Step 5: Verify**

  Run: `cd apps/web && npx tsc -b --noEmit && npx eslint src/pages/editor-page.tsx && for f in src/i18n/locales/*.json; do node -e "JSON.parse(require('fs').readFileSync('$f','utf8'))"; done && grep -rn "preparing_thoughts\|generating_cards" src`
  Expected: no type or lint errors, every locale parses, and the grep finds nothing.

- [ ] **Step 6: Commit**

  `git add apps/web/src && git commit -m "Show streamed cards, a placeholder row and stage text while generating"`
