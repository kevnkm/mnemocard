import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  Brain,
  Briefcase,
  Check,
  Flame,
  FlaskConical,
  Globe,
  GraduationCap,
  Heart,
  Landmark,
  LayoutGrid,
  MessageCircleMore,
  Plane,
  Sigma,
  Target,
  Zap,
} from 'lucide-react';
import {
  DAILY_GOALS,
  INTEREST_CATEGORIES,
  LIBRARY_CATEGORIES,
  MOTIVATIONS,
  REQUIRED_INTERESTS,
  formatSubjectLabel,
  isOwnedDeck,
  resolveDeckColor,
  type AppIconName,
} from '@mnemocard/core';

import { DeckListSkeleton } from '@/components/skeleton';
import { StableLabel } from '@/components/stable-label';
import { useI18n } from '@/i18n';
import { isFirebaseConfigured } from '@/lib/firebase';
import {
  loadRecommendedDecks,
  signInWithGoogle,
  toggleWebDeckInMyDecks,
  updateWebPreferences,
  useWebStore,
} from '@/lib/local-store';

const ICONS: Record<AppIconName, React.ComponentType<{ className?: string }>> = {
  'book-open': BookOpen,
  brain: Brain,
  briefcase: Briefcase,
  flame: Flame,
  'flask-conical': FlaskConical,
  globe: Globe,
  'graduation-cap': GraduationCap,
  heart: Heart,
  landmark: Landmark,
  'layout-grid': LayoutGrid,
  'message-circle-more': MessageCircleMore,
  plane: Plane,
  sigma: Sigma,
  target: Target,
  zap: Zap,
};

type Step = 'subjects' | 'motivation' | 'goal' | 'interests' | 'decks' | 'auth';

/** Number of recommended decks pre-selected on the decks step. */
const PRESELECT_DECKS = 3;

/** Number of popular decks shown when the user picked no subjects. */
const POPULAR_DECKS_LIMIT = 8;

const chip = (active: boolean) =>
  `h-8 px-3 rounded-full text-sm border cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
    active
      ? 'border-foreground/40 bg-muted text-foreground font-medium'
      : 'border-border text-muted-foreground hover:text-foreground hover:bg-muted/40'
  }`;

const optionCard = (active: boolean) =>
  `p-3 rounded-lg border text-left flex items-center gap-3 cursor-pointer transition-colors ${
    active ? 'border-foreground/40 bg-muted' : 'border-border bg-background hover:bg-muted/50'
  }`;

/** How many cards peek out behind the active step, hinting at the steps still to come. */
const MAX_PEEK_CARDS = 2;

/**
 * The "Customize your experience" flow on Home: each question is a card in a stack
 * that slides away like a feed card. Answers are saved in one update on finish.
 */
export function OnboardingSteps({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const {
    preferences,
    decks,
    currentUid,
    authUser,
    recommendedDeckIds,
    recommendedStatus,
    libraryStatus,
  } = useWebStore();

  // Include optional auth step at the end when Firebase is configured and user isn't signed in.
  const [showAuthStep] = useState(() => isFirebaseConfigured && !authUser);
  const steps: readonly Step[] = showAuthStep
    ? ['subjects', 'motivation', 'goal', 'interests', 'decks', 'auth']
    : ['subjects', 'motivation', 'goal', 'interests', 'decks'];

  // Answers are kept locally until the user finishes, then written in one update.
  const [stepIndex, setStepIndexRaw] = useState(0);
  const [stepDir, setStepDir] = useState<1 | -1>(1);
  const setStepIndex = (nextIndex: number) => {
    setStepDir(nextIndex >= stepIndex ? 1 : -1);
    setStepIndexRaw(nextIndex);
  };
  const [subjectIds, setSubjectIds] = useState<string[]>(preferences.subjectIds ?? []);
  const [motivation, setMotivation] = useState(preferences.motivation ?? '');
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState(preferences.dailyGoalMinutes);
  const [interests, setInterests] = useState<string[]>(preferences.interests);
  const [selectedDeckIds, setSelectedDeckIds] = useState<Set<string> | null>(null);
  const [addSelectedDecks, setAddSelectedDecks] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const step: Step = steps[stepIndex]!;

  // Prefetch recommendations as soon as subjects are chosen, so the last step is instant.
  useEffect(() => {
    if (step !== 'subjects') void loadRecommendedDecks(subjectIds);
  }, [step, subjectIds]);

  // With no subjects picked, fall back to popular library decks (official first, then newest).
  const showPopular = subjectIds.length === 0;

  const recommended = useMemo(() => {
    if (showPopular) {
      return decks
        .filter((d) => !isOwnedDeck(d, currentUid))
        .sort(
          (a, b) =>
            Number(Boolean(b.isOfficial)) - Number(Boolean(a.isOfficial)) ||
            b.createdAt.localeCompare(a.createdAt)
        )
        .slice(0, POPULAR_DECKS_LIMIT);
    }
    const byId = new Map(decks.map((d) => [d.id, d]));
    return recommendedDeckIds
      .flatMap((id) => byId.get(id) ?? [])
      .filter((d) => !isOwnedDeck(d, currentUid));
  }, [showPopular, decks, recommendedDeckIds, currentUid]);

  const decksLoading = showPopular ? libraryStatus === 'loading' : recommendedStatus === 'loading';

  // Pre-select the top few once recommendations arrive (user can change it).
  const effectiveSelection = useMemo(
    () =>
      selectedDeckIds ??
      new Set(recommended.filter((d) => !d.inMyDecks).slice(0, PRESELECT_DECKS).map((d) => d.id)),
    [selectedDeckIds, recommended]
  );

  const toggle = (list: string[], item: string) =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

  const canContinue =
    step === 'subjects'
      ? subjectIds.length > 0
      : step === 'motivation'
        ? motivation !== ''
        : step === 'interests'
          ? interests.length >= REQUIRED_INTERESTS
          : true;

  const isLastStep = stepIndex === steps.length - 1;

  // Saves whatever was answered; skipped steps keep their previous/default values.
  const finish = ({ addDecks }: { addDecks: boolean }) => {
    if (addDecks) {
      for (const id of effectiveSelection) toggleWebDeckInMyDecks(id, true);
    }
    updateWebPreferences({
      subjectIds,
      motivation,
      dailyGoalMinutes,
      interests,
      onboardingCompleted: true,
    });
    onDone();
  };

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const user = await signInWithGoogle();
      if (user) {
        finish({ addDecks: addSelectedDecks });
      }
    } catch {
      setAuthError(t('onboarding.auth_error'));
    } finally {
      setAuthBusy(false);
    }
  };

  const next = () => {
    if (!canContinue) return;
    if (step === 'decks') setAddSelectedDecks(true);
    if (isLastStep) finish({ addDecks: step === 'auth' ? addSelectedDecks : true });
    else setStepIndex(stepIndex + 1);
  };

  /** Skips only the current step; skipping the last one finishes without adding decks (or without signing in). */
  const skipStep = () => {
    if (step === 'decks') setAddSelectedDecks(false);
    if (isLastStep) finish({ addDecks: step === 'auth' ? addSelectedDecks : false });
    else setStepIndex(stepIndex + 1);
  };

  const peekCount = Math.min(MAX_PEEK_CARDS, steps.length - 1 - stepIndex);

  return (
    <div className="relative w-full max-w-xl h-full max-h-[720px] flex flex-col">
      {/* Cards for the remaining steps peek out below the active one. */}
      {Array.from({ length: peekCount }, (_, i) => (
        <div
          key={`peek-${i}`}
          aria-hidden="true"
          style={{ transform: `translate3d(0, ${(i + 1) * 10}px, 0) scale(${1 - (i + 1) * 0.04})` }}
          className="absolute inset-0 rounded-2xl border border-border/60 bg-card/70 transition-transform duration-300"
        />
      ))}

      <AnimatePresence mode="popLayout" initial={false} custom={stepDir}>
        <motion.section
          key={step}
          custom={stepDir}
          initial={{ y: stepDir * 60, opacity: 0, scale: 0.97 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          variants={{ exit: (dir: 1 | -1) => ({ y: -dir * 120, opacity: 0, scale: 0.96 }) }}
          exit="exit"
          transition={{ duration: 0.22, ease: 'easeOut' }}
          aria-labelledby="onboarding-step-title"
          className="relative z-10 flex-1 min-h-0 flex flex-col rounded-2xl border border-border bg-card shadow-sm overflow-hidden"
        >
          <div className="px-5 sm:px-7 pt-5 sm:pt-6 pb-4 space-y-3 shrink-0">
            <div className="flex gap-1" aria-hidden="true">
              {steps.map((s, i) => (
                <div
                  key={s}
                  className={`h-1 flex-1 rounded-full ${i <= stepIndex ? 'bg-primary' : 'bg-muted'}`}
                />
              ))}
            </div>
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                {t('onboarding.step', { current: stepIndex + 1, total: steps.length })}
              </p>
              <button
                type="button"
                onClick={skipStep}
                className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {t('onboarding.skip')}
              </button>
            </div>
            <div className="space-y-1">
              <h1 id="onboarding-step-title" className="text-xl font-semibold">
                {t(`onboarding.${step}_title`)}
              </h1>
              <p className="text-sm text-muted-foreground text-balance">
                {step === 'interests'
                  ? t('onboarding.interests_hint', { count: REQUIRED_INTERESTS })
                  : step === 'decks' && showPopular
                    ? t('onboarding.decks_hint_popular')
                    : t(`onboarding.${step}_hint`)}
              </p>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-7 pb-6">
            {step === 'subjects' && (
              <div className="space-y-5">
                {LIBRARY_CATEGORIES.map((cat) => {
                  const Icon = ICONS[cat.icon] ?? LayoutGrid;
                  return (
                    <section key={cat.id} className="space-y-2">
                      <h2 className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                        <Icon className="w-3.5 h-3.5" /> {cat.label}
                      </h2>
                      <div className="flex flex-wrap gap-1.5">
                        {cat.subjects.map((sub) => {
                          const active = subjectIds.includes(sub);
                          return (
                            <button
                              key={sub}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setSubjectIds(toggle(subjectIds, sub))}
                              className={chip(active)}
                            >
                              {active && <Check className="w-3.5 h-3.5" />}
                              <StableLabel>{formatSubjectLabel(sub)}</StableLabel>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
              </div>
            )}

            {step === 'motivation' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="radiogroup">
                {MOTIVATIONS.map((m) => {
                  const Icon = ICONS[m.icon] ?? LayoutGrid;
                  const active = motivation === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setMotivation(m.id)}
                      className={optionCard(active)}
                    >
                      <div className="w-8 h-8 rounded-md bg-background border border-border flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <span className="text-sm font-medium">{m.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {step === 'goal' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="radiogroup">
                {DAILY_GOALS.map((g) => {
                  const Icon = ICONS[g.icon] ?? Target;
                  const active = dailyGoalMinutes === g.minutes;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setDailyGoalMinutes(g.minutes)}
                      className={optionCard(active)}
                    >
                      <div className="w-8 h-8 rounded-md bg-background border border-border flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-sm font-medium">{g.label}</div>
                        <div className="text-xs text-muted-foreground">
                          {t('onboarding.goal_minutes', { count: g.minutes })}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {step === 'interests' && (
              <div className="space-y-4">
                <p className="text-xs text-muted-foreground tabular-nums">
                  {t('onboarding.interests_selected', {
                    selected: interests.length,
                    required: REQUIRED_INTERESTS,
                  })}
                </p>
                {INTEREST_CATEGORIES.map((cat) => (
                  <section key={cat.id} className="space-y-2">
                    <h2 className="text-xs font-medium text-muted-foreground">
                      {cat.emoji} {cat.label}
                    </h2>
                    <div className="flex flex-wrap gap-1.5">
                      {cat.items.map((item) => {
                        const active = interests.includes(item);
                        return (
                          <button
                            key={item}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setInterests(toggle(interests, item))}
                            className={chip(active)}
                          >
                            {active && <Check className="w-3.5 h-3.5" />}
                            <StableLabel>{item}</StableLabel>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}

            {step === 'decks' &&
              (decksLoading ? (
                <DeckListSkeleton rows={4} />
              ) : recommended.length === 0 ? (
                <p className="text-sm text-muted-foreground py-8 text-center text-balance">
                  {t('onboarding.decks_empty')}
                </p>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    {t('onboarding.decks_selected', { count: effectiveSelection.size })}
                  </p>
                  <ul className="divide-y divide-border border-y border-border">
                    {recommended.map((deck) => {
                      const color = resolveDeckColor(deck.color);
                      const already = Boolean(deck.inMyDecks);
                      const checked = already || effectiveSelection.has(deck.id);
                      return (
                        <li key={deck.id}>
                          <label
                            className={`flex items-center gap-3 py-3 ${already ? 'opacity-60' : 'cursor-pointer'}`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={already}
                              onChange={() => {
                                const nextSel = new Set(effectiveSelection);
                                if (nextSel.has(deck.id)) nextSel.delete(deck.id);
                                else nextSel.add(deck.id);
                                setSelectedDeckIds(nextSel);
                              }}
                              className="w-4 h-4 accent-primary shrink-0"
                            />
                            <div
                              style={{ backgroundColor: `${color}1A` }}
                              className="w-9 h-9 rounded-md flex items-center justify-center text-lg shrink-0"
                            >
                              {deck.icon || '📚'}
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm font-medium truncate">{deck.title}</div>
                              <div className="text-xs text-muted-foreground truncate">
                                {formatSubjectLabel(deck.subject)} ·{' '}
                                {t('common.cards_count', { count: deck.cards.length })}
                              </div>
                            </div>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}

            {step === 'auth' && (
              <div className="pt-6 max-w-sm mx-auto">
                <div className="space-y-4 text-center">
                  <div className="w-12 h-12 mx-auto rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                    <img src="/mnemocard.svg" alt="" className="w-7 h-7" />
                  </div>
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() => void handleGoogleSignIn()}
                      className="w-full h-11 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium flex items-center justify-center gap-2.5 hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-60"
                    >
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="currentColor"
                          d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.24-.92 2.29-1.97 2.99v2.48h3.18c1.86-1.71 2.93-4.24 2.93-7.25 0-.41-.04-.81-.1-1.2h-.13Z"
                        />
                        <path
                          fill="currentColor"
                          d="M12.17 22c2.66 0 4.89-.88 6.52-2.38l-3.18-2.48c-.88.59-2.01.94-3.34.94-2.57 0-4.74-1.73-5.52-4.06H3.37v2.55A9.83 9.83 0 0 0 12.17 22Z"
                        />
                        <path
                          fill="currentColor"
                          d="M6.65 14.02a5.9 5.9 0 0 1 0-3.8V7.67H3.37a9.83 9.83 0 0 0 0 8.9l3.28-2.55Z"
                        />
                        <path
                          fill="currentColor"
                          d="M12.17 6.16c1.45 0 2.75.5 3.77 1.48l2.83-2.83C17.05 3.21 14.82 2.24 12.17 2.24a9.83 9.83 0 0 0-8.8 5.43l3.28 2.55c.78-2.33 2.95-4.06 5.52-4.06Z"
                        />
                      </svg>
                      <span>{t('auth.continue_google')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() => finish({ addDecks: addSelectedDecks })}
                      className="w-full h-10 px-4 rounded-lg border border-border text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {t('onboarding.auth_skip')}
                    </button>
                  </div>
                  {authError && (
                    <p className="text-xs text-destructive" role="alert">
                      {authError}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          <footer className="shrink-0 border-t border-border">
            <div className="px-5 sm:px-7 h-16 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setStepIndex(Math.max(0, stepIndex - 1))}
                disabled={stepIndex === 0}
                className="h-9 px-4 rounded-md text-sm font-medium text-muted-foreground hover:text-foreground cursor-pointer disabled:invisible"
              >
                {t('onboarding.back')}
              </button>
              <button
                type="button"
                onClick={next}
                disabled={!canContinue}
                className="h-9 px-5 rounded-md bg-primary text-primary-foreground text-sm font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isLastStep ? t('onboarding.finish') : t('onboarding.continue')}
              </button>
            </div>
          </footer>
        </motion.section>
      </AnimatePresence>
    </div>
  );
}
