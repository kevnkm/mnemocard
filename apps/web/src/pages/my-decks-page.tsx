import { useMemo } from 'react';
import { Link } from 'react-router';
import { Plus } from 'lucide-react';
import { isOwnedDeck, resolveDeckColor } from '@mnemocard/core';

import { Footer } from '@/components/footer';
import { Navbar } from '@/components/navbar';
import { useI18n } from '@/i18n';
import { useWebStore } from '@/lib/local-store';

/** Decks the current user created, newest edits first. */
export default function MyDecksPage() {
  const { t } = useI18n();
  const { decks, currentUid, libraryStatus } = useWebStore();

  const myDecks = useMemo(
    () =>
      decks
        .filter((d) => isOwnedDeck(d, currentUid))
        .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')),
    [decks, currentUid]
  );

  return (
    <div className="min-h-dvh flex flex-col bg-background text-foreground">
      <Navbar />

      <main className="max-w-5xl w-full mx-auto px-4 sm:px-6 pt-8 pb-16 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
          <div className="space-y-1 min-w-0">
            <h1 className="text-xl font-semibold">{t('my_decks.title')}</h1>
            <p className="text-sm text-muted-foreground">{t('my_decks.subtitle')}</p>
          </div>
          <Link
            to="/create"
            className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium flex items-center gap-1.5 shrink-0"
          >
            <Plus className="w-4 h-4" /> {t('home.new_deck')}
          </Link>
        </div>

        {libraryStatus === 'loading' ? (
          <div aria-busy="true" className="w-full border-y border-border animate-pulse">
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className="flex items-center gap-3 py-3 border-b border-border last:border-b-0">
                <div className="w-9 h-9 rounded-md bg-muted shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3.5 w-1/3 rounded bg-muted" />
                  <div className="h-3 w-24 rounded bg-muted" />
                </div>
              </div>
            ))}
          </div>
        ) : myDecks.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('my_decks.empty')}</p>
        ) : (
          <ul className="w-full border-y border-border divide-y divide-border">
            {myDecks.map((deck) => {
              const color = resolveDeckColor(deck.color);
              return (
                <li key={deck.id} className="flex items-center gap-2 sm:gap-3 py-3">
                  <Link
                    to={`/deck/${deck.id}`}
                    className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 group"
                  >
                    <div
                      style={{ backgroundColor: `${color}1A` }}
                      className="w-9 h-9 rounded-md flex items-center justify-center text-lg shrink-0"
                    >
                      {deck.icon || '📚'}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate group-hover:underline">
                        {deck.title}
                      </div>
                      <div className="text-xs text-muted-foreground truncate">
                        {t('common.cards_count', { count: deck.cards.length })}
                      </div>
                    </div>
                  </Link>

                  <div className="flex items-center gap-0.5 sm:gap-1 shrink-0 text-xs font-medium">
                    <Link
                      to={`/study/${deck.id}`}
                      className="h-8 px-2 sm:px-3 rounded-md flex items-center hover:bg-muted"
                    >
                      {t('common.study')}
                    </Link>
                    <Link
                      to={`/editor/${deck.id}`}
                      className="h-8 px-2 sm:px-3 rounded-md flex items-center text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      {t('common.edit')}
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </main>

      <Footer />
    </div>
  );
}
