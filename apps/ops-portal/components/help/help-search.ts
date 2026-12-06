import { customFetch } from '@herobm/sdk';
import {
  HelpClientSearchResult,
  HelpSearchIndexEntry,
  HelpSearchMatchKind,
} from './HelpTypes';

let cachedIndex: HelpSearchIndexEntry[] | null = null;
let inFlightPromise: Promise<HelpSearchIndexEntry[]> | null = null;

/**
 * Lazy-loads the Casbin-filtered help search index once per session and caches
 * it in memory. Concurrent callers share the same in-flight request.
 */
export async function loadHelpSearchIndex(): Promise<HelpSearchIndexEntry[]> {
  if (cachedIndex !== null) {
    return cachedIndex;
  }
  if (inFlightPromise !== null) {
    return inFlightPromise;
  }

  inFlightPromise = customFetch<{ data: HelpSearchIndexEntry[] }>(
    '/help/search-index',
    { method: 'GET' },
  )
    .then((res) => {
      const entries = Array.isArray(res?.data) ? res.data : [];
      cachedIndex = entries;
      return entries;
    })
    .catch((err) => {
      inFlightPromise = null;
      throw err;
    });

  return inFlightPromise;
}

export function getCachedHelpSearchIndex(): HelpSearchIndexEntry[] | null {
  return cachedIndex;
}

export function resetHelpSearchIndexCache(): void {
  cachedIndex = null;
  inFlightPromise = null;
}

/**
 * Strips custom heading ID suffix `{#custom-id}` if present.
 */
export function parseHeadingWithCustomId(rawHeading: string): {
  heading: string;
  customId: string | null;
} {
  const customIdMatch = rawHeading.match(/\s*\{#([a-zA-Z0-9_-]+)\}\s*$/);
  if (customIdMatch) {
    return {
      heading: rawHeading.slice(0, customIdMatch.index).trim(),
      customId: customIdMatch[1],
    };
  }
  return { heading: rawHeading.trim(), customId: null };
}

/**
 * Produces a deterministic URL-safe anchor slug from a markdown heading.
 * Matches apps/api/src/help/help-search-index.ts identically.
 */
export function slugifyHeading(raw: string): string {
  const { heading, customId } = parseHeadingWithCustomId(raw);
  if (customId) return customId;

  return heading
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*~]/g, '')
    .replace(/(^|[\s([{"'])_([^_\n]+?)_(?=[\s)\]}"'.,;:!?]|$)/g, '$1$2')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Tokenizes a search query: lowercase, trim, split on whitespace, and trim
 * outer punctuation while preserving `/`, `_`, `.`, `-` (so routes like
 * `/admin/settings/custom-fields` and identifiers like `sales_invoice_lines`
 * stay intact).
 */
export function tokenizeQuery(query: string): string[] {
  const cleaned = query.toLowerCase().trim();
  if (!cleaned) return [];

  const rawTokens = cleaned.split(/\s+/);
  const tokens: string[] = [];
  const seen = new Set<string>();

  for (const raw of rawTokens) {
    const token = raw.replace(/^[^a-z0-9/_.-]+|[^a-z0-9/_.-]+$/g, '');
    if (token && !seen.has(token)) {
      seen.add(token);
      tokens.push(token);
    }
  }

  return tokens;
}

/**
 * Checks whether an active app route matches a frontmatter route pattern
 * (exact match, `:param` / `*` segment match, `/*` wildcard, or prefix).
 */
export function matchesDocRoute(
  currentRoute: string | undefined,
  docRoutes: string[],
): boolean {
  if (!currentRoute || docRoutes.length === 0) return false;
  const cleanRoute = currentRoute.split('?')[0].replace(/\/$/, '') || '/';
  const routeParts = cleanRoute.split('/').filter(Boolean);

  for (const pattern of docRoutes) {
    const cleanPattern = (pattern || '').split('?')[0].replace(/\/$/, '') || '/';
    if (cleanRoute === cleanPattern) return true;

    const patternParts = cleanPattern.split('/').filter(Boolean);
    if (routeParts.length === patternParts.length && patternParts.length > 0) {
      let matched = true;
      for (let i = 0; i < patternParts.length; i++) {
        if (patternParts[i].startsWith(':') || patternParts[i] === '*') {
          continue;
        }
        if (patternParts[i] !== routeParts[i]) {
          matched = false;
          break;
        }
      }
      if (matched) return true;
    }

    if (cleanPattern.endsWith('/*')) {
      const prefix = cleanPattern.slice(0, -2);
      if (cleanRoute === prefix || cleanRoute.startsWith(prefix + '/')) {
        return true;
      }
    }

    if (cleanPattern !== '/' && cleanRoute.startsWith(cleanPattern + '/')) {
      return true;
    }
  }

  return false;
}

function countOccurrences(haystack: string, needle: string, cap: number): number {
  if (!needle) return 0;
  let count = 0;
  let pos = 0;
  while (count < cap) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) break;
    count++;
    pos = idx + needle.length;
  }
  return count;
}

function hasWordBoundaryMatch(text: string, token: string): boolean {
  const idx = text.indexOf(token);
  if (idx === -1) return false;
  if (idx === 0) return true;
  const prev = text[idx - 1];
  return /[\s/_.-]/.test(prev);
}

/**
 * Extracts a ~150-character snippet centered around the first matched token
 * snapped to word boundaries.
 */
export function buildSnippet(
  text: string,
  tokens: string[],
  maxLength = 150,
): string {
  const clean = text.trim();
  if (!clean) return '';
  if (clean.length <= maxLength) return clean;

  const lower = clean.toLowerCase();
  let matchIdx = -1;
  let matchLen = 0;

  // Prefer longest token match first, then earliest match
  for (const token of tokens) {
    const idx = lower.indexOf(token);
    if (idx !== -1 && (matchIdx === -1 || idx < matchIdx)) {
      matchIdx = idx;
      matchLen = token.length;
    }
  }

  if (matchIdx === -1) {
    const cut = clean.slice(0, maxLength);
    const lastSpace = cut.lastIndexOf(' ');
    return (lastSpace > maxLength * 0.6 ? cut.slice(0, lastSpace) : cut).trim() + '...';
  }

  const contextBefore = Math.floor((maxLength - matchLen) * 0.35);
  let start = Math.max(0, matchIdx - contextBefore);
  let end = Math.min(clean.length, start + maxLength);

  if (end === clean.length) {
    start = Math.max(0, end - maxLength);
  }

  if (start > 0) {
    const nextSpace = clean.indexOf(' ', start);
    if (nextSpace !== -1 && nextSpace < matchIdx) {
      start = nextSpace + 1;
    }
  }

  if (end < clean.length) {
    const lastSpace = clean.lastIndexOf(' ', end);
    if (lastSpace > matchIdx + matchLen) {
      end = lastSpace;
    }
  }

  return (
    (start > 0 ? '...' : '') +
    clean.slice(start, end).trim() +
    (end < clean.length ? '...' : '')
  );
}

export interface HighlightPart {
  text: string;
  highlight: boolean;
}

/**
 * Splits text into safe React-renderable highlight segments for tokens with
 * length >= 2 (longest-first, case-insensitive). Never produces raw HTML.
 */
export function splitHighlightParts(
  text: string,
  tokens: string[],
): HighlightPart[] {
  if (!text) return [];
  const validTokens = tokens
    .filter((t) => t.length >= 2)
    .sort((a, b) => b.length - a.length);

  if (validTokens.length === 0) {
    return [{ text, highlight: false }];
  }

  const escaped = validTokens.map((t) =>
    t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  );
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const rawParts = text.split(regex);

  const parts: HighlightPart[] = [];
  for (const part of rawParts) {
    if (!part) continue;
    const partLower = part.toLowerCase();
    const isMatch = validTokens.some((t) => t === partLower);
    parts.push({ text: part, highlight: isMatch });
  }

  return parts;
}

/**
 * Searches the in-memory HelpSearchIndexEntry array with weighted scoring,
 * multi-token threshold, direct field & section matching, and optional
 * current-route relevance boost.
 */
export function searchHelpIndex(
  index: HelpSearchIndexEntry[],
  query: string,
  options?: { currentRoute?: string; limit?: number },
): HelpClientSearchResult[] {
  const normalizedQuery = query.toLowerCase().trim();
  const tokens = tokenizeQuery(normalizedQuery);
  if (tokens.length === 0 || index.length === 0) return [];

  const limit = options?.limit ?? 20;
  const currentRoute = options?.currentRoute;
  const minTokenMatches =
    tokens.length <= 3 ? tokens.length : Math.ceil(tokens.length * 0.75);

  const results: HelpClientSearchResult[] = [];

  for (const doc of index) {
    const matchedTokens = new Set<string>();
    let score = 0;

    const titleLower = doc.title.toLowerCase();
    const descLower = (doc.description || '').toLowerCase();

    // 1. Title scoring
    if (titleLower === normalizedQuery) {
      score += 120;
      tokens.forEach((t) => matchedTokens.add(t));
    } else if (titleLower.includes(normalizedQuery)) {
      score += 70;
      tokens.forEach((t) => matchedTokens.add(t));
    }

    for (const token of tokens) {
      if (titleLower.includes(token)) {
        matchedTokens.add(token);
        score += hasWordBoundaryMatch(titleLower, token) ? 32 : 24;
      }
    }

    // 2. Description scoring
    if (descLower) {
      if (descLower.includes(normalizedQuery)) {
        score += 28;
        tokens.forEach((t) => matchedTokens.add(t));
      }
      for (const token of tokens) {
        if (descLower.includes(token)) {
          matchedTokens.add(token);
          score += 12;
        }
      }
    }

    // 3. Tags scoring
    for (const tag of doc.tags || []) {
      const tagLower = tag.toLowerCase();
      if (tagLower === normalizedQuery) {
        score += 30;
        tokens.forEach((t) => matchedTokens.add(t));
      } else if (tagLower.includes(normalizedQuery)) {
        score += 22;
        tokens.forEach((t) => matchedTokens.add(t));
      } else {
        for (const token of tokens) {
          if (tagLower === token) {
            matchedTokens.add(token);
            score += 24;
          } else if (tagLower.includes(token)) {
            matchedTokens.add(token);
            score += 18;
          }
        }
      }
    }

    // 4. Route scoring
    let bestRouteScore = 0;
    let bestRouteMatch = '';
    for (const route of doc.routes || []) {
      const routeLower = route.toLowerCase();
      let routeScore = 0;
      if (routeLower === normalizedQuery) {
        routeScore += 45;
        tokens.forEach((t) => matchedTokens.add(t));
      } else if (routeLower.includes(normalizedQuery)) {
        routeScore += 35;
        tokens.forEach((t) => matchedTokens.add(t));
      } else {
        for (const token of tokens) {
          if (routeLower.includes(token)) {
            matchedTokens.add(token);
            routeScore += 20;
          }
        }
      }
      if (routeScore > bestRouteScore) {
        bestRouteScore = routeScore;
        bestRouteMatch = route;
      }
      score += routeScore;
    }

    // 5. Frontmatter fields scoring
    let bestFieldScore = 0;
    let bestField: { k: string; t: string; s: string } | null = null;
    for (const field of doc.fields || []) {
      const keyLower = field.k.toLowerCase();
      const fieldTitleLower = field.t.toLowerCase();
      const summaryLower = field.s.toLowerCase();
      let fieldScore = 0;

      if (keyLower === normalizedQuery || fieldTitleLower === normalizedQuery) {
        fieldScore += 80;
        tokens.forEach((t) => matchedTokens.add(t));
      } else if (
        keyLower.includes(normalizedQuery) ||
        fieldTitleLower.includes(normalizedQuery)
      ) {
        fieldScore += 45;
        tokens.forEach((t) => matchedTokens.add(t));
      } else {
        for (const token of tokens) {
          if (keyLower.includes(token)) {
            matchedTokens.add(token);
            fieldScore += 24;
          } else if (fieldTitleLower.includes(token)) {
            matchedTokens.add(token);
            fieldScore += 20;
          }
        }
      }

      if (summaryLower) {
        if (summaryLower.includes(normalizedQuery)) {
          fieldScore += 25;
          tokens.forEach((t) => matchedTokens.add(t));
        } else {
          for (const token of tokens) {
            if (summaryLower.includes(token)) {
              matchedTokens.add(token);
              fieldScore += 10;
            }
          }
        }
      }

      if (fieldScore > bestFieldScore) {
        bestFieldScore = fieldScore;
        bestField = field;
      }
      score += fieldScore;
    }

    // 6. Sections (heading + body) scoring
    let bestSectionScore = 0;
    let bestSection: { h: string; a: string; c: string } | null = null;
    for (const section of doc.sections || []) {
      const headingLower = section.h.toLowerCase();
      const contentLower = section.c.toLowerCase();
      let sectionScore = 0;

      if (headingLower) {
        if (headingLower.includes(normalizedQuery)) {
          sectionScore += 55;
          tokens.forEach((t) => matchedTokens.add(t));
        } else {
          for (const token of tokens) {
            if (headingLower.includes(token)) {
              matchedTokens.add(token);
              sectionScore += 20;
            }
          }
        }
      }

      if (contentLower) {
        if (tokens.length > 1 && contentLower.includes(normalizedQuery)) {
          sectionScore += 22;
          tokens.forEach((t) => matchedTokens.add(t));
        }
        for (const token of tokens) {
          const count = countOccurrences(contentLower, token, 5);
          if (count > 0) {
            matchedTokens.add(token);
            sectionScore += 6 + count * 2;
          }
        }
      }

      if (sectionScore > bestSectionScore) {
        bestSectionScore = sectionScore;
        bestSection = section;
      }
      score += sectionScore;
    }

    // Multi-token threshold check
    if (matchedTokens.size < minTokenMatches || score === 0) {
      continue;
    }

    // All-tokens bonus
    if (matchedTokens.size === tokens.length) {
      score += 30;
    }

    // In-app current route boost
    const isCurrentRoute = matchesDocRoute(currentRoute, doc.routes || []);
    if (isCurrentRoute) {
      score += 25;
    }

    // Determine primary match kind, label, anchor, and snippet
    let matchKind: HelpSearchMatchKind = 'doc';
    let matchLabel = '';
    let anchor = '';
    let snippetSource = doc.description || doc.sections[0]?.c || '';

    if (
      bestField &&
      bestFieldScore >= bestSectionScore &&
      bestFieldScore >= bestRouteScore &&
      bestFieldScore >= 20
    ) {
      matchKind = 'field';
      matchLabel =
        bestField.t && bestField.t.toLowerCase() !== bestField.k.toLowerCase()
          ? `Field: ${bestField.k} (${bestField.t})`
          : `Field: ${bestField.k}`;
      anchor = `field-${bestField.k}`;
      snippetSource = bestField.s || doc.description || '';
    } else if (
      bestRouteMatch &&
      bestRouteScore > bestSectionScore &&
      normalizedQuery.includes('/')
    ) {
      matchKind = 'route';
      matchLabel = bestRouteMatch;
      anchor = '';
      snippetSource = doc.description || doc.sections[0]?.c || '';
    } else if (bestSection && bestSectionScore > 0) {
      matchKind = bestSection.h ? 'section' : 'doc';
      matchLabel = bestSection.h;
      anchor = bestSection.a;
      snippetSource = bestSection.c || doc.description || '';
    }

    results.push({
      slug: doc.slug,
      anchor,
      title: doc.title,
      category: doc.category || 'Miscellaneous',
      matchKind,
      matchLabel,
      snippet: buildSnippet(snippetSource, tokens, 150),
      score,
      isCurrentRoute,
      tokens,
    });
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.title.localeCompare(b.title);
  });

  return results.slice(0, limit);
}
