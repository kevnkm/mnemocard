import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  MousePointerClick,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { Rating, type SkimFace, type StudyDeck } from '@mnemocard/core';

import { OnboardingSteps } from '@/components/onboarding-steps';
import { ReelCard, type WebReelCard } from '@/components/reel-card';
import { useI18n } from '@/i18n';
import { formatWebInterval } from '@/lib/local-store';

export type OnboardingPhase = 'intro' | 'customize';

type Tip = 'flip' | 'rate' | 'back';
type TipIcon = React.ComponentType<{ className?: string }>;
const TOUCH_TIPS: readonly { id: Tip; Icon: TipIcon }[] = [
  { id: 'flip', Icon: ArrowRight },
  { id: 'rate', Icon: ArrowUp },
  { id: 'back', Icon: ArrowDown },
];
const MOUSE_TIPS: readonly { id: Tip; Icon: TipIcon }[] = [
  { id: 'flip', Icon: MousePointerClick },
  { id: 'rate', Icon: ArrowDown },
  { id: 'back', Icon: ArrowUp },
];

/** Desktop visitors (a mouse or trackpad) get the click-and-scroll walkthrough. */
function prefersMouse(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches
  );
}

const textFace = (idx: number, label: string, content: string): SkimFace => ({
  idx,
  label,
  type: 'text',
  mediaKind: 'text',
  content,
  role: 'none',
});

const demoCard = (id: string, content: string[]): WebReelCard => ({
  id,
  deckId: 'demo',
  content,
  orderIndex: 0,
  createdAt: '',
  updatedAt: '',
});

/** Sample cards for the walkthrough; never saved anywhere. */
const DEMO: readonly { card: WebReelCard; deck: Partial<StudyDeck>; faces: SkimFace[] }[] = [
  {
    card: demoCard('demo-1', []),
    deck: { title: 'Everyday English', icon: '💬', subject: 'english' },
    faces: [
      textFace(0, 'Term', 'Serendipity'),
      textFace(1, 'Definition', 'Finding something good without looking for it'),
      textFace(2, 'Mnemonics', 'Seren-DIP-ity: you dip into a lucky surprise'),
    ],
  },
  {
    card: demoCard('demo-2', []),
    deck: { title: 'Biology Basics', icon: '🌱', subject: 'biology' },
    faces: [
      textFace(0, 'Term', 'Photosynthesis'),
      textFace(1, 'Definition', 'How plants turn sunlight, water and CO₂ into sugar'),
    ],
  },
  {
    card: demoCard('demo-3', []),
    deck: { title: 'World Capitals', icon: '🌏', subject: 'geography' },
    faces: [textFace(0, 'Term', 'Capital of Australia'), textFace(1, 'Definition', 'Canberra')],
  },
];

/** One moment of the walkthrough. Finger/mouse position is a fraction of the card stage. */
type Frame = {
  tip: Tip | 'done';
  cardIdx: number;
  face: number;
  offset: number;
  rating: Rating | 0;
  /** Direction and last offset of the card that just left, so its exit keeps that motion. */
  dir: 1 | -1;
  from: number;
  fx: number;
  fy: number;
  fShow: boolean;
  fDown: boolean;
  /** Mouse wheel turning: 1 = scrolling down, -1 = up, 0 = still. */
  wheel: 0 | 1 | -1;
};

type ScriptStep = { patch: Partial<Frame>; hold: number };

const START: Frame = {
  tip: 'flip',
  cardIdx: 0,
  face: 0,
  offset: 0,
  rating: 0,
  dir: 1,
  from: 0,
  fx: 0.75,
  fy: 0.5,
  fShow: false,
  fDown: false,
  wheel: 0,
};

/** Puts a finger down at (x, y): jump there hidden, fade in, then press. */
const touch = (fx: number, fy: number): ScriptStep[] => [
  { patch: { fx, fy, fShow: false, fDown: false }, hold: 60 },
  { patch: { fShow: true }, hold: 300 },
  { patch: { fDown: true }, hold: 160 },
];
const lift: Partial<Frame> = { fShow: false, fDown: false };

const SCRIPT: readonly ScriptStep[] = [
  { patch: { tip: 'flip' }, hold: 900 },
  // Swipe left twice: term → definition → mnemonic.
  ...touch(0.75, 0.5),
  { patch: { fx: 0.28, face: 1 }, hold: 550 },
  { patch: lift, hold: 1300 },
  ...touch(0.75, 0.5),
  { patch: { fx: 0.28, face: 2 }, hold: 550 },
  { patch: lift, hold: 1600 },
  // Pull up through the ratings, then release on Good.
  { patch: { tip: 'rate' }, hold: 900 },
  ...touch(0.5, 0.74),
  { patch: { fy: 0.64, offset: -60, rating: Rating.Again }, hold: 700 },
  { patch: { fy: 0.54, offset: -110, rating: Rating.Hard }, hold: 700 },
  { patch: { fy: 0.44, offset: -160, rating: Rating.Good }, hold: 850 },
  { patch: { ...lift, offset: 0, rating: 0, cardIdx: 1, face: 0, dir: 1, from: -160 }, hold: 1500 },
  // A long pull for a card you know cold.
  ...touch(0.5, 0.74),
  { patch: { fy: 0.34, offset: -215, rating: Rating.Easy }, hold: 950 },
  { patch: { ...lift, offset: 0, rating: 0, cardIdx: 2, face: 0, dir: 1, from: -215 }, hold: 1400 },
  // Pull down to bring the previous card back.
  { patch: { tip: 'back' }, hold: 900 },
  ...touch(0.5, 0.3),
  { patch: { fy: 0.52, offset: 120 }, hold: 650 },
  { patch: { ...lift, offset: 0, cardIdx: 1, face: 0, dir: -1, from: 120 }, hold: 1600 },
  { patch: { tip: 'done' }, hold: 0 },
];

/**
 * The same walkthrough with a mouse: click to flip, scroll down to rate (the further you
 * scroll, the higher the gauge; resting the wheel locks it in), scroll up to go back.
 * Mirrors useSkimWheel.
 */
const MOUSE_SCRIPT: readonly ScriptStep[] = [
  { patch: { tip: 'flip' }, hold: 900 },
  // Click the right side twice: term → definition → mnemonic.
  { patch: { fx: 0.75, fy: 0.5, fShow: false }, hold: 60 },
  { patch: { fShow: true }, hold: 450 },
  { patch: { fDown: true }, hold: 150 },
  { patch: { fDown: false, face: 1 }, hold: 1300 },
  { patch: { fDown: true }, hold: 150 },
  { patch: { fDown: false, face: 2 }, hold: 1500 },
  // Scroll down: the gauge climbs Again → Hard → Good; the wheel rests and Good sticks.
  { patch: { tip: 'rate', fx: 0.5, fy: 0.62 }, hold: 1000 },
  { patch: { wheel: 1, offset: -30 }, hold: 380 },
  { patch: { offset: -75, rating: Rating.Again }, hold: 600 },
  { patch: { offset: -120, rating: Rating.Hard }, hold: 600 },
  { patch: { offset: -160, rating: Rating.Good }, hold: 650 },
  { patch: { wheel: 0 }, hold: 500 },
  { patch: { offset: 0, rating: 0, cardIdx: 1, face: 0, dir: 1, from: -160 }, hold: 1500 },
  // A long scroll for a card you know cold.
  { patch: { wheel: 1, offset: -90, rating: Rating.Again }, hold: 380 },
  { patch: { offset: -170, rating: Rating.Good }, hold: 380 },
  { patch: { offset: -215, rating: Rating.Easy }, hold: 750 },
  { patch: { wheel: 0 }, hold: 500 },
  { patch: { offset: 0, rating: 0, cardIdx: 2, face: 0, dir: 1, from: -215 }, hold: 1500 },
  // Scroll up to bring the previous card back.
  { patch: { tip: 'back' }, hold: 900 },
  { patch: { wheel: -1, offset: 40 }, hold: 380 },
  { patch: { offset: 72 }, hold: 320 },
  { patch: { wheel: 0, offset: 0, cardIdx: 1, face: 0, dir: -1, from: 72 }, hold: 1300 },
  { patch: { fShow: false }, hold: 400 },
  { patch: { tip: 'done' }, hold: 0 },
];

/** Folds the script up to `step` into the frame shown at that point. */
function frameAt(script: readonly ScriptStep[], step: number): Frame {
  let frame = START;
  for (let i = 0; i <= step && i < script.length; i++) frame = { ...frame, ...script[i]!.patch };
  return frame;
}

const DRAG_TRANSITION = { duration: 0.5, ease: 'easeInOut' } as const;
/** Wheel steps land quicker than a drag, like the live feed. */
const WHEEL_TRANSITION = { duration: 0.25, ease: 'easeOut' } as const;

/** Scripted, non-interactive demo of the feed gestures on sample cards. */
function DemoReel({ frame, mouse }: { frame: Frame; mouse: boolean }) {
  const { t } = useI18n();
  const item = DEMO[frame.cardIdx]!;
  const next = DEMO[frame.cardIdx + 1];
  const pulling = frame.offset < 0;

  const intervalLabels = useMemo(
    () => ({
      [Rating.Again]: formatWebInterval(undefined, Rating.Again),
      [Rating.Hard]: formatWebInterval(undefined, Rating.Hard),
      [Rating.Good]: formatWebInterval(undefined, Rating.Good),
      [Rating.Easy]: formatWebInterval(undefined, Rating.Easy),
    }),
    []
  );

  return (
    <div className="relative w-full h-full pointer-events-none select-none" aria-hidden="true">
      {next && (
        <div
          style={{
            transform: `translate3d(0, ${pulling ? Math.max(0, 18 + frame.offset * 0.08) : 18}px, 0) scale(${
              pulling ? Math.min(1, 0.94 + (-frame.offset / 600) * 0.06) : 0.94
            })`,
          }}
          className="absolute inset-0 rounded-2xl bg-card/60 border border-border/40 transition-transform duration-500 overflow-hidden flex items-center justify-center p-8 opacity-60"
        >
          <p className="text-xl font-semibold text-center text-foreground/40 line-clamp-3">
            {next.faces[0]!.content}
          </p>
        </div>
      )}

      <AnimatePresence mode="popLayout" initial={false} custom={frame}>
        <motion.div
          key={item.card.id}
          custom={frame}
          initial={{ y: frame.dir * 90, opacity: 0, scale: 0.96 }}
          animate={{ y: frame.offset, opacity: 1, scale: 1 }}
          variants={{
            exit: ({ dir, from }: Frame) => ({
              y: -dir * Math.max(120, Math.abs(from) + 60),
              opacity: 0,
              scale: 0.95,
            }),
          }}
          exit="exit"
          transition={
            frame.offset === 0
              ? { duration: 0.25, ease: 'easeOut' }
              : mouse
                ? WHEEL_TRANSITION
                : DRAG_TRANSITION
          }
          className="absolute inset-0 z-10"
        >
          <ReelCard
            card={item.card}
            deck={item.deck}
            faces={item.faces}
            faceIndex={frame.face}
            onFaceIndexChange={() => {}}
            pullOffset={frame.offset}
            pullRating={frame.rating}
            isViewingHistory={false}
            reasonTag={t('onboarding.intro_sample_tag')}
            showDeckInfo
            intervalLabels={intervalLabels}
            onVerticalDragMove={() => {}}
            onVerticalDragEnd={() => {}}
            onSpeakFace={() => {}}
          />
        </motion.div>
      </AnimatePresence>

      {mouse ? (
        <GhostMouse frame={frame} />
      ) : (
        /* Ghost finger acting out the gesture. */
        <motion.div
        initial={false}
        animate={{
          left: `${frame.fx * 100}%`,
          top: `${frame.fy * 100}%`,
          opacity: frame.fShow ? 1 : 0,
          scale: frame.fDown ? 0.82 : 1,
        }}
        transition={
          frame.fShow
            ? { ...DRAG_TRANSITION, scale: { duration: 0.15 }, opacity: { duration: 0.2 } }
            : { left: { duration: 0 }, top: { duration: 0 }, opacity: { duration: 0.2 } }
        }
        style={{ marginLeft: -22, marginTop: -22 }}
        className="absolute z-40 w-11 h-11 rounded-full border-2 border-foreground/50 bg-foreground/15 backdrop-blur-[2px] shadow-lg"
        />
      )}
    </div>
  );
}

/** Ghost mouse acting out clicks (left button lights up) and scrolls (the wheel turns). */
function GhostMouse({ frame }: { frame: Frame }) {
  const scrolling = frame.wheel !== 0;
  const Chevron = frame.wheel < 0 ? ChevronUp : ChevronDown;

  return (
    <motion.div
      initial={false}
      animate={{
        left: `${frame.fx * 100}%`,
        top: `${frame.fy * 100}%`,
        opacity: frame.fShow ? 1 : 0,
        scale: frame.fDown ? 0.92 : 1,
      }}
      transition={
        frame.fShow
          ? { ...DRAG_TRANSITION, scale: { duration: 0.12 }, opacity: { duration: 0.2 } }
          : { left: { duration: 0 }, top: { duration: 0 }, opacity: { duration: 0.2 } }
      }
      style={{ marginLeft: -16, marginTop: -24 }}
      className="absolute z-40 w-8 h-12 drop-shadow-lg"
    >
      <svg viewBox="0 0 32 48" className="w-full h-full overflow-visible">
        <rect
          x="1"
          y="1"
          width="30"
          height="46"
          rx="15"
          strokeWidth="2"
          className="fill-card/85 stroke-foreground/60"
        />
        {/* Left button, lit while clicking. */}
        <path
          d="M16 1 A15 15 0 0 0 1 16 V19 H16 Z"
          className="fill-foreground/45 transition-opacity duration-100"
          style={{ opacity: frame.fDown ? 1 : 0 }}
        />
        <path d="M16 1 V19 M1 19 H31" strokeWidth="1.5" className="stroke-foreground/35 fill-none" />
        <motion.rect
          x="13.5"
          y="6"
          width="5"
          height="9"
          rx="2.5"
          className="fill-foreground/70"
          animate={{ y: scrolling ? [0, 3 * frame.wheel, 0] : 0 }}
          transition={
            scrolling ? { duration: 0.32, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.15 }
          }
        />
      </svg>

      {/* Which way the wheel is going. */}
      <motion.div
        className="absolute left-full top-1/2 ml-1.5 -mt-2.5 text-foreground/70"
        animate={{
          opacity: scrolling ? 1 : 0,
          y: scrolling ? [0, 4 * frame.wheel, 0] : 0,
        }}
        transition={
          scrolling
            ? { opacity: { duration: 0.15 }, y: { duration: 0.32, repeat: Infinity, ease: 'easeInOut' } }
            : { duration: 0.15 }
        }
      >
        <Chevron className="w-5 h-5" strokeWidth={2.5} />
      </motion.div>
    </motion.div>
  );
}

function Intro({ onCustomize }: { onCustomize: () => void }) {
  const { t } = useI18n();
  const reduceMotion = useReducedMotion();
  const [mouse] = useState(prefersMouse);
  const script = mouse ? MOUSE_SCRIPT : SCRIPT;
  const tips = mouse ? MOUSE_TIPS : TOUCH_TIPS;
  const [step, setStep] = useState(0);
  const lastStep = script.length - 1;

  useEffect(() => {
    if (reduceMotion || step >= lastStep) return;
    const timer = setTimeout(() => setStep((s) => s + 1), script[step]!.hold);
    return () => clearTimeout(timer);
  }, [step, lastStep, reduceMotion, script]);

  // With reduced motion, skip the animation: show a still card and every tip at once.
  const frame = reduceMotion ? { ...START, tip: 'done' as const } : frameAt(script, step);
  const done = frame.tip === 'done';
  const activeTipIdx = tips.findIndex((tip) => tip.id === frame.tip);
  // Mouse wording for the tips that differ from touch.
  const titleKey = `onboarding.intro_${frame.tip}_title${mouse && !done ? '_mouse' : ''}`;
  const hintKey = `onboarding.intro_${frame.tip}_hint${mouse && frame.tip === 'rate' ? '_mouse' : ''}`;

  return (
    <div className="w-full max-w-md h-full max-h-[720px] flex flex-col gap-4">
      <div className="flex items-center justify-between px-1 shrink-0">
        <span className="text-sm font-semibold">{t('onboarding.intro_eyebrow')}</span>
        {!done && (
          <button
            type="button"
            onClick={onCustomize}
            className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
          >
            {t('onboarding.skip_intro')}
          </button>
        )}
      </div>

      <div className="relative flex-1 min-h-[260px]">
        <DemoReel frame={frame} mouse={mouse} />
      </div>

      <div className="shrink-0 space-y-4">
        <ol className="flex items-center justify-center gap-2" aria-label={t('onboarding.intro_eyebrow')}>
          {tips.map(({ id, Icon }, i) => {
            const active = id === frame.tip;
            const seen = done || i < activeTipIdx;
            return (
              <li
                key={id}
                aria-current={active ? 'step' : undefined}
                className={`h-7 px-2.5 rounded-full text-xs inline-flex items-center gap-1.5 border transition-colors ${
                  active
                    ? 'border-foreground/40 bg-muted text-foreground font-medium'
                    : seen
                      ? 'border-border text-foreground/80'
                      : 'border-border text-muted-foreground/60'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t(`onboarding.intro_${id}_short`)}
              </li>
            );
          })}
        </ol>

        <div className="relative h-[88px] text-center" aria-live="polite">
          <AnimatePresence initial={false}>
            <motion.div
              key={frame.tip}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="absolute inset-x-0 top-0 space-y-1"
            >
              <h1 className="text-lg font-semibold">{t(titleKey)}</h1>
              <p className="text-sm text-muted-foreground text-balance">{t(hintKey)}</p>
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="h-[84px]">
          {done && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
              className="flex flex-col items-center gap-1.5"
            >
              <button
                type="button"
                onClick={onCustomize}
                autoFocus
                className="w-full max-w-xs h-11 px-5 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer hover:opacity-95"
              >
                <SlidersHorizontal className="w-4 h-4" /> {t('onboarding.customize')}
              </button>
              {!reduceMotion && (
                <button
                  type="button"
                  onClick={() => setStep(0)}
                  className="h-8 px-3 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> {t('onboarding.replay')}
                </button>
              )}
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * First-visit onboarding shown in place of the Home feed: a gesture walkthrough on
 * sample cards, then the "Customize your experience" card steps.
 */
export function HomeOnboarding({
  initialPhase = 'intro',
  onDone,
}: {
  initialPhase?: OnboardingPhase;
  onDone: () => void;
}) {
  const [phase, setPhase] = useState<OnboardingPhase>(initialPhase);

  return (
    <main className="flex-1 min-h-0 flex flex-col items-center justify-center px-4 py-4">
      <motion.div
        key={phase}
        initial={phase === initialPhase ? false : { opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: 'easeOut' }}
        className="w-full h-full flex flex-col items-center justify-center"
      >
        {phase === 'intro' ? (
          <Intro onCustomize={() => setPhase('customize')} />
        ) : (
          <OnboardingSteps onDone={onDone} />
        )}
      </motion.div>
    </main>
  );
}
