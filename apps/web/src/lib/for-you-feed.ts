import {
  buildTodayWorkspace,
  type LocalCardProgress,
  type StudyDeck,
  type TodayQueueItem,
} from '@mnemocard/core';

import type { WebReelCard } from '@/components/reel-card';

export type HomeFeedSource = 'due' | 'personal' | 'recommended';

export interface HomeFeedItem {
  feedKey: string;
  card: WebReelCard;
  deck: StudyDeck;
  source: HomeFeedSource;
}

const MAX_FEED_ITEMS = 60;
const MAX_NEW_PER_DECK = 12;
const MAX_RECOMMENDED_PER_DECK = 4;

function hasContent(card: { content: string[] }): boolean {
  return card.content.some((v) => typeof v === 'string' && v.trim().length > 0);
}

/** Round-robin across groups so one big deck doesn't dominate the feed. */
function interleave<T>(groups: T[][]): T[] {
  const out: T[] = [];
  const longest = Math.max(0, ...groups.map((g) => g.length));
  for (let i = 0; i < longest; i++) {
    for (const g of groups) {
      if (i < g.length) out.push(g[i]!);
    }
  }
  return out;
}

function fromQueue(item: TodayQueueItem, source: HomeFeedSource): HomeFeedItem {
  return {
    feedKey: `${source}:${item.queueKey}`,
    card: { ...item.card, progress: item.progress },
    deck: item.deck,
    source,
  };
}

/**
 * Local-first "For You" Home feed:
 *   1. cards due for review (learning first, then oldest due)
 *   2. new cards from your decks and decks you haven't added yet,
 *      interleaved round-robin across decks
 */
export function buildHomeFeed(
  decks: StudyDeck[],
  progressMap: Record<string, LocalCardProgress>,
  currentUid?: string | null
): HomeFeedItem[] {
  const workspace = buildTodayWorkspace({ decks, progressMap, currentUid });
  const myDeckIds = new Set(workspace.myDecks.map((s) => s.deck.id));

  const due = workspace.dueQueue.map((q) => fromQueue(q, 'due'));

  const newByDeck = new Map<string, HomeFeedItem[]>();
  for (const q of workspace.upNextQueue) {
    const list = newByDeck.get(q.deck.id) ?? [];
    if (list.length < MAX_NEW_PER_DECK) list.push(fromQueue(q, 'personal'));
    newByDeck.set(q.deck.id, list);
  }
  const personal = interleave([...newByDeck.values()]);

  const recommended = interleave(
    decks
      .filter((d) => !myDeckIds.has(d.id))
      .map((deck) =>
        deck.cards
          .filter(hasContent)
          .filter((c) => !progressMap[c.id])
          .slice(0, MAX_RECOMMENDED_PER_DECK)
          .map<HomeFeedItem>((card) => ({
            feedKey: `recommended:${deck.id}:${card.id}`,
            card,
            deck,
            source: 'recommended',
          }))
      )
  );

  return [...due, ...interleave([personal, recommended])].slice(0, MAX_FEED_ITEMS);
}
