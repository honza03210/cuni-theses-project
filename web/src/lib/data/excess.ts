import { POST_FROM } from './answers';
import { filterMask, GRADE_ALL, MIN_CELL_N } from './select';
import type { Filters, Theses, WordCube } from './types';

export const BASELINE_YEARS = 5;   // default baseline length
/** Smoothing for log ratios: 0.1 % of theses */
export const EPS = 0.001;

export interface WordContext {
  yearMin: number;
  yearMax: number;
  facs: number[];
  /** cells[fi][yi]: cube cell indices for selected faculty fi (position in facs), year yearMin+yi */
  cells: number[][][];
  /** denom[fi][yi]: usable theses in that faculty/year matching the filters and the cube's language */
  denom: number[][];
  /** total denominator per year (all selected faculties) */
  total: number[];
  /** theses using word wi in year yearMin+yi, all selected faculties: [wi * years + yi] */
  yearCounts: Uint32Array;
}

/** Cube cell layout, mirrored from pipeline/build.py */
export function cellIndex(cube: WordCube, t: Theses, fac: number, year: number, ai: number, gender = 0): number {
  const m = cube.meta;
  const base = m.faculties * m.preYears;
  const g = gender * (base + m.faculties * m.postYears * m.aiValues);
  if (year < t.meta.aiYear) return g + fac * m.preYears + (year - t.meta.yearMin);
  return g + base + (fac * m.postYears + (year - t.meta.aiYear)) * m.aiValues + ai;
}

export function buildWordContext(t: Theses, cube: WordCube, f: Filters, aiOn: boolean): WordContext {
  const { yearMin, yearMax, aiYear } = t.meta;
  const ny = yearMax - yearMin + 1;
  // Denominators cover every year (the baseline may precede the selected range)
  // the word data has no grade split, so the grade filter does not apply here
  const mask = filterMask(t, { ...f, yearFrom: yearMin, yearTo: yearMax, langs: [cube.langIndex], grades: GRADE_ALL });
  const pos = new Map(f.fac.map((fac, i) => [fac, i]));
  const denom = f.fac.map(() => new Array<number>(ny).fill(0));
  for (let i = 0; i < t.n; i++) {
    if (!mask[i] || !t.usable[i]) continue;
    const fi = pos.get(t.fac[i]);
    if (fi !== undefined) denom[fi][t.year[i]]++;
  }
  const aiList = aiOn ? f.ai : [0, 1, 2, 3, 4];
  const gList = (cube.meta.genders ?? 1) > 1 ? f.genders : [0];
  const cells = f.fac.map((fac) => {
    const perYear: number[][] = [];
    for (let yi = 0; yi < ny; yi++) {
      const year = yearMin + yi;
      perYear.push(gList.flatMap((g) => year < aiYear ? [cellIndex(cube, t, fac, year, 0, g)]
                                                     : aiList.map((a) => cellIndex(cube, t, fac, year, a, g))));
    }
    return perYear;
  });
  const total = new Array<number>(ny).fill(0);
  for (const d of denom) for (let yi = 0; yi < ny; yi++) total[yi] += d[yi];
  const flat = total.map((_, yi) => cells.flatMap((perYear) => perYear[yi]));
  const yearCounts = new Uint32Array(cube.meta.words.length * ny);
  for (let wi = 0; wi < cube.meta.words.length; wi++) {
    const row = wi * cube.meta.cells;
    for (let yi = 0; yi < ny; yi++) {
      let s = 0;
      for (const c of flat[yi]) s += cube.counts[row + c];
      yearCounts[wi * ny + yi] = s;
    }
  }
  return { yearMin, yearMax, facs: f.fac, cells, denom, total, yearCounts };
}

/** Number of theses using word `wi` (≥ 2×) per selected faculty and year: [fi][yi] */
export function wordCounts(cube: WordCube, ctx: WordContext, wi: number): number[][] {
  const row = wi * cube.meta.cells;
  return ctx.cells.map((perYear) => perYear.map((cs) => {
    let s = 0;
    for (const c of cs) s += cube.counts[row + c];
    return s;
  }));
}

export interface LinearFit { slope: number; intercept: number }

export function fitLine(xs: number[], ys: number[]): LinearFit | null {
  const n = xs.length;
  if (n < 2) return null;
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; }
  const mx = sx / n, my = sy / n;
  let sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
  const slope = sxx === 0 ? 0 : sxy / sxx;
  return { slope, intercept: my - slope * mx };
}

export interface WordScore {
  word: string;
  wi: number;
  observed: number;   // pooled share of theses over the target years
  expected: number;   // trend extrapolated to the target years (thesis-weighted)
  score: number;      // log2((observed+eps)/(expected+eps)): relative change
  gap: number;        // observed - expected: absolute change in share of theses
  docs: number;       // theses using it in the target years
  fit: LinearFit;
}

export interface Comparison {
  from: number;       // first target year
  to: number;         // last target year (from === to: a single year)
  base: number;       // number of baseline years (see baselineSpan)
}

/** First and last baseline year: the `base` years right before `from`, but never later than 2022,
 *  so years written with ChatGPT around are always compared with the trend from before it. */
export function baselineSpan(c: Pick<Comparison, 'from' | 'base'>): [number, number] {
  const last = Math.min(c.from, POST_FROM) - 1;
  return [last - c.base + 1, last];
}

export const BASE_MIN = 3;

/** Tokens that are not vocabulary: single letters, link and citation debris. */
const NOISE = new Set(['http', 'https', 'www', 'doi', 'isbn', 'issn', 'vyd', 'rozš', 'et', 'al', 'pp', 'tab', 'obr']);
export const isNoise = (w: string) => w.length < 2 || NOISE.has(w);
export const BASE_MAX = 8;

export interface ScoreResult {
  from: number;
  to: number;
  baseline: number[];          // years used for the fit
  targetTotal: number;         // theses in the target years
  scores: WordScore[];         // all words passing the min-frequency filter
  reason?: 'too-early' | 'no-target' | 'thin-baseline';
}

/** Score every word: its pooled share over the target years [from, to] against the
 *  linear trend fitted on the baseline years (baselineSpan), extrapolated to each target
 *  year and weighted by that year's thesis count. */
export function scoreWords(cube: WordCube, ctx: WordContext, cmp: Comparison, minFreq: number): ScoreResult {
  const { from, to } = cmp;
  const [b0, b1] = baselineSpan(cmp);
  const baseline: number[] = [];
  for (let y = b0; y <= b1; y++) {
    if (y >= ctx.yearMin && ctx.total[y - ctx.yearMin] > 0) baseline.push(y);
  }
  const targets: number[] = [];
  for (let y = from; y <= to; y++) if (y <= ctx.yearMax && ctx.total[y - ctx.yearMin] > 0) targets.push(y);
  const tTot = targets.map((y) => ctx.total[y - ctx.yearMin]);
  const targetTotal = tTot.reduce((a, b) => a + b, 0);
  const res: ScoreResult = { from, to, baseline, targetTotal, scores: [] };
  if (b0 < ctx.yearMin) { res.reason = 'too-early'; return res; }
  if (!targetTotal) { res.reason = 'no-target'; return res; }
  if (baseline.length < BASE_MIN) { res.reason = 'thin-baseline'; return res; }

  const denB = baseline.map((y) => ctx.total[y - ctx.yearMin]);
  const nb = baseline.length;
  const ny = ctx.total.length;
  const shares = new Array<number>(nb);
  for (let wi = 0; wi < cube.meta.words.length; wi++) {
    if (isNoise(cube.meta.words[wi])) continue;
    const row = wi * ny - ctx.yearMin;
    for (let k = 0; k < nb; k++) shares[k] = ctx.yearCounts[row + baseline[k]] / denB[k];
    const fit = fitLine(baseline, shares);
    if (!fit) continue;
    let docs = 0, expDocs = 0;
    for (let k = 0; k < targets.length; k++) {
      docs += ctx.yearCounts[row + targets[k]];
      expDocs += Math.max(0, fit.intercept + fit.slope * targets[k]) * tTot[k];
    }
    const observed = docs / targetTotal;
    const expected = expDocs / targetTotal;
    if (Math.max(observed, expected) < minFreq) continue;
    const score = Math.log2((observed + EPS) / (expected + EPS));
    res.scores.push({ word: cube.meta.words[wi], wi, observed, expected, score, gap: observed - expected, docs, fit });
  }
  return res;
}

/** A word is clearly off its trend when it misses it by ≥ 5 pp of theses and by ≥ 4 standard errors.
 *  With both, ordinary years count close to zero in every language and even in a small faculty. */
const OFF_GAP = 0.05;
const OFF_Z = 4;

/** The trend fitted on the years [b0, b1] and extrapolated to year index `ti`, as weights: the expected
 *  share is Σ w[k] · share[years[k]], and p(1−p) · spread is the variance of observed − expected.
 *  null = the year or its baseline has too few theses. */
function trendWeights(ctx: WordContext, ti: number, b0: number, b1: number): { years: number[]; w: number[]; spread: number } | null {
  if (ctx.total[ti] < MIN_CELL_N || b0 < ctx.yearMin) return null;
  const years: number[] = [];
  for (let y = b0; y <= b1; y++) if (ctx.total[y - ctx.yearMin] >= MIN_CELL_N) years.push(y - ctx.yearMin);
  if (years.length < BASE_MIN) return null;
  const mean = years.reduce((a, b) => a + b, 0) / years.length;
  const sxx = years.reduce((a, b) => a + (b - mean) ** 2, 0);
  const w = years.map((b) => 1 / years.length + ((b - mean) * (ti - mean)) / sxx);
  return { years, w, spread: 1 / ctx.total[ti] + years.reduce((a, b, k) => a + w[k] ** 2 / ctx.total[b], 0) };
}

export interface TrendGaps {
  /** tracked words without noise (cube word indices), one row of `gaps` each */
  words: number[];
  /** observed − expected share of theses: [row * years + yi], NaN where there is no trend */
  gaps: Float32Array;
  /** per year: where 99 % of words landed before ChatGPT when the trend was extended equally far;
   *  wider where the year has fewer theses than those years had */
  range: ([number, number] | null)[];
}

/** Every word's distance from its own trend in every year, with the range that is usual for it.
 *  Years after 2022 are extrapolated further and further, so their usual range widens too. */
export function trendGaps(cube: WordCube, ctx: WordContext, base: number): TrendGaps {
  const ny = ctx.total.length;
  const words = cube.meta.words.flatMap((w, wi) => (isNoise(w) ? [] : [wi]));
  // shares, one block per year: this runs for some 60 (year, distance) pairs on every filter change
  const share = new Float32Array(words.length * ny);
  for (let yi = 0; yi < ny; yi++) {
    if (!ctx.total[yi]) continue;
    const at = yi * words.length;
    for (let r = 0; r < words.length; r++) share[at + r] = ctx.yearCounts[words[r] * ny + yi] / ctx.total[yi];
  }
  const gapsAt = (ti: number, b0: number, b1: number) => {
    const t = trendWeights(ctx, ti, b0, b1);
    if (!t) return null;
    const expected = new Float32Array(words.length);
    t.years.forEach((yi, k) => {
      const at = yi * words.length, w = t.w[k];
      for (let r = 0; r < expected.length; r++) expected[r] += w * share[at + r];
    });
    const out = new Float32Array(words.length), at = ti * words.length;
    for (let r = 0; r < out.length; r++) out[r] = share[at + r] - Math.max(0, expected[r]);
    return { spread: t.spread, gaps: out };
  };
  const usual = new Map<number, { lo: number; hi: number; spread: number } | null>();
  const usualRange = (ahead: number) => {
    if (!usual.has(ahead)) {
      // the middle 99 %, read from a histogram (0.02 pp bins) instead of sorting ~100,000 values
      const BINS = 10000, bins = new Uint32Array(BINS + 1);
      let runs = 0, spread = 0;
      for (let y = ctx.yearMin; y < POST_FROM && y <= ctx.yearMax; y++) {
        const g = gapsAt(y - ctx.yearMin, y - ahead - base + 1, y - ahead);
        if (!g) continue;
        runs++;
        spread += g.spread;
        for (let r = 0; r < g.gaps.length; r++) bins[Math.round(((Math.max(-1, Math.min(1, g.gaps[r])) + 1) / 2) * BINS)]++;
      }
      const tail = runs * words.length * 0.005;
      const edge = (from: number, step: 1 | -1) => {
        let i = from;
        for (let n = bins[i]; n <= tail; n += bins[i]) i += step;
        return (i / BINS) * 2 - 1;
      };
      usual.set(ahead, runs && words.length ? { lo: edge(0, 1), hi: edge(BINS, -1), spread: spread / runs } : null);
    }
    return usual.get(ahead)!;
  };
  const gaps = new Float32Array(words.length * ny).fill(NaN);
  const range = ctx.total.map((_, ti): [number, number] | null => {
    const year = ctx.yearMin + ti;
    const [b0, b1] = baselineSpan({ from: year, base });
    const g = gapsAt(ti, b0, b1);
    if (!g) return null;
    g.gaps.forEach((v, r) => (gaps[r * ny + ti] = v));
    const u = usualRange(year - b1);
    if (!u) return null;
    const k = Math.max(1, Math.sqrt(g.spread / u.spread));
    return [u.lo * k, u.hi * k];
  });
  return { words, gaps, range };
}

export interface OffTrend { year: number; up: number; down: number }

/** For every year: how many tracked words are clearly above / below their trend (baselineSpan).
 *  null = the year or its baseline has too few theses. */
export function offTrend(cube: WordCube, ctx: WordContext, base: number): (OffTrend | null)[] {
  const ny = ctx.total.length;
  const keep = cube.meta.words.map((w) => !isNoise(w));
  return ctx.total.map((nT, ti) => {
    const year = ctx.yearMin + ti;
    const [b0, b1] = baselineSpan({ from: year, base });
    const t = trendWeights(ctx, ti, b0, b1);
    if (!t) return null;
    const { years: bi, w, spread } = t;
    const nAll = nT + bi.reduce((a, b) => a + ctx.total[b], 0);
    let up = 0, down = 0;
    for (let wi = 0; wi < keep.length; wi++) {
      if (!keep[wi]) continue;
      const row = wi * ny;
      let expected = 0, docs = ctx.yearCounts[row + ti];
      const observed = docs / nT;
      for (let k = 0; k < bi.length; k++) {
        const c = ctx.yearCounts[row + bi[k]];
        docs += c;
        expected += (w[k] * c) / ctx.total[bi[k]];
      }
      const gap = observed - Math.max(0, expected);
      if (Math.abs(gap) < OFF_GAP) continue;
      const p = docs / nAll;
      if (gap * gap < OFF_Z ** 2 * p * (1 - p) * spread) continue;
      if (gap > 0) up++; else down++;
    }
    return { year, up, down };
  });
}

/** Keep a comparison valid: from <= to inside the data, baseline of BASE_MIN..BASE_MAX
 *  years that fits inside the data. */
export function clampComparison(c: Comparison, yearMin: number, yearMax: number): Comparison {
  const from = Math.max(yearMin + BASE_MIN, Math.min(yearMax, Math.round(c.from)));
  const to = Math.max(from, Math.min(yearMax, Math.round(c.to)));
  const base = Math.max(BASE_MIN, Math.min(BASE_MAX, Math.round(c.base), Math.min(from, POST_FROM) - yearMin));
  return { from, to, base };
}

/** How words are ranked and sized:
 *  'gap'   - absolute change in share of theses (percentage points): favours widely used words
 *            whose use grew a lot (e.g. klíčový 49 % → 67 %);
 *  'ratio' - relative change (observed ÷ expected): surfaces rare words that exploded. */
export type RankMode = 'gap' | 'ratio';

export const rankValue = (s: WordScore, mode: RankMode) => (mode === 'gap' ? s.gap : s.score);

/** Minimum change for a word to count as a mover: 0.2 pp of theses, or a 1.11× ratio. */
const MIN_MOVE: Record<RankMode, number> = { gap: 0.002, ratio: 0.15 };

export function topMovers(scores: WordScore[], n: number, mode: RankMode = 'gap') {
  const v = (s: WordScore) => rankValue(s, mode);
  const min = MIN_MOVE[mode];
  const rising = scores.filter((s) => v(s) >= min).sort((a, b) => v(b) - v(a)).slice(0, n);
  const falling = scores.filter((s) => v(s) <= -min).sort((a, b) => v(a) - v(b)).slice(0, n);
  return { rising, falling };
}

/** 5-step magnitude ramp: thresholds at quantiles of |score| of the shown words,
 *  so the steps always spread across what is on screen. Returns 5 lower bounds. */
export function rampFor(scores: number[]): number[] {
  const a = scores.map(Math.abs).sort((x, y) => x - y);
  if (!a.length) return [0, 0, 0, 0, 0];
  const q = (p: number) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
  return [a[0], q(0.4), q(0.65), q(0.85), q(0.96)];
}
export function rampStep(score: number, ramp: number[]): number {
  const a = Math.abs(score);
  let s = 0;
  for (let i = 0; i < ramp.length; i++) if (a >= ramp[i]) s = i;
  return s;
}
