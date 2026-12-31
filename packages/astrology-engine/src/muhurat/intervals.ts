/** Half-open UTC intervals [start, end) in epoch ms, kept sorted and disjoint. */
export interface Span {
  start: number;
  end: number;
}

/** Sort, drop empties and merge overlapping or touching spans. */
export function normalize(spans: Span[]): Span[] {
  const sorted = spans.filter((s) => s.end > s.start).sort((a, b) => a.start - b.start);
  const out: Span[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else out.push({ start: s.start, end: s.end });
  }
  return out;
}

export function intersect(a: Span[], b: Span[]): Span[] {
  const A = normalize(a);
  const B = normalize(b);
  const out: Span[] = [];
  let i = 0;
  let j = 0;
  while (i < A.length && j < B.length) {
    const x = A[i]!;
    const y = B[j]!;
    const start = Math.max(x.start, y.start);
    const end = Math.min(x.end, y.end);
    if (end > start) out.push({ start, end });
    if (x.end < y.end) i++;
    else j++;
  }
  return out;
}

export function subtract(a: Span[], b: Span[]): Span[] {
  const B = normalize(b);
  const out: Span[] = [];
  for (const s of normalize(a)) {
    let cursor = s.start;
    for (const cut of B) {
      if (cut.end <= cursor || cut.start >= s.end) continue;
      if (cut.start > cursor) out.push({ start: cursor, end: cut.start });
      cursor = Math.max(cursor, cut.end);
      if (cursor >= s.end) break;
    }
    if (cursor < s.end) out.push({ start: cursor, end: s.end });
  }
  return out;
}

/** Split spans at every boundary instant that falls strictly inside them. */
export function splitAt(spans: Span[], boundaries: number[]): Span[] {
  const cuts = [...new Set(boundaries)].sort((x, y) => x - y);
  const out: Span[] = [];
  for (const s of spans) {
    let start = s.start;
    for (const c of cuts) {
      if (c <= start) continue;
      if (c >= s.end) break;
      out.push({ start, end: c });
      start = c;
    }
    out.push({ start, end: s.end });
  }
  return out;
}

export function contains(span: Span, t: number): boolean {
  return span.start <= t && t < span.end;
}
