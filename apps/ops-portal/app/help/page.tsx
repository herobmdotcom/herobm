'use client';

import React, { useEffect, useMemo, useRef, useState, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { customFetch } from '@herobm/sdk';
import {
  HelpTopicSummary,
  HelpTopic,
  HelpSearchIndexEntry,
} from '@/components/help/HelpTypes';
import {
  getCachedHelpSearchIndex,
  loadHelpSearchIndex,
  searchHelpIndex,
} from '@/components/help/help-search';
import { MarkdownRenderer } from '@/components/help/MarkdownRenderer';
import { HighlightedText } from '@/components/help/HighlightedText';
import { Button } from '@/components/shared/Button';
import { toast } from 'react-hot-toast';

const CATEGORY_ORDER = [
  'Overview',
  'Dashboard',
  'Sales',
  'Inventory',
  'Purchasing',
  'Manufacturing',
  'Projects',
  'CRM',
  'Finance',
  'Reporting',
  'Administration',
  'Developer',
  'Architecture & Engineering',
  'Miscellaneous',
];

function HelpContent() {
  const t = useTranslations('help');
  const searchParams = useSearchParams();
  const router = useRouter();

  const [topics, setTopics] = useState<HelpTopicSummary[]>([]);
  const [activeTopicId, setActiveTopicId] = useState<string | null>(null);
  const [pendingAnchor, setPendingAnchor] = useState<string | null>(null);
  const [topicDetail, setTopicDetail] = useState<HelpTopic | null>(null);
  const [searchFilter, setSearchFilter] = useState('');
  const [searchIndex, setSearchIndex] = useState<HelpSearchIndexEntry[] | null>(
    () => getCachedHelpSearchIndex(),
  );
  const [isSearchIndexLoading, setIsSearchIndexLoading] = useState(false);
  const [activeResultIndex, setActiveResultIndex] = useState(0);
  const [liveStatusMessage, setLiveStatusMessage] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  const mainRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const ensureSearchIndex = async () => {
    const cached = getCachedHelpSearchIndex();
    if (cached !== null) {
      setSearchIndex(cached);
      return;
    }
    try {
      setIsSearchIndexLoading(true);
      const entries = await loadHelpSearchIndex();
      setSearchIndex(entries);
    } catch {
      setSearchIndex([]);
      toast.error('Failed to load help search index');
    } finally {
      setIsSearchIndexLoading(false);
    }
  };

  useEffect(() => {
    async function loadTopics() {
      try {
        const res = await customFetch<{ data: HelpTopicSummary[] }>('/help/topics', {
          method: 'GET',
        });
        const list = res?.data ?? [];
        setTopics(list);

        const paramTopic = searchParams.get('topic');
        if (paramTopic) {
          setActiveTopicId(paramTopic);
        } else if (list.length > 0) {
          setActiveTopicId(list[0].id);
        }

        if (typeof window !== 'undefined' && window.location.hash) {
          setPendingAnchor(window.location.hash.slice(1));
        }
      } catch {
        setTopics([]);
        toast.error('Failed to load help topics');
      } finally {
        setIsLoading(false);
      }
    }

    loadTopics();
  }, [searchParams]);

  useEffect(() => {
    if (!activeTopicId) return;

    async function loadDetail(id: string) {
      try {
        setIsLoading(true);
        const res = await customFetch<{ data: HelpTopic }>(
          `/help/topics/${encodeURIComponent(id)}`,
          { method: 'GET' },
        );
        setTopicDetail(res?.data ?? null);
      } catch {
        setTopicDetail(null);
        toast.error('Failed to load topic details');
      } finally {
        setIsLoading(false);
      }
    }

    loadDetail(activeTopicId);
  }, [activeTopicId]);

  useEffect(() => {
    if (isLoading || !topicDetail || !pendingAnchor) return;

    const frame = window.requestAnimationFrame(() => {
      const container = mainRef.current;
      const target =
        container?.querySelector(
          `[id="${CSS?.escape ? CSS.escape(pendingAnchor) : pendingAnchor}"]`,
        ) ?? document.getElementById(pendingAnchor);
      if (target && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      setPendingAnchor(null);
    });

    return () => window.cancelAnimationFrame(frame);
  }, [isLoading, topicDetail, pendingAnchor]);

  const selectTopic = (id: string, anchor?: string) => {
    setActiveTopicId(id);
    setPendingAnchor(anchor || null);
    const hash = anchor ? `#${encodeURIComponent(anchor)}` : '';
    router.replace(`/help?topic=${encodeURIComponent(id)}${hash}`);
  };

  const fullTextResults = useMemo(() => {
    if (!searchFilter.trim() || !searchIndex || searchIndex.length === 0) {
      return [];
    }
    return searchHelpIndex(searchIndex, searchFilter, { limit: 20 });
  }, [searchIndex, searchFilter]);

  useEffect(() => {
    setActiveResultIndex(0);
  }, [searchFilter, fullTextResults.length]);

  useEffect(() => {
    if (!searchFilter.trim()) {
      setLiveStatusMessage('');
      return;
    }
    const timer = setTimeout(() => {
      setLiveStatusMessage(
        t('searchResultsStatus', { count: fullTextResults.length }),
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [searchFilter, fullTextResults.length, t]);

  const categoriesMap: Record<string, HelpTopicSummary[]> = {};
  topics.forEach((topicItem) => {
    const cat = topicItem.category || 'Miscellaneous';
    if (!categoriesMap[cat]) categoriesMap[cat] = [];
    categoriesMap[cat].push(topicItem);
  });

  const sortedCategoryEntries = Object.entries(categoriesMap).sort(([a], [b]) => {
    const idxA = CATEGORY_ORDER.indexOf(a);
    const idxB = CATEGORY_ORDER.indexOf(b);
    const orderA = idxA !== -1 ? idxA : 99;
    const orderB = idxB !== -1 ? idxB : 99;
    if (orderA !== orderB) return orderA - orderB;
    return a.localeCompare(b);
  });

  const isSearching = searchFilter.trim().length > 0;

  return (
    <div className="flex h-full min-h-[calc(100vh-4rem)] bg-[var(--bg-primary)] overflow-hidden">
      {/* Sidebar Navigation */}
      <aside className="w-80 border-r border-[var(--border)] bg-[var(--bg-secondary)] flex flex-col shrink-0">
        <div className="p-4 border-b border-[var(--border)] space-y-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-md bg-[var(--accent-glow)] text-[var(--accent)] flex items-center justify-center font-bold">
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                menu_book
              </span>
            </div>
            <h1 className="text-sm font-bold text-[var(--text-primary)]">
              {t('manual')}
            </h1>
          </div>

          <div className="relative">
            <label htmlFor="help-page-search" className="sr-only">
              {t('searchInputLabel')}
            </label>
            <span
              aria-hidden="true"
              className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[16px] text-[var(--text-muted)] pointer-events-none"
            >
              search
            </span>
            <input
              ref={searchInputRef}
              id="help-page-search"
              type="search"
              value={searchFilter}
              onFocus={() => {
                void ensureSearchIndex();
              }}
              onChange={(e) => {
                setSearchFilter(e.target.value);
                if (!searchIndex) {
                  void ensureSearchIndex();
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  if (fullTextResults.length > 0) {
                    e.preventDefault();
                    setActiveResultIndex((prev) =>
                      prev + 1 < fullTextResults.length ? prev + 1 : 0,
                    );
                  }
                } else if (e.key === 'ArrowUp') {
                  if (fullTextResults.length > 0) {
                    e.preventDefault();
                    setActiveResultIndex((prev) =>
                      prev - 1 >= 0 ? prev - 1 : fullTextResults.length - 1,
                    );
                  }
                } else if (e.key === 'Enter') {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  const active = fullTextResults[activeResultIndex];
                  if (active) {
                    e.preventDefault();
                    selectTopic(active.slug, active.anchor || undefined);
                  }
                } else if (e.key === 'Escape' && searchFilter) {
                  e.preventDefault();
                  setSearchFilter('');
                }
              }}
              placeholder={t('search')}
              className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40 [&::-webkit-search-cancel-button]:hidden"
            />
            {searchFilter && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={t('clearSearch')}
                onClick={() => {
                  setSearchFilter('');
                  searchInputRef.current?.focus();
                }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer bg-transparent !border-0 p-0.5 w-5 h-5 shadow-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[14px]">
                  close
                </span>
              </Button>
            )}
          </div>

          <div role="status" aria-live="polite" className="sr-only">
            {liveStatusMessage}
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-4">
          {isSearching ? (
            isSearchIndexLoading ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                {t('loadingSearchIndex')}
              </div>
            ) : fullTextResults.length > 0 ? (
              <div className="space-y-2">
                <p className="px-1 text-[11px] text-[var(--text-muted)]">
                  {fullTextResults.length}{' '}
                  {fullTextResults.length === 1 ? t('match') : t('matches')}
                </p>
                <div role="listbox" aria-label={t('searchInputLabel')} className="space-y-1.5">
                  {fullTextResults.map((result, idx) => {
                    const isActive = idx === activeResultIndex;
                    return (
                      <Button
                        key={`${result.slug}-${result.anchor || idx}`}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        variant="ghost"
                        onMouseEnter={() => setActiveResultIndex(idx)}
                        onClick={() =>
                          selectTopic(result.slug, result.anchor || undefined)
                        }
                        className={`w-full text-left p-2.5 rounded-lg border transition-colors flex flex-col items-start gap-1 cursor-pointer shadow-none !h-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                          isActive
                            ? 'bg-[var(--accent)]/10 border-[var(--accent)]'
                            : 'bg-[var(--bg-card)] border-[var(--border)] hover:border-[var(--accent)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5 w-full">
                          <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                            <HighlightedText text={result.title} tokens={result.tokens} />
                          </span>
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-[var(--bg-secondary)] text-[var(--accent)] border border-[var(--border)] shrink-0">
                            {result.category}
                          </span>
                        </div>
                        {result.matchLabel && (
                          <span className="text-[10px] font-medium text-[var(--accent)] truncate w-full">
                            <HighlightedText text={result.matchLabel} tokens={result.tokens} />
                          </span>
                        )}
                        {result.snippet && (
                          <p className="text-[11px] text-[var(--text-muted)] line-clamp-2 leading-snug font-normal text-left">
                            <HighlightedText text={result.snippet} tokens={result.tokens} />
                          </p>
                        )}
                      </Button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                {t('emptySearch')}
              </div>
            )
          ) : (
            sortedCategoryEntries.map(([category, items]) => (
              <div key={category} className="space-y-1">
                <h2 className="px-2 py-1 text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
                  {category}
                </h2>
                <div className="space-y-0.5">
                  {items.map((item) => (
                    <Button
                      key={item.id}
                      variant="ghost"
                      onClick={() => selectTopic(item.id)}
                      className={`w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors flex items-center justify-between cursor-pointer !border-0 ${
                        activeTopicId === item.id
                          ? 'bg-[var(--accent)] text-white font-semibold shadow-xs'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary-hover)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="truncate flex-1 text-left">{item.title}</span>
                      <span
                        aria-hidden="true"
                        className="material-symbols-outlined text-[14px] opacity-70"
                      >
                        chevron_right
                      </span>
                    </Button>
                  ))}
                </div>
              </div>
            ))
          )}
        </nav>
      </aside>

      {/* Main Content Area */}
      <main ref={mainRef} className="flex-1 overflow-y-auto p-6 md:p-10 max-w-4xl">
        {isLoading && !topicDetail ? (
          <div className="py-20 text-center text-xs text-[var(--text-muted)]">
            {t('loadingDocs')}
          </div>
        ) : topicDetail ? (
          <div className="space-y-6">
            <div className="border-b border-[var(--border)] pb-4">
              <div className="flex items-center gap-2 mb-2">
                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-[var(--accent-glow)] text-[var(--accent)] border border-[var(--accent)]/30">
                  {topicDetail.category}
                </span>
                {topicDetail.tags?.map((tag) => (
                  <span
                    key={tag}
                    className="px-1.5 py-0.5 rounded text-[9px] bg-[var(--bg-secondary)] text-[var(--text-muted)] border border-[var(--border)]"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
              <h1 className="text-2xl md:text-3xl font-extrabold text-[var(--text-primary)] tracking-tight">
                {topicDetail.title}
              </h1>
              {topicDetail.description && (
                <p className="text-sm text-[var(--text-muted)] mt-2 leading-relaxed">
                  {topicDetail.description}
                </p>
              )}
            </div>

            {/* Field Guide Section */}
            {topicDetail.fields && Object.keys(topicDetail.fields).length > 0 && (
              <div className="bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="material-symbols-outlined text-[18px] text-[var(--accent)]"
                  >
                    table_view
                  </span>
                  {t('fieldGuide')}
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {Object.entries(topicDetail.fields).map(([k, val]) => {
                    const title = typeof val === 'object' && val.title ? val.title : k;
                    const summary = typeof val === 'object' ? val.summary : String(val);
                    return (
                      <div
                        key={k}
                        id={`field-${k}`}
                        className="scroll-mt-6 p-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] space-y-1"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-[var(--text-primary)]">
                            {title}
                          </span>
                          <code className="text-[10px] px-1 py-0.2 rounded bg-[var(--bg-secondary)] text-[var(--accent)] font-mono">
                            {k}
                          </code>
                        </div>
                        <p className="text-[11px] text-[var(--text-muted)] leading-normal">
                          {summary}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Markdown Content */}
            <MarkdownRenderer content={topicDetail.content} />
          </div>
        ) : (
          <div className="py-20 text-center text-xs text-[var(--text-muted)]">
            {t('selectTopicPrompt')}
          </div>
        )}
      </main>
    </div>
  );
}

export default function HelpPage() {
  const t = useTranslations('help');
  return (
    <Suspense
      fallback={
        <div className="p-8 text-xs text-[var(--text-muted)]">{t('loadingDocs')}</div>
      }
    >
      <HelpContent />
    </Suspense>
  );
}
