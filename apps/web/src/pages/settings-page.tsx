import { useState } from 'react';
import { Link } from 'react-router';
import {
  INTEREST_CATEGORIES,
  LIBRARY_CATEGORIES,
  SCROLL_SENSITIVITY_MAX,
  SCROLL_SENSITIVITY_MIN,
  SCROLL_SENSITIVITY_STEP,
  formatSubjectLabel,
  normalizeScrollSensitivity,
  type UserPreferences,
} from '@mnemocard/core';

import { Footer } from '@/components/footer';
import { StableLabel } from '@/components/stable-label';
import { Navbar } from '@/components/navbar';
import { useI18n } from '@/i18n';
import {
  resetWebStore,
  updateWebPreferences,
  useWebStore,
} from '@/lib/local-store';

type SettingsDraft = Omit<
  Pick<
    UserPreferences,
    'dailyGoalMinutes' | 'answerSide' | 'autoPlayAudio' | 'scrollSensitivity' | 'interests'
  >,
  never
> & {
  subjectIds: string[];
};

function toDraft(prefs: UserPreferences): SettingsDraft {
  return {
    dailyGoalMinutes: prefs.dailyGoalMinutes,
    answerSide: prefs.answerSide,
    autoPlayAudio: prefs.autoPlayAudio,
    scrollSensitivity: prefs.scrollSensitivity,
    subjectIds: prefs.subjectIds ?? [],
    interests: prefs.interests,
  };
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function isSameDraft(a: SettingsDraft, b: SettingsDraft): boolean {
  return (
    a.dailyGoalMinutes === b.dailyGoalMinutes &&
    a.answerSide === b.answerSide &&
    a.autoPlayAudio === b.autoPlayAudio &&
    a.scrollSensitivity === b.scrollSensitivity &&
    sameList(a.subjectIds, b.subjectIds) &&
    sameList(a.interests, b.interests)
  );
}

export default function SettingsPage() {
  const { t } = useI18n();
  const { preferences } = useWebStore();
  const saved = toDraft(preferences);
  const [draft, setDraft] = useState<SettingsDraft | null>(null);
  const current = draft ?? saved;
  const isDirty = draft !== null && !isSameDraft(draft, saved);

  const patchDraft = (patch: Partial<SettingsDraft>) => {
    setDraft((prev) => {
      const next = { ...(prev ?? saved), ...patch };
      return isSameDraft(next, saved) ? null : next;
    });
  };

  const toggleInterest = (item: string) => {
    const next = current.interests.includes(item)
      ? current.interests.filter((x) => x !== item)
      : [...current.interests, item];
    patchDraft({ interests: next });
  };

  const toggleSubject = (sub: string) => {
    const next = current.subjectIds.includes(sub)
      ? current.subjectIds.filter((x) => x !== sub)
      : [...current.subjectIds, sub];
    patchDraft({ subjectIds: next });
  };

  const handleSave = () => {
    if (!draft) return;
    updateWebPreferences(draft);
    setDraft(null);
  };

  const segBtn = (active: boolean) =>
    `h-8 px-2.5 sm:px-3 rounded-md text-sm cursor-pointer transition-colors ${
      active ? 'bg-muted text-foreground font-medium' : 'text-muted-foreground hover:text-foreground'
    }`;

  return (
    <div className="min-h-dvh flex flex-col bg-background text-foreground">
      <Navbar />

      <main className="max-w-5xl w-full mx-auto px-4 sm:px-6 pt-8 pb-16 space-y-8">
        <h1 className="text-xl font-semibold">{t('settings.title')}</h1>

        <section className="space-y-3">
          <h2 className="text-sm font-medium text-muted-foreground">{t('settings.study')}</h2>
          <div className="divide-y divide-border border-y border-border">
            <div className="flex flex-wrap items-center justify-between gap-2 py-2 min-h-12">
              <span className="text-sm">{t('settings.daily_goal')}</span>
              <div className="flex flex-wrap gap-1">
                {[5, 15, 30, 60].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => patchDraft({ dailyGoalMinutes: mins })}
                    className={segBtn(current.dailyGoalMinutes === mins)}
                  >
                    <StableLabel>{t('settings.minutes_short', { count: mins })}</StableLabel>
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 py-2 min-h-12">
              <span className="text-sm">{t('settings.answer_side')}</span>
              <div className="flex flex-wrap gap-1">
                {(['term', 'definition'] as const).map((side) => (
                  <button
                    key={side}
                    type="button"
                    onClick={() => patchDraft({ answerSide: side })}
                    className={`${segBtn(current.answerSide === side)} capitalize`}
                  >
                    <StableLabel>{t(side === 'term' ? 'common.term' : 'common.definition')}</StableLabel>
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-center justify-between h-12 cursor-pointer">
              <span className="text-sm">{t('settings.autoplay')}</span>
              <input
                type="checkbox"
                checked={current.autoPlayAudio}
                onChange={(e) => patchDraft({ autoPlayAudio: e.target.checked })}
                className="w-4 h-4 accent-primary"
              />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 min-h-12">
              <div className="min-w-0">
                <label htmlFor="scroll-sensitivity" className="text-sm">
                  {t('settings.scroll_sensitivity')}
                </label>
                <p className="text-xs text-muted-foreground mt-0.5 text-balance">
                  {t('settings.scroll_sensitivity_hint')}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <input
                  id="scroll-sensitivity"
                  type="range"
                  min={SCROLL_SENSITIVITY_MIN}
                  max={SCROLL_SENSITIVITY_MAX}
                  step={SCROLL_SENSITIVITY_STEP}
                  value={current.scrollSensitivity}
                  onChange={(e) =>
                    patchDraft({
                      scrollSensitivity: normalizeScrollSensitivity(Number(e.target.value)),
                    })
                  }
                  aria-valuetext={`${current.scrollSensitivity}×`}
                  className="w-40 accent-primary cursor-pointer"
                />
                <span className="w-10 text-right text-sm tabular-nums">
                  {current.scrollSensitivity}×
                </span>
              </div>
            </div>
          </div>
        </section>

        <section className="space-y-3">
          <div>
            <h2 className="text-sm font-medium text-muted-foreground">{t('settings.subjects')}</h2>
            <p className="text-xs text-muted-foreground mt-0.5 text-balance">
              {t('settings.subjects_hint')}
            </p>
          </div>
          <div className="space-y-4">
            {LIBRARY_CATEGORIES.map((cat) => (
              <div key={cat.id} className="space-y-1.5">
                <div className="text-xs text-muted-foreground">{cat.label}</div>
                <div className="flex flex-wrap gap-1.5">
                  {cat.subjects.map((sub) => {
                    const active = current.subjectIds.includes(sub);
                    return (
                      <button
                        key={sub}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleSubject(sub)}
                        className={`h-7 px-2.5 rounded-md text-xs border cursor-pointer ${
                          active
                            ? 'border-foreground/40 bg-muted text-foreground font-medium'
                            : 'border-border text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <StableLabel>{formatSubjectLabel(sub)}</StableLabel>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <div>
            <h2 className="text-sm font-medium text-muted-foreground">{t('settings.interests')}</h2>
            <p className="text-xs text-muted-foreground mt-0.5 text-balance">
              {t('settings.interests_hint')}
            </p>
          </div>
          <div className="space-y-4">
            {INTEREST_CATEGORIES.map((cat) => (
              <div key={cat.id} className="space-y-1.5">
                <div className="text-xs text-muted-foreground">{cat.label}</div>
                <div className="flex flex-wrap gap-1.5">
                  {cat.items.map((item) => {
                    const active = current.interests.includes(item);
                    return (
                      <button
                        key={item}
                        type="button"
                        onClick={() => toggleInterest(item)}
                        className={`h-7 px-2.5 rounded-md text-xs border cursor-pointer ${
                          active
                            ? 'border-foreground/40 bg-muted text-foreground font-medium'
                            : 'border-border text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <StableLabel>{item}</StableLabel>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="flex flex-col items-start gap-3">
          <Link to="/?onboarding=1" className="text-sm hover:underline">
            {t('settings.redo_onboarding')}
          </Link>
          <button
            type="button"
            onClick={() => {
              if (window.confirm(t('settings.reset_confirm'))) {
                setDraft(null);
                resetWebStore();
              }
            }}
            className="text-sm text-red-600 dark:text-red-400 hover:underline cursor-pointer"
          >
            {t('settings.reset')}
          </button>
        </section>
      </main>

      {isDirty && (
        <div
          role="region"
          aria-label={t('settings.unsaved_changes')}
          className="fixed bottom-5 right-4 left-4 sm:left-auto sm:right-5 z-50 max-w-md ml-auto rounded-lg border border-border bg-card text-card-foreground shadow-lg px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
        >
          <span className="font-medium text-muted-foreground">{t('settings.unsaved_changes')}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="h-8 px-3 rounded-md border border-border font-medium hover:bg-muted cursor-pointer"
            >
              {t('settings.discard')}
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="h-8 px-3.5 rounded-md bg-primary text-primary-foreground font-medium hover:opacity-90 cursor-pointer"
            >
              {t('settings.save')}
            </button>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}
