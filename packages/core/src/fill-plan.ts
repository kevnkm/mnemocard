import { fieldKind, findMainTermIndex, type FieldKind } from './field-kinds';
import { effectiveFieldLang, isFieldLangConfigurable } from './field-languages';
import { toFieldLabelId, type FieldConfig } from './types';

/** Languages whose verbs don't conjugate, so a conjugation column has nothing to hold. */
const NON_CONJUGATING_LANGS: ReadonlySet<string> = new Set(['zh-Hans', 'zh-Hant', 'vi', 'th']);

export type FillBlockReason =
  /** image, audio or diagram. */
  | 'media'
  /** A custom label with no filled cells to learn from. */
  | 'unknown_label'
  /** An earlier column has the same label and language. */
  | 'duplicate'
  /** example/synonym/antonym/conjugation/pronunciation with no term, character or kanji column. */
  | 'no_main_term'
  /** example/synonym/antonym/conjugation not in the main term's language. */
  | 'lang_mismatch'
  /** conjugation when the main term is in a language without conjugation. */
  | 'no_conjugation'
  /** translation in the main term's own language. */
  | 'same_lang_translation'
  /** romaji with no Japanese term, kanji or translation column. */
  | 'no_japanese_source'
  /** pinyin with no Chinese term, character or translation column. */
  | 'no_chinese_source';

export interface ColumnFillPlan {
  kind: FieldKind;
  /** The column's effective language; undefined for language-neutral columns. */
  lang: string | undefined;
  /** The column this one is written from, when there is one (the main term for an example, the kanji column for romaji). */
  anchor?: number;
  /** Set when AI won't fill the column. `fixLang`, when present, is a language that would make it fillable. */
  blocked?: { reason: FillBlockReason; fixLang?: string };
  /** Set when the column is filled but its language looks like a mistake. */
  flag?: { reason: 'unusual_lang'; suggestedLang?: string };
}

export interface FillCard {
  id: string;
  content: readonly string[];
}

/**
 * How AI may fill each of a deck's columns, given its fields and cards. Cards are
 * only needed to tell whether a custom column has filled cells to learn from.
 */
export function planColumns(
  fields: readonly FieldConfig[],
  cards: readonly FillCard[] = []
): ColumnFillPlan[] {
  const kinds = fields.map(fieldKind);
  const langs = fields.map((f) => effectiveFieldLang(f));
  const ids = fields.map((f) => toFieldLabelId(f.label));
  const main = findMainTermIndex(fields);
  const mainLang = main === -1 ? undefined : langs[main];
  const deckLangs = [...new Set(langs.filter((l): l is string => l !== undefined))];

  /** Whether a column other than `i` has i's label in `lang`. */
  const labelTaken = (i: number, lang: string | undefined) =>
    ids.some((id, j) => j !== i && id === ids[i] && langs[j] === lang);

  /** `lang` as a fix for column `i`, if the user can pick it there and it wouldn't make a duplicate. */
  const offer = (i: number, lang: string | undefined) =>
    lang !== undefined && isFieldLangConfigurable(fields[i]!) && !labelTaken(i, lang) ? lang : undefined;

  /** The main term if its language passes `test`, else the first such term/translation/character/kanji column. */
  const sourceIn = (test: (lang: string) => boolean) => {
    if (mainLang !== undefined && test(mainLang)) return main;
    return langs.findIndex((l, j) => kinds[j] === 'equivalent' && l !== undefined && test(l));
  };

  const referenceLangs = new Set(
    langs.filter((l, j) => l !== undefined && (kinds[j] === 'equivalent' || kinds[j] === 'meaning'))
  );
  const meaningLang = langs.find((l, j) => l !== undefined && kinds[j] === 'meaning');

  return fields.map((_, i): ColumnFillPlan => {
    const kind = kinds[i]!;
    const lang = langs[i];
    const id = ids[i];
    const plan: ColumnFillPlan = { kind, lang };
    const block = (reason: FillBlockReason, fixLang?: string): ColumnFillPlan => ({
      ...plan,
      blocked: fixLang === undefined ? { reason } : { reason, fixLang },
    });
    const from = (anchor: number): ColumnFillPlan => ({ ...plan, anchor });

    if (kind === 'media') return block('media');
    if (kind === 'custom') {
      const hasSamples = cards.some((c) => (c.content[i] ?? '').trim() !== '');
      return hasSamples ? plan : block('unknown_label');
    }
    if (ids.some((other, j) => j < i && other === id && langs[j] === lang)) {
      return block('duplicate', offer(i, deckLangs.find((l) => l !== lang && !labelTaken(i, l))));
    }

    switch (kind) {
      case 'equivalent':
        if (main === -1 || i === main) return plan;
        if (id === 'translation' && lang === mainLang) {
          return block(
            'same_lang_translation',
            offer(i, deckLangs.find((l) => l !== mainLang && !labelTaken(i, l)))
          );
        }
        return from(main);

      case 'meaning':
        return main === -1 ? plan : from(main);

      case 'lexical':
        if (main === -1) return block('no_main_term');
        if (id === 'conjugation' && NON_CONJUGATING_LANGS.has(mainLang!)) return block('no_conjugation');
        if (lang !== mainLang) return block('lang_mismatch', offer(i, mainLang));
        return from(main);

      case 'phonetic': {
        if (id === 'romaji') {
          const source = sourceIn((l) => l === 'ja');
          return source === -1 ? block('no_japanese_source') : from(source);
        }
        if (id === 'pinyin') {
          const sameScript = sourceIn((l) => l === lang);
          const source = sameScript !== -1 ? sameScript : sourceIn((l) => l.startsWith('zh-'));
          return source === -1 ? block('no_chinese_source') : from(source);
        }
        // A reading is of the column in its own language when there is one (the kanji
        // column for a Japanese reading); pronunciation is always of the main term.
        if (id === 'reading' && lang !== undefined) {
          const source = sourceIn((l) => l === lang);
          if (source !== -1) return from(source);
        }
        return main === -1 ? block('no_main_term') : from(main);
      }

      case 'explanation':
        if (lang !== undefined && referenceLangs.size > 0 && !referenceLangs.has(lang)) {
          const suggestedLang = meaningLang ?? mainLang ?? [...referenceLangs][0];
          return { ...plan, flag: { reason: 'unusual_lang', suggestedLang } };
        }
        return plan;

      case 'notation':
        return plan;
    }
  });
}

/** Order cells are written in within a card, so a column is written after the one it's built from. */
const KIND_ORDER: Record<FieldKind, number> = {
  equivalent: 0,
  meaning: 1,
  notation: 1,
  lexical: 2,
  phonetic: 2,
  explanation: 3,
  custom: 3,
  media: 4,
};

export interface FillOptions {
  /**
   * Columns whose filled cells are written again too. The main term and blocked
   * columns are never rewritten, and a card whose only text is in these columns
   * keeps it.
   */
  rewrite?: readonly number[];
}

export interface CardFillPlan {
  id: string;
  /** Column indexes to write, in the order to write them. */
  cells: number[];
}

export interface FillPlan {
  /** Index of the main term column, or -1. */
  mainTerm: number;
  columns: ColumnFillPlan[];
  /** Only cards with at least one cell to write. */
  cards: CardFillPlan[];
  cellCount: number;
}

/**
 * Which cells AI fills: empty cells in columns that aren't blocked, plus the
 * filled cells of `rewrite` columns. Cards without any text are skipped, since
 * there's nothing to write them from.
 */
export function planFill(
  fields: readonly FieldConfig[],
  cards: readonly FillCard[],
  options: FillOptions = {}
): FillPlan {
  const columns = planColumns(fields, cards);
  const mainTerm = findMainTermIndex(fields);
  const writable = (i: number) => columns[i] !== undefined && !columns[i].blocked;
  const rewrite = new Set((options.rewrite ?? []).filter((i) => i !== mainTerm && writable(i)));
  const rank = (i: number) => (i === mainTerm ? -1 : KIND_ORDER[columns[i]!.kind]);
  const order = fields
    .map((_, i) => i)
    .filter(writable)
    .sort((a, b) => rank(a) - rank(b) || a - b);
  const textColumns = fields.map((_, i) => i).filter((i) => fields[i]!.type === 'text');

  const planned: CardFillPlan[] = [];
  for (const card of cards) {
    const filled = (i: number) => (card.content[i] ?? '').trim() !== '';
    if (!textColumns.some(filled)) continue;
    const keepsText = textColumns.some((i) => filled(i) && !rewrite.has(i));
    const cells = order.filter((i) => !filled(i) || (keepsText && rewrite.has(i)));
    if (cells.length > 0) planned.push({ id: card.id, cells });
  }

  return {
    mainTerm,
    columns,
    cards: planned,
    cellCount: planned.reduce((sum, c) => sum + c.cells.length, 0),
  };
}
