import { useMemo, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { planFill, type FieldConfig, type FillCard } from '@mnemocard/core';
import type { FillDeckResult } from '@mnemocard/ai';

import { AgentThinkingText } from '@/components/agent-thinking-text';
import { useI18n } from '@/i18n';
import type { ColumnIssue, ColumnIssues } from '@/lib/column-issues';

/** Columns AI won't fill, each with a one-tap language fix where there is one. */
export function FillWarnings({
  issues,
  onFixLang,
}: {
  issues: readonly ColumnIssue[];
  onFixLang: (index: number, lang: string) => void;
}) {
  if (issues.length === 0) return null;
  return (
    <div className="space-y-1.5">
      {issues.map((issue) => (
        <div
          key={issue.index}
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md border border-amber-500/30 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300"
        >
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{issue.message}</span>
          </span>
          {issue.fix && (
            <button
              type="button"
              onClick={() => onFixLang(issue.index, issue.fix!.lang)}
              className="px-2 py-0.5 rounded border border-current font-medium hover:bg-amber-500/10 cursor-pointer shrink-0"
            >
              {issue.fix.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * The "fill in missing fields" part of the Generate panel: how many cells AI would
 * write, which filled columns to rewrite too, and the fill button.
 */
export function FillPanel({
  fields,
  fieldIds,
  names,
  cards,
  issues,
  busy,
  disabled,
  progress,
  onFill,
  onCancel,
  onFixLang,
}: {
  fields: readonly FieldConfig[];
  fieldIds: readonly string[];
  names: readonly string[];
  cards: readonly FillCard[];
  issues: ColumnIssues;
  /** A fill is running. */
  busy: boolean;
  /** Something else (topic generation) is running. */
  disabled: boolean;
  progress: { done: number; total: number } | null;
  onFill: (rewrite: number[]) => void;
  onCancel: () => void;
  onFixLang: (index: number, lang: string) => void;
}) {
  const { t } = useI18n();
  const [rewriteOn, setRewriteOn] = useState(false);
  // Columns are unticked by id, so new and reordered columns start ticked.
  const [rewriteOff, setRewriteOff] = useState<ReadonlySet<string>>(() => new Set());

  const base = useMemo(() => planFill(fields, cards), [fields, cards]);
  const filled = (card: FillCard, i: number) => (card.content[i] ?? '').trim() !== '';
  const candidates = fields
    .map((_, i) => i)
    .filter(
      (i) =>
        i !== base.mainTerm &&
        fields[i]!.type === 'text' &&
        !base.columns[i]!.blocked &&
        cards.some((c) => filled(c, i))
    );
  const rewrite = rewriteOn ? candidates.filter((i) => !rewriteOff.has(fieldIds[i]!)) : [];
  const plan = rewrite.length > 0 ? planFill(fields, cards, { rewrite }) : base;
  const byId = new Map(cards.map((c) => [c.id, c]));
  const rewriting = plan.cards.reduce(
    (n, c) => n + c.cells.filter((i) => filled(byId.get(c.id)!, i)).length,
    0
  );
  const hasText = cards.some((c) => fields.some((f, i) => f.type === 'text' && filled(c, i)));

  const summary = !hasText
    ? t('editor.fill_needs_text')
    : plan.cellCount === 0
      ? t('editor.fill_nothing')
      : t('editor.fill_summary', { count: plan.cellCount });

  const handleFill = () => {
    if (rewriting > 0 && !window.confirm(t('editor.rewrite_confirm', { count: rewriting }))) return;
    onFill(rewrite);
  };

  const toggleColumn = (id: string) =>
    setRewriteOff((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-medium">{t('editor.fill_title')}</div>
          <div className="text-xs text-muted-foreground">{summary}</div>
        </div>
        <div className="flex items-center gap-2">
          {busy && (
            <button
              type="button"
              onClick={onCancel}
              className="h-9 px-3 rounded-md border border-border text-sm hover:bg-muted cursor-pointer"
            >
              {t('editor.cancel')}
            </button>
          )}
          <button
            type="button"
            disabled={busy || disabled || plan.cellCount === 0}
            onClick={handleFill}
            className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            aria-busy={busy}
          >
            {t('editor.fill_button')}
          </button>
        </div>
      </div>

      {/* Progress shows here rather than in the button, as for Generate. */}
      {busy && (
        <div className="rounded-md border border-border/70 bg-muted/30 px-3 py-2 text-xs font-medium text-muted-foreground">
          <AgentThinkingText
            text={
              progress?.total
                ? t('editor.filling', { done: progress.done, total: progress.total })
                : t('editor.thinking')
            }
          />
        </div>
      )}

      {candidates.length > 0 && (
        <div className="space-y-1.5">
          <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={rewriteOn}
              disabled={busy}
              onChange={(e) => setRewriteOn(e.target.checked)}
              className="accent-primary cursor-pointer"
            />
            {t('editor.rewrite_toggle')}
          </label>
          {rewriteOn && (
            <div className="flex flex-wrap gap-1.5 pl-5">
              {candidates.map((i) => {
                const id = fieldIds[i]!;
                const on = !rewriteOff.has(id);
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={on}
                    disabled={busy}
                    onClick={() => toggleColumn(id)}
                    className={`h-7 px-2.5 rounded-full border text-xs cursor-pointer transition-colors ${
                      on
                        ? 'border-foreground/30 bg-muted text-foreground font-medium'
                        : 'border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {names[i]}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {[...issues.flagged, ...issues.waiting].map((issue) => (
        <div key={issue.index} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span>{issue.message}</span>
          {issue.fix && (
            <button
              type="button"
              onClick={() => onFixLang(issue.index, issue.fix!.lang)}
              className="font-medium text-foreground underline underline-offset-2 hover:no-underline cursor-pointer"
            >
              {issue.fix.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/** Toast showing how the last fill went, with Confirm, Undo, and an optional follow-up fix. */
export function FillResultBar({
  result,
  canUndo,
  onUndo,
  onConfirm,
  onDismiss,
  hint,
}: {
  result: FillDeckResult;
  canUndo: boolean;
  onUndo: () => void;
  onConfirm: () => void;
  onDismiss: () => void;
  hint?: { message: string; action?: { label: string; onClick: () => void } };
}) {
  const { t } = useI18n();
  const parts = [t('editor.fill_done', { count: result.filled })];
  if (result.notApplicable > 0) parts.push(t('editor.fill_left_empty', { count: result.notApplicable }));
  if (result.failed > 0) parts.push(t('editor.fill_failed', { count: result.failed }));
  if (result.aborted) parts.unshift(t('editor.fill_stopped'));
  const nothingFilled = result.filled === 0;

  if (nothingFilled) {
    return (
      <div
        role="status"
        className="fixed bottom-5 right-4 left-4 sm:left-auto sm:right-5 z-50 max-w-md ml-auto rounded-lg border border-amber-500/40 bg-card text-amber-800 dark:text-amber-300 shadow-lg px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span className="font-semibold">{parts.join(' · ')}</span>
          {hint && <span>{hint.message}</span>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {hint?.action && (
            <button
              type="button"
              onClick={hint.action.onClick}
              className="px-2 py-1 rounded border border-current font-medium hover:bg-amber-500/10 cursor-pointer"
            >
              {hint.action.label}
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label={t('editor.dismiss')}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="fixed bottom-5 right-4 left-4 sm:left-auto sm:right-5 z-50 max-w-md ml-auto rounded-lg border border-border bg-card text-card-foreground shadow-lg px-3.5 py-2.5 space-y-1.5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <span className="font-semibold text-emerald-600 dark:text-emerald-400">{parts.join(' · ')}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onConfirm}
            className="px-2 py-1 rounded bg-primary text-primary-foreground font-medium hover:opacity-90 cursor-pointer"
          >
            {t('editor.confirm')}
          </button>
          {canUndo && (
            <button
              type="button"
              onClick={onUndo}
              className="px-2 py-1 rounded border border-border font-medium hover:bg-muted cursor-pointer"
            >
              {t('editor.undo')}
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label={t('editor.dismiss')}
            className="p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      {hint && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
          <span>{hint.message}</span>
          {hint.action && (
            <button
              type="button"
              onClick={hint.action.onClick}
              className="font-medium text-foreground underline underline-offset-2 hover:no-underline cursor-pointer"
            >
              {hint.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
