'use client';

import React from 'react';
import { splitHighlightParts } from './help-search';

interface HighlightedTextProps {
  text: string;
  tokens: string[];
}

export function HighlightedText({ text, tokens }: HighlightedTextProps) {
  const parts = splitHighlightParts(text, tokens);
  return (
    <>
      {parts.map((part, idx) =>
        part.highlight ? (
          <mark
            key={idx}
            className="bg-[var(--accent)]/20 text-[var(--text-primary)] rounded-xs px-0.5 font-semibold"
          >
            {part.text}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part.text}</React.Fragment>
        ),
      )}
    </>
  );
}
