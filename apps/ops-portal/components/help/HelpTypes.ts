export interface HelpFieldDefinition {
  title?: string;
  summary: string;
}

export interface HelpTopicMetadata {
  id: string;
  title: string;
  category?: string;
  description?: string;
  order?: number;
  routes?: string[];
  resource?: string;
  action?: string;
  tags?: string[];
  fields?: Record<string, HelpFieldDefinition | string>;
  related?: string[];
}

export interface HelpTopic extends HelpTopicMetadata {
  content: string;
  filePath?: string;
}

export interface HelpContextResponse {
  topic: HelpTopic | null;
  matchedRoute?: string;
  relatedTopics: Array<{ id: string; title: string; category?: string }>;
}

export interface HelpTopicSummary {
  id: string;
  title: string;
  category: string;
  description?: string;
  order: number;
  routes: string[];
  tags: string[];
}

export interface HelpSearchResult {
  id: string;
  title: string;
  category: string;
  snippet: string;
  score: number;
}

export interface HelpSearchIndexField {
  k: string;
  t: string;
  s: string;
}

export interface HelpSearchIndexSection {
  h: string;
  a: string;
  c: string;
}

export interface HelpSearchIndexEntry {
  slug: string;
  title: string;
  category: string;
  description: string;
  tags: string[];
  routes: string[];
  fields: HelpSearchIndexField[];
  sections: HelpSearchIndexSection[];
}

export type HelpSearchMatchKind = 'doc' | 'section' | 'field' | 'route';

export interface HelpClientSearchResult {
  slug: string;
  anchor: string;
  title: string;
  category: string;
  matchKind: HelpSearchMatchKind;
  matchLabel: string;
  snippet: string;
  score: number;
  isCurrentRoute: boolean;
  tokens: string[];
}
