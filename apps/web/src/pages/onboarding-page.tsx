import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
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

const chip = (active: boolean) =>
  `h-8 px-3 rounded-full text-sm border cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
    active
      ? 'border-foreground/40 bg-muted text-foreground font-medium'
      : 'border-border text-muted-foreground hover:text-foreground hover:bg-muted/40'
  }`;

const optionCard = (active: boolean) =>
  `p-3 rounded-lg border text-left flex items-center gap-3 cursor-pointer transition-colors ${
    active ? 'border-foreground/40 bg-muted' : 'border-border bg-card hover:bg-muted/50'
  }`;

export default function OnboardingPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { preferences, decks, currentUid, authUser, recommendedDeckIds, recommendedStatus } =
    useWebStore();

  // Include optional auth step at the end when Firebase is configured and user isn't signed in.
  const [showAuthStep] = useState(() => isFirebaseConfigured && !authUser);
  const steps: readonly Step[] = showAuthStep
    ? ['subjects', 'motivation', 'goal', 'interests', 'decks', 'auth']
    : ['subjects', 'motivation', 'goal', 'interests', 'decks'];

  // Answers are kept locally until the user finishes, then written in one update.
  const [stepIndex, setStepIndex] = useState(0);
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

  const recommended = useMemo(() => {
    const byId = new Map(decks.map((d) => [d.id, d]));
    return recommendedDeckIds
      .flatMap((id) => byId.get(id) ?? [])
      .filter((d) => !isOwnedDeck(d, currentUid));
  }, [decks, recommendedDeckIds, currentUid]);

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
    navigate('/', { replace: true });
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

  return (
    <div className="min-h-dvh flex flex-col bg-background text-foreground">
      <header className="mx-auto max-w-2xl w-full px-4 sm:px-6 h-12 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <img src="/mnemocard.svg" alt="" className="w-6 h-6" />
          <span className="font-display text-lg">MnemoCard</span>
        </Link>
        <button
          type="button"
          onClick={skipStep}
          className="text-sm text-muted-foreground hover:text-foreground cursor-pointer"
        >
          {t('onboarding.skip')}
        </button>
      </header>

      <main className="max-w-2xl w-full mx-auto px-4 sm:px-6 pt-6 pb-28 flex-1 space-y-6">
        <div className="space-y-3">
          <div className="flex gap-1" aria-hidden="true">
            {steps.map((s, i) => (
              <div
                key={s}
                className={`h-1 flex-1 rounded-full ${i <= stepIndex ? 'bg-primary' : 'bg-muted'}`}
              />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {t('onboarding.step', { current: stepIndex + 1, total: steps.length })}
          </p>
          <div className="space-y-1">
            <h1 className="text-xl font-semibold">{t(`onboarding.${step}_title`)}</h1>
            <p className="text-sm text-muted-foreground text-balance">
              {step === 'interests'
                ? t('onboarding.interests_hint', { count: REQUIRED_INTERESTS })
                : t(`onboarding.${step}_hint`)}
            </p>
          </div>
        </div>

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
          (recommendedStatus === 'loading' ? (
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
          <div className="pt-2 space-y-4 max-w-sm mx-auto">
            <div className="rounded-xl border border-border bg-card p-6 space-y-4 text-center">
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
      </main>

      <footer className="fixed bottom-0 inset-x-0 border-t border-border glass-panel">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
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
    </div>
  );
}
