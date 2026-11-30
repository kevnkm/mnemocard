import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { AlertTriangle, ChevronDown, ChevronRight, Minus, Plus, X } from 'lucide-react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { restrictToHorizontalAxis, restrictToVerticalAxis } from '@dnd-kit/modifiers';
import {
  disambiguateFieldNames,
  effectiveFieldLang,
  fieldLangOptions,
  fieldLanguage,
  fieldTypeForLabel,
  findMainTermIndex,
  isFieldLangConfigurable,
  isOwnedDeck,
  langForNewField,
  normalizeFieldLangs,
  planColumns,
  relabelField,
  toFieldLabelId,
  alignCells,
  DECK_THEME_COLORS,
  LIBRARY_CATEGORIES,
  MAX_IMPORT_COLUMNS,
  type FieldConfig,
  type MnemonicPayload,
  type StudyDeck,
} from '@mnemocard/core';
import {
  applyColumnSuggestion,
  findBlankColumns,
  InvalidModelReplyError,
  type ColumnLangChange,
  type ColumnSuggestion,
  type GenerateDeckStage,
  type GeneratedCardDraft,
  type SuggestedColumn,
} from '@mnemocard/ai';

import { AgentThinkingText } from '@/components/agent-thinking-text';
import { ColumnSuggestionCard } from '@/components/column-suggestion-card';
import { DeckAppearance } from '@/components/deck-appearance';
import { FillPanel, FillResultBar, FillWarnings } from '@/components/deck-fill';
import { Footer } from '@/components/footer';
import { SortableItem } from '@/components/sortable-item';
import { SubjectDropdown } from '@/components/subject-dropdown';
import { FieldLabelDropdown } from '@/components/field-label-dropdown';
import { FieldLangPicker } from '@/components/field-lang-picker';
import { ImportPanel } from '@/components/import-panel';
import { MediaFieldCell } from '@/components/media-field-cell';
import { Navbar } from '@/components/navbar';
import { fieldLabel, useI18n } from '@/i18n';
import { MAX_CARDS_PER_DECK, MAX_OWNED_DECKS } from '@/lib/cloud-decks';
import { getHybridAIClient, isFirebaseConfigured } from '@/lib/firebase';
import { useColumnIssues } from '@/lib/column-issues';
import { saveWebDeck, signInWithGoogle, useWebStore } from '@/lib/local-store';
import { useDeckFill } from '@/lib/use-deck-fill';

interface DraftCard {
  id: string;
  content: string[];
}

const DEFAULT_FIELDS: FieldConfig[] = [
  { label: 'term', type: 'text', lang: 'en', role: 'subject' },
  { label: 'definition', type: 'text', lang: 'en', role: 'target' },
];

const MNEMONIC_LABELS: ReadonlySet<string> = new Set(['mnemonics', 'story', 'acronym', 'analogy']);

function formatMnemonicPayload(mnemonic?: MnemonicPayload): string {
  if (!mnemonic) return '';
  switch (mnemonic.kind) {
    case 'story':
      return mnemonic.text;
    case 'acronym':
      return `${mnemonic.word}: ${mnemonic.items.join(', ')}`;
    case 'analogy':
      return `${mnemonic.comparison} — ${mnemonic.explanation}`;
    case 'root':
      return `${mnemonic.root} (${mnemonic.origin}): ${mnemonic.meaning}`;
    case 'formula':
      return `${mnemonic.formula} — ${mnemonic.explanation}`;
  }
}

const newFieldId = () => `field-${Math.random().toString(36).slice(2, 8)}`;

/**
 * The deck's subject if it's one of its category's library subjects, else "". Older
 * decks were saved with "general" or the category id as their subject.
 */
function librarySubject(category: string, subject: string): string {
  return LIBRARY_CATEGORIES.some((c) => c.id === category && c.subjects.includes(subject)) ? subject : '';
}

function createEmptyCard(len: number): DraftCard {
  return {
    id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    content: Array.from({ length: len }, () => ''),
  };
}

function EditorForm({ existingDeck }: { existingDeck?: StudyDeck }) {
  const navigate = useNavigate();
  const { t, locale } = useI18n();
  const { preferences, currentUid, authUser } = useWebStore();
  const [busyMediaCells, setBusyMediaCells] = useState<Set<string>>(() => new Set());
  const setMediaCellBusy = useCallback((cellKey: string, busy: boolean) => {
    setBusyMediaCells((prev) => {
      const has = prev.has(cellKey);
      if (busy === has) return prev;
      const next = new Set(prev);
      if (busy) next.add(cellKey);
      else next.delete(cellKey);
      return next;
    });
  }, []);
  const anyMediaBusy = busyMediaCells.size > 0;

  const [title, setTitle] = useState(existingDeck?.title ?? '');
  const [description, setDescription] = useState(existingDeck?.description ?? '');
  const [category, setCategory] = useState(existingDeck?.category ?? 'other');
  const [subject, setSubject] = useState(
    librarySubject(existingDeck?.category ?? 'other', existingDeck?.subject ?? '')
  );
  const [icon, setIcon] = useState(existingDeck?.icon ?? '🧠');
  const [color, setColor] = useState(existingDeck?.color ?? DECK_THEME_COLORS[0]);
  const [fieldConfigs, setFieldConfigs] = useState<FieldConfig[]>(
    existingDeck?.fieldConfigs?.length ? normalizeFieldLangs(existingDeck.fieldConfigs) : DEFAULT_FIELDS
  );
  const [fieldIds, setFieldIds] = useState<string[]>(() => fieldConfigs.map(newFieldId));
  // The columns as they are now, for generated rows that arrive after the user changed them.
  const fieldIdsRef = useRef(fieldIds);
  useEffect(() => {
    fieldIdsRef.current = fieldIds;
  }, [fieldIds]);
  const [genOpen, setGenOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [cards, setCards] = useState<DraftCard[]>(
    existingDeck?.cards?.length
      ? existingDeck.cards.map((c) => ({ id: c.id, content: [...c.content] }))
      : [createEmptyCard(2), createEmptyCard(2)]
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // Hybrid AI generator state
  const [aiTopic, setAiTopic] = useState('');
  const [cardCount, setCardCount] = useState(10);
  const [aiBusy, setAiBusy] = useState(false);
  const [checkingColumns, setCheckingColumns] = useState(false);
  const [columnSuggestion, setColumnSuggestion] = useState<ColumnSuggestion | null>(null);
  const [thoughtSummary, setThoughtSummary] = useState('');
  const [genStage, setGenStage] = useState<GenerateDeckStage | null>(null);
  const [thoughtsExpanded, setThoughtsExpanded] = useState(true);
  const [aiNotice, setAiNotice] = useState<{ message: string; detail?: string } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const fill = useDeckFill(setCards, fieldIds);
  const anyAIBusy = aiBusy || fill.busy || checkingColumns;
  const nonEmptyCardCount = cards.filter((c) => c.content.some((v) => v.trim())).length;
  const deckHasText = nonEmptyCardCount > 0;
  const maxGenerateCount = Math.min(50, Math.max(0, MAX_CARDS_PER_DECK - nonEmptyCardCount));
  const effectiveCardCount = maxGenerateCount > 0 ? Math.min(cardCount, maxGenerateCount) : 0;

  // Display names; repeated labels carry their language ("Definition (KO)").
  const fieldNames = useMemo(
    () => disambiguateFieldNames(fieldConfigs.map((cfg) => fieldLabel(t, cfg.label)), fieldConfigs),
    [fieldConfigs, t]
  );
  const fillColumns = useMemo(() => planColumns(fieldConfigs, cards), [fieldConfigs, cards]);
  const columnIssues = useColumnIssues(fieldConfigs, fillColumns, fieldNames);
  const blockedMessages = new Map(columnIssues.blocked.map((issue) => [issue.index, issue.message]));

  const setFieldLang = (index: number, lang: string) => {
    setColumnSuggestion(null);
    setFieldConfigs((prev) => prev.map((f, i) => (i === index ? { ...f, lang } : f)));
  };

  const handleFill = async (rewrite: number[]) => {
    setAiError(null);
    setAiNotice(null);
    try {
      await fill.run(
        getHybridAIClient(),
        {
          fields: fieldConfigs,
          cards,
          rewrite,
          deckTitle: title,
          deckDescription: description,
          interests: preferences.interests,
        },
        fieldIds
      );
    } catch (err) {
      setAiError(err instanceof Error ? err.message : t('editor.err_fill'));
    }
  };

  const runGenerate = async (activeFields: FieldConfig[], activeFieldIds: string[]) => {
    const topic = (aiTopic.trim() || title.trim()).slice(0, 2000);
    const mainTerm = findMainTermIndex(activeFields);
    const termColumn = mainTerm !== -1 ? mainTerm : activeFields.findIndex((f) => f.type === 'text');
    const existingTerms = cards.map((c) => c.content[termColumn] ?? '').filter((v) => v.trim());
    if (!topic) {
      setAiError(t('editor.err_topic'));
      return;
    }
    if (effectiveCardCount <= 0) {
      setAiError(t('editor.err_card_limit', { max: MAX_CARDS_PER_DECK }));
      return;
    }

    setAiBusy(true);
    setAiError(null);
    setAiNotice(null);
    setColumnSuggestion(null);
    fill.dismiss();
    setThoughtSummary('');
    setGenStage(null);
    setThoughtsExpanded(true);
    let responseStarted = false;
    // Fill the deck's own fields in order; an empty memory-aid field falls back to the card's mnemonic.
    const runId = Date.now();
    // Generated cells follow the columns as they were when Generate was clicked.
    const generatedFieldIds = activeFieldIds;
    let streamedCount = 0;
    const toDraftRow = (c: GeneratedCardDraft, n: number): DraftCard => {
      const mnemonic = formatMnemonicPayload(c.mnemonic);
      return {
        id: `draft-ai-${runId}-${n}`,
        content: activeFields.map(
          (cfg, i) => c.content[i] || (MNEMONIC_LABELS.has(toFieldLabelId(cfg.label) ?? '') ? mnemonic : '')
        ),
      };
    };
    // New cards go after the deck's own. The first ones to arrive replace the blank rows;
    // rows already added are never touched again, so edits made while generating stay.
    const addRows = (generated: GeneratedCardDraft[]) => {
      if (!generated.length) return;
      const rows = generated.map((c, i) => toDraftRow(c, streamedCount + i));
      const first = streamedCount === 0;
      streamedCount += generated.length;
      setCards((prev) => {
        // Columns may have been added, removed or moved since Generate was clicked.
        const aligned = rows.map((r) => ({ ...r, content: alignCells(r.content, generatedFieldIds, fieldIdsRef.current) }));
        return [...(first ? prev.filter((c) => c.content.some((v) => v.trim())) : prev), ...aligned];
      });
    };
    try {
      const result = await getHybridAIClient().generateDeck(
        {
          topicOrNotes: topic,
          cardCount: effectiveCardCount,
          category,
          interests: preferences.interests,
          fieldConfigs: activeFields,
          existingTerms,
        },
        {
          onThought: (summary) => {
            setThoughtSummary(summary);
          },
          onResponseChunk: () => {
            if (!responseStarted) {
              responseStarted = true;
              setThoughtsExpanded(false);
            }
          },
          onStage: setGenStage,
          onCards: addRows,
        }
      );

      const draft = result.data;
      if (!title.trim() && draft.title) setTitle(draft.title);
      if (!description.trim() && draft.description) setDescription(draft.description);
      // File the deck where the AI placed it in the library, unless the user already
      // picked a subject, or a category the AI disagrees with. Other > Other is the
      // catch-all, so a later generation can still file the deck somewhere better.
      const unfiled = !subject || (category === 'other' && subject === 'other');
      if (unfiled && (category === 'other' || draft.category === category)) {
        setCategory(draft.category);
        setSubject(draft.subject);
      }

      // The streamed cards are the result's first cards; add the ones that didn't stream.
      addRows(draft.cards.slice(streamedCount));

      setGenOpen(false);
      // Say which columns were left blank, e.g. a formula column on vocabulary cards.
      const total = draft.cards.length;
      const activeNames = disambiguateFieldNames(
        activeFields.map((cfg) => fieldLabel(t, cfg.label)),
        activeFields
      );
      const blanks = findBlankColumns(activeFields, draft.cards).map(({ field, cards: count }) =>
        count === total ? activeNames[field] : `${activeNames[field]} (${count}/${total})`
      );
      setAiNotice({
        message: t('editor.generated', { count: total }),
        detail: blanks.length ? t('editor.generated_blank', { columns: blanks.join(', ') }) : undefined,
      });
    } catch (err) {
      setAiError(
        err instanceof Error && !(err instanceof InvalidModelReplyError) ? err.message : t('editor.err_generate')
      );
    } finally {
      setAiBusy(false);
      setGenStage(null);
    }
  };

  const handleGenerate = async () => {
    const topic = (aiTopic.trim() || title.trim()).slice(0, 2000);
    if (!topic) {
      setAiError(t('editor.err_topic'));
      return;
    }
    if (effectiveCardCount <= 0) {
      setAiError(t('editor.err_card_limit', { max: MAX_CARDS_PER_DECK }));
      return;
    }

    setAiError(null);
    setAiNotice(null);
    setColumnSuggestion(null);
    fill.dismiss();

    const client = getHybridAIClient();
    if (!deckHasText && client.suggestColumns) {
      setCheckingColumns(true);
      try {
        const res = await client.suggestColumns({
          topicOrNotes: topic,
          fields: fieldConfigs,
          language: fieldLanguage(locale).english,
        });
        if (res.data) {
          setColumnSuggestion(res.data);
          return;
        }
      } catch {
        // Fail open: a check error should never block generating cards.
      } finally {
        setCheckingColumns(false);
      }
    }

    await runGenerate(fieldConfigs, fieldIds);
  };

  const handleApplySuggestion = (changes: ColumnLangChange[], add: SuggestedColumn[]) => {
    const nextFields = applyColumnSuggestion(fieldConfigs, changes, add);
    const addedCount = nextFields.length - fieldConfigs.length;
    const nextFieldIds = [...fieldIds, ...Array.from({ length: addedCount }, newFieldId)];
    setFieldConfigs(nextFields);
    setFieldIds(nextFieldIds);
    fieldIdsRef.current = nextFieldIds;
    if (addedCount > 0) {
      setCards((prev) =>
        prev.map((c) => ({ ...c, content: [...c.content, ...Array.from({ length: addedCount }, () => '')] }))
      );
    }
    setColumnSuggestion(null);
    void runGenerate(nextFields, nextFieldIds);
  };

  const stageText = (stage: GenerateDeckStage | null): string => {
    switch (stage?.stage) {
      case 'thinking':
        return stage.heading ? `${stage.heading}…` : t('editor.thinking');
      case 'writing_details':
        return t('editor.gen_writing_details');
      case 'writing_card':
        return stage.term
          ? t('editor.gen_writing_card_term', { index: stage.index, total: stage.total, term: stage.term })
          : t('editor.gen_writing_card', { index: stage.index, total: stage.total });
      case 'retrying':
        return t('editor.gen_retrying');
      default:
        return t('editor.gen_starting');
    }
  };
  const genStatus = stageText(genStage);
  const mainTermColumn = findMainTermIndex(fieldConfigs);
  const kanjiFillHint =
    fill.result &&
    mainTermColumn !== -1 &&
    toFieldLabelId(fieldConfigs[mainTermColumn]!.label) === 'kanji' &&
    (fill.result.notApplicable > 0 || fill.result.failed > 0) &&
    cards.some((c) => !(c.content[mainTermColumn] ?? '').trim())
      ? {
          message:
            fill.result.filled === 0
              ? t('editor.fill_kanji_hint_all')
              : t('editor.fill_kanji_hint_some'),
          action: {
            label: t('editor.use_japanese_term'),
            onClick: () => {
              setFieldConfigs((prev) =>
                prev.map((f, i) => (i === mainTermColumn ? { ...f, label: 'term', type: 'text', lang: 'ja' } : f))
              );
              fill.dismiss();
            },
          },
        }
      : undefined;

  const addField = () => {
    setColumnSuggestion(null);
    const label = 'other';
    setFieldConfigs((prev) => [...prev, { label, type: fieldTypeForLabel(label) ?? 'text', lang: langForNewField(prev), role: 'none' }]);
    setFieldIds((prev) => [...prev, newFieldId()]);
    setCards((prev) => prev.map((c) => ({ ...c, content: [...c.content, ''] })));
  };

  /**
   * Adds imported rows after the deck's written cards, dropping blank ones. Rows with more
   * cells than the deck has columns add columns, up to the deck's limit.
   */
  const handleImport = (rows: string[][]) => {
    const columns = Math.min(MAX_IMPORT_COLUMNS, Math.max(fieldConfigs.length, ...rows.map((r) => r.length)));
    const added = columns - fieldConfigs.length;
    if (added > 0) {
      setColumnSuggestion(null);
      setFieldConfigs((prev) => {
        const next = [...prev];
        for (let i = 0; i < added; i++) {
          next.push({ label: 'other', type: fieldTypeForLabel('other') ?? 'text', lang: langForNewField(next), role: 'none' });
        }
        return next;
      });
      setFieldIds((prev) => [...prev, ...Array.from({ length: added }, newFieldId)]);
    }
    const runId = Date.now();
    const fit = (content: readonly string[]) => Array.from({ length: columns }, (_, i) => content[i] ?? '');
    setCards((prev) => [
      ...prev.filter((c) => c.content.some((v) => v.trim())).map((c) => ({ ...c, content: fit(c.content) })),
      ...rows.map((row, n) => ({ id: `draft-import-${runId}-${n}`, content: fit(row) })),
    ]);
    setImportOpen(false);
    setAiError(null);
    setAiNotice({ message: t('editor.imported', { count: rows.length }) });
  };

  const removeField = (index: number) => {
    if (fieldConfigs.length <= 2) return;
    setColumnSuggestion(null);
    setFieldConfigs((prev) => prev.filter((_, i) => i !== index));
    setFieldIds((prev) => prev.filter((_, i) => i !== index));
    setCards((prev) =>
      prev.map((c) => ({ ...c, content: c.content.filter((_, i) => i !== index) }))
    );
  };

  const onFieldDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = fieldIds.indexOf(String(active.id));
    const to = fieldIds.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    setColumnSuggestion(null);
    setFieldIds((prev) => arrayMove(prev, from, to));
    setFieldConfigs((prev) => arrayMove(prev, from, to));
    setCards((prev) => prev.map((c) => ({ ...c, content: arrayMove(c.content, from, to) })));
  };

  const onCardDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    setCards((prev) => {
      const from = prev.findIndex((c) => c.id === active.id);
      const to = prev.findIndex((c) => c.id === over.id);
      return from < 0 || to < 0 ? prev : arrayMove(prev, from, to);
    });
  };

  // Repeated labels carry their language in placeholders ("definition (KO)").
  const fieldPlaceholderNames = disambiguateFieldNames(
    fieldConfigs.map((cfg) => fieldLabel(t, cfg.label).toLowerCase()),
    fieldConfigs
  );
  const gridCols = `1.5rem repeat(${fieldConfigs.length}, minmax(9rem, 1fr)) 1.5rem`;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setAiError(t('editor.err_title'));
      return;
    }
    const nonEmpty = cards.filter((c) => c.content.some((v) => v.trim().length > 0));
    if (nonEmpty.length === 0) {
      setAiError(t('editor.err_cards'));
      return;
    }
    if (nonEmpty.length > MAX_CARDS_PER_DECK) {
      setAiError(t('editor.err_card_limit', { max: MAX_CARDS_PER_DECK }));
      return;
    }

    const saved = saveWebDeck({
      id: existingDeck?.id,
      title: title.trim(),
      description: description.trim(),
      icon,
      color,
      category,
      subject,
      fieldConfigs,
      cards: nonEmpty,
    });
    void navigate(`/deck/${saved.id}`);
  };

  return (
    <form
      onSubmit={handleSave}
      className={`${
        fieldConfigs.length >= 5 ? 'max-w-6xl' : 'max-w-5xl'
      } w-full mx-auto px-4 sm:px-6 pt-8 pb-16 space-y-6 transition-[max-width] duration-200`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">{existingDeck ? t('editor.edit') : t('editor.new')}</h1>
        </div>

        <button
          type="submit"
          disabled={anyMediaBusy}
          className="h-9 px-4 rounded-md bg-primary text-primary-foreground font-medium text-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {existingDeck ? t('editor.update') : t('editor.save')}
        </button>
      </div>

      {isFirebaseConfigured && !authUser && (
        <div
          role="status"
          className="rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"
        >
          <span>{t('editor.local_only_notice')}</span>
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="font-medium text-foreground underline underline-offset-2 hover:opacity-80 cursor-pointer shrink-0"
          >
            {t('auth.sign_in')}
          </button>
        </div>
      )}

      {/* Deck details */}
      <section className="flex items-start gap-4">
        <DeckAppearance icon={icon} color={color} onIconChange={setIcon} onColorChange={setColor} />
        <div className="flex-1 min-w-0 space-y-1">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('editor.title_placeholder')}
            className="w-full text-2xl sm:text-3xl font-semibold bg-transparent outline-none placeholder:text-muted-foreground/40"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('editor.description_placeholder')}
            className="w-full text-sm bg-transparent outline-none text-muted-foreground placeholder:text-muted-foreground/40"
          />
          <div className="flex items-center gap-2 pt-2 text-xs text-muted-foreground">
            <span>{t('editor.subject')}</span>
            <SubjectDropdown
              category={category}
              subject={subject}
              onChange={(c, s) => {
                setCategory(c);
                setSubject(s);
              }}
            />
          </div>
        </div>
      </section>

      {/* Cards */}
      <section className="space-y-3 pt-4 border-t border-border">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-muted-foreground">
            {t('editor.cards_heading', { count: cards.length })}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setGenOpen((o) => !o)}
              aria-expanded={genOpen}
              className="h-8 px-3 rounded-md border border-border text-xs font-medium flex items-center gap-1.5 hover:bg-muted cursor-pointer"
            >
              {t('editor.generate')}
            </button>
            <button
              type="button"
              onClick={() => setImportOpen((o) => !o)}
              aria-expanded={importOpen}
              className="h-8 px-3 rounded-md border border-border text-xs font-medium flex items-center gap-1.5 hover:bg-muted cursor-pointer"
            >
              {t('editor.import')}
            </button>
          </div>
        </div>

        {importOpen && (
          <ImportPanel
            columnNames={fieldNames}
            newColumnName={fieldLabel(t, 'other')}
            room={MAX_CARDS_PER_DECK - nonEmptyCardCount}
            maxCards={MAX_CARDS_PER_DECK}
            disabled={anyAIBusy}
            onImport={handleImport}
          />
        )}

        {genOpen && (
          <div className="rounded-lg border border-border p-3 space-y-3">
            <FillPanel
              fields={fieldConfigs}
              fieldIds={fieldIds}
              names={fieldNames}
              cards={cards}
              issues={columnIssues}
              busy={fill.busy}
              disabled={aiBusy}
              progress={fill.progress}
              onFill={(rewrite) => void handleFill(rewrite)}
              onCancel={fill.cancel}
              onFixLang={setFieldLang}
            />

            <div className="border-t border-border" />

            <div className="text-sm font-medium">{t('editor.add_from_topic')}</div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                maxLength={2000}
                value={aiTopic}
                onChange={(e) => {
                  setAiTopic(e.target.value);
                  if (columnSuggestion) setColumnSuggestion(null);
                }}
                placeholder={t('editor.generate_placeholder')}
                className="sm:flex-1 h-9 px-3 rounded-md bg-card border border-border focus:border-foreground/30 outline-none text-sm"
              />
              <div
                role="group"
                aria-label={t('editor.count_label')}
                className="h-9 shrink-0 self-start sm:self-auto flex items-center gap-0.5 px-1 rounded-md border border-border"
              >
                <button
                  type="button"
                  disabled={effectiveCardCount <= 10 || anyAIBusy}
                  onClick={() => setCardCount((n) => Math.max(10, Math.min(n, maxGenerateCount) - 10))}
                  aria-label={t('editor.count_decrease')}
                  className="h-7 w-7 rounded flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="min-w-[4.5rem] px-1 text-center text-sm tabular-nums font-medium">
                  {effectiveCardCount}{' '}
                  <span className="text-xs font-normal text-muted-foreground">{t('editor.count_unit')}</span>
                </span>
                <button
                  type="button"
                  disabled={effectiveCardCount >= maxGenerateCount || anyAIBusy}
                  onClick={() => setCardCount((n) => Math.min(maxGenerateCount, n + 10))}
                  aria-label={t('editor.count_increase')}
                  className="h-7 w-7 rounded flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              <button
                type="button"
                disabled={anyAIBusy || effectiveCardCount <= 0}
                onClick={() => void handleGenerate()}
                className={`h-9 px-4 rounded-md text-sm font-medium flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                  deckHasText || fill.busy
                    ? 'border border-border hover:bg-muted'
                    : 'bg-primary text-primary-foreground'
                }`}
              >
                <span>{t('editor.generate')}</span>
              </button>
            </div>

            {effectiveCardCount >= 20 && (
              <p className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{t('editor.count_slow_warning')}</span>
              </p>
            )}

            {checkingColumns && (
              <div className="rounded-md border border-border/70 bg-muted/30 px-3 py-2 text-xs font-medium text-muted-foreground">
                <AgentThinkingText text={t('editor.checking_columns')} />
              </div>
            )}

            {columnSuggestion && !anyAIBusy && (
              <ColumnSuggestionCard
                suggestion={columnSuggestion}
                fields={fieldConfigs}
                fieldNames={fieldNames}
                onApply={handleApplySuggestion}
                onKeep={() => {
                  setColumnSuggestion(null);
                  void runGenerate(fieldConfigs, fieldIds);
                }}
                onDismiss={() => setColumnSuggestion(null)}
              />
            )}

            {aiBusy && (
              <div className="rounded-md border border-border/70 bg-muted/30 text-xs overflow-hidden">
                <button
                  type="button"
                  onClick={() => setThoughtsExpanded((v) => !v)}
                  className="w-full px-3 py-2 flex items-center justify-between gap-2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <span className="font-medium">
                    <AgentThinkingText text={genStatus} />
                  </span>
                  {thoughtSummary &&
                    (thoughtsExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                    ))}
                </button>
                {thoughtsExpanded && thoughtSummary && (
                  <div className="px-3 pb-2.5 pt-0.5 max-h-40 overflow-y-auto whitespace-pre-wrap text-muted-foreground leading-relaxed border-t border-border/50">
                    {thoughtSummary}
                  </div>
                )}
              </div>
            )}

          </div>
        )}

        {aiError && (
          <div className="text-xs font-semibold text-red-600 dark:text-red-400">{aiError}</div>
        )}

        <FillWarnings issues={columnIssues.blocked} onFixLang={setFieldLang} />

        <div className="overflow-x-auto -mx-1 px-1">
          <div className="min-w-fit">
            {/* Field header row: drag to reorder columns */}
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              modifiers={[restrictToHorizontalAxis]}
              onDragEnd={onFieldDragEnd}
            >
              <SortableContext items={fieldIds} strategy={horizontalListSortingStrategy}>
                <div className="grid items-center gap-2 pb-1" style={{ gridTemplateColumns: gridCols }}>
                  <span />
                  {fieldConfigs.map((cfg, idx) => (
                    <SortableItem
                      key={fieldIds[idx]}
                      id={fieldIds[idx]!}
                      handleLabel={t('editor.reorder')}
                      className="flex items-center gap-1 h-9 px-2 rounded-md bg-muted/50 min-w-0"
                    >
                      {(handle) => (
                        <>
                          {handle}
                          <div className="flex-1 min-w-0">
                            <FieldLabelDropdown
                              value={cfg.label}
                              onChange={(id) => {
                                setColumnSuggestion(null);
                                setFieldConfigs((prev) =>
                                  prev.map((f, i) => (i === idx ? relabelField(prev, idx, id) : f))
                                );
                              }}
                            />
                          </div>
                          {blockedMessages.has(idx) && (
                            <span title={blockedMessages.get(idx)} className="shrink-0 text-amber-600 dark:text-amber-400">
                              <AlertTriangle aria-label={blockedMessages.get(idx)} className="w-3.5 h-3.5" />
                            </span>
                          )}
                          {isFieldLangConfigurable(cfg) && (
                            <FieldLangPicker
                              value={effectiveFieldLang(cfg)!}
                              options={fieldLangOptions(cfg)}
                              onChange={(lang) => setFieldLang(idx, lang)}
                            />
                          )}
                          {fieldConfigs.length > 2 && (
                            <button
                              type="button"
                              onClick={() => removeField(idx)}
                              aria-label={t('editor.remove_field')}
                              className="text-muted-foreground hover:text-red-500 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      )}
                    </SortableItem>
                  ))}
                  {fieldConfigs.length < 5 ? (
                    <button
                      type="button"
                      onClick={addField}
                      aria-label={t('editor.add_field')}
                      title={t('editor.add_field')}
                      className="w-6 h-6 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  ) : (
                    <span />
                  )}
                </div>
              </SortableContext>
            </DndContext>

            {/* Card rows: drag to reorder */}
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              modifiers={[restrictToVerticalAxis]}
              onDragEnd={onCardDragEnd}
            >
              <SortableContext items={cards.map((c) => c.id)} strategy={verticalListSortingStrategy}>
                {cards.map((card) => (
                  <SortableItem
                    key={card.id}
                    id={card.id}
                    handleLabel={t('editor.reorder')}
                    className="grid items-center gap-2 py-1 border-b border-border"
                    style={{ gridTemplateColumns: gridCols }}
                  >
                    {(handle) => (
                      <>
                        {handle}
                        {fieldConfigs.map((cfg, fieldIdx) => {
                          const value = card.content[fieldIdx] ?? '';
                          const fieldId = fieldIds[fieldIdx]!;
                          const updateCell = (nextVal: string) =>
                            setCards((prev) =>
                              prev.map((c) =>
                                c.id === card.id
                                  ? {
                                      ...c,
                                      content: c.content.map((val, i) =>
                                        i === fieldIdx ? nextVal : val
                                      ),
                                    }
                                  : c
                              )
                            );
                          if (cfg.type === 'image' || cfg.type === 'audio') {
                            const cellKey = `${card.id}:${fieldId}`;
                            return (
                              <MediaFieldCell
                                key={fieldId}
                                kind={cfg.type}
                                value={value}
                                uid={currentUid}
                                onChange={updateCell}
                                onBusyChange={(busy) => setMediaCellBusy(cellKey, busy)}
                              />
                            );
                          }
                          const byAI = fill.isAIFilled(card.id, fieldId, value);
                          return (
                          <input
                            key={fieldId}
                            type="text"
                            value={value}
                            onChange={(e) => updateCell(e.target.value)}
                            lang={effectiveFieldLang(cfg)}
                            placeholder={t('editor.enter_field', { label: fieldPlaceholderNames[fieldIdx] })}
                            title={byAI ? t('editor.ai_filled') : undefined}
                            className={`h-10 px-2 min-w-0 rounded-md focus:bg-muted/60 outline-none text-sm ${
                              byAI ? 'bg-primary/10 hover:bg-primary/15' : 'bg-transparent hover:bg-muted/40'
                            }`}
                          />
                          );
                        })}
                        {cards.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => setCards((prev) => prev.filter((c) => c.id !== card.id))}
                            aria-label={t('editor.remove_card')}
                            className="text-muted-foreground hover:text-red-500 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        ) : (
                          <span />
                        )}
                      </>
                    )}
                  </SortableItem>
                ))}
              </SortableContext>
            </DndContext>

            {/* The card being generated, until it's finished and becomes a row */}
            {genStage?.stage === 'writing_card' && (
              <div
                aria-hidden="true"
                className="grid items-center gap-2 py-1 border-b border-border"
                style={{ gridTemplateColumns: gridCols }}
              >
                <span />
                {fieldConfigs.map((_, fieldIdx) => (
                  <div
                    key={fieldIds[fieldIdx]}
                    className="h-10 px-2 min-w-0 rounded-md bg-muted/50 animate-pulse flex items-center text-sm"
                  >
                    {fieldIdx === mainTermColumn && genStage.term && (
                      <span className="ai-shimmer-text truncate">{genStage.term}</span>
                    )}
                  </div>
                ))}
                <span />
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={cards.length >= MAX_CARDS_PER_DECK}
          onClick={() => setCards((prev) => [...prev, createEmptyCard(fieldConfigs.length)])}
          className="w-full h-10 rounded-md border border-dashed border-border text-sm text-muted-foreground flex items-center justify-center gap-2 hover:bg-muted/40 hover:text-foreground transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Plus className="w-4 h-4" /> {t('editor.add_card')}
        </button>
      </section>

      {fill.result && (
        <FillResultBar
          result={fill.result}
          canUndo={fill.canUndo}
          onUndo={fill.undo}
          onConfirm={fill.confirm}
          onDismiss={fill.dismiss}
          hint={kanjiFillHint}
        />
      )}

      {aiNotice && (
        <div
          role="status"
          className="fixed bottom-5 right-4 left-4 sm:left-auto sm:right-5 z-50 max-w-sm ml-auto rounded-lg border border-border bg-card text-card-foreground shadow-lg px-3.5 py-2.5 flex items-center gap-3 text-xs font-medium"
        >
          <span className="flex flex-col gap-0.5">
            <span className="text-emerald-600 dark:text-emerald-400">{aiNotice.message}</span>
            {aiNotice.detail && <span className="font-normal text-muted-foreground">{aiNotice.detail}</span>}
          </span>
          <button
            type="button"
            onClick={() => setAiNotice(null)}
            aria-label={t('common.dismiss')}
            className="text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </form>
  );
}

export default function EditorPage() {
  const { id } = useParams<{ id?: string }>();
  const { t } = useI18n();
  const { decks, currentUid } = useWebStore();
  const existingDeck = id ? decks.find((d) => d.id === id) : undefined;
  const ownedCount = decks.filter((d) => isOwnedDeck(d, currentUid)).length;
  const atDeckLimit = !existingDeck && ownedCount >= MAX_OWNED_DECKS;

  if (existingDeck && !isOwnedDeck(existingDeck, currentUid)) {
    return <Navigate to={`/deck/${existingDeck.id}`} replace />;
  }

  return (
    <div className="min-h-dvh flex flex-col bg-background text-foreground">
      <Navbar />
      {atDeckLimit ? (
        <main className="flex-1 max-w-md w-full mx-auto px-4 sm:px-6 py-16 flex flex-col items-center justify-center text-center space-y-3">
          <h1 className="text-xl font-semibold text-balance">
            {t('editor.deck_limit_title', { max: MAX_OWNED_DECKS })}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t('editor.deck_limit_hint', { max: MAX_OWNED_DECKS })}
          </p>
          <Link
            to="/my-decks"
            className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center justify-center"
          >
            {t('nav.my_decks')}
          </Link>
        </main>
      ) : (
        <EditorForm key={existingDeck?.id ?? 'new'} existingDeck={existingDeck} />
      )}
      <Footer />
    </div>
  );
}
