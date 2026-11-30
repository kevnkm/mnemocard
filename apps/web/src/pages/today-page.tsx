import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Link, useNavigate } from 'react-router';
import {
  ChevronDown,
  ChevronUp,
  Plus,
  RefreshCw,
  Sparkles,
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

export default function TodayPage() {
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
  const [direction, setDirection] = useState<1 | -1>(1);
  const [pullOffset, setPullOffset] = useState(0);
  const [pullRating, setPullRating] = useState<Rating | 0>(0);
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
      setDirection(1);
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
      setDirection(-1);
      setIsDone(false);
      setFeedIndex(feed.length - 1);
      setFaceIndex(0);
      return;
    }
    if (!canGoPrevious) return;
    stopWebSpeech();
    setDirection(-1);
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
      if (Math.abs(e.deltaY) < 36 || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      wheelLockUntilRef.current = now + 380;
      if (e.deltaY > 0) commitNext(Rating.Good);
      else goPrevious();
    },
    [isDone, currentItem, commitNext, goPrevious]
  );

  const handleVerticalDragMove = useCallback(
    (dy: number) => {
      setPullOffset(dy);
      if (dy >= 0 || isViewingHistory) {
        setPullRating(0);
        return;
      }
      const height = stageRef.current?.clientHeight || 520;
      const thresholds = getSkimPullThresholds(height);
      setPullRating(resolvePullRating(-dy, thresholds));
    },
    [isViewingHistory]
  );

  const handleVerticalDragEnd = useCallback(
    (dy: number, velocityY: number) => {
      const height = stageRef.current?.clientHeight || 520;
      const thresholds = getSkimPullThresholds(height);
      setPullOffset(0);
      setPullRating(0);

      if (dy > SKIM_CLASSIC_ADVANCE_PX || velocityY > SKIM_FLICK_VELOCITY_PX_S) {
        goPrevious();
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
    },
    [goPrevious, commitNext, isViewingHistory]
  );

  const handleSpeakFace = useCallback(
    (face: SkimFace) => {
      speakField(face, faces);
    },
    [faces]
  );

  return (
    <div className="min-h-dvh h-dvh flex flex-col bg-background text-foreground overflow-hidden">
      <Navbar />

      <main
        onWheel={handleWheel}
        className="flex-1 min-h-0 flex flex-col items-center justify-center px-4 py-4 relative"
      >
        {libraryStatus === 'loading' ? (
          <div className="w-full max-w-md h-[min(72dvh,560px)] rounded-[28px] border border-border bg-muted/40 animate-pulse" />
        ) : feed.length === 0 ? (
          <div className="max-w-sm text-center space-y-5">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
              <Sparkles className="w-7 h-7" />
            </div>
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
            <div className="w-16 h-16 mx-auto rounded-2xl bg-primary text-primary-foreground flex items-center justify-center">
              <Sparkles className="w-8 h-8" />
            </div>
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
              <div className="flex items-center gap-1.5 text-sm font-semibold">
                <Sparkles className="w-4 h-4 text-primary" />
                <span>For You</span>
              </div>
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
                <button
                  type="button"
                  onClick={rebuildFeed}
                  title="Refresh feed"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Reel Stage */}
            <div className="w-full flex-1 min-h-0 flex items-center gap-3">
              <div ref={stageRef} className="relative flex-1 h-full min-h-0">
                <AnimatePresence mode="popLayout" initial={false} custom={direction}>
                  {currentItem && (
                    <motion.div
                      key={`${feedIndex}-${currentItem.feedKey}`}
                      custom={direction}
                      initial={{ y: direction > 0 ? 48 : -48, opacity: 0, scale: 0.97 }}
                      animate={{ y: 0, opacity: 1, scale: 1 }}
                      exit={{ y: direction > 0 ? -48 : 48, opacity: 0, scale: 0.97 }}
                      transition={{ duration: 0.2, ease: 'easeOut' }}
                      className="absolute inset-0"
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
                        cardPositionLabel={`${feedIndex + 1} / ${queue.length}`}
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
    </div>
  );
}
