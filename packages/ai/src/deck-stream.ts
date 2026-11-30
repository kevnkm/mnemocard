/** What a deck reply holds so far, read from its streamed text. */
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

const CURRENT_TERM = /"content"\s*:\s*\[\s*("(?:[^"\\]|\\.)*")/;

function decodeString(literal: string): string | undefined {
  try {
    const value: unknown = JSON.parse(literal);
    return typeof value === 'string' ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads a deck reply that is still streaming: `{"title": …, "cards": [{…}, {…`.
 * Starts at the first `{`, so fences or prose before the object are skipped, and
 * tracks strings so braces and quotes inside values don't end a card early.
 */
export function scanDeckStream(text: string): DeckStreamScan {
  const scan: DeckStreamScan = { cards: [], fields: {}, inCards: false };
  const start = text.indexOf('{');
  if (start === -1) return scan;

  let depth = 0;
  let inString = false;
  let escaped = false;
  let stringStart = -1;
  /** At depth 1, whether the next string is a key rather than a value. */
  let expectKey = false;
  let key: string | undefined;
  /** Depth inside the top-level cards array, or -1 outside it. */
  let cardsDepth = -1;
  /** Where the card being written starts, or -1 between cards. */
  let cardStart = -1;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') {
        inString = false;
        if (depth === 1) {
          const value = decodeString(text.slice(stringStart, i + 1));
          if (expectKey) key = value;
          else if (key !== undefined && value !== undefined) scan.fields[key] = value;
        }
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      stringStart = i;
    } else if (ch === '{' || ch === '[') {
      if (ch === '{' && depth === cardsDepth) cardStart = i;
      if (ch === '[' && depth === 1 && !expectKey && key === 'cards') {
        cardsDepth = 2;
        scan.inCards = true;
      }
      depth++;
      if (depth === 1) expectKey = true;
    } else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) break;
      if (ch === '}' && depth === cardsDepth && cardStart !== -1) {
        try {
          scan.cards.push(JSON.parse(text.slice(cardStart, i + 1)));
        } catch {
          // A card that isn't valid JSON is left out, as the final parse would fail on it.
        }
        cardStart = -1;
      }
      if (depth < cardsDepth) cardsDepth = -1;
    } else if (depth === 1 && ch === ',') {
      expectKey = true;
    } else if (depth === 1 && ch === ':') {
      expectKey = false;
    }
  }

  if (cardStart !== -1) {
    const match = CURRENT_TERM.exec(text.slice(cardStart));
    const term = match ? decodeString(match[1]!)?.trim() : undefined;
    if (term) scan.currentTerm = term;
  }
  return scan;
}

/** The last `**heading**` in a thought summary, trimmed; undefined when there is none. */
export function latestThoughtHeading(summary: string): string | undefined {
  const headings = [...summary.matchAll(/\*\*([^*\n]+)\*\*/g)];
  const heading = headings.at(-1)?.[1]?.trim();
  return heading || undefined;
}
