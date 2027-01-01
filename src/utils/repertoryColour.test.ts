import { describe, expect, it } from 'vitest';
import css from '../components/repertoryColour.css?raw';
import { repertoryGradeClass } from './repertoryColour';

function readThemeTokens(selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const block = css.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([\\s\\S]*?)\\n\\}`))?.[1] ?? '';
  return Object.fromEntries(
    [...block.matchAll(/--rep-([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => [m[1], m[2].toLowerCase()]),
  );
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
  const linear = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(a: string | undefined, b: string | undefined): number {
  if (!a || !b) return 0;
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

function failedPairs(tokens: Record<string, string>, pairs: [string, string][], minimum: number) {
  return pairs
    .map(([fg, bg]) => ({ fg, bg, ratio: Number(contrast(tokens[fg], tokens[bg]).toFixed(2)) }))
    .filter((pair) => pair.ratio < minimum);
}

const light = readThemeTokens('.rep-screen');
const dark = readThemeTokens('.dark .rep-screen');

const textPairs: [string, string][] = [
  ['action-ink', 'action-bg'],
  ['action-ink', 'action-bg-hover'],
  ['strong', 'surface'],
  ['strong', 'soft-top'],
  ['strong', 'soft-bottom'],
  ['body', 'surface'],
  ['body', 'sky-wash'],
  ['body', 'sand-wash'],
  ['muted', 'surface'],
  ['muted', 'soft'],
  ['muted', 'sky-wash'],
  ['muted', 'sky-wash-2'],
  ['muted', 'sky-count'],
  ['muted', 'sand-wash'],
  ['muted', 'sand-wash-2'],
  ['sky-deep-ink', 'sky-deep'],
  ['sky-deep-ink', 'sky-deep-hover'],
  ['grade-1-ink', 'grade-1-bg'],
  ['grade-2-ink', 'grade-2-bg'],
  ['grade-3-ink', 'grade-3-bg'],
  ['grade-4-ink', 'grade-4-bg'],
  ['table-head-ink', 'table-head'],
  ['table-head-ink', 'table-head-2'],
  ['table-head-muted', 'table-head'],
  ['table-head-muted', 'table-head-2'],
  ['disabled-ink', 'disabled-bg'],
];

describe('repertory colour palette', () => {
  it('has both light and dark token blocks', () => {
    expect(Object.keys(light).length).toBeGreaterThan(25);
    expect(Object.keys(dark).length).toBeGreaterThan(25);
  });

  it('meets WCAG AA text contrast in light mode', () => {
    const pairs: [string, string][] = [
      ...textPairs,
      ['success-ink', 'success-bg'],
      ['danger-ink', 'danger-bg'],
    ];
    expect(failedPairs(light, pairs, 4.5)).toEqual([]);
  });

  it('meets WCAG AA text contrast in dark mode', () => {
    const pairs: [string, string][] = [
      ...textPairs,
      ['success-ink', 'soft'],
      ['success-ink', 'sand-wash'],
      ['danger-ink', 'soft'],
      ['danger-ink', 'sky-wash'],
    ];
    expect(failedPairs(dark, pairs, 4.5)).toEqual([]);
  });

  it('keeps interactive borders and sky icons at least 3:1 against their surfaces', () => {
    for (const tokens of [light, dark]) {
      expect(failedPairs(tokens, [['sky-line-strong', 'surface'], ['sky-line-strong', 'sky-wash'], ['icon-sky', 'surface'], ['icon-sky', 'sky-wash']], 3)).toEqual([]);
    }
  });
});

describe('repertoryGradeClass', () => {
  it('maps Kent grade intensity to the four colour tones', () => {
    expect(repertoryGradeClass(4)).toBe('rep-grade-4');
    expect(repertoryGradeClass(5)).toBe('rep-grade-4');
    expect(repertoryGradeClass(3)).toBe('rep-grade-3');
    expect(repertoryGradeClass(2)).toBe('rep-grade-2');
    expect(repertoryGradeClass(1)).toBe('rep-grade-1');
    expect(repertoryGradeClass(0)).toBe('rep-grade-1');
    expect(repertoryGradeClass(-1)).toBe('rep-grade-1');
    expect(repertoryGradeClass(Number.NaN)).toBe('rep-grade-1');
  });
});
