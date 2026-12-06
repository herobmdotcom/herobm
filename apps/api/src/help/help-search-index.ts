import {
  HelpSearchIndexEntry,
  HelpSearchIndexField,
  HelpSearchIndexSection,
  HelpTopic,
} from './help.types';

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
 * Matches the client-side slugger in apps/ops-portal/components/help/help-search.ts.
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
 * Strips markdown formatting while preserving searchable prose, inline code,
 * and technical identifiers (including snake_case SQL table and column names).
 */
export function stripMarkdownForSearch(markdown: string): string {
  if (!markdown) return '';

  return (
    markdown
      .replace(/\r\n/g, '\n')
      // Remove mermaid diagram blocks completely
      .replace(/```mermaid[\s\S]*?```/gi, ' ')
      // Keep non-mermaid code block contents, removing only fence markers
      .replace(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g, ' $1 ')
      // Remove HTML tags
      .replace(/<[^>]+>/g, ' ')
      // Remove GitHub alert markers like > [!NOTE], [!TIP], [!IMPORTANT], [!WARNING], [!CAUTION]
      .replace(
        /^\s*>\s*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION|INFO|DANGER)\]\s*/gim,
        '',
      )
      // Replace markdown images with alt text
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, ' $1 ')
      // Replace markdown links [label](url) with label
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      // Remove table separator rows (|---|---|)
      .replace(/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*$/gm, ' ')
      // Remove horizontal rules
      .replace(/^\s*(?:---|___|\*\*\*)\s*$/gm, ' ')
      // Unwrap italic _word_ only when bounded by whitespace/punctuation (preserve snake_case)
      .replace(/(^|[\s([{"'])_([^_\n]+?)_(?=[\s)\]}"'.,;:!?]|$)/g, '$1$2')
      // Remove formatting chars |, `, *, ~, >, #
      .replace(/[|`*~>#]/g, ' ')
      // Collapse whitespace to single spaces
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/**
 * Splits a markdown document into H2/H3 heading-anchored searchable sections.
 * Ignores headings inside fenced code blocks and skips top-level H1.
 */
export function extractSearchSections(
  markdown: string,
): HelpSearchIndexSection[] {
  const normalized = (markdown || '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');

  const sections: HelpSearchIndexSection[] = [];
  const usedAnchors = new Map<string, number>();

  let currentHeading = '';
  let currentAnchor = '';
  let buffer: string[] = [];
  let inCodeFence = false;
  let pendingSpanId: string | null = null;

  const uniqueAnchor = (heading: string, explicitId: string | null): string => {
    const base = explicitId || slugifyHeading(heading) || 'section';
    const count = usedAnchors.get(base) ?? 0;
    usedAnchors.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };

  const flush = () => {
    const c = stripMarkdownForSearch(buffer.join('\n'));
    if (currentHeading || c) {
      sections.push({
        h: currentHeading,
        a: currentAnchor,
        c,
      });
    }
    buffer = [];
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inCodeFence = !inCodeFence;
      buffer.push(line);
      pendingSpanId = null;
      continue;
    }

    if (!inCodeFence) {
      // Detect preceding <span id="custom-id"></span> or <a id="custom-id"></a>
      const spanAnchorMatch = line
        .trim()
        .match(
          /^<(?:span|a)\s+id=["']([a-zA-Z0-9_-]+)["']\s*><\/(?:span|a)>$/i,
        );
      if (spanAnchorMatch) {
        pendingSpanId = spanAnchorMatch[1];
        continue;
      }

      // Skip top-level H1 (duplicates frontmatter title)
      if (/^#\s+/.test(line)) {
        pendingSpanId = null;
        continue;
      }

      const headingMatch = line.match(/^(#{2,3})\s+(.+?)\s*#*\s*$/);
      if (headingMatch) {
        flush();
        const { heading: rawTitle, customId } = parseHeadingWithCustomId(
          headingMatch[2],
        );
        currentHeading = rawTitle
          .replace(/`([^`]+)`/g, '$1')
          .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
          .replace(/\*\*([^*]+)\*\*/g, '$1')
          .replace(/\*([^*]+)\*/g, '$1')
          .trim();
        currentAnchor = uniqueAnchor(currentHeading, customId ?? pendingSpanId);
        pendingSpanId = null;
        continue;
      }

      if (line.trim() !== '') {
        pendingSpanId = null;
      }
    }

    buffer.push(line);
  }

  flush();
  return sections;
}

/**
 * Converts a parsed HelpTopic into a compact, client-searchable index entry.
 */
export function buildTopicSearchIndexEntry(
  topic: HelpTopic,
): HelpSearchIndexEntry {
  const fields: HelpSearchIndexField[] = [];

  if (topic.fields) {
    for (const [key, val] of Object.entries(topic.fields)) {
      if (typeof val === 'string') {
        fields.push({ k: key, t: key, s: val });
      } else if (val && typeof val === 'object') {
        fields.push({
          k: key,
          t: val.title || key,
          s: val.summary || '',
        });
      }
    }
  }

  return {
    slug: topic.id,
    title: topic.title,
    category: topic.category || 'Miscellaneous',
    description: topic.description || '',
    tags: topic.tags || [],
    routes: topic.routes || [],
    fields,
    sections: extractSearchSections(topic.content),
  };
}
