export type WikiTextSegment =
  | { type: 'text'; value: string }
  | { type: 'link'; target: string; display: string };

const WIKILINK_RE = /\[\[([^[\]]+?)\]\]/g;

export function parseWikiLinks(text: string): WikiTextSegment[] {
  if (!text) return [];
  const segments: WikiTextSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(WIKILINK_RE)) {
    const matchIndex = match.index ?? 0;
    if (matchIndex > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, matchIndex) });
    }

    const rawInner = (match[1] ?? '').trim();
    const pipeIdx = rawInner.indexOf('|');
    const target = (pipeIdx >= 0 ? rawInner.slice(0, pipeIdx) : rawInner).trim();
    const display = (pipeIdx >= 0 ? rawInner.slice(pipeIdx + 1) : rawInner).trim();
    if (rawInner && target) {
      segments.push({
        type: 'link',
        target,
        display: display || target,
      });
    } else {
      segments.push({ type: 'text', value: match[0] });
    }

    lastIndex = matchIndex + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return segments;
}

export function extractWikiLinkTargets(text: string): string[] {
  const seen = new Set<string>();
  const targets: string[] = [];
  for (const seg of parseWikiLinks(text)) {
    if (seg.type === 'link') {
      const key = seg.target.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        targets.push(seg.target);
      }
    }
  }
  return targets;
}
