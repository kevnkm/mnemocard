import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  ChevronDown,
  ChevronUp,
  Plus,
  RefreshCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  buildSkimFaces,
  getPreferredAudioFace,
  getSkimPullThresholds,
  Rating,
  resolvePullRating,
  resolveReleaseRating,
  SKIM_CLASSIC_ADVANCE_PX,
  SKIM_FLICK_MIN_PULL_PX,
  SKIM_FLICK_VELOCITY_PX_S,
  type LocalCardProgress,
  type SkimFace,
} from '@mnemocard/core';

import { HomeOnboarding } from '@/components/home-onboarding';
import { Navbar } from '@/components/navbar';
import { ReelCard } from '@/components/reel-card';
import { useI18n } from '@/i18n';
import { buildHomeFeed, type HomeFeedItem } from '@/lib/for-you-feed';
import {
  formatWebInterval,
  recordWebCardReview,
  updateWebPreferences,
  useWebStore,
} from '@/lib/local-store';
import { AUTO_PLAY_DELAY_MS, speakField, stopWebSpeech } from '@/lib/speech';

const TOP_RUBBER_BAND = 0.2;
const WHEEL_MIN_DELTA = 28;
const WHEEL_LOCK_MS = 420;

function getReinsertGap(remainingCount: number): number {
  return Math.min(8, Math.max(3, Math.floor(remainingCount * 0.45)));
}

function sourceReasonTag(source: HomeFeedItem['source']): string {
  switch (source) {
    case 'due':
      return 'Due';
    case 'personal':
      return 'Your deck';
    case 'recommended':
      return 'For you';
  }
}

/**
 * Home. Brand-new users (onboarding not done, nothing in their library) get the
 * onboarding walkthrough here instead of the feed; `?onboarding=1` replays it and
 * `?onboarding=customize` jumps straight to the customize steps.
 * Waits for auth + the synced profile so a user who onboarded on another device
 * isn't shown onboarding.
 */
export default function TodayPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { preferences, profileStatus, libraryStatus, decks } = useWebStore();

  // Ignore the param between finishing and the URL catching up, so it can't reopen.
  const [dismissed, setDismissed] = useState(false);
  const rawRequested = searchParams.get('onboarding');
  if (rawRequested === null && dismissed) setDismissed(false);
  const requested = dismissed ? null : rawRequested;
  const statusLoading = profileStatus === 'loading' || libraryStatus === 'loading';
  const isNewUser =
    !preferences.onboardingCompleted && !statusLoading && !decks.some((d) => d.inMyDecks);
  const shouldShow = requested !== null || isNewUser;

  // Once shown, keep onboarding up until it's finished: signing in on the last step
  // reloads the profile, which must not unmount the flow halfway through.
  const [open, setOpen] = useState(shouldShow);
  if (shouldShow && !open) setOpen(true);

  const handleDone = useCallback(() => {
    setOpen(false);
    if (searchParams.has('onboarding')) {
      setDismissed(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const showOnboarding = open;
  const waiting = !showOnboarding && !preferences.onboardingCompleted && statusLoading;

  return (
    <div className="min-h-dvh h-dvh flex flex-col bg-background text-foreground overflow-hidden">
      <Navbar />
      {showOnboarding ? (
        <HomeOnboarding
          key={requested ?? 'new'}
          initialPhase={requested === 'customize' ? 'customize' : 'intro'}
          onDone={handleDone}
        />
      ) : waiting ? (
        <main className="flex-1 min-h-0 flex flex-col items-center justify-center px-4 py-4">
          <div className="w-full max-w-md h-[min(72dvh,560px)] rounded-[28px] border border-border bg-muted/40 animate-pulse" />
        </main>
      ) : (
        <ForYouFeed />
      )}
    </div>
  );
}

function ForYouFeed() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const { decks, progressMap, currentUid, preferences, libraryStatus } = useWebStore();

  const deckSignature = useMemo(
    () => decks.map((d) => `${d.id}:${d.inMyDecks ? 1 : 0}:${d.cards.length}`).join('|'),
    [decks]
  );
  const builtSignatureRef = useRef<string | null>(null);

  const [queue, setQueue] = useState<HomeFeedItem[]>([]);
  const [cursor, setCursor] = useState(0);
  const [feed, setFeed] = useState<HomeFeedItem[]>([]);
  const [feedIndex, setFeedIndex] = useState(0);
  const [progressOverrides, setProgressOverrides] = useState<Record<string, LocalCardProgress>>({});
  const [faceIndex, setFaceIndex] = useState(0);
  const [isDone, setIsDone] = useState(false);
  // Slide direction plus where the card sat when it left, so its exit continues that motion.
  const [slide, setSlide] = useState<{ dir: 1 | -1; from: number }>({ dir: 1, from: 0 });
  const [pullOffset, setPullOffset] = useState(0);
  const [pullRating, setPullRating] = useState<Rating | 0>(0);
  const pullOffsetRef = useRef(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const wheelLockUntilRef = useRef(0);

  const rebuildFeed = useCallback(() => {
    const items = buildHomeFeed(decks, progressMap, currentUid);
    builtSignatureRef.current = deckSignature;
    setQueue(items);
    setCursor(0);
    setFeed(items.length > 0 ? [items[0]!] : []);
    setFeedIndex(0);
    setFaceIndex(0);
    setIsDone(false);
    setPullOffset(0);
    setPullRating(0);
  }, [decks, progressMap, currentUid, deckSignature]);

  useEffect(() => {
    if (libraryStatus === 'loading') return;
    if (builtSignatureRef.current === deckSignature) return;
    rebuildFeed();
  }, [libraryStatus, deckSignature, rebuildFeed]);

  const rawCurrent = !isDone ? feed[feedIndex] ?? null : null;
  const currentItem = useMemo(() => {
    if (!rawCurrent) return null;
    const override = progressOverrides[rawCurrent.card.id];
    if (!override) return rawCurrent;
    return { ...rawCurrent, card: { ...rawCurrent.card, progress: override } };
  }, [rawCurrent, progressOverrides]);

  const isViewingHistory = feedIndex < feed.length - 1;
  const canGoPrevious = feedIndex > 0;

  const faces = useMemo(() => {
    if (!currentItem) return [];
    return buildSkimFaces(
      currentItem.card,
      currentItem.deck.fieldConfigs,
      preferences.answerSide,
      (raw, idx) => raw || (idx === 0 ? 'Term' : idx === 1 ? 'Definition' : `Field ${idx + 1}`)
    );
  }, [currentItem, preferences.answerSide]);

  const nextPreviewItem = isDone
    ? null
    : isViewingHistory
      ? feed[feedIndex + 1] ?? null
      : queue[cursor + 1] ?? null;
  const nextPreviewText = useMemo(() => {
    if (!nextPreviewItem) return null;
    const nextFaces = buildSkimFaces(
      nextPreviewItem.card,
      nextPreviewItem.deck.fieldConfigs,
      preferences.answerSide,
      (raw, idx) => raw || (idx === 0 ? 'Term' : idx === 1 ? 'Definition' : `Field ${idx + 1}`)
    );
    return nextFaces.find((f) => f.mediaKind === 'text')?.content || nextFaces[0]?.label || null;
  }, [nextPreviewItem, preferences.answerSide]);

  const safeFaceIdx = Math.min(Math.max(faceIndex, 0), Math.max(faces.length - 1, 0));

  useEffect(() => {
    if (!preferences.autoPlayAudio || !currentItem || isDone) return;
    const face = getPreferredAudioFace(faces, safeFaceIdx);
    if (face && face.mediaKind === 'text' && face.content) {
      const timer = setTimeout(() => speakField(face, faces), AUTO_PLAY_DELAY_MS);
      return () => {
        clearTimeout(timer);
        stopWebSpeech();
      };
    }
  }, [preferences.autoPlayAudio, currentItem, isDone, faces, safeFaceIdx]);

  useEffect(() => () => stopWebSpeech(), []);

  const intervalLabels = useMemo(() => {
    const progress = currentItem?.card.progress;
    return {
      [Rating.Again]: formatWebInterval(progress, Rating.Again),
      [Rating.Hard]: formatWebInterval(progress, Rating.Hard),
      [Rating.Good]: formatWebInterval(progress, Rating.Good),
      [Rating.Easy]: formatWebInterval(progress, Rating.Easy),
    };
  }, [currentItem]);

  const commitNext = useCallback(
    (rating: Rating = Rating.Good) => {
      stopWebSpeech();
      setSlide({ dir: 1, from: pullOffsetRef.current });
      pullOffsetRef.current = 0;
      setFaceIndex(0);
      setPullOffset(0);
      setPullRating(0);

      if (isViewingHistory) {
        setFeedIndex((i) => Math.min(i + 1, feed.length - 1));
        return;
      }

      const active = queue[cursor];
      if (!active) {
        setIsDone(true);
        return;
      }

      if (active.source !== 'recommended') {
        const updated = recordWebCardReview(active.card.id, active.deck.id, rating);
        setProgressOverrides((prev) => ({ ...prev, [active.card.id]: updated }));
      }

      const nextQueue = [...queue];
      if (rating === Rating.Again || rating === Rating.Hard) {
        const remaining = nextQueue.length - cursor - 1;
        const insertAt = Math.min(nextQueue.length, cursor + 1 + getReinsertGap(remaining));
        nextQueue.splice(insertAt, 0, {
          ...active,
          feedKey: `${active.feedKey}-r${Date.now()}`,
        });
        setQueue(nextQueue);
      }

      const nextCursor = cursor + 1;
      const nextItem = nextQueue[nextCursor];
      if (!nextItem) {
        setIsDone(true);
        return;
      }

      setCursor(nextCursor);
      setFeed((prev) => [...prev, nextItem]);
      setFeedIndex(feed.length);
    },
    [isViewingHistory, feed.length, queue, cursor]
  );

  const goPrevious = useCallback(() => {
    if (isDone && feed.length > 0) {
      stopWebSpeech();
      setSlide({ dir: -1, from: pullOffsetRef.current });
      pullOffsetRef.current = 0;
      setIsDone(false);
      setFeedIndex(feed.length - 1);
      setFaceIndex(0);
      return;
    }
    if (!canGoPrevious) return;
    stopWebSpeech();
    setSlide({ dir: -1, from: pullOffsetRef.current });
    pullOffsetRef.current = 0;
    setFeedIndex((i) => Math.max(0, i - 1));
    setFaceIndex(0);
  }, [isDone, feed.length, canGoPrevious]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (isDone) return;
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        setFaceIndex((i) => (faces.length > 1 ? (i + 1) % faces.length : 0));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setFaceIndex(Math.max(safeFaceIdx - 1, 0));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        commitNext(Rating.Good);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        goPrevious();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDone, faces.length, safeFaceIdx, commitNext, goPrevious]);

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      if (isDone || !currentItem) return;
      const now = Date.now();
      if (now < wheelLockUntilRef.current) return;
      if (Math.abs(e.deltaY) < WHEEL_MIN_DELTA || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      wheelLockUntilRef.current = now + WHEEL_LOCK_MS;
      if (e.deltaY > 0) commitNext(Rating.Good);
      else goPrevious();
    },
    [isDone, currentItem, commitNext, goPrevious]
  );

  const handleVerticalDragMove = useCallback(
    (dy: number) => {
      // Track the finger 1:1, rubber-banding when there is nothing above.
      const offset = dy > 0 && !canGoPrevious ? dy * TOP_RUBBER_BAND : dy;
      pullOffsetRef.current = offset;
      setPullOffset(offset);
      if (dy >= 0 || isViewingHistory) {
        setPullRating(0);
        return;
      }
      const height = stageRef.current?.clientHeight || 520;
      const thresholds = getSkimPullThresholds(height);
      setPullRating(resolvePullRating(-dy, thresholds));
    },
    [isViewingHistory, canGoPrevious]
  );

  const handleVerticalDragEnd = useCallback(
    (dy: number, velocityY: number) => {
      const height = stageRef.current?.clientHeight || 520;
      const thresholds = getSkimPullThresholds(height);
      setPullOffset(0);
      setPullRating(0);
      try {
        if (dy > 0) {
          const pulledFar = dy >= SKIM_CLASSIC_ADVANCE_PX || velocityY >= SKIM_FLICK_VELOCITY_PX_S;
          if (canGoPrevious && pulledFar) goPrevious();
          return;
        }

        if (dy < 0) {
          const pull = -dy;
          const speed = -velocityY;
          const flicked = speed >= SKIM_FLICK_VELOCITY_PX_S && pull >= SKIM_FLICK_MIN_PULL_PX;
          if (isViewingHistory) {
            if (pull >= SKIM_CLASSIC_ADVANCE_PX || flicked) commitNext(Rating.Good);
            return;
          }
          const resolved = resolveReleaseRating(pull, speed, thresholds);
          if (resolved) commitNext(resolved);
        }
      } finally {
        pullOffsetRef.current = 0;
      }
    },
    [goPrevious, commitNext, isViewingHistory, canGoPrevious]
  );

  const handleSpeakFace = useCallback(
    (face: SkimFace) => {
      speakField(face, faces);
    },
    [faces]
  );

  return (
    <main
      onWheel={handleWheel}
      className="flex-1 min-h-0 flex flex-col items-center justify-center px-4 py-4 relative"
    >
      {libraryStatus === 'loading' ? (
        <div className="w-full max-w-md h-[min(72dvh,560px)] rounded-[28px] border border-border bg-muted/40 animate-pulse" />
      ) : feed.length === 0 ? (
        <div className="max-w-sm text-center space-y-5">
          <div className="space-y-1.5">
            <h1 className="text-xl font-semibold">{t('home.empty_title')}</h1>
            <p className="text-sm text-muted-foreground text-balance">
              {t('home.empty_hint')}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Link
              to="/create"
              className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> {t('home.new_deck')}
            </Link>
            <Link
              to="/explore"
              className="h-9 px-4 rounded-md border border-border text-sm font-medium flex items-center hover:bg-muted"
            >
              {t('home.browse_library')}
            </Link>
          </div>
        </div>
      ) : isDone ? (
        <div className="w-full max-w-md rounded-[28px] border border-border bg-card p-8 text-center space-y-5 shadow-sm">
          <div className="space-y-1.5">
            <h1 className="text-xl font-semibold">You&apos;re all caught up</h1>
            <p className="text-sm text-muted-foreground">
              You went through all {feed.length} cards in your For You feed.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={rebuildFeed}
              className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" /> Refresh feed
            </button>
            <Link
              to="/explore"
              className="h-9 px-4 rounded-md border border-border text-sm font-medium inline-flex items-center hover:bg-muted"
            >
              {t('home.browse_library')}
            </Link>
          </div>
        </div>
      ) : (
        <div className="w-full max-w-md flex flex-col items-center gap-3 h-full max-h-[640px]">
          {/* Compact Feed Header */}
          <div className="w-full flex items-center justify-between px-1 shrink-0">
            <span className="text-sm font-semibold">For You</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => updateWebPreferences({ autoPlayAudio: !preferences.autoPlayAudio })}
                title={preferences.autoPlayAudio ? 'Mute auto-play' : 'Enable auto-play'}
                className="w-8 h-8 rounded-full flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
              >
                {preferences.autoPlayAudio ? (
                  <Volume2 className="w-4 h-4" />
                ) : (
                  <VolumeX className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {/* Reel Stage */}
          <div className="w-full flex-1 min-h-0 flex items-center gap-3">
            <div ref={stageRef} className="relative flex-1 h-full min-h-0">
              {/* Next card peeking behind; it rises toward full size as you pull up. */}
              {nextPreviewText && (
                <div
                  aria-hidden="true"
                  style={{
                    transform: `translate3d(0, ${
                      pullOffset < 0 ? Math.max(0, 18 + pullOffset * 0.08) : 18
                    }px, 0) scale(${
                      pullOffset < 0 ? Math.min(1, 0.94 + (-pullOffset / 600) * 0.06) : 0.94
                    })`,
                  }}
                  className="absolute inset-0 rounded-2xl bg-card/60 border border-border/40 pointer-events-none transition-transform duration-150 overflow-hidden flex items-center justify-center p-8 opacity-60"
                >
                  <p className="text-xl font-semibold text-center text-foreground/40 line-clamp-3">
                    {nextPreviewText}
                  </p>
                </div>
              )}

              <AnimatePresence
                mode="popLayout"
                initial={false}
                custom={slide}
              >
                {currentItem && (
                  <motion.div
                    key={`${feedIndex}-${currentItem.feedKey}`}
                    custom={slide}
                    initial={{ y: slide.dir * 90, opacity: 0, scale: 0.96 }}
                    animate={{ y: pullOffset, opacity: 1, scale: 1 }}
                    variants={{
                      exit: ({ dir, from }: { dir: 1 | -1; from: number }) => ({
                        y: -dir * Math.max(120, Math.abs(from) + 60),
                        opacity: 0,
                        scale: 0.95,
                      }),
                    }}
                    exit="exit"
                    transition={
                      pullOffset !== 0 ? { duration: 0 } : { duration: 0.16, ease: 'easeOut' }
                    }
                    className="absolute inset-0 z-10"
                  >
                    <ReelCard
                      card={currentItem.card}
                      deck={currentItem.deck}
                      faces={faces}
                      faceIndex={safeFaceIdx}
                      onFaceIndexChange={setFaceIndex}
                      pullOffset={pullOffset}
                      pullRating={pullRating}
                      isViewingHistory={isViewingHistory}
                      reasonTag={sourceReasonTag(currentItem.source)}
                      showDeckInfo
                      intervalLabels={intervalLabels}
                      onVerticalDragMove={handleVerticalDragMove}
                      onVerticalDragEnd={handleVerticalDragEnd}
                      onSpeakFace={handleSpeakFace}
                      onOpenDeck={() => navigate(`/deck/${currentItem.deck.id}`)}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Desktop Up/Down Controls */}
            <div className="hidden sm:flex flex-col gap-2 shrink-0">
              <button
                type="button"
                onClick={goPrevious}
                disabled={!canGoPrevious}
                aria-label="Previous card"
                className="w-9 h-9 rounded-full border border-border bg-card flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 cursor-pointer disabled:cursor-default"
              >
                <ChevronUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => commitNext(Rating.Good)}
                aria-label="Next card"
                className="w-9 h-9 rounded-full border border-border bg-card flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
