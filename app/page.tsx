"use client";

import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";

const WORD_DETAIL_CREATE_DRAFT_ID = "__word_create_draft__";

type Grade = "correct" | "hard" | "wrong";
type Tab = "words" | "wordbook" | "flashcard" | "writing" | "add" | "test";
type TestDirection = "fi-to-tr" | "tr-to-fi";

type TestSession = {
  isActive: boolean;
  category: string | "all";
  direction: TestDirection | null;
  cardIds: string[];
  currentIndex: number;
  /** Mevcut soru için bir kez üretilen şıklar; cevap seçilince değişmez. */
  currentOptions: string[];
  selectedAnswer: string | null;
  isAnswered: boolean;
  correctCount: number;
  wrongCardIds: string[];
  isComplete: boolean;
};

type MixedStudyPhase = "flashcard" | "writing" | "complete";

type MixedStudyContext = {
  phase: MixedStudyPhase;
  cardIds: string[];
  batchIndex: number;
  batchSize: number;
  flashcardIndex: number;
  writingQueueIds: string[];
  returnCategory: string | "all";
};
type WordbookView = "home" | "due" | "today" | "all";
type AnswerResult = "exact" | "accepted" | "almost" | "confused" | "wrong";
type ReviewMode = "flashcard" | "writing";
type StudyScope =
  | { type: "normal" }
  | { type: "wordbook-due"; category?: string }
  | { type: "wordbook-today"; category?: string }
  | { type: "wordbook-all"; category?: string };

type WordType = "noun" | "verb" | "adjective" | "adverb" | "number" | "phrase" | "other";

type WordLevel = "A1" | "A2" | "B1" | "B2" | "C1" | "C2";

type WordForms = {
  nominative?: string;
  genitive?: string;
  partitive?: string;
  inessive?: string;
  elative?: string;
  illative?: string;
  adessive?: string;
  ablative?: string;
  allative?: string;
  pluralPartitive?: string;
};

type WordExample = {
  fi: string;
  tr: string;
  source?: string;
};

type WordSource = {
  label: string;
  url: string;
};

type ModeProgress = {
  interval: number;
  ease: number;
  dueDate: number;
  mistakeCount: number;
  lastReviewedAt: number | null;
  reviewCount?: number;
};

type Card = {
  id: string;
  front: string;
  back: string;
  category: string;
  progress: {
    flashcard: ModeProgress;
    writing: ModeProgress;
  };
  weakModes?: {
    flashcard: boolean;
    writing: boolean;
  };
  confusionSet?: { value: string; feedback: string }[];
  wordType?: WordType;
  wordTypeTr?: string;
  forms?: WordForms;
  examples?: WordExample[];
  sources?: WordSource[];
  /** Birden fazla deste (ileride); yoksa kelime detayında `category` kullanılır */
  decks?: string[];
  cefrLevel?: WordLevel;
  /** Kullanıcı kartı işareti; ayrıca id `custom-` ile de tespit edilir */
  source?: "user";
};

type DeckDetailFilterMode = "any" | "flashcard" | "writing";
type DeckDetailFilters = {
  cefr: string | null;
  wordType: string | null;
  studyStatus: string | null;
  mode: DeckDetailFilterMode;
};

/** "Veri yok" CEFR / kelime türü filtreleri için; null = grup kapalı */
const DECK_DETAIL_FILTER_MISSING = "__deck_detail_missing__";
const DECK_DETAIL_STUDY_NOT = "not_studied";
const DECK_DETAIL_STUDY_STUDIED = "studied";
const DECK_DETAIL_STUDY_DUE = "due";

const INITIAL_DECK_FILTERS: DeckDetailFilters = {
  cefr: null,
  wordType: null,
  studyStatus: null,
  mode: "any",
};

const DECK_DETAIL_CEFR_FILTERS = ["A1", "A2", "B1"] as const;
const DECK_DETAIL_WORD_TYPE_FILTERS = ["isim", "fiil", "sıfat", "zarf", "sayı", "kalıp"] as const;

const WORD_FORM_LABELS: Record<keyof WordForms, string> = {
  nominative: "Nominatif",
  genitive: "Genitif",
  partitive: "Partitif",
  inessive: "İnessif",
  elative: "Elatif",
  illative: "İllatif",
  adessive: "Adessif",
  ablative: "Ablatif",
  allative: "Allatif",
  pluralPartitive: "Çoğul partitif",
};

function trimWordForms(forms?: WordForms): WordForms | undefined {
  if (!forms) return undefined;
  const out: WordForms = {};
  for (const key of Object.keys(WORD_FORM_LABELS) as (keyof WordForms)[]) {
    const v = forms[key]?.trim();
    if (v) out[key] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function renderWordFormsBlock(forms: WordForms | undefined) {
  if (!forms) return <p className="word-detail-empty">Veri yok</p>;
  const entries = (Object.entries(forms) as [keyof WordForms, string | undefined][]).filter(
    ([, v]) => v != null && String(v).trim() !== "",
  );
  if (entries.length === 0) return <p className="word-detail-empty">Veri yok</p>;
  return (
    <dl className="word-detail-grid word-detail-forms">
      {entries.map(([key, val]) => (
        <Fragment key={key}>
          <dt>{WORD_FORM_LABELS[key]}</dt>
          <dd>{val}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

type WordDetailUiMode = "view" | "create" | "edit";

type WordDetailPageViewProps = {
  card: Card;
  backLabel: string;
  onClose: () => void;
  onDeckChipClick: (deckLabel: string) => void;
  uiMode: WordDetailUiMode;
  onDraftChange?: (patch: Partial<Card>) => void;
  onBeginEdit?: () => void;
  onCancelEdit?: () => void;
  onSaveUserWord?: () => void;
  onDeleteUserWord?: () => void;
  validationMessage?: string | null;
  filteredCategorySuggestions: string[];
  categoryComboOpen: boolean;
  onCategoryComboOpenChange: (open: boolean) => void;
  categoryComboWrapRef: RefObject<HTMLDivElement | null>;
};

const WORD_TYPE_TR_TO_ENUM: Record<string, WordType> = {
  isim: "noun",
  fiil: "verb",
  sıfat: "adjective",
  zarf: "adverb",
  sayı: "number",
  kalıp: "phrase",
};

const USER_WORD_CEFR_OPTIONS: ("" | WordLevel)[] = ["", "A1", "A2", "B1"];
const USER_WORD_TYPE_TR_OPTIONS = ["", "isim", "fiil", "sıfat", "zarf", "sayı", "kalıp"] as const;

function WordDetailPageView({
  card,
  backLabel,
  onClose,
  onDeckChipClick,
  uiMode,
  onDraftChange,
  onBeginEdit,
  onCancelEdit,
  onSaveUserWord,
  onDeleteUserWord,
  validationMessage,
  filteredCategorySuggestions,
  categoryComboOpen,
  onCategoryComboOpenChange,
  categoryComboWrapRef,
}: WordDetailPageViewProps) {
  const fc = card.progress.flashcard;
  const wr = card.progress.writing;
  const isForm = uiMode === "create" || uiMode === "edit";
  const userWord = isUserCard(card);
  const seedWord = isSeedCard(card);
  const showUserToolbar = userWord && !seedWord && uiMode === "view";
  const hasForms =
    !!card.forms && Object.values(card.forms).some((v) => v != null && String(v).trim() !== "");
  const wordDetailDecks = card.decks?.length
    ? card.decks
    : card.category?.trim()
      ? [card.category.trim()]
      : [];

  const formKeys = Object.keys(WORD_FORM_LABELS) as (keyof WordForms)[];

  function patchForms(key: keyof WordForms, value: string) {
    const next = { ...(card.forms ?? {}) };
    const t = value.trim();
    if (t === "") delete next[key];
    else next[key] = t;
    onDraftChange?.({ forms: Object.keys(next).length ? next : undefined });
  }

  function setExampleSlot(index: number, field: "fi" | "tr" | "source", value: string) {
    const list = [...(card.examples ?? [])];
    while (list.length <= index) list.push({ fi: "", tr: "" });
    const row = { ...list[index]!, [field]: value };
    list[index] = row;
    const cleaned = list.filter((ex) => ex.fi.trim() !== "" || ex.tr.trim() !== "" || (ex.source ?? "").trim() !== "");
    onDraftChange?.({ examples: cleaned.length ? cleaned : undefined });
  }

  function setSourceSlot(index: number, field: "label" | "url", value: string) {
    const list = [...(card.sources ?? [])];
    while (list.length <= index) list.push({ label: "", url: "" });
    const row = { ...list[index]!, [field]: value };
    list[index] = row;
    const cleaned = list.filter((s) => s.label.trim() !== "" || s.url.trim() !== "");
    onDraftChange?.({ sources: cleaned.length ? cleaned : undefined });
  }

  return (
    <div className="word-detail-page">
      <div className="word-detail-page-top word-detail-page-top-row">
        <button type="button" className="btn btn-ghost word-detail-back" onClick={onClose}>
          {backLabel}
        </button>
        {showUserToolbar ? (
          <div className="word-detail-user-actions">
            <button type="button" className="btn btn-primary word-detail-action-btn" onClick={() => onBeginEdit?.()}>
              Düzenle
            </button>
            <button type="button" className="btn btn-danger word-detail-action-btn" onClick={onDeleteUserWord}>
              Sil
            </button>
          </div>
        ) : null}
        {isForm ? (
          <div className="word-detail-user-actions">
            <button type="button" className="btn btn-ghost word-detail-action-btn" onClick={onCancelEdit}>
              Vazgeç
            </button>
            <button type="button" className="btn btn-primary word-detail-action-btn" onClick={onSaveUserWord}>
              Kaydet
            </button>
          </div>
        ) : null}
      </div>

      {validationMessage ? (
        <p className="word-detail-validation" role="alert">
          {validationMessage}
        </p>
      ) : null}

      {!isForm ? (
        <div className="word-detail-hero mvp-card">
          <h1 className="word-detail-word">{card.back}</h1>
          <p className="word-detail-meaning">{card.front}</p>
          <div className="word-detail-meta">
            <div className="word-detail-meta-block word-detail-meta-inline">
              <span className="word-detail-meta-label-inline">Desteler:</span>
              <div className="word-detail-deck-chips">
                {wordDetailDecks.length > 0 ? (
                  wordDetailDecks.map((deck) => (
                    <button
                      key={deck}
                      type="button"
                      className="word-detail-deck-chip"
                      onClick={() => onDeckChipClick(deck)}
                    >
                      {deck}
                    </button>
                  ))
                ) : (
                  <span className="word-detail-deck-empty">Deste yok</span>
                )}
              </div>
            </div>
            <div className="word-detail-meta-block word-detail-meta-inline">
              <span className="word-detail-meta-label-inline">Kelime türü:</span>
              <span className="word-detail-type-chip">{card.wordTypeTr ?? "Veri yok"}</span>
            </div>
            <div className="word-detail-meta-block word-detail-meta-inline">
              <span className="word-detail-meta-label-inline">Seviye:</span>
              <span className="word-detail-type-chip word-detail-level-chip">
                {card.cefrLevel ?? "Veri yok"}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="word-detail-hero mvp-card word-detail-hero-form">
          <label className="word-detail-field-label" htmlFor="word-detail-fi">
            Fince kelime <span className="word-detail-req">*</span>
          </label>
          <input
            id="word-detail-fi"
            className="text-input word-detail-field-input"
            value={card.back}
            onChange={(e) => onDraftChange?.({ back: e.target.value })}
            autoComplete="off"
            spellCheck={false}
          />
          <label className="word-detail-field-label" htmlFor="word-detail-tr">
            Türkçe anlam <span className="word-detail-req">*</span>
          </label>
          <input
            id="word-detail-tr"
            className="text-input word-detail-field-input"
            value={card.front}
            onChange={(e) => onDraftChange?.({ front: e.target.value })}
            autoComplete="off"
            spellCheck={false}
          />

          <label className="word-detail-field-label" htmlFor="word-detail-category">
            Deste / kategori
          </label>
          <div
            className={`add-category-combobox${categoryComboOpen ? " add-category-combobox--open" : ""}`}
            ref={categoryComboWrapRef}
          >
            <div className="add-category-input-wrap">
              <input
                id="word-detail-category"
                type="text"
                className="text-input add-category-input"
                value={card.category}
                onChange={(e) => {
                  onDraftChange?.({ category: e.target.value });
                  onCategoryComboOpenChange(true);
                }}
                onFocus={() => onCategoryComboOpenChange(true)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") onCategoryComboOpenChange(false);
                }}
                placeholder="İsteğe bağlı"
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                className="add-category-toggle"
                aria-expanded={categoryComboOpen}
                aria-controls="word-detail-category-menu"
                aria-label="Deste önerilerini aç veya kapat"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onCategoryComboOpenChange(!categoryComboOpen)}
              >
                {categoryComboOpen ? "▴" : "▾"}
              </button>
            </div>
            {categoryComboOpen ? (
              <div
                id="word-detail-category-menu"
                className="add-category-menu"
                role="group"
                aria-label="Deste önerileri"
              >
                {filteredCategorySuggestions.length > 0 ? (
                  filteredCategorySuggestions.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className="add-category-menu-item"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        onDraftChange?.({ category: c });
                        onCategoryComboOpenChange(false);
                      }}
                    >
                      {c}
                    </button>
                  ))
                ) : (
                  <p className="add-category-menu-empty">Yeni deste olarak kullanılacak</p>
                )}
              </div>
            ) : null}
          </div>

          <div className="word-detail-field-label">Seviye</div>
          <div className="word-detail-pill-row">
            {USER_WORD_CEFR_OPTIONS.map((opt) => {
              const active =
                opt === ""
                  ? !card.cefrLevel || String(card.cefrLevel).trim() === ""
                  : card.cefrLevel === opt;
              return (
                <button
                  key={opt || "none"}
                  type="button"
                  className={`word-detail-pill${active ? " word-detail-pill--active" : ""}`}
                  onClick={() =>
                    onDraftChange?.({
                      cefrLevel: opt === "" ? undefined : opt,
                    })
                  }
                >
                  {opt === "" ? "Veri yok" : opt}
                </button>
              );
            })}
          </div>

          <div className="word-detail-field-label">Kelime türü</div>
          <div className="word-detail-pill-row">
            {USER_WORD_TYPE_TR_OPTIONS.map((opt) => {
              const active =
                opt === ""
                  ? !card.wordTypeTr || card.wordTypeTr.trim() === ""
                  : card.wordTypeTr === opt;
              return (
                <button
                  key={opt || "none"}
                  type="button"
                  className={`word-detail-pill${active ? " word-detail-pill--active" : ""}`}
                  onClick={() => {
                    if (opt === "") {
                      onDraftChange?.({ wordTypeTr: undefined, wordType: undefined });
                    } else {
                      onDraftChange?.({
                        wordTypeTr: opt,
                        wordType: WORD_TYPE_TR_TO_ENUM[opt],
                      });
                    }
                  }}
                >
                  {opt === "" ? "Veri yok" : opt}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <section className="word-forms-section word-detail-section">
        <h2 className="word-detail-section-title">Çekimler / Taivutus</h2>
        {!isForm ? (
          hasForms ? (
            <div className="word-forms-table">{renderWordFormsBlock(card.forms)}</div>
          ) : (
            <p className="word-forms-empty word-detail-empty">Veri yok</p>
          )
        ) : (
          <div className="word-detail-forms-editor mvp-card">
            {formKeys.map((key) => (
              <div key={key} className="word-detail-form-row">
                <label className="word-detail-mini-label" htmlFor={`wd-form-${key}`}>
                  {WORD_FORM_LABELS[key]}
                </label>
                <input
                  id={`wd-form-${key}`}
                  className="text-input word-detail-field-input"
                  value={card.forms?.[key] ?? ""}
                  onChange={(e) => patchForms(key, e.target.value)}
                  autoComplete="off"
                />
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="word-detail-section">
        <h2 className="word-detail-section-title">Örnek Cümleler</h2>
        {!isForm ? (
          !card.examples || card.examples.length === 0 ? (
            <p className="word-detail-empty">Veri yok</p>
          ) : (
            <ul className="word-detail-examples">
              {card.examples.map((ex, i) => (
                <li key={i}>
                  <p className="word-detail-example-fi">{ex.fi}</p>
                  <p className="word-detail-example-tr">{ex.tr}</p>
                  {ex.source ? <p className="word-detail-example-src">{ex.source}</p> : null}
                </li>
              ))}
            </ul>
          )
        ) : (
          <div className="word-detail-examples-editor mvp-card">
            {[0, 1, 2].map((i) => (
              <div key={i} className="word-detail-example-block">
                <span className="word-detail-example-slot">Örnek {i + 1}</span>
                <input
                  className="text-input word-detail-field-input"
                  placeholder="Fince"
                  value={card.examples?.[i]?.fi ?? ""}
                  onChange={(e) => setExampleSlot(i, "fi", e.target.value)}
                  autoComplete="off"
                />
                <input
                  className="text-input word-detail-field-input"
                  placeholder="Türkçe"
                  value={card.examples?.[i]?.tr ?? ""}
                  onChange={(e) => setExampleSlot(i, "tr", e.target.value)}
                  autoComplete="off"
                />
                <input
                  className="text-input word-detail-field-input"
                  placeholder="Kaynak (isteğe bağlı)"
                  value={card.examples?.[i]?.source ?? ""}
                  onChange={(e) => setExampleSlot(i, "source", e.target.value)}
                  autoComplete="off"
                />
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="word-detail-section">
        <h2 className="word-detail-section-title">Kaynak</h2>
        {!isForm ? (
          !card.sources || card.sources.length === 0 ? (
            <p className="word-detail-empty">Veri yok</p>
          ) : (
            <ul className="word-detail-sources">
              {card.sources.map((s, i) => (
                <li key={i}>
                  <a href={s.url} target="_blank" rel="noreferrer">
                    {s.label}
                  </a>
                </li>
              ))}
            </ul>
          )
        ) : (
          <div className="word-detail-sources-editor mvp-card">
            {[0, 1].map((i) => (
              <div key={i} className="word-detail-example-block">
                <span className="word-detail-example-slot">Kaynak {i + 1}</span>
                <input
                  className="text-input word-detail-field-input"
                  placeholder="Etiket"
                  value={card.sources?.[i]?.label ?? ""}
                  onChange={(e) => setSourceSlot(i, "label", e.target.value)}
                  autoComplete="off"
                />
                <input
                  className="text-input word-detail-field-input"
                  placeholder="URL"
                  value={card.sources?.[i]?.url ?? ""}
                  onChange={(e) => setSourceSlot(i, "url", e.target.value)}
                  autoComplete="off"
                />
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="word-detail-cards">
        <article className="word-detail-status-card mvp-card">
          <h2 className="word-detail-section-title">Flashcard durumu</h2>
          <div className="word-detail-status-rows">
            <div className="word-detail-status-row">
              <span className="word-detail-status-label">Son tekrar</span>
              <span className="word-detail-status-value">{formatDateTime(fc.lastReviewedAt)}</span>
            </div>
            <div className="word-detail-status-row">
              <span className="word-detail-status-label">Sıradaki tekrar</span>
              <span className="word-detail-status-value">{formatDateTime(fc.dueDate)}</span>
            </div>
            <div className="word-detail-status-row">
              <span className="word-detail-status-label">Hata sayısı</span>
              <span className="word-detail-status-value">{fc.mistakeCount}</span>
            </div>
          </div>
        </article>
        <article className="word-detail-status-card mvp-card">
          <h2 className="word-detail-section-title">Yazma durumu</h2>
          <div className="word-detail-status-rows">
            <div className="word-detail-status-row">
              <span className="word-detail-status-label">Son tekrar</span>
              <span className="word-detail-status-value">{formatDateTime(wr.lastReviewedAt)}</span>
            </div>
            <div className="word-detail-status-row">
              <span className="word-detail-status-label">Sıradaki tekrar</span>
              <span className="word-detail-status-value">{formatDateTime(wr.dueDate)}</span>
            </div>
            <div className="word-detail-status-row">
              <span className="word-detail-status-label">Hata sayısı</span>
              <span className="word-detail-status-value">{wr.mistakeCount}</span>
            </div>
          </div>
        </article>
      </div>
    </div>
  );
}

const STORAGE_KEY = "flashcard-mvp-v2";
const USER_DECKS_STORAGE_KEY = "flashcard-user-decks-v1";
const DAY = 24 * 60 * 60 * 1000;

const seedCards: Omit<Card, "progress" | "weakModes">[] = [
  { id: "home-1", front: "oda", back: "huone", category: "Ev", wordType: "noun", wordTypeTr: "isim", cefrLevel: "A1" },
  { id: "home-2", front: "mutfak", back: "keittiö", category: "Ev", wordType: "noun", wordTypeTr: "isim" },
  { id: "home-3", front: "kapı", back: "ovi", category: "Ev", wordType: "noun", wordTypeTr: "isim" },
  { id: "home-4", front: "pencere", back: "ikkuna", category: "Ev", wordType: "noun", wordTypeTr: "isim" },
  { id: "home-5", front: "masa", back: "pöytä", category: "Ev", wordType: "noun", wordTypeTr: "isim" },
  { id: "home-6", front: "sandalye", back: "tuoli", category: "Ev", wordType: "noun", wordTypeTr: "isim" },
  { id: "home-7", front: "yatak", back: "sänky", category: "Ev", wordType: "noun", wordTypeTr: "isim" },
  { id: "home-8", front: "lamba", back: "lamppu", category: "Ev", wordType: "noun", wordTypeTr: "isim" },
  { id: "home-9", front: "kanepe", back: "sohva", category: "Ev", wordType: "noun", wordTypeTr: "isim" },
  { id: "home-10", front: "halı", back: "matto", category: "Ev", wordType: "noun", wordTypeTr: "isim" },
  { id: "health-1", front: "doktor", back: "lääkäri", category: "Sağlık", wordType: "noun", wordTypeTr: "isim", cefrLevel: "A1" },
  { id: "health-2", front: "hastane", back: "sairaala", category: "Sağlık", wordType: "noun", wordTypeTr: "isim" },
  { id: "health-3", front: "ilaç", back: "lääke", category: "Sağlık", wordType: "noun", wordTypeTr: "isim" },
  { id: "health-4", front: "ağrı", back: "kipu", category: "Sağlık", wordType: "noun", wordTypeTr: "isim" },
  { id: "health-5", front: "ateş", back: "kuume", category: "Sağlık", wordType: "noun", wordTypeTr: "isim" },
  { id: "health-6", front: "baş", back: "pää", category: "Sağlık", wordType: "noun", wordTypeTr: "isim" },
  { id: "health-7", front: "karın", back: "vatsa", category: "Sağlık", wordType: "noun", wordTypeTr: "isim" },
  { id: "health-8", front: "kan", back: "veri", category: "Sağlık", wordType: "noun", wordTypeTr: "isim" },
  { id: "health-9", front: "yardım", back: "apu", category: "Sağlık", wordType: "noun", wordTypeTr: "isim" },
  {
    id: "health-10",
    front: "randevu / zaman",
    back: "aika",
    category: "Sağlık",
    wordType: "noun",
    wordTypeTr: "isim",
  },
  { id: "daily-1", front: "bugün", back: "tänään", category: "Günlük Hayat", wordType: "adverb", wordTypeTr: "zarf" },
  { id: "daily-2", front: "yarın", back: "huomenna", category: "Günlük Hayat", wordType: "adverb", wordTypeTr: "zarf" },
  { id: "daily-3", front: "dün", back: "eilen", category: "Günlük Hayat", wordType: "adverb", wordTypeTr: "zarf" },
  { id: "daily-4", front: "kahve", back: "kahvi", category: "Günlük Hayat", wordType: "noun", wordTypeTr: "isim" },
  { id: "daily-5", front: "su", back: "vesi", category: "Günlük Hayat", wordType: "noun", wordTypeTr: "isim" },
  { id: "daily-6", front: "yemek", back: "ruoka", category: "Günlük Hayat", wordType: "noun", wordTypeTr: "isim" },
  { id: "daily-7", front: "mağaza / market", back: "kauppa", category: "Günlük Hayat", wordType: "noun", wordTypeTr: "isim" },
  { id: "daily-8", front: "iş", back: "työ", category: "Günlük Hayat", wordType: "noun", wordTypeTr: "isim" },
  { id: "daily-9", front: "okul", back: "koulu", category: "Günlük Hayat", wordType: "noun", wordTypeTr: "isim" },
  { id: "daily-10", front: "arkadaş", back: "ystävä", category: "Günlük Hayat", wordType: "noun", wordTypeTr: "isim" },
  { id: "numbers-1", front: "bir", back: "yksi", category: "Sayılar", wordType: "number", wordTypeTr: "sayı" },
  { id: "numbers-2", front: "iki", back: "kaksi", category: "Sayılar", wordType: "number", wordTypeTr: "sayı" },
  { id: "numbers-3", front: "üç", back: "kolme", category: "Sayılar", wordType: "number", wordTypeTr: "sayı" },
  { id: "numbers-4", front: "dört", back: "neljä", category: "Sayılar", wordType: "number", wordTypeTr: "sayı" },
  { id: "numbers-5", front: "beş", back: "viisi", category: "Sayılar", wordType: "number", wordTypeTr: "sayı" },
  { id: "numbers-6", front: "altı", back: "kuusi", category: "Sayılar", wordType: "number", wordTypeTr: "sayı" },
  { id: "numbers-7", front: "yedi", back: "seitsemän", category: "Sayılar", wordType: "number", wordTypeTr: "sayı" },
  { id: "numbers-8", front: "sekiz", back: "kahdeksan", category: "Sayılar", wordType: "number", wordTypeTr: "sayı" },
  { id: "numbers-9", front: "dokuz", back: "yhdeksän", category: "Sayılar", wordType: "number", wordTypeTr: "sayı" },
  { id: "numbers-10", front: "on", back: "kymmenen", category: "Sayılar", wordType: "number", wordTypeTr: "sayı" },
];

const SEED_CATEGORY_SET = new Set(seedCards.map((s) => s.category));
const SEED_CARD_IDS = new Set(seedCards.map((s) => s.id));

function isUserCard(card: Pick<Card, "id" | "source">): boolean {
  return card.id.startsWith("custom-") || card.source === "user";
}

function isSeedCard(card: Pick<Card, "id">): boolean {
  return SEED_CARD_IDS.has(card.id);
}

function isUserDeckName(name: string, userDeckNames: string[]): boolean {
  const trimmed = name.trim();
  if (!trimmed || SEED_CATEGORY_SET.has(trimmed)) return false;
  return userDeckNames.includes(trimmed);
}

function validateUserDeckName(
  name: string,
  userDecks: string[],
  options?: { excludeName?: string },
): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Deste adı boş bırakılamaz.";
  if (SEED_CATEGORY_SET.has(trimmed)) {
    return "Bu ad bir hazır desteye aittir; farklı bir ad seçin.";
  }
  const exclude = options?.excludeName?.trim();
  if (userDecks.some((d) => d === trimmed && d !== exclude)) {
    return "Bu isimde bir deste zaten var.";
  }
  return null;
}

function parseUserDeckNamesFromStorage(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const t = item.trim();
    if (t === "" || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

function isValidCard(value: unknown): value is Card {
  if (!value || typeof value !== "object") return false;
  const card = value as Partial<Card>;
  const hasProgress =
    !!card.progress &&
    typeof card.progress === "object" &&
    !!card.progress.flashcard &&
    !!card.progress.writing;

  const isModeProgress = (progress: unknown) => {
    if (!progress || typeof progress !== "object") return false;
    const p = progress as Partial<ModeProgress>;
    return (
      typeof p.interval === "number" &&
      Number.isFinite(p.interval) &&
      typeof p.ease === "number" &&
      Number.isFinite(p.ease) &&
      typeof p.dueDate === "number" &&
      Number.isFinite(p.dueDate) &&
      typeof p.mistakeCount === "number" &&
      Number.isFinite(p.mistakeCount) &&
      (typeof p.lastReviewedAt === "number" || p.lastReviewedAt === null)
    );
  };

  if (
    !(
      typeof card.id === "string" &&
      typeof card.front === "string" &&
      typeof card.back === "string" &&
      typeof card.category === "string" &&
      hasProgress
    )
  ) {
    return false;
  }
  const prog = card.progress!;
  return (
    isModeProgress(prog.flashcard) &&
    isModeProgress(prog.writing) &&
    (card.confusionSet === undefined ||
      (Array.isArray(card.confusionSet) &&
        card.confusionSet.every(
          (item) =>
            item &&
            typeof item === "object" &&
            typeof item.value === "string" &&
            typeof item.feedback === "string",
        )))
  );
}

function patchWeakModes(card: Card, mode: ReviewMode, flag: boolean) {
  return {
    flashcard: mode === "flashcard" ? flag : (card.weakModes?.flashcard ?? false),
    writing: mode === "writing" ? flag : (card.weakModes?.writing ?? false),
  };
}

function createInitialProgress(now = Date.now()): ModeProgress {
  return {
    interval: 1,
    ease: 2.5,
    dueDate: now,
    mistakeCount: 0,
    lastReviewedAt: null,
  };
}

function createInitialCards(): Card[] {
  const now = Date.now();
  return seedCards.map((card) => ({
    ...card,
    progress: {
      flashcard: createInitialProgress(now),
      writing: createInitialProgress(now),
    },
    weakModes: {
      flashcard: false,
      writing: false,
    },
  }));
}

function migrateLegacyCard(value: unknown): Card | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (
    typeof raw.id !== "string" ||
    typeof raw.front !== "string" ||
    typeof raw.back !== "string" ||
    typeof raw.category !== "string"
  ) {
    return null;
  }

  if (isValidCard(raw)) {
    return raw;
  }

  const legacyInterval = typeof raw.interval === "number" ? raw.interval : 1;
  const legacyEase = typeof raw.ease === "number" ? raw.ease : 2.5;
  const legacyDueDate = typeof raw.dueDate === "number" ? raw.dueDate : Date.now();
  const legacyMistakeCount = typeof raw.mistakeCount === "number" ? raw.mistakeCount : 0;
  const legacyLastReviewedAt =
    typeof raw.lastReviewedAt === "number" || raw.lastReviewedAt === null ? (raw.lastReviewedAt as number | null) : null;

  return {
    id: raw.id,
    front: raw.front,
    back: raw.back,
    category: raw.category,
    confusionSet: Array.isArray(raw.confusionSet)
      ? (raw.confusionSet as { value: string; feedback: string }[])
      : undefined,
    progress: {
      flashcard: {
        interval: legacyInterval,
        ease: legacyEase,
        dueDate: legacyDueDate,
        mistakeCount: legacyMistakeCount,
        lastReviewedAt: legacyLastReviewedAt,
      },
      writing: createInitialProgress(),
    },
    weakModes: {
      flashcard: false,
      writing: false,
    },
  };
}

function mergeCardsWithSeed(storedCards: Card[]): Card[] {
  const storedMap = new Map(storedCards.map((card) => [card.id, card]));
  const now = Date.now();

  const mergedSeed = seedCards.map((seed) => {
    const existing = storedMap.get(seed.id);
    if (!existing) {
      return {
        ...seed,
        progress: {
          flashcard: createInitialProgress(now),
          writing: createInitialProgress(now),
        },
        weakModes: {
          flashcard: false,
          writing: false,
        },
      };
    }

    return {
      ...existing,
      front: seed.front,
      back: seed.back,
      category: seed.category,
      decks: existing.decks,
      wordType: seed.wordType,
      wordTypeTr: seed.wordTypeTr,
      cefrLevel: seed.cefrLevel ?? existing.cefrLevel,
      forms: seed.forms,
      examples: seed.examples,
      sources: seed.sources,
      confusionSet: seed.confusionSet,
      weakModes: {
        flashcard: existing.weakModes?.flashcard ?? false,
        writing: existing.weakModes?.writing ?? false,
      },
    };
  });

  const seedIds = new Set(seedCards.map((seed) => seed.id));
  const customCards = storedCards.filter(
    (stored) =>
      !seedIds.has(stored.id) &&
      (stored.id.startsWith("custom-") || (stored as Card).source === "user"),
  );
  return [...mergedSeed, ...customCards];
}

function formatDateTR(timestamp: number): string {
  return new Intl.DateTimeFormat("tr-TR", {
    day: "numeric",
    month: "long",
  }).format(new Date(timestamp));
}

function formatDateTime(timestamp: number | null | undefined): string {
  if (timestamp == null) return "Veri yok";
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return "Veri yok";
  return d.toLocaleString("tr-TR");
}

function shuffleArray<T>(array: readonly T[]): T[] {
  const copy = [...array];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

function orderCardsByIds(cardIds: readonly string[], cardList: Card[]): Card[] {
  const map = new Map(cardList.map((c) => [c.id, c]));
  const out: Card[] = [];
  for (const id of cardIds) {
    const c = map.get(id);
    if (c) out.push(c);
  }
  return out;
}

function testQuestionText(card: Card, direction: TestDirection): string {
  return direction === "fi-to-tr" ? card.back.trim() : card.front.trim();
}

function testCorrectAnswer(card: Card, direction: TestDirection): string {
  return direction === "fi-to-tr" ? card.front.trim() : card.back.trim();
}

function testOptionTextForCard(card: Card, direction: TestDirection): string {
  return direction === "fi-to-tr" ? card.front.trim() : card.back.trim();
}

function buildTestMcqOptions(
  current: Card,
  poolOrdered: Card[],
  allCards: Card[],
  direction: TestDirection,
): string[] {
  const correct = testCorrectAnswer(current, direction);
  const optionSide = (c: Card) => testOptionTextForCard(c, direction);

  const opts: string[] = [];
  const seen = new Set<string>();

  const tryPush = (text: string) => {
    if (opts.length >= 4) return;
    if (seen.has(text)) return;
    seen.add(text);
    opts.push(text);
  };

  tryPush(correct);

  for (const c of shuffleArray(poolOrdered)) {
    if (c.id === current.id) continue;
    tryPush(optionSide(c));
  }
  for (const c of shuffleArray(allCards)) {
    if (c.id === current.id) continue;
    tryPush(optionSide(c));
  }

  let pad = 0;
  while (opts.length < 4) {
    tryPush(`—${pad}`);
    pad += 1;
  }

  return shuffleArray(opts.slice(0, 4));
}

function getMixedBatchSlice(ctx: { cardIds: string[]; batchIndex: number; batchSize: number }): string[] {
  const start = ctx.batchIndex * ctx.batchSize;
  return ctx.cardIds.slice(start, start + ctx.batchSize);
}

function reorderMixedWritingQueueAfterWrong(queue: string[], reviewedCardId: string): string[] {
  if (queue.length === 0 || queue[0] !== reviewedCardId) return queue;
  const rest = queue.slice(1);
  const insertPos = Math.min(2, rest.length);
  return [...rest.slice(0, insertPos), reviewedCardId, ...rest.slice(insertPos)];
}

function formatIntervalTR(days: number): string {
  const value = Number.isInteger(days) ? String(days) : days.toLocaleString("tr-TR");
  return `${value} gün`;
}

function formatDebugDue(timestamp: number | null | undefined): string {
  if (timestamp == null) return "Yok";
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return "Yok";
  return d.toLocaleString("tr-TR");
}

function normalizeAnswer(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase("fi-FI")
    .replace(/[.,!?;:]+$/g, "")
    .replace(/\s+/g, " ");
}

function normalizeLoose(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase("fi-FI")
    .replace(/[.,!?;:]+$/g, "")
    .replace(/\s+/g, " ");
}

function stripFinnishDiacritics(value: string): string {
  return value.replaceAll("ä", "a").replaceAll("ö", "o").replaceAll("å", "a");
}

function normalizeSearchValue(value: string): string {
  return stripFinnishDiacritics(value.trim().toLocaleLowerCase("fi-FI"));
}

function normalizeDeckFilterTr(value: string): string {
  return value.trim().toLocaleLowerCase("tr-TR");
}

function matchesDeckCefrFilter(card: Card, cefr: string | null): boolean {
  if (cefr === null) return true;
  const raw = (card.cefrLevel ?? "").trim();
  if (cefr === DECK_DETAIL_FILTER_MISSING) return raw === "";
  return raw === cefr;
}

function matchesDeckWordTypeFilter(card: Card, wordType: string | null): boolean {
  if (wordType === null) return true;
  const raw = (card.wordTypeTr ?? "").trim();
  if (wordType === DECK_DETAIL_FILTER_MISSING) return raw === "";
  return normalizeDeckFilterTr(raw) === normalizeDeckFilterTr(wordType);
}

function matchesDeckStudyStatusFilter(
  card: Card,
  studyStatus: string | null,
  mode: DeckDetailFilterMode,
  now: number,
): boolean {
  if (studyStatus === null) return true;
  const fc = card.progress.flashcard;
  const wr = card.progress.writing;
  if (studyStatus === DECK_DETAIL_STUDY_NOT) {
    if (mode === "flashcard") return fc.lastReviewedAt === null;
    if (mode === "writing") return wr.lastReviewedAt === null;
    return fc.lastReviewedAt === null && wr.lastReviewedAt === null;
  }
  if (studyStatus === DECK_DETAIL_STUDY_STUDIED) {
    if (mode === "flashcard") return fc.lastReviewedAt !== null;
    if (mode === "writing") return wr.lastReviewedAt !== null;
    return fc.lastReviewedAt !== null || wr.lastReviewedAt !== null;
  }
  if (studyStatus === DECK_DETAIL_STUDY_DUE) {
    if (mode === "flashcard") return fc.dueDate <= now;
    if (mode === "writing") return wr.dueDate <= now;
    return fc.dueDate <= now || wr.dueDate <= now;
  }
  return true;
}

function matchesDeckDetailFilters(card: Card, filters: DeckDetailFilters, now: number): boolean {
  return (
    matchesDeckCefrFilter(card, filters.cefr) &&
    matchesDeckWordTypeFilter(card, filters.wordType) &&
    matchesDeckStudyStatusFilter(card, filters.studyStatus, filters.mode, now)
  );
}

function deckDetailStudyStatusFilterLabel(status: string): string {
  if (status === DECK_DETAIL_STUDY_NOT) return "Çalışılmadı";
  if (status === DECK_DETAIL_STUDY_STUDIED) return "Çalışıldı";
  if (status === DECK_DETAIL_STUDY_DUE) return "Tekrar zamanı";
  return status;
}

function deckDetailFilterOptionClassNames(isSelected: boolean): string {
  return isSelected
    ? "deck-detail-filter-option deck-detail-filter-option-active deck-detail-filter-option--active"
    : "deck-detail-filter-option";
}

function filterWordbookCardsBySearch(cards: Card[], rawQuery: string): Card[] {
  const q = normalizeSearchValue(rawQuery);
  if (!q) return cards;
  return cards.filter(
    (card) =>
      normalizeSearchValue(card.back).includes(q) ||
      normalizeSearchValue(card.front).includes(q) ||
      normalizeSearchValue(card.category).includes(q),
  );
}

function sortWordbookCards(list: Card[]): Card[] {
  return [...list].sort((a, b) => {
    const byCat = a.category.localeCompare(b.category, "tr");
    return byCat !== 0 ? byCat : a.back.localeCompare(b.back, "fi");
  });
}

type WordbookWordRowProps = {
  card: Card;
  onOpen: () => void;
  onOpenEdit?: () => void;
  modeChipLabel?: string;
};

function WordbookWordRow({ card, onOpen, onOpenEdit, modeChipLabel }: WordbookWordRowProps) {
  const deckLabel = card.category.trim() || "Deste yok";
  return (
    <div
      className="wordbook-row word-row-clickable"
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen();
        }
      }}
    >
      <div className="wordbook-row-main">
        <span className="wordbook-fi">{card.back}</span>
        <span className="wordbook-tr">{card.front}</span>
        <div className="wordbook-row-chips">
          <span className="wordbook-chip wordbook-chip-deck">{deckLabel}</span>
          {modeChipLabel ? <span className="wordbook-chip wordbook-chip-mode">{modeChipLabel}</span> : null}
        </div>
      </div>
      <div className="wordbook-row-trail">
        {onOpenEdit ? (
          <button
            type="button"
            className="btn btn-ghost wordbook-row-edit"
            onClick={(e) => {
              e.stopPropagation();
              onOpenEdit();
            }}
          >
            Düzenle
          </button>
        ) : null}
        <span className="wordbook-row-chevron" aria-hidden>
          ›
        </span>
        <span className="word-status-pill">{getWordStudyStatus(card)}</span>
      </div>
    </div>
  );
}

type WordbookStudyMenuProps = {
  menuId: string;
  openMenuId: string | null;
  onOpenChange: (id: string | null) => void;
  /** Tüm menüyü kapatır (ör. iki mod da yok) */
  disabled?: boolean;
  flashcardDisabled?: boolean;
  writingDisabled?: boolean;
  allowFlashcard?: boolean;
  allowWriting?: boolean;
  /** Tetikleyicide görünen metin (örn. "Çalış", "Flashcard çalış"); ▾/▴ eklenir */
  triggerLabel?: string;
  onFlashcard: () => void;
  onWriting: () => void;
};

function WordbookStudyMenu({
  menuId,
  openMenuId,
  onOpenChange,
  disabled = false,
  flashcardDisabled = false,
  writingDisabled = false,
  allowFlashcard = true,
  allowWriting = true,
  triggerLabel,
  onFlashcard,
  onWriting,
}: WordbookStudyMenuProps) {
  const showFc = allowFlashcard;
  const showWr = allowWriting;
  const fcOk = showFc && !flashcardDisabled;
  const wrOk = showWr && !writingDisabled;
  const menuLocked = disabled || (!fcOk && !wrOk);
  const open = !menuLocked && openMenuId === menuId;
  const baseLabel = triggerLabel ?? "Çalış";
  return (
    <div className="wordbook-study-menu-wrap" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="btn btn-primary wordbook-study-menu-trigger"
        disabled={menuLocked}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => {
          if (menuLocked) return;
          onOpenChange(open ? null : menuId);
        }}
      >
        {open ? `${baseLabel} ▴` : `${baseLabel} ▾`}
      </button>
      {open && (showFc || showWr) && (
        <div className="wordbook-study-menu-panel" role="menu" aria-label="Çalışma seçenekleri">
          <div className="wordbook-study-menu">
            {showFc ? (
              <button
                type="button"
                className="wordbook-study-menu-item"
                role="menuitem"
                disabled={flashcardDisabled}
                onClick={() => {
                  if (flashcardDisabled) return;
                  onOpenChange(null);
                  onFlashcard();
                }}
              >
                Flashcard ile çalış
              </button>
            ) : null}
            {showWr ? (
              <button
                type="button"
                className="wordbook-study-menu-item"
                role="menuitem"
                disabled={writingDisabled}
                onClick={() => {
                  if (writingDisabled) return;
                  onOpenChange(null);
                  onWriting();
                }}
              >
                Yazarak çalış
              </button>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

function levenshtein(a: string, b: string): number {
  const matrix = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(matrix[i - 1][j] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j - 1] + cost);
    }
  }
  return matrix[a.length][b.length];
}

function getWordStudyStatus(card: Card): string {
  const fc = card.progress.flashcard;
  const wr = card.progress.writing;

  if (fc.lastReviewedAt === null && wr.lastReviewedAt === null) {
    return "Çalışılmadı";
  }

  if (card.weakModes?.writing) {
    return "Yazmada pekiştirilecek";
  }

  if (fc.mistakeCount >= 2 || wr.mistakeCount >= 2) {
    return "Pekiştirilecek";
  }

  if (fc.interval >= 14 && wr.interval >= 14 && fc.mistakeCount === 0 && wr.mistakeCount === 0) {
    return "Güçlü";
  }

  if (fc.lastReviewedAt !== null || wr.lastReviewedAt !== null) {
    return "Çalışıldı";
  }

  return "Çalışıldı";
}

type ModeProgressWithReviews = ModeProgress & { reviewCount?: number };

function hasBeenStudied(card: Card): boolean {
  const fc = card.progress.flashcard as ModeProgressWithReviews;
  const wr = card.progress.writing as ModeProgressWithReviews;
  return Boolean(
    fc.lastReviewedAt ||
      wr.lastReviewedAt ||
      fc.mistakeCount > 0 ||
      wr.mistakeCount > 0 ||
      (fc.reviewCount ?? 0) > 0 ||
      (wr.reviewCount ?? 0) > 0,
  );
}

function isSameDay(timestamp: number | null | undefined, date: Date): boolean {
  if (!timestamp) return false;
  const d = new Date(timestamp);
  return (
    d.getFullYear() === date.getFullYear() &&
    d.getMonth() === date.getMonth() &&
    d.getDate() === date.getDate()
  );
}

function hasBeenStudiedToday(card: Card): boolean {
  const today = new Date();
  return (
    isSameDay(card.progress.flashcard.lastReviewedAt, today) ||
    isSameDay(card.progress.writing.lastReviewedAt, today)
  );
}

function isFreeReviewScope(scope: StudyScope): boolean {
  return scope.type === "wordbook-today" || scope.type === "wordbook-all";
}

function getStudyScopeCards(cards: Card[], scope: StudyScope, mode: ReviewMode, selectedCategory: string): Card[] {
  const now = Date.now();
  const inCategory = (card: Card) => selectedCategory === "all" || card.category === selectedCategory;

  const inWordbookPool = (card: Card) => {
    if (scope.type === "normal") return true;
    if (scope.category && card.category !== scope.category) return false;
    switch (scope.type) {
      case "wordbook-due":
        if (!hasBeenStudied(card)) return false;
        if (card.progress[mode].dueDate > now) return false;
        return true;
      case "wordbook-today":
        return hasBeenStudiedToday(card);
      case "wordbook-all":
        return hasBeenStudied(card);
      default:
        return true;
    }
  };

  return cards.filter((card) => inCategory(card) && inWordbookPool(card));
}

function buildOrderedWritingPool(cards: Card[], studyScope: StudyScope, selectedCategory: string): string[] {
  return getStudyScopeCards(cards, studyScope, "writing", selectedCategory).map((card) => card.id);
}

function getCardIndexById(cards: Card[], id: string): number {
  return cards.findIndex((card) => card.id === id);
}

function pickNextOrderedSessionCardIndex(
  cards: Card[],
  sessionOrder: string[],
  completedIds: readonly string[],
  retryQueue: readonly string[],
): number {
  const completed = new Set(completedIds);
  for (const id of sessionOrder) {
    if (completed.has(id)) continue;
    if (retryQueue.includes(id)) continue;
    const idx = cards.findIndex((c) => c.id === id);
    if (idx >= 0) return idx;
  }
  for (const id of retryQueue) {
    if (completed.has(id)) continue;
    const idx = cards.findIndex((c) => c.id === id);
    if (idx >= 0) return idx;
  }
  return -1;
}

function pickNextCardIndex(
  cards: Card[],
  sessionQueue: string[],
  queueCooldown: number,
  selectedCategory: string,
  mode: ReviewMode,
  studyScope: StudyScope,
): number {
  const now = Date.now();
  const inCategory = (card: Card) => selectedCategory === "all" || card.category === selectedCategory;

  const inWordbookPool = (card: Card) => {
    if (studyScope.type === "normal") return true;
    if (studyScope.category && card.category !== studyScope.category) return false;
    switch (studyScope.type) {
      case "wordbook-due":
        if (!hasBeenStudied(card)) return false;
        if (card.progress[mode].dueDate > now) return false;
        return true;
      case "wordbook-today":
        return hasBeenStudiedToday(card);
      case "wordbook-all":
        return hasBeenStudied(card);
      default:
        return true;
    }
  };

  const dueOkForPick = (card: Card) => {
    if (studyScope.type === "wordbook-today" || studyScope.type === "wordbook-all") return true;
    return card.progress[mode].dueDate <= now;
  };

  const inStudyPool = (card: Card) => inCategory(card) && inWordbookPool(card);

  if (sessionQueue.length > 0 && queueCooldown <= 0) {
    const queuedId = sessionQueue.find((id) => {
      const card = cards.find((entry) => entry.id === id);
      return !!card && inStudyPool(card);
    });
    const queuedIndex = queuedId ? cards.findIndex((card) => card.id === queuedId) : -1;
    if (queuedIndex >= 0) return queuedIndex;
  }

  const dueIndexes = cards
    .map((card, index) => ({ card, index }))
    .filter(
      ({ card }) =>
        inStudyPool(card) && dueOkForPick(card) && !sessionQueue.includes(card.id),
    )
    .sort((a, b) => {
      if (b.card.progress[mode].mistakeCount !== a.card.progress[mode].mistakeCount) {
        return b.card.progress[mode].mistakeCount - a.card.progress[mode].mistakeCount;
      }
      return a.card.progress[mode].dueDate - b.card.progress[mode].dueDate;
    });

  if (dueIndexes.length > 0) {
    return dueIndexes[0].index;
  }

  if (sessionQueue.length > 0) {
    const queuedId = sessionQueue.find((id) => {
      const card = cards.find((entry) => entry.id === id);
      return !!card && inStudyPool(card);
    });
    const queuedIndex = queuedId ? cards.findIndex((card) => card.id === queuedId) : -1;
    if (queuedIndex >= 0) return queuedIndex;
  }

  return -1;
}

export default function Home() {
  const [activeTab, setActiveTab] = useState<Tab>("words");
  const [activeDeckView, setActiveDeckView] = useState<string | "all" | null>(null);
  const [deckSearchQuery, setDeckSearchQuery] = useState("");
  const [deckFilters, setDeckFilters] = useState<DeckDetailFilters>(INITIAL_DECK_FILTERS);
  const [deckFilterPanelOpen, setDeckFilterPanelOpen] = useState(false);
  /** Deste detayında "Çalış" menüsü (açık/kapalı) */
  const [studyMenuOpen, setStudyMenuOpen] = useState(false);
  const [wordbookView, setWordbookView] = useState<WordbookView>("home");
  const [wordbookSearchQuery, setWordbookSearchQuery] = useState("");
  const [wordbookStudyMenuId, setWordbookStudyMenuId] = useState<string | null>(null);
  const [studyScope, setStudyScope] = useState<StudyScope>({ type: "normal" });
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [cards, setCards] = useState<Card[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [sessionQueues, setSessionQueues] = useState<Record<ReviewMode, string[]>>({
    flashcard: [],
    writing: [],
  });
  const [queueCooldowns, setQueueCooldowns] = useState<Record<ReviewMode, number>>({
    flashcard: 0,
    writing: 0,
  });
  const [isAnswerVisible, setIsAnswerVisible] = useState(false);
  const [writingInput, setWritingInput] = useState("");
  const [writingFeedback, setWritingFeedback] = useState<{
    result?: AnswerResult;
    text: string;
    confusionHint?: string;
  } | null>(null);
  const [pendingWritingReview, setPendingWritingReview] = useState<{
    reviewedCardId: string;
    shouldQueue: boolean;
    sessionOutcome: "complete" | "retry";
  } | null>(null);
  const [writingSessionCardIds, setWritingSessionCardIds] = useState<string[]>([]);
  const [writingSessionCompletedIds, setWritingSessionCompletedIds] = useState<string[]>([]);
  const [writingRetryQueue, setWritingRetryQueue] = useState<string[]>([]);
  const [isWritingSessionComplete, setIsWritingSessionComplete] = useState(false);
  const [isWritingChecked, setIsWritingChecked] = useState(false);
  const [flashcardSessionCardIds, setFlashcardSessionCardIds] = useState<string[]>([]);
  const [flashcardSessionCompletedIds, setFlashcardSessionCompletedIds] = useState<string[]>([]);
  const [flashcardRetryQueue, setFlashcardRetryQueue] = useState<string[]>([]);
  const [isFlashcardSessionComplete, setIsFlashcardSessionComplete] = useState(false);
  const [selectedWordCard, setSelectedWordCard] = useState<Card | null>(null);
  const [testSession, setTestSession] = useState<TestSession | null>(null);
  const [mixedStudy, setMixedStudy] = useState<MixedStudyContext | null>(null);
  const [wordDetailUiMode, setWordDetailUiMode] = useState<WordDetailUiMode>("view");
  const [wordDetailValidation, setWordDetailValidation] = useState<string | null>(null);
  const [wordDetailEditBaseline, setWordDetailEditBaseline] = useState<Card | null>(null);
  const [wordDetailCategoryComboOpen, setWordDetailCategoryComboOpen] = useState(false);
  const [newUserDeckName, setNewUserDeckName] = useState("");
  const [userDeckNames, setUserDeckNames] = useState<string[]>([]);
  const [editingUserDeck, setEditingUserDeck] = useState<string | null>(null);
  const [editingUserDeckInput, setEditingUserDeckInput] = useState("");
  const [userDeckValidation, setUserDeckValidation] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const writingInputRef = useRef<HTMLInputElement | null>(null);
  const wordDetailCategoryComboWrapRef = useRef<HTMLDivElement | null>(null);
  const activeMode: ReviewMode = activeTab === "writing" ? "writing" : "flashcard";

  const categories = useMemo(() => {
    const merged = new Set<string>([
      ...cards.map((c) => c.category.trim()).filter((c) => c !== ""),
      ...userDeckNames,
    ]);
    return Array.from(merged).sort((a, b) => a.localeCompare(b, "tr"));
  }, [cards, userDeckNames]);

  const categorySuggestions = useMemo(() => {
    const merged = new Set<string>([...SEED_CATEGORY_SET, ...userDeckNames]);
    return Array.from(merged).sort((a, b) => a.localeCompare(b, "tr"));
  }, [userDeckNames]);

  const categoryComboFilterSource = selectedWordCard?.category ?? "";
  const filteredAddCategorySuggestions = useMemo(() => {
    const q = categoryComboFilterSource.trim().toLocaleLowerCase("tr-TR");
    if (!q) return categorySuggestions;
    return categorySuggestions.filter((c) => c.toLocaleLowerCase("tr-TR").includes(q));
  }, [categorySuggestions, categoryComboFilterSource]);

  const detailWordCard = useMemo(() => {
    if (!selectedWordCard) return null;
    if (wordDetailUiMode === "create" || wordDetailUiMode === "edit") return selectedWordCard;
    return cards.find((c) => c.id === selectedWordCard.id) ?? selectedWordCard;
  }, [selectedWordCard, cards, wordDetailUiMode]);

  const wordDetailBackLabel = useMemo(() => {
    if (activeTab === "add" && (wordDetailUiMode === "create" || wordDetailUiMode === "edit")) {
      return "← Ekle'ye dön";
    }
    if (activeTab === "wordbook") {
      switch (wordbookView) {
        case "due":
          return "← Bugün Tekrar Edilecekler'e dön";
        case "today":
          return "← Bugün Çalışılan Kelimeler'e dön";
        case "all":
          return "← Tüm Çalışılan Kelimeler'e dön";
        default:
          return "← Kelime Defteri'ne dön";
      }
    }
    if (activeTab === "words") {
      if (activeDeckView === "all") return "← Tüm Kelimeler'e dön";
      if (activeDeckView) return `← ${activeDeckView} destesine dön`;
    }
    return "← Geri dön";
  }, [activeTab, activeDeckView, wordbookView, wordDetailUiMode]);

  useEffect(() => {
    setWordbookStudyMenuId(null);
  }, [activeTab, wordbookView]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) {
        const initial = createInitialCards();
        setCards(initial);
        setCurrentIndex(pickNextCardIndex(initial, [], 0, "all", "flashcard", { type: "normal" }));
      } else {
        const parsed = JSON.parse(saved) as unknown;
        const validCards = Array.isArray(parsed)
          ? parsed.map(migrateLegacyCard).filter((card): card is Card => card !== null)
          : [];

        if (validCards.length === 0) {
          const initial = createInitialCards();
          setCards(initial);
          setCurrentIndex(pickNextCardIndex(initial, [], 0, "all", "flashcard", { type: "normal" }));
        } else {
          const merged = mergeCardsWithSeed(validCards);
          setCards(merged);
          setCurrentIndex(pickNextCardIndex(merged, [], 0, "all", "flashcard", { type: "normal" }));
        }
      }
    } catch {
      const initial = createInitialCards();
      setCards(initial);
      setCurrentIndex(pickNextCardIndex(initial, [], 0, "all", "flashcard", { type: "normal" }));
    } finally {
      try {
        const uds = localStorage.getItem(USER_DECKS_STORAGE_KEY);
        if (uds) {
          const udParsed = JSON.parse(uds) as unknown;
          setUserDeckNames(parseUserDeckNamesFromStorage(udParsed));
        }
      } catch {
        /* ignore */
      }
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated || cards.length === 0) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cards));
  }, [cards, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(USER_DECKS_STORAGE_KEY, JSON.stringify(userDeckNames));
    } catch {
      /* ignore */
    }
  }, [hydrated, userDeckNames]);

  useEffect(() => {
    if (activeTab !== "add" && wordDetailUiMode === "create" && selectedWordCard?.id === WORD_DETAIL_CREATE_DRAFT_ID) {
      closeWordDetailScreen();
    }
  }, [activeTab, wordDetailUiMode, selectedWordCard?.id]);

  useEffect(() => {
    if (wordDetailUiMode === "view") setWordDetailCategoryComboOpen(false);
  }, [wordDetailUiMode]);

  useEffect(() => {
    if (!wordDetailCategoryComboOpen) return;
    function handlePointerDown(event: PointerEvent) {
      const el = wordDetailCategoryComboWrapRef.current;
      if (el && !el.contains(event.target as Node)) {
        setWordDetailCategoryComboOpen(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [wordDetailCategoryComboOpen]);

  const mixedStudyActive =
    mixedStudy != null && (mixedStudy.phase === "flashcard" || mixedStudy.phase === "writing");

  const mixedCurrentBatchIds = useMemo(() => {
    if (!mixedStudyActive || !mixedStudy) return [];
    return getMixedBatchSlice(mixedStudy);
  }, [mixedStudyActive, mixedStudy]);

  const mixedFocusCard = useMemo(() => {
    if (!mixedStudyActive || !mixedStudy) return undefined;
    if (mixedStudy.phase === "flashcard") {
      const id = mixedCurrentBatchIds[mixedStudy.flashcardIndex];
      return id ? cards.find((c) => c.id === id) : undefined;
    }
    const wid = mixedStudy.writingQueueIds[0];
    return wid ? cards.find((c) => c.id === wid) : undefined;
  }, [mixedStudyActive, mixedStudy, mixedCurrentBatchIds, cards]);

  const currentCardRaw = cards[currentIndex];
  const onStudyTab =
    activeTab === "flashcard" || activeTab === "writing" || mixedStudyActive;
  const scopeReviewMode: ReviewMode = activeTab === "writing" ? "writing" : "flashcard";
  const writingSnapshotActive = activeTab === "writing" && writingSessionCardIds.length > 0;
  const flashcardSnapshotActive = activeTab === "flashcard" && flashcardSessionCardIds.length > 0;
  const currentCardInScope =
    !currentCardRaw ||
    !onStudyTab ||
    (flashcardSnapshotActive
      ? flashcardSessionCardIds.includes(currentCardRaw.id)
      : writingSnapshotActive
        ? writingSessionCardIds.includes(currentCardRaw.id)
        : studyScope.type === "normal" ||
        (studyScope.type === "wordbook-due" &&
          hasBeenStudied(currentCardRaw) &&
          currentCardRaw.progress[scopeReviewMode].dueDate <= Date.now() &&
          (!studyScope.category || currentCardRaw.category === studyScope.category)) ||
        (studyScope.type === "wordbook-today" &&
          hasBeenStudiedToday(currentCardRaw) &&
          (!studyScope.category || currentCardRaw.category === studyScope.category)) ||
        (studyScope.type === "wordbook-all" &&
          hasBeenStudied(currentCardRaw) &&
          (!studyScope.category || currentCardRaw.category === studyScope.category)));
  const currentCardFromIndex =
    currentCardRaw &&
    currentCardInScope &&
    (selectedCategory === "all" || currentCardRaw.category === selectedCategory)
      ? currentCardRaw
      : undefined;
  const currentCard =
    mixedStudyActive && mixedFocusCard ? mixedFocusCard : currentCardFromIndex;

  const stats = useMemo(() => {
    const now = Date.now();
    const mode = scopeReviewMode;
    const pool = getStudyScopeCards(cards, studyScope, mode, selectedCategory);
    const poolIds = new Set(pool.map((card) => card.id));
    const activeQueue = sessionQueues[mode];
    return {
      totalCount: pool.length,
      dueCount: pool.filter((card) => card.progress[mode].dueDate <= now).length,
      wrongCount: pool.filter(
        (card) =>
          card.progress[mode].mistakeCount > 0 ||
          (mode === "flashcard" && card.weakModes?.flashcard) ||
          (mode === "writing" && card.weakModes?.writing),
      ).length,
      sessionRepeatCount: activeQueue.filter((id) => poolIds.has(id)).length,
    };
  }, [cards, studyScope, selectedCategory, scopeReviewMode, sessionQueues]);

  const allDeckStats = useMemo(() => {
    const now = Date.now();
    return {
      total: cards.length,
      flashDue: cards.filter((c) => c.progress.flashcard.dueDate <= now).length,
      writeDue: cards.filter((c) => c.progress.writing.dueDate <= now).length,
    };
  }, [cards]);

  const deckStatsByCategory = useMemo(() => {
    const now = Date.now();
    return categories.map((category) => {
      const inCat = cards.filter((c) => c.category === category);
      return {
        category,
        total: inCat.length,
        flashDue: inCat.filter((c) => c.progress.flashcard.dueDate <= now).length,
        writeDue: inCat.filter((c) => c.progress.writing.dueDate <= now).length,
      };
    });
  }, [cards, categories]);

  const userDeckRows = useMemo(
    () =>
      userDeckNames.map((name) => ({
        name,
        wordCount: cards.filter((c) => c.category === name).length,
      })),
    [userDeckNames, cards],
  );

  const activeDeckIsUserDeck = useMemo(
    () =>
      typeof activeDeckView === "string" &&
      activeDeckView !== "all" &&
      isUserDeckName(activeDeckView, userDeckNames),
    [activeDeckView, userDeckNames],
  );

  const wordbookDueFlashcardCards = useMemo(() => {
    const now = Date.now();
    return cards.filter((card) => hasBeenStudied(card) && card.progress.flashcard.dueDate <= now);
  }, [cards]);

  const wordbookDueWritingCards = useMemo(() => {
    const now = Date.now();
    return cards.filter((card) => hasBeenStudied(card) && card.progress.writing.dueDate <= now);
  }, [cards]);

  const wordbookDueCombinedUnique = useMemo(() => {
    const now = Date.now();
    const result: Card[] = [];
    const seen = new Set<string>();
    for (const card of cards) {
      if (!hasBeenStudied(card)) continue;
      const flashDue = card.progress.flashcard.dueDate <= now;
      const writeDue = card.progress.writing.dueDate <= now;
      if (!flashDue && !writeDue) continue;
      if (seen.has(card.id)) continue;
      seen.add(card.id);
      result.push(card);
    }
    return result;
  }, [cards]);

  const wordbookDueUniqueCount = useMemo(() => {
    const ids = new Set<string>();
    for (const c of wordbookDueFlashcardCards) {
      ids.add(c.id);
    }
    for (const c of wordbookDueWritingCards) {
      ids.add(c.id);
    }
    return ids.size;
  }, [wordbookDueFlashcardCards, wordbookDueWritingCards]);

  const wordbookTodayCards = useMemo(
    () => cards.filter((card) => hasBeenStudiedToday(card)),
    [cards],
  );

  const wordbookAllStudiedCards = useMemo(() => cards.filter((card) => hasBeenStudied(card)), [cards]);

  const wordbookActiveList = useMemo(() => {
    let list: Card[];
    if (wordbookView === "due") list = wordbookDueCombinedUnique;
    else if (wordbookView === "today") list = wordbookTodayCards;
    else if (wordbookView === "all") list = wordbookAllStudiedCards;
    else list = [];
    if (wordbookView === "due") return list;
    return sortWordbookCards(list);
  }, [wordbookView, wordbookDueCombinedUnique, wordbookTodayCards, wordbookAllStudiedCards]);

  function applyReview(
    current: Card,
    result: Grade | AnswerResult,
    mode: ReviewMode,
    options?: { freeReview?: boolean },
  ): { updatedCard: Card; shouldQueue: boolean } {
    const now = Date.now();
    const currentProgress = current.progress[mode];
    const free = options?.freeReview === true;

    const bumpRc = (p: ModeProgress) => ({
      ...p,
      reviewCount: (p.reviewCount ?? 0) + 1,
    });

    if (result === "correct") {
      if (free) {
        return {
          updatedCard: {
            ...current,
            progress: {
              ...current.progress,
              [mode]: bumpRc({
                ...currentProgress,
                lastReviewedAt: now,
              }),
            },
            weakModes: patchWeakModes(current, mode, false),
          },
          shouldQueue: false,
        };
      }
      const nextInterval = Math.max(1, Number((currentProgress.interval * 2).toFixed(1)));
      return {
        updatedCard: {
          ...current,
          progress: {
            ...current.progress,
            [mode]: {
              ...currentProgress,
              interval: nextInterval,
              ease: Math.min(3.5, Number((currentProgress.ease + 0.15).toFixed(2))),
              dueDate: now + nextInterval * DAY,
              lastReviewedAt: now,
            },
          },
          weakModes: patchWeakModes(current, mode, false),
        },
        shouldQueue: false,
      };
    }

    if (result === "hard") {
      if (free) {
        return {
          updatedCard: {
            ...current,
            progress: {
              ...current.progress,
              [mode]: bumpRc({
                ...currentProgress,
                lastReviewedAt: now,
              }),
            },
            weakModes: patchWeakModes(current, mode, false),
          },
          shouldQueue: false,
        };
      }
      const nextIntervalDays = Math.max(1, Number((currentProgress.interval * 1.2).toFixed(1)));
      return {
        updatedCard: {
          ...current,
          progress: {
            ...current.progress,
            [mode]: {
              ...currentProgress,
              interval: nextIntervalDays,
              ease: Math.max(1.3, Number((currentProgress.ease - 0.05).toFixed(2))),
              dueDate: now + nextIntervalDays * DAY,
              lastReviewedAt: now,
            },
          },
          weakModes: patchWeakModes(current, mode, false),
        },
        shouldQueue: false,
      };
    }

    if (result === "exact") {
      if (free) {
        return {
          updatedCard: {
            ...current,
            progress: {
              ...current.progress,
              [mode]: bumpRc({
                ...currentProgress,
                lastReviewedAt: now,
              }),
            },
            weakModes: patchWeakModes(current, mode, false),
          },
          shouldQueue: false,
        };
      }
      const nextIntervalDays = Math.max(1, Number((currentProgress.interval * 2).toFixed(1)));
      return {
        updatedCard: {
          ...current,
          progress: {
            ...current.progress,
            [mode]: {
              ...currentProgress,
              interval: nextIntervalDays,
              dueDate: now + nextIntervalDays * DAY,
              lastReviewedAt: now,
            },
          },
          weakModes: patchWeakModes(current, mode, false),
        },
        shouldQueue: false,
      };
    }

    if (result === "accepted") {
      if (free) {
        return {
          updatedCard: {
            ...current,
            progress: {
              ...current.progress,
              [mode]: bumpRc({
                ...currentProgress,
                lastReviewedAt: now,
              }),
            },
            weakModes: patchWeakModes(current, mode, false),
          },
          shouldQueue: false,
        };
      }
      const nextIntervalDays = Math.max(1, Number((currentProgress.interval * 1.3).toFixed(1)));
      return {
        updatedCard: {
          ...current,
          progress: {
            ...current.progress,
            [mode]: {
              ...currentProgress,
              interval: nextIntervalDays,
              dueDate: now + nextIntervalDays * DAY,
              lastReviewedAt: now,
            },
          },
          weakModes: patchWeakModes(current, mode, false),
        },
        shouldQueue: false,
      };
    }

    if (result === "almost") {
      if (free) {
        return {
          updatedCard: {
            ...current,
            progress: {
              ...current.progress,
              [mode]: bumpRc({
                ...currentProgress,
                lastReviewedAt: now,
              }),
            },
            weakModes: patchWeakModes(current, mode, true),
          },
          shouldQueue: mode === "writing",
        };
      }
      return {
        updatedCard: {
          ...current,
          progress: {
            ...current.progress,
            [mode]: {
              ...currentProgress,
              dueDate: now + 0.25 * DAY,
              lastReviewedAt: now,
            },
          },
          weakModes: patchWeakModes(current, mode, true),
        },
        shouldQueue: mode === "writing",
      };
    }

    const cappedDue = Math.min(currentProgress.dueDate, now + DAY);
    if (free) {
      return {
        updatedCard: {
          ...current,
          progress: {
            ...current.progress,
            [mode]: bumpRc({
              ...currentProgress,
              interval: 1,
              ease: Math.max(1.3, Number((currentProgress.ease - 0.2).toFixed(2))),
              dueDate: cappedDue,
              mistakeCount: currentProgress.mistakeCount + 1,
              lastReviewedAt: now,
            }),
          },
          weakModes: patchWeakModes(current, mode, true),
        },
        shouldQueue: true,
      };
    }
    return {
      updatedCard: {
        ...current,
        progress: {
          ...current.progress,
          [mode]: {
            ...currentProgress,
            interval: 1,
            ease: Math.max(1.3, Number((currentProgress.ease - 0.2).toFixed(2))),
            dueDate: now + DAY,
            mistakeCount: currentProgress.mistakeCount + 1,
            lastReviewedAt: now,
          },
        },
        weakModes: patchWeakModes(current, mode, true),
      },
      shouldQueue: true,
    };
  }

  function advanceWithUpdatedCard(updatedCard: Card, shouldQueue: boolean, mode: ReviewMode) {
    const currentQueue = sessionQueues[mode];
    const currentCooldown = queueCooldowns[mode];
    const nextQueue = [...currentQueue];
    let nextCooldown = currentCooldown;

    if (nextQueue.length > 0 && nextQueue[0] === updatedCard.id) {
      nextQueue.shift();
      nextCooldown = nextQueue.length > 0 ? 2 : 0;
    } else if (nextCooldown > 0) {
      nextCooldown -= 1;
    }

    if (shouldQueue && !nextQueue.includes(updatedCard.id)) {
      nextQueue.push(updatedCard.id);
      if (nextCooldown <= 0) nextCooldown = 2;
    }

    const updatedCards = cards.map((card) => (card.id === updatedCard.id ? updatedCard : card));
    setCards(updatedCards);
    setSessionQueues((prev) => ({ ...prev, [mode]: nextQueue }));
    setQueueCooldowns((prev) => ({ ...prev, [mode]: nextCooldown }));
    setCurrentIndex(pickNextCardIndex(updatedCards, nextQueue, nextCooldown, selectedCategory, mode, studyScope));
    setIsAnswerVisible(false);
  }

  function gradeMixedFlashcard(grade: Grade) {
    if (!mixedStudy || mixedStudy.phase !== "flashcard") return;
    const batchIds = getMixedBatchSlice(mixedStudy);
    const id = batchIds[mixedStudy.flashcardIndex];
    const card = cards.find((c) => c.id === id);
    if (!card) return;
    const mapped: AnswerResult | Grade = grade === "wrong" ? "wrong" : grade;
    const { updatedCard } = applyReview(card, mapped, "flashcard", { freeReview: false });
    const updatedCards = cards.map((c) => (c.id === updatedCard.id ? updatedCard : c));
    setCards(updatedCards);

    const nextFlashIdx = mixedStudy.flashcardIndex + 1;
    if (nextFlashIdx >= batchIds.length) {
      setMixedStudy({
        ...mixedStudy,
        phase: "writing",
        writingQueueIds: [...batchIds],
      });
      setActiveTab("writing");
      const firstW = batchIds[0];
      setCurrentIndex(firstW ? getCardIndexById(updatedCards, firstW) : -1);
    } else {
      setMixedStudy({ ...mixedStudy, flashcardIndex: nextFlashIdx });
      const nextId = batchIds[nextFlashIdx];
      setCurrentIndex(nextId ? getCardIndexById(updatedCards, nextId) : -1);
    }
    setIsAnswerVisible(false);
    setWritingFeedback(null);
    setWritingInput("");
  }

  function handleNextMixedWriting() {
    if (!mixedStudy || mixedStudy.phase !== "writing" || !pendingWritingReview) return;
    const { reviewedCardId, sessionOutcome } = pendingWritingReview;
    if (mixedStudy.writingQueueIds[0] !== reviewedCardId) return;

    let newQueue: string[];
    if (sessionOutcome === "complete") {
      newQueue = mixedStudy.writingQueueIds.slice(1);
    } else {
      newQueue = reorderMixedWritingQueueAfterWrong(mixedStudy.writingQueueIds, reviewedCardId);
    }

    if (newQueue.length === 0) {
      const nextBatchIdx = mixedStudy.batchIndex + 1;
      const start = nextBatchIdx * mixedStudy.batchSize;
      if (start >= mixedStudy.cardIds.length) {
        setMixedStudy({ ...mixedStudy, phase: "complete", writingQueueIds: [] });
        setActiveTab("flashcard");
        setCurrentIndex(-1);
      } else {
        const nextBatchIds = mixedStudy.cardIds.slice(start, start + mixedStudy.batchSize);
        setMixedStudy({
          ...mixedStudy,
          batchIndex: nextBatchIdx,
          flashcardIndex: 0,
          phase: "flashcard",
          writingQueueIds: [],
        });
        setActiveTab("flashcard");
        const fid = nextBatchIds[0];
        setCurrentIndex(fid ? getCardIndexById(cards, fid) : -1);
      }
    } else {
      setMixedStudy({ ...mixedStudy, writingQueueIds: newQueue });
      const nid = newQueue[0];
      setCurrentIndex(nid ? getCardIndexById(cards, nid) : -1);
    }
    setPendingWritingReview(null);
    setWritingFeedback(null);
    setWritingInput("");
    setIsWritingChecked(false);
    setIsAnswerVisible(false);
  }

  function gradeCurrentCard(grade: Grade) {
    if (mixedStudy?.phase === "flashcard") {
      gradeMixedFlashcard(grade);
      return;
    }
    if (!currentCard) return;
    const mapped: AnswerResult | Grade = grade === "wrong" ? "wrong" : grade;
    const { updatedCard, shouldQueue } = applyReview(currentCard, mapped, "flashcard", {
      freeReview: isFreeReviewScope(studyScope),
    });

    if (flashcardSessionCardIds.length > 0) {
      const updatedCards = cards.map((card) => (card.id === updatedCard.id ? updatedCard : card));
      setCards(updatedCards);

      let nextCompleted = flashcardSessionCompletedIds;
      let nextRetry = flashcardRetryQueue;
      if (grade === "wrong") {
        nextRetry = [...flashcardRetryQueue.filter((id) => id !== updatedCard.id)];
        if (!nextRetry.includes(updatedCard.id)) nextRetry.push(updatedCard.id);
      } else {
        nextCompleted = [...flashcardSessionCompletedIds, updatedCard.id];
        nextRetry = flashcardRetryQueue.filter((id) => id !== updatedCard.id);
      }
      setFlashcardSessionCompletedIds(nextCompleted);
      setFlashcardRetryQueue(nextRetry);

      const nextIndex = pickNextOrderedSessionCardIndex(
        updatedCards,
        flashcardSessionCardIds,
        nextCompleted,
        nextRetry,
      );
      const allSessionDone = flashcardSessionCardIds.every((id) => nextCompleted.includes(id));

      if (allSessionDone || nextIndex < 0) {
        setIsFlashcardSessionComplete(true);
        setFlashcardSessionCardIds([]);
        setFlashcardSessionCompletedIds([]);
        setFlashcardRetryQueue([]);
        setCurrentIndex(-1);
      } else {
        setCurrentIndex(nextIndex);
      }
      setIsAnswerVisible(false);
      setWritingFeedback(null);
      setWritingInput("");
      return;
    }

    advanceWithUpdatedCard(updatedCard, shouldQueue, "flashcard");
    setWritingFeedback(null);
    setWritingInput("");
  }

  function resetProgress() {
    const now = Date.now();
    const resetCards = cards.map((card) => ({
      ...card,
      progress: {
        flashcard: createInitialProgress(now),
        writing: createInitialProgress(now),
      },
      weakModes: {
        flashcard: false,
        writing: false,
      },
    }));

    setCards(resetCards);
    setSessionQueues({ flashcard: [], writing: [] });
    setQueueCooldowns({ flashcard: 0, writing: 0 });
    clearWritingSessionState();
    clearFlashcardSessionState();
    closeWordDetailScreen();
    setStudyScope({ type: "normal" });
    setCurrentIndex(pickNextCardIndex(resetCards, [], 0, selectedCategory, activeMode, { type: "normal" }));
    setIsAnswerVisible(false);
    setWritingFeedback(null);
    setWritingInput("");
    setPendingWritingReview(null);
    setIsWritingChecked(false);
    setTestSession(null);
    setMixedStudy(null);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(resetCards));
  }

  function evaluateWritingAnswer(card: Card, userValue: string): { result: AnswerResult; text: string; confusionHint?: string } {
    const userTrimmed = userValue.trim();
    const targetTrimmed = card.back.trim();
    const userNormalized = normalizeAnswer(userValue);
    const targetNormalized = normalizeAnswer(card.back);
    const userLoose = normalizeLoose(userValue);
    const targetLoose = normalizeLoose(card.back);

    if (userTrimmed === targetTrimmed) {
      return { result: "exact", text: "Harika, doğru ✅" };
    }

    if (userNormalized === targetNormalized || userLoose === targetLoose) {
      return { result: "accepted", text: "Doğru kabul ettik ✅" };
    }

    const confusion = card.confusionSet?.find(
      (item) =>
        normalizeAnswer(item.value) === userNormalized || normalizeLoose(item.value) === userLoose,
    );
    if (confusion) {
      return {
        result: "confused",
        text:
          "Biraz karıştı 🔁 Doğru cevap: " +
          card.back +
          ". Bu kelime yazma pratiğinde tekrar karşına çıkacak.",
        confusionHint: confusion.feedback,
      };
    }

    const stripU = stripFinnishDiacritics(userNormalized);
    const stripT = stripFinnishDiacritics(targetNormalized);
    if (stripU === stripT) {
      return {
        result: "almost",
        text: `Çok yaklaştın 🌿 Doğru yazım: ${card.back}. Fince özel karakter farkı var.`,
      };
    }

    const distance = levenshtein(userNormalized, targetNormalized);
    const len = targetNormalized.length;
    const almost =
      (len >= 2 && len <= 4 && distance <= 1) || (len >= 5 && distance <= 2);

    if (almost) {
      return {
        result: "almost",
        text: `Çok yaklaştın 🌿 Doğru yazım: ${card.back}. Bu kelimeyi yazarken biraz daha pekiştireceğiz.`,
      };
    }

    return {
      result: "wrong",
      text:
        "Sorun değil, tekrar edeceğiz 🌱 Doğru cevap: " +
        card.back +
        ". Bu kelimeyi yakın zamanda tekrar soracağız.",
    };
  }

  function commitReviewedCard(updatedCard: Card) {
    setCards((prevCards) => prevCards.map((card) => (card.id === updatedCard.id ? updatedCard : card)));
  }

  function handleCheckWriting() {
    if (!currentCard) return;
    const answer = writingInput.trim();
    if (!answer) {
      setWritingFeedback({
        text: "Lütfen önce bir cevap yaz.",
      });
      return;
    }

    const feedback = evaluateWritingAnswer(currentCard, answer);
    setWritingFeedback(feedback);

    const { updatedCard, shouldQueue } = applyReview(currentCard, feedback.result, "writing", {
      freeReview: isFreeReviewScope(studyScope),
    });
    commitReviewedCard(updatedCard);
    const sessionOutcome: "complete" | "retry" =
      feedback.result === "wrong" || feedback.result === "confused" ? "retry" : "complete";
    setPendingWritingReview({ reviewedCardId: updatedCard.id, shouldQueue, sessionOutcome });
    setIsWritingChecked(true);
  }

  function handleNextWritingCard() {
    if (mixedStudy?.phase === "writing") {
      handleNextMixedWriting();
      return;
    }
    if (!pendingWritingReview) return;
    const { reviewedCardId, shouldQueue, sessionOutcome } = pendingWritingReview;
    const mode: ReviewMode = "writing";
    const useWritingSession = writingSessionCardIds.length > 0;

    if (!useWritingSession) {
      const nextQueue = [...sessionQueues[mode]];
      let nextCooldown = queueCooldowns[mode];

      if (nextQueue.length > 0 && nextQueue[0] === reviewedCardId) {
        nextQueue.shift();
        nextCooldown = nextQueue.length > 0 ? 2 : 0;
      } else if (nextCooldown > 0) {
        nextCooldown -= 1;
      }

      if (shouldQueue && !nextQueue.includes(reviewedCardId)) {
        nextQueue.push(reviewedCardId);
        if (nextCooldown <= 0) nextCooldown = 2;
      }

      setSessionQueues((prev) => ({ ...prev, [mode]: nextQueue }));
      setQueueCooldowns((prev) => ({ ...prev, [mode]: nextCooldown }));
      setCurrentIndex(pickNextCardIndex(cards, nextQueue, nextCooldown, selectedCategory, mode, studyScope));
      setIsAnswerVisible(false);

      setPendingWritingReview(null);
      setWritingFeedback(null);
      setWritingInput("");
      setIsWritingChecked(false);
      return;
    }

    let nextCompleted = writingSessionCompletedIds;
    let nextRetry = writingRetryQueue;

    if (sessionOutcome === "complete") {
      nextCompleted = [...writingSessionCompletedIds, reviewedCardId];
      nextRetry = writingRetryQueue.filter((id) => id !== reviewedCardId);
    } else if (sessionOutcome === "retry") {
      nextRetry = [...writingRetryQueue.filter((id) => id !== reviewedCardId)];
      if (!nextRetry.includes(reviewedCardId)) nextRetry.push(reviewedCardId);
    }

    setWritingSessionCompletedIds(nextCompleted);
    setWritingRetryQueue(nextRetry);

    const nextIndex = pickNextOrderedSessionCardIndex(cards, writingSessionCardIds, nextCompleted, nextRetry);
    const allSessionDone = writingSessionCardIds.every((id) => nextCompleted.includes(id));

    if (allSessionDone || nextIndex < 0) {
      setIsWritingSessionComplete(true);
      setWritingSessionCardIds([]);
      setWritingSessionCompletedIds([]);
      setWritingRetryQueue([]);
      setCurrentIndex(-1);
    } else {
      setCurrentIndex(nextIndex);
    }

    setIsAnswerVisible(false);
    setPendingWritingReview(null);
    setWritingFeedback(null);
    setWritingInput("");
    setIsWritingChecked(false);
  }

  function handleWritingInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    if (event.shiftKey) return;
    event.preventDefault();
    if (isWritingSessionComplete) return;
    if (!isWritingChecked) {
      handleCheckWriting();
      return;
    }
    if (pendingWritingReview) {
      handleNextWritingCard();
    }
  }

  function cancelEditUserDeck() {
    setEditingUserDeck(null);
    setEditingUserDeckInput("");
    setUserDeckValidation(null);
  }

  function beginEditUserDeck(name: string) {
    setEditingUserDeck(name);
    setEditingUserDeckInput(name);
    setUserDeckValidation(null);
  }

  function applyUserDeckRename(oldName: string, newName: string): boolean {
    const trimmed = newName.trim();
    const err = validateUserDeckName(trimmed, userDeckNames, { excludeName: oldName });
    if (err) {
      setUserDeckValidation(err);
      return false;
    }
    if (trimmed === oldName) {
      cancelEditUserDeck();
      return true;
    }

    setUserDeckNames((prev) => prev.map((d) => (d === oldName ? trimmed : d)));
    setCards((prev) =>
      prev.map((card) => {
        if (!isUserCard(card) || isSeedCard(card) || card.category !== oldName) return card;
        return { ...card, category: trimmed };
      }),
    );

    if (activeDeckView === oldName) setActiveDeckView(trimmed);
    if (selectedCategory === oldName) setSelectedCategory(trimmed);
    setStudyScope((scope) => {
      if (scope.type === "normal") return scope;
      if (scope.category === oldName) return { ...scope, category: trimmed };
      return scope;
    });
    if (mixedStudy?.returnCategory === oldName) {
      setMixedStudy({ ...mixedStudy, returnCategory: trimmed });
    }
    if (testSession?.category === oldName) {
      setTestSession({ ...testSession, category: trimmed });
    }

    cancelEditUserDeck();
    return true;
  }

  function saveEditUserDeck() {
    if (!editingUserDeck) return;
    applyUserDeckRename(editingUserDeck, editingUserDeckInput);
  }

  function deleteUserDeck(name: string) {
    if (!isUserDeckName(name, userDeckNames)) return;
    if (
      !window.confirm(
        "Bu deste silinsin mi? Kelimeler silinmeyecek, sadece Deste yok durumuna taşınacak.",
      )
    ) {
      return;
    }

    setUserDeckNames((prev) => prev.filter((d) => d !== name));
    setCards((prev) =>
      prev.map((card) => {
        if (!isUserCard(card) || isSeedCard(card) || card.category !== name) return card;
        return { ...card, category: "" };
      }),
    );

    if (editingUserDeck === name) cancelEditUserDeck();
    setUserDeckValidation(null);

    if (activeDeckView === name) {
      closeDeckDetail();
      setActiveTab("words");
      return;
    }
    if (selectedCategory === name) setSelectedCategory("all");
    setStudyScope((scope) => {
      if (scope.type === "normal") return scope;
      if (scope.category === name) return { type: scope.type };
      return scope;
    });
    if (mixedStudy?.returnCategory === name) setMixedStudy(null);
    if (testSession?.category === name) setTestSession(null);
  }

  function handleAddDeck() {
    const name = newUserDeckName.trim();
    const err = validateUserDeckName(name, userDeckNames);
    if (err) {
      setUserDeckValidation(err);
      return;
    }
    setUserDeckNames((prev) => (prev.includes(name) ? prev : [...prev, name]));
    setNewUserDeckName("");
    setUserDeckValidation(null);
  }

  function closeWordDetailScreen() {
    setSelectedWordCard(null);
    setWordDetailUiMode("view");
    setWordDetailValidation(null);
    setWordDetailEditBaseline(null);
    setWordDetailCategoryComboOpen(false);
  }

  function beginCreateWordFromAddTab() {
    const now = Date.now();
    setWordDetailCategoryComboOpen(false);
    setWordDetailValidation(null);
    setWordDetailEditBaseline(null);
    setSelectedWordCard({
      id: WORD_DETAIL_CREATE_DRAFT_ID,
      front: "",
      back: "",
      category: "",
      progress: {
        flashcard: createInitialProgress(now),
        writing: createInitialProgress(now),
      },
      weakModes: { flashcard: false, writing: false },
      source: "user",
    });
    setWordDetailUiMode("create");
  }

  function beginEditUserWordFromDetail() {
    if (!selectedWordCard) return;
    const live = cards.find((c) => c.id === selectedWordCard.id);
    if (!live || !isUserCard(live) || isSeedCard(live)) return;
    setWordDetailEditBaseline(structuredClone(live));
    setSelectedWordCard(structuredClone(live));
    setWordDetailUiMode("edit");
    setWordDetailValidation(null);
  }

  function openUserWordInEditMode(card: Card) {
    if (!isUserCard(card) || isSeedCard(card)) return;
    const live = cards.find((c) => c.id === card.id) ?? card;
    setWordDetailEditBaseline(structuredClone(live));
    setSelectedWordCard(structuredClone(live));
    setWordDetailUiMode("edit");
    setWordDetailValidation(null);
    setWordDetailCategoryComboOpen(false);
  }

  function cancelWordDetailForm() {
    if (wordDetailUiMode === "create") {
      closeWordDetailScreen();
      return;
    }
    if (wordDetailUiMode === "edit" && selectedWordCard) {
      const id = selectedWordCard.id;
      setWordDetailUiMode("view");
      setWordDetailValidation(null);
      setWordDetailCategoryComboOpen(false);
      const nextCard = cards.find((c) => c.id === id) ?? wordDetailEditBaseline;
      setWordDetailEditBaseline(null);
      setSelectedWordCard(nextCard);
    }
  }

  function saveUserWordFromDetail() {
    if (!selectedWordCard) return;
    if (wordDetailUiMode !== "create" && wordDetailUiMode !== "edit") return;

    const back = selectedWordCard.back.trim();
    const front = selectedWordCard.front.trim();
    if (!back || !front) {
      setWordDetailValidation("Fince kelime ve Türkçe anlam zorunludur; boş bırakılamaz.");
      return;
    }
    setWordDetailValidation(null);

    const category = selectedWordCard.category.trim();
    if (category && !SEED_CATEGORY_SET.has(category)) {
      setUserDeckNames((prev) => (prev.includes(category) ? prev : [...prev, category]));
    }

    const forms = trimWordForms(selectedWordCard.forms);
    const examplesRaw =
      selectedWordCard.examples
        ?.map((ex) => ({
          fi: ex.fi.trim(),
          tr: ex.tr.trim(),
          source: ex.source?.trim() || undefined,
        }))
        .filter((ex) => ex.fi !== "" || ex.tr !== "" || (ex.source ?? "") !== "") ?? [];
    const examples = examplesRaw.length > 0 ? examplesRaw : undefined;

    const sourcesRaw =
      selectedWordCard.sources
        ?.map((s) => ({ label: s.label.trim(), url: s.url.trim() }))
        .filter((s) => s.label !== "" || s.url !== "") ?? [];
    const sources = sourcesRaw.length > 0 ? sourcesRaw : undefined;

    const cefrLevel =
      selectedWordCard.cefrLevel && String(selectedWordCard.cefrLevel).trim() !== ""
        ? selectedWordCard.cefrLevel
        : undefined;
    const wordTypeTr = selectedWordCard.wordTypeTr?.trim() || undefined;
    const wordType =
      wordTypeTr && WORD_TYPE_TR_TO_ENUM[wordTypeTr] ? WORD_TYPE_TR_TO_ENUM[wordTypeTr] : undefined;

    if (wordDetailUiMode === "create") {
      const now = Date.now();
      const id = `custom-${now}-${Math.random().toString(36).slice(2, 9)}`;
      const newCard: Card = {
        id,
        front,
        back,
        category,
        progress: {
          flashcard: createInitialProgress(now),
          writing: createInitialProgress(now),
        },
        weakModes: { flashcard: false, writing: false },
        source: "user",
        forms,
        examples,
        sources,
        cefrLevel,
        wordType,
        wordTypeTr,
      };
      const updatedCards = [...cards, newCard];
      setCards(updatedCards);
      setCurrentIndex(
        pickNextCardIndex(
          updatedCards,
          sessionQueues[activeMode],
          queueCooldowns[activeMode],
          selectedCategory,
          activeMode,
          studyScope,
        ),
      );
      closeWordDetailScreen();
      return;
    }

    const id = selectedWordCard.id;
    const existing = cards.find((c) => c.id === id);
    if (!existing || !isUserCard(existing) || isSeedCard(existing)) return;

    const updatedCard: Card = {
      ...existing,
      front,
      back,
      category,
      forms,
      examples,
      sources,
      cefrLevel,
      wordType,
      wordTypeTr,
      id: existing.id,
      progress: existing.progress,
      weakModes: existing.weakModes ?? { flashcard: false, writing: false },
      source: "user",
    };

    const updatedCards = cards.map((c) => (c.id === id ? updatedCard : c));
    setCards(updatedCards);
    setWordDetailUiMode("view");
    setWordDetailEditBaseline(null);
    setSelectedWordCard(updatedCard);
    setCurrentIndex(
      pickNextCardIndex(
        updatedCards,
        sessionQueues[activeMode],
        queueCooldowns[activeMode],
        selectedCategory,
        activeMode,
        studyScope,
      ),
    );
  }

  function deleteUserWordFromDetail() {
    if (!selectedWordCard) return;
    const id = selectedWordCard.id;
    const target = cards.find((c) => c.id === id);
    if (!target || !isUserCard(target) || isSeedCard(target)) return;
    if (!window.confirm("Bu kelime silinsin mi? Bu işlem geri alınamaz.")) return;

    const nextSessionQueues = {
      flashcard: sessionQueues.flashcard.filter((cid) => cid !== id),
      writing: sessionQueues.writing.filter((cid) => cid !== id),
    };
    setSessionQueues(nextSessionQueues);

    setFlashcardSessionCardIds((prev) => prev.filter((cid) => cid !== id));
    setFlashcardSessionCompletedIds((prev) => prev.filter((cid) => cid !== id));
    setFlashcardRetryQueue((prev) => prev.filter((cid) => cid !== id));
    setWritingSessionCardIds((prev) => prev.filter((cid) => cid !== id));
    setWritingSessionCompletedIds((prev) => prev.filter((cid) => cid !== id));
    setWritingRetryQueue((prev) => prev.filter((cid) => cid !== id));

    setTestSession((ts) => {
      if (!ts || !ts.cardIds.includes(id)) return ts;
      return null;
    });
    setMixedStudy((ms) => {
      if (!ms) return ms;
      if (ms.cardIds.includes(id) || ms.writingQueueIds.includes(id)) return null;
      return ms;
    });
    setPendingWritingReview((p) => (p?.reviewedCardId === id ? null : p));

    const nextCards = cards.filter((c) => c.id !== id);
    setCards(nextCards);
    closeWordDetailScreen();

    setCurrentIndex(
      pickNextCardIndex(
        nextCards,
        nextSessionQueues[activeMode],
        queueCooldowns[activeMode],
        selectedCategory,
        activeMode,
        studyScope,
      ),
    );
  }

  function patchWordDetailDraft(patch: Partial<Card>) {
    setSelectedWordCard((prev) => (prev ? { ...prev, ...patch } : prev));
  }

  function clearFlashcardSessionState() {
    setFlashcardSessionCardIds([]);
    setFlashcardSessionCompletedIds([]);
    setFlashcardRetryQueue([]);
    setIsFlashcardSessionComplete(false);
  }

  function clearWritingSessionState() {
    setWritingSessionCardIds([]);
    setWritingSessionCompletedIds([]);
    setWritingRetryQueue([]);
    setIsWritingSessionComplete(false);
  }

  function beginFreeReviewFlashcardFromPool(poolIds: string[]) {
    setFlashcardSessionCompletedIds([]);
    setFlashcardRetryQueue([]);
    setIsFlashcardSessionComplete(false);
    setFlashcardSessionCardIds(poolIds);
    const firstIndex = poolIds.length > 0 ? getCardIndexById(cards, poolIds[0]) : -1;
    setCurrentIndex(firstIndex);
  }

  function beginWritingStudyFromPool(poolIds: string[]) {
    setWritingSessionCompletedIds([]);
    setWritingRetryQueue([]);
    setIsWritingSessionComplete(false);
    setWritingSessionCardIds(poolIds);
    const firstIndex = poolIds.length > 0 ? getCardIndexById(cards, poolIds[0]) : -1;
    setCurrentIndex(firstIndex);
  }

  function clearPracticeUiState() {
    setIsAnswerVisible(false);
    setWritingFeedback(null);
    setWritingInput("");
    setPendingWritingReview(null);
    setIsWritingChecked(false);
    setMixedStudy(null);
    clearWritingSessionState();
    clearFlashcardSessionState();
  }

  function startWordbookStudy(
    scopeType: "wordbook-due" | "wordbook-today" | "wordbook-all",
    mode: ReviewMode,
    category?: string,
  ) {
    setWordbookStudyMenuId(null);
    const nextScope: StudyScope =
      category !== undefined ? { type: scopeType, category } : { type: scopeType };
    clearPracticeUiState();
    setStudyScope(nextScope);
    setSelectedCategory(category ?? "all");
    setActiveTab(mode === "flashcard" ? "flashcard" : "writing");
    setWordbookView("home");
    setWordbookSearchQuery("");
    setDeckSearchQuery("");
    setDeckFilters(INITIAL_DECK_FILTERS);
    setDeckFilterPanelOpen(false);
    setActiveDeckView(null);
    if (mode === "writing") {
      const cat = category ?? "all";
      const pool = buildOrderedWritingPool(cards, nextScope, cat);
      beginWritingStudyFromPool(pool);
    } else if (scopeType === "wordbook-today" || scopeType === "wordbook-all") {
      const cat = category ?? "all";
      const pool = getStudyScopeCards(cards, nextScope, "flashcard", cat).map((c) => c.id);
      beginFreeReviewFlashcardFromPool(pool);
    } else {
      setCurrentIndex(
        pickNextCardIndex(
          cards,
          sessionQueues[mode],
          queueCooldowns[mode],
          category ?? "all",
          mode,
          nextScope,
        ),
      );
    }
  }

  function openStudyForDeck(category: string, mode: ReviewMode) {
    setStudyMenuOpen(false);
    setStudyScope({ type: "normal" });
    setWordbookSearchQuery("");
    setDeckSearchQuery("");
    setDeckFilters(INITIAL_DECK_FILTERS);
    setDeckFilterPanelOpen(false);
    setActiveDeckView(null);
    setSelectedCategory(category);
    setTestSession(null);
    setMixedStudy(null);
    setActiveTab(mode === "flashcard" ? "flashcard" : "writing");
    setIsAnswerVisible(false);
    setWritingFeedback(null);
    setWritingInput("");
    setPendingWritingReview(null);
    setIsWritingChecked(false);
    clearWritingSessionState();
    clearFlashcardSessionState();
    if (mode === "writing") {
      const pool = buildOrderedWritingPool(cards, { type: "normal" }, category);
      beginWritingStudyFromPool(pool);
    } else {
      setCurrentIndex(
        pickNextCardIndex(cards, sessionQueues[mode], queueCooldowns[mode], category, mode, { type: "normal" }),
      );
    }
  }

  function leaveStudySession() {
    const fromWordbook = studyScope.type !== "normal";
    setTestSession(null);
    setMixedStudy(null);
    clearWritingSessionState();
    clearFlashcardSessionState();
    closeWordDetailScreen();
    setDeckSearchQuery("");
    setDeckFilters(INITIAL_DECK_FILTERS);
    setDeckFilterPanelOpen(false);
    setWordbookSearchQuery("");
    setIsAnswerVisible(false);
    setWritingFeedback(null);
    setWritingInput("");
    setPendingWritingReview(null);
    setIsWritingChecked(false);
    setStudyScope({ type: "normal" });
    if (fromWordbook) {
      setActiveDeckView(null);
      setActiveTab("wordbook");
      setWordbookView("home");
    } else {
      setActiveTab("words");
      const cat = selectedCategory?.trim();
      if (!cat) {
        setActiveDeckView(null);
      } else if (cat === "all") {
        setActiveDeckView("all");
      } else {
        setActiveDeckView(cat);
      }
    }
  }

  function navigateToDeckFromWordDetail(deckLabel: string) {
    closeWordDetailScreen();
    setActiveTab("words");
    setDeckSearchQuery("");
    setDeckFilters(INITIAL_DECK_FILTERS);
    setDeckFilterPanelOpen(false);
    setWordbookSearchQuery("");
    const trimmed = deckLabel.trim();
    if (trimmed === "Tüm Kelimeler" || trimmed.toLowerCase() === "all") {
      setActiveDeckView("all");
    } else {
      setActiveDeckView(trimmed);
    }
  }

  function switchTab(next: "words" | "wordbook") {
    setTestSession(null);
    setMixedStudy(null);
    clearWritingSessionState();
    clearFlashcardSessionState();
    closeWordDetailScreen();
    setIsAnswerVisible(false);
    setWritingFeedback(null);
    setWritingInput("");
    setPendingWritingReview(null);
    setIsWritingChecked(false);
    setStudyScope({ type: "normal" });
    setDeckSearchQuery("");
    setDeckFilters(INITIAL_DECK_FILTERS);
    setDeckFilterPanelOpen(false);
    setWordbookSearchQuery("");
    setActiveDeckView(null);
    if (next === "words") {
      setActiveTab("words");
    } else {
      setWordbookView("home");
      setActiveTab("wordbook");
    }
  }

  function openAddTab() {
    setTestSession(null);
    setMixedStudy(null);
    clearWritingSessionState();
    clearFlashcardSessionState();
    closeWordDetailScreen();
    setIsAnswerVisible(false);
    setWritingFeedback(null);
    setWritingInput("");
    setPendingWritingReview(null);
    setIsWritingChecked(false);
    setStudyScope({ type: "normal" });
    setWordbookStudyMenuId(null);
    setActiveDeckView(null);
    setDeckSearchQuery("");
    setDeckFilters(INITIAL_DECK_FILTERS);
    setDeckFilterPanelOpen(false);
    setStudyMenuOpen(false);
    setActiveTab("add");
  }

  const deckDetailCards = useMemo(() => {
    if (activeDeckView === "all") return cards;
    if (activeDeckView === null) return [];
    return cards.filter((card) => card.category === activeDeckView);
  }, [cards, activeDeckView]);

  const deckDetailHasActiveFilters = useMemo(
    () =>
      deckFilters.cefr !== null ||
      deckFilters.wordType !== null ||
      deckFilters.studyStatus !== null ||
      deckFilters.mode !== "any",
    [deckFilters],
  );

  const filteredDeckDetailCards = useMemo(() => {
    const q = normalizeSearchValue(deckSearchQuery);
    const now = Date.now();
    let list = deckDetailCards;
    if (q) {
      list = list.filter(
        (card) =>
          normalizeSearchValue(card.back).includes(q) || normalizeSearchValue(card.front).includes(q),
      );
    }
    return list.filter((card) => matchesDeckDetailFilters(card, deckFilters, now));
  }, [deckDetailCards, deckSearchQuery, deckFilters]);

  const deckDetailListRestricted =
    Boolean(normalizeSearchValue(deckSearchQuery)) || deckDetailHasActiveFilters;

  const deckDetailStudiedCount = useMemo(
    () =>
      deckDetailCards.filter(
        (c) => c.progress.flashcard.lastReviewedAt !== null || c.progress.writing.lastReviewedAt !== null,
      ).length,
    [deckDetailCards],
  );

  const filteredWordbookActiveList = useMemo(
    () => filterWordbookCardsBySearch(wordbookActiveList, wordbookSearchQuery),
    [wordbookActiveList, wordbookSearchQuery],
  );

  const filteredDueFlashcardCards = useMemo(
    () => filterWordbookCardsBySearch(wordbookDueFlashcardCards, wordbookSearchQuery),
    [wordbookDueFlashcardCards, wordbookSearchQuery],
  );

  const filteredDueWritingCards = useMemo(
    () => filterWordbookCardsBySearch(wordbookDueWritingCards, wordbookSearchQuery),
    [wordbookDueWritingCards, wordbookSearchQuery],
  );

  const testCurrentCard = useMemo(() => {
    if (!testSession?.direction || testSession.isComplete) return undefined;
    const id = testSession.cardIds[testSession.currentIndex];
    if (!id) return undefined;
    return cards.find((c) => c.id === id);
  }, [cards, testSession]);

  function enterDeckDetail(view: string | "all") {
    setDeckSearchQuery("");
    setDeckFilters(INITIAL_DECK_FILTERS);
    setDeckFilterPanelOpen(false);
    setStudyMenuOpen(false);
    setActiveDeckView(view);
  }

  function beginTestModeSetup() {
    if (activeDeckView === null) return;
    const ids = deckDetailCards.map((c) => c.id);
    if (ids.length === 0) return;
    setStudyMenuOpen(false);
    setDeckFilterPanelOpen(false);
    closeWordDetailScreen();
    setMixedStudy(null);
    setTestSession({
      isActive: true,
      category: activeDeckView === "all" ? "all" : activeDeckView,
      direction: null,
      cardIds: ids,
      currentIndex: 0,
      currentOptions: [],
      selectedAnswer: null,
      isAnswered: false,
      correctCount: 0,
      wrongCardIds: [],
      isComplete: false,
    });
    setActiveTab("test");
  }

  function leaveTestMode() {
    const cat = testSession?.category;
    setTestSession(null);
    setActiveTab("words");
    if (cat === "all") setActiveDeckView("all");
    else if (typeof cat === "string" && cat !== "") setActiveDeckView(cat);
  }

  function startMixedStudyFromDeck() {
    if (activeDeckView === null) return;
    const ordered = deckDetailCards;
    if (ordered.length === 0) return;
    setStudyMenuOpen(false);
    setDeckFilterPanelOpen(false);
    clearWritingSessionState();
    clearFlashcardSessionState();
    setTestSession(null);
    setIsAnswerVisible(false);
    setWritingFeedback(null);
    setWritingInput("");
    setPendingWritingReview(null);
    setIsWritingChecked(false);
    setStudyScope({ type: "normal" });
    const returnCategory = activeDeckView === "all" ? "all" : activeDeckView;
    setSelectedCategory(returnCategory === "all" ? "all" : returnCategory);
    setActiveDeckView(null);
    const cardIds = ordered.map((c) => c.id);
    setMixedStudy({
      phase: "flashcard",
      cardIds,
      batchIndex: 0,
      batchSize: 5,
      flashcardIndex: 0,
      writingQueueIds: [],
      returnCategory,
    });
    setActiveTab("flashcard");
    const firstSlice = getMixedBatchSlice({
      cardIds,
      batchIndex: 0,
      batchSize: 5,
    });
    const fid = firstSlice[0];
    setCurrentIndex(fid ? getCardIndexById(cards, fid) : -1);
    setIsAnswerVisible(false);
    setWritingFeedback(null);
    setWritingInput("");
    setPendingWritingReview(null);
    setIsWritingChecked(false);
  }

  function finishMixedStudyToDeckDetail() {
    if (!mixedStudy) return;
    const ret = mixedStudy.returnCategory;
    setMixedStudy(null);
    setActiveTab("words");
    setStudyScope({ type: "normal" });
    const catForPicker = ret === "all" ? "all" : ret;
    setSelectedCategory(catForPicker);
    if (ret === "all") {
      setActiveDeckView("all");
    } else {
      setActiveDeckView(ret);
    }
    setCurrentIndex(
      pickNextCardIndex(
        cards,
        sessionQueues.flashcard,
        queueCooldowns.flashcard,
        catForPicker,
        "flashcard",
        { type: "normal" },
      ),
    );
    setIsAnswerVisible(false);
    setWritingFeedback(null);
    setWritingInput("");
    setPendingWritingReview(null);
    setIsWritingChecked(false);
  }

  function handleTestDirectionPick(direction: TestDirection) {
    setTestSession((s) => {
      if (!s) return s;
      const ordered = orderCardsByIds(s.cardIds, cards);
      const firstId = s.cardIds[0];
      const firstCard = firstId ? cards.find((c) => c.id === firstId) : undefined;
      const currentOptions =
        firstCard && ordered.length > 0
          ? buildTestMcqOptions(firstCard, ordered, cards, direction)
          : [];
      return {
        ...s,
        direction,
        currentIndex: 0,
        currentOptions,
        selectedAnswer: null,
        isAnswered: false,
        correctCount: 0,
        wrongCardIds: [],
        isComplete: false,
      };
    });
  }

  function handleTestOptionPick(answer: string) {
    if (!testSession?.direction || testSession.isAnswered || testSession.isComplete) return;
    const id = testSession.cardIds[testSession.currentIndex];
    const card = cards.find((c) => c.id === id);
    if (!card) return;
    const correct = testCorrectAnswer(card, testSession.direction);
    const isCorrect = answer.trim() === correct.trim();
    setTestSession((s) => {
      if (!s?.direction || s.isAnswered) return s;
      const wrongCardIds = [...s.wrongCardIds];
      if (!isCorrect && !wrongCardIds.includes(card.id)) wrongCardIds.push(card.id);
      return {
        ...s,
        selectedAnswer: answer,
        isAnswered: true,
        correctCount: isCorrect ? s.correctCount + 1 : s.correctCount,
        wrongCardIds,
      };
    });
  }

  function handleTestNext() {
    setTestSession((s) => {
      if (!s?.isAnswered || !s.direction) return s;
      const last = s.currentIndex >= s.cardIds.length - 1;
      if (last) {
        return { ...s, isComplete: true };
      }
      const nextIndex = s.currentIndex + 1;
      const ordered = orderCardsByIds(s.cardIds, cards);
      const nextId = s.cardIds[nextIndex];
      const nextCard = nextId ? cards.find((c) => c.id === nextId) : undefined;
      const currentOptions =
        nextCard && ordered.length > 0
          ? buildTestMcqOptions(nextCard, ordered, cards, s.direction)
          : [];
      return {
        ...s,
        currentIndex: nextIndex,
        currentOptions,
        selectedAnswer: null,
        isAnswered: false,
      };
    });
  }

  function closeDeckDetail() {
    setDeckSearchQuery("");
    setDeckFilters(INITIAL_DECK_FILTERS);
    setDeckFilterPanelOpen(false);
    setStudyMenuOpen(false);
    setActiveDeckView(null);
  }

  function insertFinnishCharacter(char: string) {
    if (isWritingChecked) return;

    const input = writingInputRef.current;

    if (!input) {
      setWritingInput((value) => value + char);
      return;
    }

    const start = input.selectionStart ?? writingInput.length;
    const end = input.selectionEnd ?? writingInput.length;
    const nextValue = writingInput.slice(0, start) + char + writingInput.slice(end);

    setWritingInput(nextValue);

    requestAnimationFrame(() => {
      input.focus();
      const nextCursor = start + char.length;
      input.setSelectionRange(nextCursor, nextCursor);
    });
  }

  useEffect(() => {
    if (!hydrated) return;
    if (activeTab === "test") return;
    if (mixedStudy && (mixedStudy.phase === "flashcard" || mixedStudy.phase === "writing")) {
      return;
    }
    if (mixedStudy?.phase === "complete") {
      return;
    }
    if (activeTab === "writing" && isWritingSessionComplete) {
      setIsAnswerVisible(false);
      setWritingFeedback(null);
      setWritingInput("");
      setPendingWritingReview(null);
      setIsWritingChecked(false);
      return;
    }
    if (activeTab === "flashcard" && isFlashcardSessionComplete) {
      setIsAnswerVisible(false);
      setWritingFeedback(null);
      setWritingInput("");
      setPendingWritingReview(null);
      setIsWritingChecked(false);
      return;
    }
    if (activeTab === "writing" && writingSessionCardIds.length > 0) {
      const freshSession =
        writingSessionCompletedIds.length === 0 && writingRetryQueue.length === 0;
      setCurrentIndex(
        freshSession
          ? getCardIndexById(cards, writingSessionCardIds[0])
          : pickNextOrderedSessionCardIndex(
              cards,
              writingSessionCardIds,
              writingSessionCompletedIds,
              writingRetryQueue,
            ),
      );
    } else if (activeTab === "flashcard" && flashcardSessionCardIds.length > 0) {
      const freshSession =
        flashcardSessionCompletedIds.length === 0 && flashcardRetryQueue.length === 0;
      setCurrentIndex(
        freshSession
          ? getCardIndexById(cards, flashcardSessionCardIds[0])
          : pickNextOrderedSessionCardIndex(
              cards,
              flashcardSessionCardIds,
              flashcardSessionCompletedIds,
              flashcardRetryQueue,
            ),
      );
    } else {
      setCurrentIndex(
        pickNextCardIndex(
          cards,
          sessionQueues[activeMode],
          queueCooldowns[activeMode],
          selectedCategory,
          activeMode,
          studyScope,
        ),
      );
    }
    setIsAnswerVisible(false);
    setWritingFeedback(null);
    setWritingInput("");
    setPendingWritingReview(null);
    setIsWritingChecked(false);
  }, [
    activeTab,
    studyScope,
    hydrated,
    isWritingSessionComplete,
    isFlashcardSessionComplete,
    writingSessionCardIds,
    flashcardSessionCardIds,
    mixedStudy,
  ]);

  useEffect(() => {
    setWordbookSearchQuery("");
  }, [wordbookView]);

  function renderDebugProgressPanel(card: Card) {
    const fc = card.progress.flashcard;
    const wr = card.progress.writing;
    return (
      <div className="debug-progress-panel" role="note" aria-label="Debug test bilgisi">
        <p className="debug-progress-panel-title">Debug / Test Bilgisi</p>
        <ul className="debug-progress-panel-list">
          <li>
            <span className="debug-progress-panel-label">Aktif scope:</span> {studyScope.type}
          </li>
          <li>
            <span className="debug-progress-panel-label">Kategori:</span> {selectedCategory}
          </li>
          <li>
            <span className="debug-progress-panel-label">Flashcard dueDate:</span> {formatDebugDue(fc.dueDate)}
          </li>
          <li>
            <span className="debug-progress-panel-label">Yazma dueDate:</span> {formatDebugDue(wr.dueDate)}
          </li>
          <li>
            <span className="debug-progress-panel-label">Flashcard interval:</span> {fc.interval}
          </li>
          <li>
            <span className="debug-progress-panel-label">Yazma interval:</span> {wr.interval}
          </li>
          <li>
            <span className="debug-progress-panel-label">Flashcard mistakeCount:</span> {fc.mistakeCount}
          </li>
          <li>
            <span className="debug-progress-panel-label">Yazma mistakeCount:</span> {wr.mistakeCount}
          </li>
        </ul>
      </div>
    );
  }

  function renderTestMode() {
    if (!testSession) return null;
    const deckTitle = testSession.category === "all" ? "Tüm Kelimeler" : testSession.category;
    const backLine =
      testSession.category === "all" ? "← Tüm Kelimeler'e dön" : `← ${deckTitle} destesine dön`;

    if (testSession.isComplete) {
      const total = testSession.cardIds.length;
      const wrongCount = total - testSession.correctCount;
      return (
        <div className="test-mode-page">
          <button type="button" className="btn btn-ghost deck-detail-back" onClick={leaveTestMode}>
            {backLine}
          </button>
          <div className="mvp-card test-result-card">
            <h2 className="deck-detail-title">Test tamamlandı ✅</h2>
            <p className="deck-detail-count">
              Skor: {testSession.correctCount} / {total} doğru
            </p>
            <p className="deck-detail-count">Yanlış yapılan kelime sayısı: {wrongCount}</p>
            <button type="button" className="btn btn-primary" onClick={leaveTestMode}>
              {backLine}
            </button>
          </div>
        </div>
      );
    }

    if (testSession.direction === null) {
      return (
        <div className="test-mode-page">
          <button type="button" className="btn btn-ghost deck-detail-back" onClick={leaveTestMode}>
            ← Desteye dön
          </button>
          <div className="mvp-card test-setup-card">
            <h2 className="deck-detail-title">Test yönünü seç</h2>
            <div className="test-direction-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => handleTestDirectionPick("fi-to-tr")}
              >
                Fince → Türkçe
              </button>
              <button
                type="button"
                className="btn btn-success"
                onClick={() => handleTestDirectionPick("tr-to-fi")}
              >
                Türkçe → Fince
              </button>
            </div>
          </div>
        </div>
      );
    }

    const card = testCurrentCard;
    if (!card) {
      return (
        <div className="test-mode-page">
          <button type="button" className="btn btn-ghost deck-detail-back" onClick={leaveTestMode}>
            {backLine}
          </button>
          <p className="deck-detail-count">Kart bulunamadı.</p>
        </div>
      );
    }

    const dirLabel =
      testSession.direction === "fi-to-tr" ? "Fince → Türkçe" : "Türkçe → Fince";
    const qText = testQuestionText(card, testSession.direction);
    const correct = testCorrectAnswer(card, testSession.direction);
    const total = testSession.cardIds.length;
    const n = testSession.currentIndex + 1;

    return (
      <div className="test-mode-page">
        <button type="button" className="btn btn-ghost deck-detail-back" onClick={leaveTestMode}>
          {backLine}
        </button>
        <h2 className="deck-detail-title test-mode-title">Test Modu</h2>
        <p className="deck-detail-count test-mode-meta">
          {deckTitle}
          <br />
          {dirLabel}
          <br />
          Soru {n} / {total}
        </p>
        <div className="mvp-card test-question-card">
          <p className="test-question-word">{qText}</p>
        </div>
        <div className="test-options">
          {testSession.currentOptions.map((opt, i) => {
            const answered = testSession.isAnswered;
            const isCorrectOpt = opt.trim() === correct.trim();
            const isPicked = testSession.selectedAnswer?.trim() === opt.trim();
            let cn = "btn test-option";
            if (answered) {
              if (isCorrectOpt) cn += " test-option-correct";
              else if (isPicked) cn += " test-option-wrong";
              else cn += " test-option-disabled";
            }
            return (
              <button
                key={`${i}-${opt}`}
                type="button"
                className={cn}
                disabled={answered}
                onClick={() => handleTestOptionPick(opt)}
              >
                {opt}
              </button>
            );
          })}
        </div>
        {testSession.isAnswered && (
          <div className="test-feedback">
            {testSession.selectedAnswer?.trim() === correct.trim() ? (
              <p>Doğru ✅</p>
            ) : (
              <>
                <p>Yanlış 🌿</p>
                <p>Doğru cevap: {correct}</p>
              </>
            )}
            <button type="button" className="btn btn-primary" onClick={handleTestNext}>
              Sonraki
            </button>
          </div>
        )}
      </div>
    );
  }

  if (!hydrated) {
    return (
      <main className="mvp-shell">
        <section className="mvp-card">
          <p>Yükleniyor...</p>
        </section>
      </main>
    );
  }

  return (
    <main className="mvp-shell">
      <section className="mvp-panel">
        <header className="mvp-header">
          <p className="mvp-eyebrow">Dil Öğrenme MVP</p>
          <h1>Türkçe → Fince Öğrenme</h1>
          <p className="mvp-subtitle">
            Cevabı aç, kendini değerlendir. Pekişmesi gereken kelimeler daha sık tekrar gelir.
          </p>
        </header>

        <div className="tabs-row">
          <button
            type="button"
            className={`tab-btn ${activeTab === "words" || activeTab === "test" ? "tab-btn-active" : ""}`}
            onClick={() => switchTab("words")}
          >
            Kelimeler
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === "add" ? "tab-btn-active" : ""}`}
            onClick={openAddTab}
          >
            Ekle
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === "wordbook" ? "tab-btn-active" : ""}`}
            onClick={() => switchTab("wordbook")}
          >
            Kelime Defteri
          </button>
        </div>

        {(activeTab === "flashcard" || activeTab === "writing") && (
          <>
            <div className="study-session-nav">
              <button type="button" className="btn btn-ghost deck-detail-back" onClick={leaveStudySession}>
                {(() => {
                  if (studyScope.type !== "normal") return "← Kelime Defteri'ne dön";
                  const cat = selectedCategory?.trim();
                  if (!cat) return "← Kelimelere dön";
                  if (cat === "all") return "← Tüm Kelimeler'e dön";
                  return `← ${cat} destesine dön`;
                })()}
              </button>
            </div>
            {studyScope.type !== "normal" && (
              <div className="study-scope-banner mvp-card">
                <p className="study-scope-banner-title">
                  {studyScope.type === "wordbook-due"
                    ? "Bugün Tekrar Edilecekler"
                    : studyScope.type === "wordbook-today"
                      ? "Bugün Çalışılan Kelimeler"
                      : "Tüm Çalışılan Kelimeler"}
                </p>
                <p className="study-scope-banner-sub">
                  {studyScope.type === "wordbook-due"
                    ? "Zamanı gelen kelimeleri tekrar ediyorsun."
                    : "Bu serbest tekrardır. Doğru cevaplar tekrar tarihini ileri taşımaz."}
                </p>
                {studyScope.category && (
                  <p className="study-scope-banner-sub study-scope-banner-category">
                    Kategori: {studyScope.category}
                  </p>
                )}
              </div>
            )}
            {studyScope.type === "normal" && (
              <p className="study-deck-context">
                {selectedCategory === "all" ? "Tüm Kelimeler çalışılıyor" : `${selectedCategory} destesi çalışılıyor`}
              </p>
            )}
            <div className="stats-grid">
              <div className="stat-box">
                <span>Toplam Kart</span>
                <strong>{stats.totalCount}</strong>
              </div>
              <div className="stat-box">
                <span>Sıradaki Tekrar</span>
                <strong>{stats.dueCount}</strong>
              </div>
              <div className="stat-box">
                <span>Zorlandıklarım</span>
                <strong>{stats.wrongCount}</strong>
              </div>
              <div className="stat-box">
                <span>Oturum Tekrarı</span>
                <strong>{stats.sessionRepeatCount}</strong>
              </div>
            </div>
          </>
        )}

        {(activeTab === "words" || activeTab === "test") &&
          (activeTab === "test" && testSession ? (
            renderTestMode()
          ) : selectedWordCard && detailWordCard ? (
            <WordDetailPageView
              card={detailWordCard}
              backLabel={wordDetailBackLabel}
              onClose={() => {
                if (wordDetailUiMode === "create" || wordDetailUiMode === "edit") {
                  cancelWordDetailForm();
                } else {
                  closeWordDetailScreen();
                }
              }}
              onDeckChipClick={navigateToDeckFromWordDetail}
              uiMode={wordDetailUiMode}
              onDraftChange={patchWordDetailDraft}
              onBeginEdit={beginEditUserWordFromDetail}
              onCancelEdit={cancelWordDetailForm}
              onSaveUserWord={saveUserWordFromDetail}
              onDeleteUserWord={deleteUserWordFromDetail}
              validationMessage={wordDetailValidation}
              filteredCategorySuggestions={filteredAddCategorySuggestions}
              categoryComboOpen={wordDetailCategoryComboOpen}
              onCategoryComboOpenChange={setWordDetailCategoryComboOpen}
              categoryComboWrapRef={wordDetailCategoryComboWrapRef}
            />
          ) : (
            <>
              {activeDeckView === null && (
          <div className="deck-grid">
            <button
              type="button"
              className="deck-card deck-card-clickable"
              onClick={() => enterDeckDetail("all")}
            >
              <h2 className="deck-card-title">Tüm Kelimeler</h2>
              <div className="deck-card-meta">
                <div>{allDeckStats.total} kelime</div>
                <div>
                  {allDeckStats.flashDue === 0
                    ? "Flashcard: bugün hazır kelime yok"
                    : `Flashcard: bugün ${allDeckStats.flashDue} hazır`}
                </div>
                <div>
                  {allDeckStats.writeDue === 0
                    ? "Yazma: bugün hazır kelime yok"
                    : `Yazma: bugün ${allDeckStats.writeDue} hazır`}
                </div>
              </div>
            </button>

            {deckStatsByCategory.map((deck) => (
              <button
                type="button"
                key={deck.category}
                className="deck-card deck-card-clickable"
                onClick={() => enterDeckDetail(deck.category)}
              >
                <h2 className="deck-card-title">{deck.category}</h2>
                <div className="deck-card-meta">
                  <div>{deck.total} kelime</div>
                  <div>
                    {deck.flashDue === 0
                      ? "Flashcard: bugün hazır kelime yok"
                      : `Flashcard: bugün ${deck.flashDue} hazır`}
                  </div>
                  <div>
                    {deck.writeDue === 0
                      ? "Yazma: bugün hazır kelime yok"
                      : `Yazma: bugün ${deck.writeDue} hazır`}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}

              {activeDeckView !== null && (
          <div className="deck-detail">
            <div className="deck-detail-header">
              <div className="deck-detail-header-top">
                <button type="button" className="btn btn-ghost deck-detail-back" onClick={closeDeckDetail}>
                  ← Geri
                </button>
                <div className="deck-detail-actions deck-detail-actions-study">
                  <div className="deck-study-menu-wrap">
                    <button
                      type="button"
                      className="btn btn-primary deck-study-menu-trigger"
                      disabled={deckDetailCards.length === 0}
                      aria-expanded={studyMenuOpen && deckDetailCards.length > 0}
                      onClick={() => {
                        if (deckDetailCards.length === 0) return;
                        setDeckFilterPanelOpen(false);
                        setStudyMenuOpen((open) => !open);
                      }}
                    >
                      {studyMenuOpen ? "Çalış ▴" : "Çalış ▾"}
                    </button>
                    {studyMenuOpen && deckDetailCards.length > 0 && (
                      <div className="deck-study-menu-panel" role="group" aria-label="Çalışma seçenekleri">
                        <div className="deck-study-menu">
                          <button
                            type="button"
                            className="deck-study-menu-item"
                            onClick={() => {
                              setStudyMenuOpen(false);
                              openStudyForDeck(activeDeckView === "all" ? "all" : activeDeckView, "flashcard");
                            }}
                          >
                            Flashcard ile çalış
                          </button>
                          <button
                            type="button"
                            className="deck-study-menu-item"
                            onClick={() => {
                              setStudyMenuOpen(false);
                              openStudyForDeck(activeDeckView === "all" ? "all" : activeDeckView, "writing");
                            }}
                          >
                            Yazarak çalış
                          </button>
                          <button
                            type="button"
                            className="deck-study-menu-item"
                            onClick={() => {
                              setStudyMenuOpen(false);
                              beginTestModeSetup();
                            }}
                          >
                            Test çöz
                          </button>
                          <button
                            type="button"
                            className="deck-study-menu-item"
                            onClick={() => {
                              setStudyMenuOpen(false);
                              startMixedStudyFromDeck();
                            }}
                          >
                            Karma çalış
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="deck-detail-header-body">
                {activeDeckIsUserDeck && editingUserDeck === activeDeckView ? (
                  <div className="user-deck-inline-form deck-detail-rename-form">
                    <label className="user-deck-inline-label" htmlFor="deck-detail-rename-input">
                      Deste adı
                    </label>
                    <input
                      id="deck-detail-rename-input"
                      className="text-input"
                      value={editingUserDeckInput}
                      onChange={(event) => setEditingUserDeckInput(event.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    {userDeckValidation ? (
                      <p className="user-deck-validation" role="alert">
                        {userDeckValidation}
                      </p>
                    ) : null}
                    <div className="user-deck-inline-actions">
                      <button type="button" className="btn btn-primary" onClick={saveEditUserDeck}>
                        Kaydet
                      </button>
                      <button type="button" className="btn btn-ghost" onClick={cancelEditUserDeck}>
                        Vazgeç
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <h2 className="deck-detail-title">
                      {activeDeckView === "all" ? "Tüm Kelimeler" : activeDeckView}
                    </h2>
                    <p className="deck-detail-meta-line">
                      {deckDetailListRestricted
                        ? `${filteredDeckDetailCards.length} / ${deckDetailCards.length} kelime`
                        : deckDetailStudiedCount > 0
                          ? `${deckDetailCards.length} kelime · ${deckDetailStudiedCount} çalışıldı`
                          : `${deckDetailCards.length} kelime`}
                    </p>
                    {activeDeckIsUserDeck ? (
                      <div className="deck-detail-deck-manage">
                        <button
                          type="button"
                          className="btn btn-ghost deck-detail-deck-manage-btn"
                          onClick={() => beginEditUserDeck(activeDeckView as string)}
                        >
                          Düzenle
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger deck-detail-deck-manage-btn"
                          onClick={() => deleteUserDeck(activeDeckView as string)}
                        >
                          Sil
                        </button>
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>
            <div className="deck-detail-search-row">
              <div className="deck-detail-search-field">
                <input
                  id="deck-search-input"
                  type="search"
                  className="text-input deck-detail-search-input"
                  placeholder="Kelime ara..."
                  aria-label="Kelime ara"
                  value={deckSearchQuery}
                  onChange={(event) => setDeckSearchQuery(event.target.value)}
                  autoComplete="off"
                />
              </div>
              <div className="deck-detail-filter-slot">
                <div className="deck-detail-filter-wrap">
                  <button
                    type="button"
                    className="btn deck-detail-filter-trigger"
                    aria-expanded={deckFilterPanelOpen}
                    aria-controls="deck-filter-panel"
                    onClick={() => {
                      setStudyMenuOpen(false);
                      setDeckFilterPanelOpen((open) => !open);
                    }}
                  >
                    {deckFilterPanelOpen ? "Filtrele ▴" : "Filtrele ▾"}
                  </button>
                  {deckFilterPanelOpen ? (
                    <div
                      id="deck-filter-panel"
                      className="deck-detail-filter-panel"
                      role="dialog"
                      aria-label="Kelime filtreleri"
                    >
                      <div className="deck-detail-filter-group">
                        <div className="deck-detail-filter-title">Seviye</div>
                        <div className="deck-detail-filter-options">
                          {DECK_DETAIL_CEFR_FILTERS.map((v) => {
                            const selected = deckFilters.cefr === v;
                            return (
                              <button
                                key={v}
                                type="button"
                                className={deckDetailFilterOptionClassNames(selected)}
                                onClick={() =>
                                  setDeckFilters((f) => ({ ...f, cefr: f.cefr === v ? null : v }))
                                }
                              >
                                {v}
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            className={deckDetailFilterOptionClassNames(
                              deckFilters.cefr === DECK_DETAIL_FILTER_MISSING,
                            )}
                            onClick={() =>
                              setDeckFilters((f) => ({
                                ...f,
                                cefr:
                                  f.cefr === DECK_DETAIL_FILTER_MISSING
                                    ? null
                                    : DECK_DETAIL_FILTER_MISSING,
                              }))
                            }
                          >
                            Veri yok
                          </button>
                        </div>
                      </div>
                      <div className="deck-detail-filter-group">
                        <div className="deck-detail-filter-title">Kelime türü</div>
                        <div className="deck-detail-filter-options">
                          {DECK_DETAIL_WORD_TYPE_FILTERS.map((v) => {
                            const selected = deckFilters.wordType === v;
                            return (
                              <button
                                key={v}
                                type="button"
                                className={deckDetailFilterOptionClassNames(selected)}
                                onClick={() =>
                                  setDeckFilters((f) => ({
                                    ...f,
                                    wordType: f.wordType === v ? null : v,
                                  }))
                                }
                              >
                                {v}
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            className={deckDetailFilterOptionClassNames(
                              deckFilters.wordType === DECK_DETAIL_FILTER_MISSING,
                            )}
                            onClick={() =>
                              setDeckFilters((f) => ({
                                ...f,
                                wordType:
                                  f.wordType === DECK_DETAIL_FILTER_MISSING
                                    ? null
                                    : DECK_DETAIL_FILTER_MISSING,
                              }))
                            }
                          >
                            Veri yok
                          </button>
                        </div>
                      </div>
                      <div className="deck-detail-filter-group">
                        <div className="deck-detail-filter-title">Çalışma durumu</div>
                        <div className="deck-detail-filter-options">
                          <button
                            type="button"
                            className={deckDetailFilterOptionClassNames(
                              deckFilters.studyStatus === DECK_DETAIL_STUDY_NOT,
                            )}
                            onClick={() =>
                              setDeckFilters((f) => ({
                                ...f,
                                studyStatus:
                                  f.studyStatus === DECK_DETAIL_STUDY_NOT
                                    ? null
                                    : DECK_DETAIL_STUDY_NOT,
                              }))
                            }
                          >
                            Çalışılmadı
                          </button>
                          <button
                            type="button"
                            className={deckDetailFilterOptionClassNames(
                              deckFilters.studyStatus === DECK_DETAIL_STUDY_STUDIED,
                            )}
                            onClick={() =>
                              setDeckFilters((f) => ({
                                ...f,
                                studyStatus:
                                  f.studyStatus === DECK_DETAIL_STUDY_STUDIED
                                    ? null
                                    : DECK_DETAIL_STUDY_STUDIED,
                              }))
                            }
                          >
                            Çalışıldı
                          </button>
                          <button
                            type="button"
                            className={deckDetailFilterOptionClassNames(
                              deckFilters.studyStatus === DECK_DETAIL_STUDY_DUE,
                            )}
                            onClick={() =>
                              setDeckFilters((f) => ({
                                ...f,
                                studyStatus:
                                  f.studyStatus === DECK_DETAIL_STUDY_DUE
                                    ? null
                                    : DECK_DETAIL_STUDY_DUE,
                              }))
                            }
                          >
                            Tekrar zamanı
                          </button>
                        </div>
                      </div>
                      <div className="deck-detail-filter-group">
                        <div className="deck-detail-filter-title deck-detail-filter-title--multiline">
                          Durumu şuna göre kontrol et
                        </div>
                        <div className="deck-detail-filter-options">
                          <button
                            type="button"
                            className={deckDetailFilterOptionClassNames(deckFilters.mode === "any")}
                            onClick={() => setDeckFilters((f) => ({ ...f, mode: "any" }))}
                          >
                            Herhangi biri
                          </button>
                          <button
                            type="button"
                            className={deckDetailFilterOptionClassNames(deckFilters.mode === "flashcard")}
                            onClick={() =>
                              setDeckFilters((f) => ({
                                ...f,
                                mode: f.mode === "flashcard" ? "any" : "flashcard",
                              }))
                            }
                          >
                            Flashcard
                          </button>
                          <button
                            type="button"
                            className={deckDetailFilterOptionClassNames(deckFilters.mode === "writing")}
                            onClick={() =>
                              setDeckFilters((f) => ({
                                ...f,
                                mode: f.mode === "writing" ? "any" : "writing",
                              }))
                            }
                          >
                            Yazma
                          </button>
                        </div>
                      </div>
                      <div className="deck-detail-filter-panel-footer">
                        <button
                          type="button"
                          className="btn btn-ghost deck-detail-filter-clear-panel"
                          onClick={() => setDeckFilters(INITIAL_DECK_FILTERS)}
                        >
                          Filtreleri temizle
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
            {deckDetailHasActiveFilters ? (
              <div
                className="deck-detail-filter-chips deck-detail-active-filters"
                aria-label="Aktif filtreler"
              >
                {deckFilters.cefr !== null ? (
                  <span className="deck-detail-filter-chip">
                    <span className="deck-detail-filter-chip-check" aria-hidden>
                      ✓
                    </span>
                    <span className="deck-detail-filter-chip-text">
                      {deckFilters.cefr === DECK_DETAIL_FILTER_MISSING ? "Seviye yok" : deckFilters.cefr}
                    </span>
                    <button
                      type="button"
                      className="deck-detail-filter-chip-remove"
                      aria-label="Seviye filtresini kaldır"
                      onClick={() => setDeckFilters((f) => ({ ...f, cefr: null }))}
                    >
                      ×
                    </button>
                  </span>
                ) : null}
                {deckFilters.wordType !== null ? (
                  <span className="deck-detail-filter-chip">
                    <span className="deck-detail-filter-chip-check" aria-hidden>
                      ✓
                    </span>
                    <span className="deck-detail-filter-chip-text">
                      {deckFilters.wordType === DECK_DETAIL_FILTER_MISSING
                        ? "Tür yok"
                        : deckFilters.wordType}
                    </span>
                    <button
                      type="button"
                      className="deck-detail-filter-chip-remove"
                      aria-label="Kelime türü filtresini kaldır"
                      onClick={() => setDeckFilters((f) => ({ ...f, wordType: null }))}
                    >
                      ×
                    </button>
                  </span>
                ) : null}
                {deckFilters.studyStatus !== null ? (
                  <span className="deck-detail-filter-chip">
                    <span className="deck-detail-filter-chip-check" aria-hidden>
                      ✓
                    </span>
                    <span className="deck-detail-filter-chip-text">
                      {deckDetailStudyStatusFilterLabel(deckFilters.studyStatus)}
                    </span>
                    <button
                      type="button"
                      className="deck-detail-filter-chip-remove"
                      aria-label="Çalışma durumu filtresini kaldır"
                      onClick={() => setDeckFilters((f) => ({ ...f, studyStatus: null }))}
                    >
                      ×
                    </button>
                  </span>
                ) : null}
                {deckFilters.mode !== "any" ? (
                  <span className="deck-detail-filter-chip">
                    <span className="deck-detail-filter-chip-check" aria-hidden>
                      ✓
                    </span>
                    <span className="deck-detail-filter-chip-text">
                      {deckFilters.mode === "flashcard" ? "Flashcard" : "Yazma"}
                    </span>
                    <button
                      type="button"
                      className="deck-detail-filter-chip-remove"
                      aria-label="Durum kontrolü filtresini kaldır"
                      onClick={() => setDeckFilters((f) => ({ ...f, mode: "any" }))}
                    >
                      ×
                    </button>
                  </span>
                ) : null}
              </div>
            ) : null}
            {deckDetailListRestricted && filteredDeckDetailCards.length === 0 ? (
              <div className="deck-detail-empty-search" role="status">
                <p className="deck-detail-empty-search-title">Sonuç bulunamadı.</p>
                <p className="deck-detail-empty-search-hint">Farklı bir arama veya filtre deneyin.</p>
              </div>
            ) : (
              <ul className="deck-word-list">
                {filteredDeckDetailCards.map((card) => {
                  const typeLabel = card.wordTypeTr?.trim();
                  const levelLabel = card.cefrLevel?.trim();
                  const showMetaChips = Boolean(typeLabel || levelLabel);
                  return (
                    <li
                      key={card.id}
                      className="deck-word-list-item word-row-clickable"
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedWordCard(card)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelectedWordCard(card);
                        }
                      }}
                    >
                      <div className="deck-word-row">
                        <div className="deck-word-row-main">
                          <span className="deck-word-fi">{card.back}</span>
                          <span className="deck-word-tr">{card.front}</span>
                          {showMetaChips ? (
                            <div className="deck-word-row-chips">
                              {typeLabel ? (
                                <span className="deck-word-meta-chip deck-word-meta-chip-type">{typeLabel}</span>
                              ) : null}
                              {levelLabel ? (
                                <span className="deck-word-meta-chip deck-word-meta-chip-level">{levelLabel}</span>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                        <div className="deck-word-row-trail">
                          {isUserCard(card) && !isSeedCard(card) ? (
                            <button
                              type="button"
                              className="btn btn-ghost deck-word-row-edit"
                              onClick={(e) => {
                                e.stopPropagation();
                                openUserWordInEditMode(card);
                              }}
                            >
                              Düzenle
                            </button>
                          ) : null}
                          <span className="deck-word-row-chevron" aria-hidden>
                            ›
                          </span>
                          <span className="word-status-pill">{getWordStudyStatus(card)}</span>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
            </>
          ))}

        {activeTab === "wordbook" &&
          (selectedWordCard && detailWordCard ? (
            <WordDetailPageView
              card={detailWordCard}
              backLabel={wordDetailBackLabel}
              onClose={() => {
                if (wordDetailUiMode === "create" || wordDetailUiMode === "edit") {
                  cancelWordDetailForm();
                } else {
                  closeWordDetailScreen();
                }
              }}
              onDeckChipClick={navigateToDeckFromWordDetail}
              uiMode={wordDetailUiMode}
              onDraftChange={patchWordDetailDraft}
              onBeginEdit={beginEditUserWordFromDetail}
              onCancelEdit={cancelWordDetailForm}
              onSaveUserWord={saveUserWordFromDetail}
              onDeleteUserWord={deleteUserWordFromDetail}
              validationMessage={wordDetailValidation}
              filteredCategorySuggestions={filteredAddCategorySuggestions}
              categoryComboOpen={wordDetailCategoryComboOpen}
              onCategoryComboOpenChange={setWordDetailCategoryComboOpen}
              categoryComboWrapRef={wordDetailCategoryComboWrapRef}
            />
          ) : (
            <>
              {wordbookView === "home" && (
          <div className="wordbook-page">
            <header className="wordbook-header">
              <h1 className="wordbook-page-title">Kelime Defteri</h1>
              <p className="wordbook-page-lead">
                Tekrar zamanı gelen, bugün çalıştığın ve tüm çalışılmış kelimeler.
              </p>
            </header>
            <div className="wordbook-home deck-grid">
            <button
              type="button"
              className="deck-card deck-card-clickable wordbook-card"
              onClick={() => setWordbookView("due")}
            >
              <div className="wordbook-card-header">
                <h2 className="deck-card-title wordbook-card-title">Bugün Tekrar Edilecekler</h2>
                <span className="wordbook-card-count">{wordbookDueUniqueCount}</span>
              </div>
              <p className="deck-card-meta wordbook-card-desc">Tekrar zamanı gelen kelimeler.</p>
              <p className="wordbook-card-due-split">
                Flashcard: {wordbookDueFlashcardCards.length} · Yazma: {wordbookDueWritingCards.length}
              </p>
            </button>
            <button
              type="button"
              className="deck-card deck-card-clickable wordbook-card"
              onClick={() => setWordbookView("today")}
            >
              <div className="wordbook-card-header">
                <h2 className="deck-card-title wordbook-card-title">Bugün Çalışılan Kelimeler</h2>
                <span className="wordbook-card-count">{wordbookTodayCards.length}</span>
              </div>
              <p className="deck-card-meta wordbook-card-desc">Bugün pratik yaptığın kelimeler.</p>
            </button>
            <button
              type="button"
              className="deck-card deck-card-clickable wordbook-card"
              onClick={() => setWordbookView("all")}
            >
              <div className="wordbook-card-header">
                <h2 className="deck-card-title wordbook-card-title">Tüm Çalışılan Kelimeler</h2>
                <span className="wordbook-card-count">{wordbookAllStudiedCards.length}</span>
              </div>
              <p className="deck-card-meta wordbook-card-desc">
                Daha önce en az bir kez çalıştığın tüm kelimeler.
              </p>
            </button>
          </div>
          </div>
        )}

              {wordbookView !== "home" && (
          <div className="wordbook-list-view">
            <div className="wordbook-list-header">
              <button type="button" className="btn btn-ghost wordbook-list-back" onClick={() => setWordbookView("home")}>
                ← Kelime Defteri
              </button>
              <div className="wordbook-view-header">
                <div className="wordbook-view-header-top">
                  <div className="wordbook-view-header-main">
                    <h2 className="wordbook-list-title">
                      {wordbookView === "due"
                        ? "Bugün Tekrar Edilecekler"
                        : wordbookView === "today"
                          ? "Bugün Çalışılan Kelimeler"
                          : "Tüm Çalışılan Kelimeler"}
                    </h2>
                  </div>
                  {(wordbookView === "today" || wordbookView === "all") && wordbookActiveList.length > 0 ? (
                    <div className="wordbook-view-header-actions">
                      <WordbookStudyMenu
                        menuId={wordbookView === "today" ? "list-today" : "list-all"}
                        openMenuId={wordbookStudyMenuId}
                        onOpenChange={setWordbookStudyMenuId}
                        triggerLabel="Çalış"
                        onFlashcard={() =>
                          startWordbookStudy(
                            wordbookView === "today" ? "wordbook-today" : "wordbook-all",
                            "flashcard",
                          )
                        }
                        onWriting={() =>
                          startWordbookStudy(
                            wordbookView === "today" ? "wordbook-today" : "wordbook-all",
                            "writing",
                          )
                        }
                      />
                    </div>
                  ) : null}
                </div>
                <p className="wordbook-list-subtitle">
                  {wordbookView === "due"
                    ? "Tekrar zamanı gelen flashcard ve yazma pratiği kelimeleri."
                    : wordbookView === "today"
                      ? "Bugün pratik yaptığın kelimeler."
                      : "Daha önce en az bir kez çalıştığın tüm kelimeler."}
                </p>
              </div>
            </div>
            {wordbookView !== "due" && (
              <div className="wordbook-search-row">
                <div className="wordbook-search-field">
                  <input
                    id="wordbook-search-input"
                    type="search"
                    className="text-input wordbook-search-input"
                    placeholder="Kelime ara..."
                    aria-label="Kelime ara"
                    value={wordbookSearchQuery}
                    onChange={(event) => setWordbookSearchQuery(event.target.value)}
                    autoComplete="off"
                  />
                </div>
              </div>
            )}
            {wordbookView === "due" && (
              <>
                {wordbookDueFlashcardCards.length === 0 && wordbookDueWritingCards.length === 0 ? (
                  <div className="wordbook-empty wordbook-empty-panel" role="status">
                    <p className="wordbook-empty-title">Bugün tekrar edilecek kelime yok.</p>
                  </div>
                ) : (
                  <>
                    <div className="wordbook-search-row">
                      <div className="wordbook-search-field">
                        <input
                          id="wordbook-search-due-input"
                          type="search"
                          className="text-input wordbook-search-input"
                          placeholder="Kelime ara..."
                          aria-label="Kelime ara"
                          value={wordbookSearchQuery}
                          onChange={(event) => setWordbookSearchQuery(event.target.value)}
                          autoComplete="off"
                        />
                      </div>
                    </div>
                    {normalizeSearchValue(wordbookSearchQuery) &&
                      filteredDueFlashcardCards.length === 0 &&
                      filteredDueWritingCards.length === 0 && (
                        <div className="wordbook-search-empty wordbook-search-empty-panel" role="status">
                          <p className="wordbook-search-empty-title">Sonuç bulunamadı.</p>
                        </div>
                      )}
                    {!(
                      normalizeSearchValue(wordbookSearchQuery) &&
                      filteredDueFlashcardCards.length === 0 &&
                      filteredDueWritingCards.length === 0
                    ) && (
                      <>
                        <section className="wordbook-subsection wordbook-due-mode-section mvp-card">
                          <div className="wordbook-due-mode-header wordbook-subsection-header">
                            <div className="wordbook-due-mode-header-text">
                              <h3 className="wordbook-due-mode-title">Flashcard Tekrarları</h3>
                              <p className="wordbook-due-mode-count">{filteredDueFlashcardCards.length} kelime</p>
                            </div>
                            {wordbookDueFlashcardCards.length > 0 ? (
                              <div className="wordbook-subsection-header-actions">
                                <WordbookStudyMenu
                                  menuId="due-section-flash"
                                  openMenuId={wordbookStudyMenuId}
                                  onOpenChange={setWordbookStudyMenuId}
                                  allowWriting={false}
                                  flashcardDisabled={filteredDueFlashcardCards.length === 0}
                                  onFlashcard={() => startWordbookStudy("wordbook-due", "flashcard")}
                                  onWriting={() => startWordbookStudy("wordbook-due", "writing")}
                                />
                              </div>
                            ) : null}
                          </div>
                          {wordbookDueFlashcardCards.length === 0 ? (
                            <div className="wordbook-empty wordbook-empty-panel" role="status">
                              <p className="wordbook-empty-title">Bugün için flashcard tekrarı yok.</p>
                            </div>
                          ) : (
                            <>
                              {normalizeSearchValue(wordbookSearchQuery) &&
                              filteredDueFlashcardCards.length === 0 ? (
                                <div className="wordbook-search-empty wordbook-search-empty-panel" role="status">
                                  <p className="wordbook-search-empty-title">Sonuç bulunamadı.</p>
                                </div>
                              ) : (
                                <ul className="wordbook-list">
                                  {filteredDueFlashcardCards.map((card, index) => {
                                    const prev = index > 0 ? filteredDueFlashcardCards[index - 1] : null;
                                    const showGroup = !prev || prev.category !== card.category;
                                    return (
                                      <li key={card.id} className="wordbook-list-item">
                                        {showGroup && (
                                          <div className="wordbook-group-head wordbook-group-head-row wordbook-category-header">
                                            <span className="wordbook-group-title">
                                              {card.category.trim() || "Deste yok"}
                                            </span>
                                            <div className="wordbook-group-actions wordbook-category-actions">
                                              <WordbookStudyMenu
                                                menuId={`due-fl-${card.id}`}
                                                openMenuId={wordbookStudyMenuId}
                                                onOpenChange={setWordbookStudyMenuId}
                                                allowWriting={false}
                                                onFlashcard={() =>
                                                  startWordbookStudy("wordbook-due", "flashcard", card.category)
                                                }
                                                onWriting={() =>
                                                  startWordbookStudy("wordbook-due", "writing", card.category)
                                                }
                                              />
                                            </div>
                                          </div>
                                        )}
                                        <WordbookWordRow
                                          card={card}
                                          modeChipLabel="Flashcard"
                                          onOpen={() => setSelectedWordCard(card)}
                                          onOpenEdit={
                                            isUserCard(card) && !isSeedCard(card)
                                              ? () => openUserWordInEditMode(card)
                                              : undefined
                                          }
                                        />
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </>
                          )}
                        </section>
                        <section className="wordbook-subsection wordbook-due-mode-section mvp-card">
                          <div className="wordbook-due-mode-header wordbook-subsection-header">
                            <div className="wordbook-due-mode-header-text">
                              <h3 className="wordbook-due-mode-title">Yazma Pratiği Tekrarları</h3>
                              <p className="wordbook-due-mode-count">{filteredDueWritingCards.length} kelime</p>
                            </div>
                            {wordbookDueWritingCards.length > 0 ? (
                              <div className="wordbook-subsection-header-actions">
                                <WordbookStudyMenu
                                  menuId="due-section-write"
                                  openMenuId={wordbookStudyMenuId}
                                  onOpenChange={setWordbookStudyMenuId}
                                  allowFlashcard={false}
                                  writingDisabled={filteredDueWritingCards.length === 0}
                                  onFlashcard={() => startWordbookStudy("wordbook-due", "flashcard")}
                                  onWriting={() => startWordbookStudy("wordbook-due", "writing")}
                                />
                              </div>
                            ) : null}
                          </div>
                          {wordbookDueWritingCards.length === 0 ? (
                            <div className="wordbook-empty wordbook-empty-panel" role="status">
                              <p className="wordbook-empty-title">Bugün için yazma pratiği tekrarı yok.</p>
                            </div>
                          ) : (
                            <>
                              {normalizeSearchValue(wordbookSearchQuery) &&
                              filteredDueWritingCards.length === 0 ? (
                                <div className="wordbook-search-empty wordbook-search-empty-panel" role="status">
                                  <p className="wordbook-search-empty-title">Sonuç bulunamadı.</p>
                                </div>
                              ) : (
                                <ul className="wordbook-list">
                                  {filteredDueWritingCards.map((card, index) => {
                                    const prev = index > 0 ? filteredDueWritingCards[index - 1] : null;
                                    const showGroup = !prev || prev.category !== card.category;
                                    return (
                                      <li key={card.id} className="wordbook-list-item">
                                        {showGroup && (
                                          <div className="wordbook-group-head wordbook-group-head-row wordbook-category-header">
                                            <span className="wordbook-group-title">
                                              {card.category.trim() || "Deste yok"}
                                            </span>
                                            <div className="wordbook-group-actions wordbook-category-actions">
                                              <WordbookStudyMenu
                                                menuId={`due-wr-${card.id}`}
                                                openMenuId={wordbookStudyMenuId}
                                                onOpenChange={setWordbookStudyMenuId}
                                                allowFlashcard={false}
                                                onFlashcard={() =>
                                                  startWordbookStudy("wordbook-due", "flashcard", card.category)
                                                }
                                                onWriting={() =>
                                                  startWordbookStudy("wordbook-due", "writing", card.category)
                                                }
                                              />
                                            </div>
                                          </div>
                                        )}
                                        <WordbookWordRow
                                          card={card}
                                          modeChipLabel="Yazma"
                                          onOpen={() => setSelectedWordCard(card)}
                                          onOpenEdit={
                                            isUserCard(card) && !isSeedCard(card)
                                              ? () => openUserWordInEditMode(card)
                                              : undefined
                                          }
                                        />
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </>
                          )}
                        </section>
                      </>
                    )}
                  </>
                )}
              </>
            )}
            {wordbookView === "today" && wordbookActiveList.length === 0 && (
              <div className="wordbook-empty wordbook-empty-panel" role="status">
                <p className="wordbook-empty-title">Bugün henüz kelime çalışmadın.</p>
              </div>
            )}
            {wordbookView === "all" && wordbookActiveList.length === 0 && (
              <div className="wordbook-empty wordbook-empty-panel" role="status">
                <p className="wordbook-empty-title">
                  Henüz Kelime Defteri&apos;nde kelime yok. Flashcard veya Yazma Pratiği ile kelime çalıştıkça burada
                  görünecek.
                </p>
              </div>
            )}
            {wordbookView !== "due" &&
              wordbookActiveList.length > 0 &&
              normalizeSearchValue(wordbookSearchQuery) &&
              filteredWordbookActiveList.length === 0 && (
                <div className="wordbook-search-empty wordbook-search-empty-panel" role="status">
                  <p className="wordbook-search-empty-title">Sonuç bulunamadı.</p>
                </div>
              )}
            {wordbookView !== "due" &&
              wordbookActiveList.length > 0 &&
              (!normalizeSearchValue(wordbookSearchQuery) || filteredWordbookActiveList.length > 0) && (
                <ul className="wordbook-list">
                  {filteredWordbookActiveList.map((card, index) => {
                    const prev = index > 0 ? filteredWordbookActiveList[index - 1] : null;
                    const showGroup = !prev || prev.category !== card.category;
                    return (
                      <li key={card.id} className="wordbook-list-item">
                        {showGroup && wordbookView === "today" && (
                          <div className="wordbook-group-head wordbook-group-head-row wordbook-category-header">
                            <span className="wordbook-group-title">{card.category.trim() || "Deste yok"}</span>
                            <div className="wordbook-group-actions wordbook-category-actions">
                              <WordbookStudyMenu
                                menuId={`today-cat-${card.id}`}
                                openMenuId={wordbookStudyMenuId}
                                onOpenChange={setWordbookStudyMenuId}
                                triggerLabel="Çalış"
                                onFlashcard={() => startWordbookStudy("wordbook-today", "flashcard", card.category)}
                                onWriting={() => startWordbookStudy("wordbook-today", "writing", card.category)}
                              />
                            </div>
                          </div>
                        )}
                        {showGroup && wordbookView === "all" && (
                          <div className="wordbook-group-head wordbook-group-head-row wordbook-category-header">
                            <span className="wordbook-group-title">{card.category.trim() || "Deste yok"}</span>
                            <div className="wordbook-group-actions wordbook-category-actions">
                              <WordbookStudyMenu
                                menuId={`all-cat-${card.id}`}
                                openMenuId={wordbookStudyMenuId}
                                onOpenChange={setWordbookStudyMenuId}
                                triggerLabel="Çalış"
                                onFlashcard={() => startWordbookStudy("wordbook-all", "flashcard", card.category)}
                                onWriting={() => startWordbookStudy("wordbook-all", "writing", card.category)}
                              />
                            </div>
                          </div>
                        )}
                        <WordbookWordRow
                          card={card}
                          onOpen={() => setSelectedWordCard(card)}
                          onOpenEdit={
                            isUserCard(card) && !isSeedCard(card)
                              ? () => openUserWordInEditMode(card)
                              : undefined
                          }
                        />
                      </li>
                    );
                  })}
                </ul>
              )}
          </div>
        )}
            </>
          ))}

        {activeTab === "flashcard" && mixedStudy?.phase === "complete" && (
          <article className="mvp-card">
            <p>Karma çalışma tamamlandı ✅</p>
            <button type="button" className="btn btn-primary" onClick={finishMixedStudyToDeckDetail}>
              Deste detayına dön
            </button>
          </article>
        )}

        {activeTab === "flashcard" && isFlashcardSessionComplete && !mixedStudy && (
          <article className="mvp-card">
            <p>Flashcard çalışması tamamlandı ✅</p>
          </article>
        )}

        {activeTab === "flashcard" && currentCard && !isFlashcardSessionComplete && mixedStudy?.phase !== "complete" && (
          <>
            <article className="mvp-card">
              <div className="card-meta">
                <span>Aktif Kart</span>
                <span>Kategori: {currentCard.category}</span>
              </div>

              <h2 className="card-label">Türkçe</h2>
              <p className="card-main">{currentCard.front}</p>

              <div className="answer-box">
                <h3 className="card-label">Fince</h3>
                <p className="card-answer">
                  {isAnswerVisible ? currentCard.back : "Cevabı görmek için butona bas."}
                </p>
              </div>

              <p className="card-secondary-info">
                Kategori: {currentCard.category} · Hata: {currentCard.progress.flashcard.mistakeCount} · Aralık:{" "}
                {formatIntervalTR(currentCard.progress.flashcard.interval)} · Sonraki tekrar:{" "}
                {formatDateTR(currentCard.progress.flashcard.dueDate)}
              </p>
            </article>

            <div className="action-row">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setIsAnswerVisible((current) => !current)}
              >
                {isAnswerVisible ? "Cevabı Gizle" : "Cevabı Göster"}
              </button>
            </div>

            <div className="grade-grid">
              <button
                type="button"
                className="btn btn-success"
                onClick={() => gradeCurrentCard("correct")}
                disabled={!isAnswerVisible}
              >
                Doğru Bildim
              </button>
              <button
                type="button"
                className="btn btn-warning"
                onClick={() => gradeCurrentCard("hard")}
                disabled={!isAnswerVisible}
              >
                Zor Bildim
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => gradeCurrentCard("wrong")}
                disabled={!isAnswerVisible}
              >
                Yanlış Bildim
              </button>
            </div>

            {renderDebugProgressPanel(currentCard)}
          </>
        )}

        {activeTab === "flashcard" && !currentCard && !isFlashcardSessionComplete && mixedStudy?.phase !== "complete" && (
          <article className="mvp-card">
            <p>
              {studyScope.type !== "normal"
                ? "Bu bölümde şu an çalışılacak kelime yok. Kelime Defteri'ne dönebilirsin."
                : "Bu destede şu an çalışılacak kelime yok. Kelimeler ekranından başka bir deste seçebilirsin."}
            </p>
          </article>
        )}

        {activeTab === "writing" && isWritingSessionComplete && !mixedStudy && (
          <article className="mvp-card">
            <p>Yazma çalışması tamamlandı ✅</p>
          </article>
        )}

        {activeTab === "writing" && currentCard && !isWritingSessionComplete && mixedStudy?.phase !== "complete" && (
          <>
            <article className="mvp-card">
              <div className="card-meta">
                <span>Yazma Pratiği</span>
                <span>Kategori: {currentCard.category}</span>
              </div>
              <h2 className="card-label">Türkçe</h2>
              <p className="card-main">{currentCard.front}</p>

              <label className="card-label" htmlFor="writing-answer">
                Fince cevabını yaz
              </label>
              <input
                id="writing-answer"
                ref={writingInputRef}
                className="text-input"
                value={writingInput}
                onChange={(event) => setWritingInput(event.target.value)}
                onKeyDown={handleWritingInputKeyDown}
                placeholder="Cevabını yaz..."
                readOnly={isWritingChecked}
              />

              <div className="special-char-row">
                {["ä", "ö", "å", "Ä", "Ö", "Å"].map((char) => (
                  <button
                    key={char}
                    type="button"
                    className="special-char-button"
                    onClick={() => insertFinnishCharacter(char)}
                    disabled={isWritingChecked}
                  >
                    {char}
                  </button>
                ))}
              </div>

              <div className="action-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleCheckWriting}
                  disabled={isWritingChecked}
                >
                  Kontrol Et
                </button>
              </div>

              {writingFeedback && (
                <div className="feedback-box">
                  <p>{writingFeedback.text}</p>
                  {writingFeedback.confusionHint && <p className="feedback-hint">{writingFeedback.confusionHint}</p>}
                </div>
              )}

              {isWritingChecked && pendingWritingReview && (
                <div className="action-row">
                  <button type="button" className="btn btn-success" onClick={handleNextWritingCard}>
                    Sonraki Kelime
                  </button>
                </div>
              )}

              <p className="card-secondary-info">
                Kategori: {currentCard.category} · Hata: {currentCard.progress.writing.mistakeCount} · Aralık:{" "}
                {formatIntervalTR(currentCard.progress.writing.interval)} · Sonraki tekrar:{" "}
                {formatDateTR(currentCard.progress.writing.dueDate)}
              </p>

              {currentCard.weakModes?.writing && (
                <p className="card-secondary-info">Yazmada pekiştirilecek</p>
              )}
            </article>

            {renderDebugProgressPanel(currentCard)}
          </>
        )}

        {activeTab === "writing" && !currentCard && !isWritingSessionComplete && mixedStudy?.phase !== "complete" && (
          <article className="mvp-card">
            <p>
              {studyScope.type !== "normal"
                ? "Bu bölümde şu an çalışılacak kelime yok. Kelime Defteri'ne dönebilirsin."
                : "Bu destede şu an çalışılacak kelime yok. Kelimeler ekranından başka bir deste seçebilirsin."}
            </p>
          </article>
        )}

        {activeTab === "add" &&
          selectedWordCard &&
          detailWordCard &&
          (wordDetailUiMode === "create" || wordDetailUiMode === "edit") ? (
            <WordDetailPageView
              card={detailWordCard}
              backLabel={wordDetailBackLabel}
              onClose={() => {
                if (wordDetailUiMode === "create" || wordDetailUiMode === "edit") {
                  cancelWordDetailForm();
                } else {
                  closeWordDetailScreen();
                }
              }}
              onDeckChipClick={navigateToDeckFromWordDetail}
              uiMode={wordDetailUiMode}
              onDraftChange={patchWordDetailDraft}
              onBeginEdit={beginEditUserWordFromDetail}
              onCancelEdit={cancelWordDetailForm}
              onSaveUserWord={saveUserWordFromDetail}
              onDeleteUserWord={deleteUserWordFromDetail}
              validationMessage={wordDetailValidation}
              filteredCategorySuggestions={filteredAddCategorySuggestions}
              categoryComboOpen={wordDetailCategoryComboOpen}
              onCategoryComboOpenChange={setWordDetailCategoryComboOpen}
              categoryComboWrapRef={wordDetailCategoryComboWrapRef}
            />
          ) : activeTab === "add" ? (
          <div className="add-tab-page">
            <article className="mvp-card mvp-add-card">
              <div className="card-meta">
                <span>Deste Ekle</span>
                <span>Boş bir kullanıcı destesi eklenir; aşağıdan kelime ekleyerek doldurabilirsin.</span>
              </div>

              <label className="card-label" htmlFor="new-user-deck">
                Yeni deste adı
              </label>
              <input
                id="new-user-deck"
                className="text-input"
                value={newUserDeckName}
                onChange={(event) => setNewUserDeckName(event.target.value)}
                placeholder="Örn: İş"
                autoComplete="off"
              />

              <div className="action-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleAddDeck}
                  disabled={!newUserDeckName.trim()}
                >
                  Deste Oluştur
                </button>
              </div>

              {userDeckValidation && editingUserDeck === null ? (
                <p className="user-deck-validation" role="alert">
                  {userDeckValidation}
                </p>
              ) : null}

              {userDeckRows.length > 0 ? (
                <div className="user-decks-panel">
                  <div className="user-decks-header">
                    <h3 className="user-decks-title">Benim Destelerim</h3>
                    <p className="user-decks-lead">
                      Oluşturduğun kullanıcı destelerini buradan yönetebilirsin.
                    </p>
                  </div>
                  <ul className="user-deck-list">
                    {userDeckRows.map(({ name, wordCount }) => (
                      <li key={name} className="user-deck-list-item">
                        {editingUserDeck === name ? (
                          <div className="user-deck-card user-deck-card--editing">
                            <label className="user-deck-inline-label" htmlFor={`user-deck-edit-${name}`}>
                              Deste adı
                            </label>
                            <input
                              id={`user-deck-edit-${name}`}
                              className="text-input user-deck-card-input"
                              value={editingUserDeckInput}
                              onChange={(event) => setEditingUserDeckInput(event.target.value)}
                              autoComplete="off"
                              spellCheck={false}
                            />
                            {userDeckValidation ? (
                              <p className="user-deck-validation" role="alert">
                                {userDeckValidation}
                              </p>
                            ) : null}
                            <div className="user-deck-card-actions user-deck-card-actions--edit">
                              <button
                                type="button"
                                className="user-deck-action user-deck-action--primary"
                                onClick={saveEditUserDeck}
                              >
                                Kaydet
                              </button>
                              <button type="button" className="user-deck-action" onClick={cancelEditUserDeck}>
                                Vazgeç
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="user-deck-card">
                            <div className="user-deck-card-main">
                              <span className="user-deck-card-name">{name}</span>
                              <span className="user-deck-card-meta">{wordCount} kelime</span>
                            </div>
                            <div className="user-deck-card-actions">
                              <button
                                type="button"
                                className="user-deck-action"
                                onClick={() => beginEditUserDeck(name)}
                              >
                                Düzenle
                              </button>
                              <button
                                type="button"
                                className="user-deck-action user-deck-action--danger"
                                onClick={() => deleteUserDeck(name)}
                              >
                                Sil
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </article>

            <article className="mvp-card mvp-add-card">
              <div className="card-meta">
                <span>Kelime Ekle</span>
                <span>Yeni kart hem Flashcard hem Yazma Pratiği için kullanılacak. Kelime detayından tüm alanları doldurabilirsin.</span>
              </div>
              <div className="action-row add-tab-new-word-row">
                <button type="button" className="btn btn-primary" onClick={beginCreateWordFromAddTab}>
                  Yeni Kelime Ekle
                </button>
              </div>
            </article>
          </div>
        ) : null}

        <div className="footer-row">
          <button type="button" className="btn btn-ghost" onClick={resetProgress}>
            İlerlemeyi Sıfırla
          </button>
        </div>
      </section>
    </main>
  );
}