'use client';

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from 'react';
import { usePathname } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { customFetch } from '@herobm/sdk';
import {
  HelpTopic,
  HelpContextResponse,
  HelpTopicSummary,
  HelpClientSearchResult,
  HelpSearchIndexEntry,
} from './HelpTypes';
import {
  getCachedHelpSearchIndex,
  loadHelpSearchIndex,
  searchHelpIndex,
} from './help-search';

interface HelpContextValue {
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  toggleHelp: () => void;
  openHelp: (topicId?: string, anchor?: string) => void;
  closeHelp: () => void;
  activeTab: 'context' | 'toc' | 'search';
  setActiveTab: (tab: 'context' | 'toc' | 'search') => void;
  contextTopic: HelpTopic | null;
  activeTopic: HelpTopic | null;
  activeAnchor: string | null;
  clearActiveAnchor: () => void;
  relatedTopics: Array<{ id: string; title: string; category?: string }>;
  topics: HelpTopicSummary[];
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  searchResults: HelpClientSearchResult[];
  isSearchIndexLoading: boolean;
  ensureSearchIndex: () => Promise<void>;
  isLoading: boolean;
  selectTopic: (id: string, anchor?: string) => Promise<void>;
  navigateBackToContext: () => void;
}

const HelpContext = createContext<HelpContextValue | undefined>(undefined);

export function HelpProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'context' | 'toc' | 'search'>('context');

  const [contextTopic, setContextTopic] = useState<HelpTopic | null>(null);
  const [activeTopic, setActiveTopic] = useState<HelpTopic | null>(null);
  const [activeAnchor, setActiveAnchor] = useState<string | null>(null);
  const [relatedTopics, setRelatedTopics] = useState<
    Array<{ id: string; title: string; category?: string }>
  >([]);
  const [topics, setTopics] = useState<HelpTopicSummary[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchIndex, setSearchIndex] = useState<HelpSearchIndexEntry[] | null>(
    () => getCachedHelpSearchIndex(),
  );
  const [isSearchIndexLoading, setIsSearchIndexLoading] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Session-scoped in-memory caches so help assets are fetched at most once per session
  const topicsLoadedRef = useRef(false);
  const contextCacheRef = useRef<Map<string, HelpContextResponse>>(new Map());
  const topicCacheRef = useRef<Map<string, HelpTopic>>(new Map());

  // Fetch contextual topic lazily (only when Help is open) and cache per route for the session
  const fetchContextHelp = useCallback(async (path: string) => {
    const cached = contextCacheRef.current.get(path);
    if (cached !== undefined) {
      setContextTopic(cached.topic ?? null);
      setRelatedTopics(cached.relatedTopics ?? []);
      setActiveTopic(cached.topic ?? null);
      return;
    }

    try {
      setIsLoading(true);
      const res = await customFetch<{ data: HelpContextResponse }>(
        `/help/context?route=${encodeURIComponent(path)}`,
        { method: 'GET' },
      );
      const contextData: HelpContextResponse = res?.data ?? {
        topic: null,
        relatedTopics: [],
      };
      contextCacheRef.current.set(path, contextData);
      if (contextData.topic) {
        topicCacheRef.current.set(contextData.topic.id, contextData.topic);
      }
      setContextTopic(contextData.topic ?? null);
      setRelatedTopics(contextData.relatedTopics ?? []);
      setActiveTopic(contextData.topic ?? null);
    } catch {
      // Best-effort background context sync; clear stale topic
      setContextTopic(null);
      setActiveTopic(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Fetch table of contents topics once per session when Help is first opened
  const fetchAllTopics = useCallback(async () => {
    if (topicsLoadedRef.current) return;
    topicsLoadedRef.current = true;
    try {
      const res = await customFetch<{ data: HelpTopicSummary[] }>('/help/topics', {
        method: 'GET',
      });
      setTopics(res?.data ?? []);
    } catch {
      topicsLoadedRef.current = false;
      setTopics([]);
      toast.error('Failed to load help topics');
    }
  }, []);

  // Lazy-load the client-side search index only when search is opened or focused
  const ensureSearchIndex = useCallback(async () => {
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
  }, []);

  // Only fetch contextual help & topics when the Help drawer is actually opened
  useEffect(() => {
    if (!isOpen) return;
    if (pathname) {
      void fetchContextHelp(pathname);
    }
    void fetchAllTopics();
  }, [isOpen, pathname, fetchContextHelp, fetchAllTopics]);

  // Lazy-load search index when user switches to Search tab or enters a query
  useEffect(() => {
    if (isOpen && (activeTab === 'search' || searchQuery.trim().length > 0)) {
      ensureSearchIndex();
    }
  }, [isOpen, activeTab, searchQuery, ensureSearchIndex]);

  // Instant in-memory full-text search with route-aware boosting
  const searchResults = useMemo<HelpClientSearchResult[]>(() => {
    if (!searchQuery.trim() || !searchIndex || searchIndex.length === 0) {
      return [];
    }
    return searchHelpIndex(searchIndex, searchQuery, {
      currentRoute: pathname || undefined,
      limit: 20,
    });
  }, [searchIndex, searchQuery, pathname]);

  // Global keyboard shortcuts (F1 or '?' when not typing)
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'F1') {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      } else if (e.key === '?' && !isInput && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const clearActiveAnchor = useCallback(() => {
    setActiveAnchor(null);
  }, []);

  const selectTopic = useCallback(async (id: string, anchor?: string) => {
    setActiveAnchor(anchor || null);
    const cached = topicCacheRef.current.get(id);
    if (cached) {
      setActiveTopic(cached);
      setActiveTab('context');
      return;
    }

    try {
      setIsLoading(true);
      const res = await customFetch<{ data: HelpTopic }>(
        `/help/topics/${encodeURIComponent(id)}`,
        { method: 'GET' },
      );
      const loaded = res?.data ?? null;
      if (loaded) {
        topicCacheRef.current.set(loaded.id, loaded);
      }
      setActiveTopic(loaded);
      setActiveTab('context');
    } catch {
      // Failed to load topic
    } finally {
      setIsLoading(false);
    }
  }, []);

  const navigateBackToContext = useCallback(() => {
    setActiveTopic(contextTopic);
    setActiveAnchor(null);
    setActiveTab('context');
  }, [contextTopic]);

  const openHelp = useCallback(
    (topicId?: string, anchor?: string) => {
      setIsOpen(true);
      if (topicId) {
        selectTopic(topicId, anchor);
      } else {
        setActiveTopic(contextTopic);
        setActiveAnchor(null);
        setActiveTab('context');
      }
    },
    [contextTopic, selectTopic],
  );

  const closeHelp = useCallback(() => {
    setIsOpen(false);
  }, []);

  const toggleHelp = useCallback(() => {
    setIsOpen((prev) => !prev);
  }, []);

  return (
    <HelpContext.Provider
      value={{
        isOpen,
        setIsOpen,
        toggleHelp,
        openHelp,
        closeHelp,
        activeTab,
        setActiveTab,
        contextTopic,
        activeTopic,
        activeAnchor,
        clearActiveAnchor,
        relatedTopics,
        topics,
        searchQuery,
        setSearchQuery,
        searchResults,
        isSearchIndexLoading,
        ensureSearchIndex,
        isLoading,
        selectTopic,
        navigateBackToContext,
      }}
    >
      {children}
    </HelpContext.Provider>
  );
}

const defaultHelpContextValue: HelpContextValue = {
  isOpen: false,
  setIsOpen: () => {},
  toggleHelp: () => {},
  openHelp: () => {},
  closeHelp: () => {},
  activeTab: 'context',
  setActiveTab: () => {},
  contextTopic: null,
  activeTopic: null,
  activeAnchor: null,
  clearActiveAnchor: () => {},
  relatedTopics: [],
  topics: [],
  searchQuery: '',
  setSearchQuery: () => {},
  searchResults: [],
  isSearchIndexLoading: false,
  ensureSearchIndex: async () => {},
  isLoading: false,
  selectTopic: async () => {},
  navigateBackToContext: () => {},
};

export function useHelp() {
  const context = useContext(HelpContext);
  return context ?? defaultHelpContextValue;
}
