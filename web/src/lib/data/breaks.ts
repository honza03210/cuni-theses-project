import { POST_FROM } from './answers';
import type { Point } from './aggregate';
import { baselineSpan } from './excess';

export interface BreakYear {
  year: number;
  expected: number;   // trend of 2018–2022 extended to this year
  usual: number;      // the furthest the measure ever missed its trend before ChatGPT, looking equally far ahead
}

export interface MetricBreak {
  /** the trend line over its own baseline years, then every later year */
  fit: { year: number; expected: number }[];
  after: BreakYear[];
  /** miss in `year` as a multiple of the usual miss: beyond ±1 the measure left its trend */
  score: number;
  year: number;
  observed: number;
  expected: number;
}

const BASE = 5;
/** fewer earlier forecasts than this say little about what is usual */
const MIN_RUNS = 5;

/** Does a yearly series break from its trend after ChatGPT? The trend is fitted on 2018–2022 and extended; the
 *  miss is judged against how far off the same kind of forecast was in earlier years. null = not enough years. */
export function metricBreak(points: Point[], year: number, yearMax: number): MetricBreak | null {
  const by = new Map(points.map((p) => [p.year, p]));
  const forecast = (target: number, last: number) => {
    const xs = Array.from({ length: BASE }, (_, i) => last - BASE + 1 + i);
    if (xs.some((x) => !by.has(x))) return null;
    const mean = xs.reduce((a, b) => a + b, 0) / BASE, sxx = xs.reduce((a, b) => a + (b - mean) ** 2, 0);
    const w = xs.map((x) => 1 / BASE + ((x - mean) * (target - mean)) / sxx);
    // squared standard error of observed − expected, for years with few theses
    const se2 = (y: number) => { const p = by.get(y); return p ? ((p.hi - p.lo) / 3.92) ** 2 : NaN; };
    return { expected: w.reduce((a, b, k) => a + b * by.get(xs[k])!.mean, 0), var: se2(target) + w.reduce((a, b, k) => a + b * b * se2(xs[k]), 0) };
  };
  const [, last] = baselineSpan({ from: POST_FROM, base: BASE });
  const usualMiss = (ahead: number, variance: number) => {
    let max = 0, runs = 0, v = 0;
    for (const p of points) {
      const f = p.year <= last ? forecast(p.year, p.year - ahead) : null;
      if (!f) continue;
      runs++; v += f.var;
      max = Math.max(max, Math.abs(p.mean - f.expected));
    }
    // a year with fewer theses than those had is noisier, so it may miss by more
    return runs < MIN_RUNS || !max ? null : max * Math.max(1, Math.sqrt(variance / (v / runs)) || 1);
  };
  const after: BreakYear[] = [];
  for (let y = last + 1; y <= yearMax; y++) {
    const f = forecast(y, last), usual = f && usualMiss(y - last, f.var);
    if (f && usual) after.push({ year: y, expected: f.expected, usual });
  }
  const at = after.find((a) => a.year === year), observed = by.get(year)?.mean;
  if (!at || observed === undefined) return null;
  const fit = [];
  for (let y = last - BASE + 1; y <= after[after.length - 1].year; y++) fit.push({ year: y, expected: forecast(y, last)!.expected });
  return { fit, after, year, observed, expected: at.expected, score: (observed - at.expected) / at.usual };
}
