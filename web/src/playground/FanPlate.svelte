<script lang="ts">
  import { scaleLinear } from 'd3';
  import { CHATGPT_X, yearTicks } from '../lib/chart';
  import { BASELINE_YEARS, buildWordContext, trendGaps } from '../lib/data/excess';
  import { loadGlosses, loadWordCube } from '../lib/data/load';
  import { AI_ALL, GENDER_ALL, GRADE_ALL } from '../lib/data/select';
  import type { Theses, WordCube } from '../lib/data/types';
  import { app } from '../lib/state/app.svelte';
  import { L } from '../lib/locale.svelte';
  import Plate from '../lib/ui/Plate.svelte';
  import Tooltip from '../lib/ui/Tooltip.svelte';

  /** Every tracked word as one line: its distance from its own trend. Grey inside the range that was
   *  usual before ChatGPT, coloured outside it. Lines are drawn on canvas, everything else is SVG. */
  interface Props { t: Theses }
  let { t }: Props = $props();

  const LANGS = ['cs', 'en'];
  const q = new URLSearchParams(location.search);
  let lang = $state(q.get('wl') === 'en' ? 'en' : 'cs');
  let pinned = $state<string | null>(q.get('w'));
  $effect(() => {
    const u = new URL(location.href);
    if (lang === 'en') u.searchParams.set('wl', lang); else u.searchParams.delete('wl');
    if (pinned) u.searchParams.set('w', pinned); else u.searchParams.delete('w');
    history.replaceState(null, '', u);
  });

  let cube = $state.raw<WordCube | null>(null);
  let failed = $state(false);
  $effect(() => {
    const l = lang;
    failed = false;
    loadWordCube(l, t.meta.langs.indexOf(l), true)
      .then((c) => { if (l === lang) cube = c; })
      .catch((e) => { console.error(e); if (l === lang) failed = true; });
  });
  let glosses = $state.raw<Record<string, string>>({});
  $effect(() => { if (app.locale === 'en') loadGlosses().then((g) => (glosses = g)).catch(() => {}); });
  const gloss = (w: string) => (app.locale === 'en' && lang === 'cs' ? glosses[w] : undefined);

  const yearMin = $derived(t.meta.yearMin), yearMax = $derived(t.meta.yearMax);
  const data = $derived.by(() => {
    if (!cube) return null;
    const ctx = buildWordContext(t, cube, { fac: t.meta.faculties.map((_, i) => i), yearFrom: yearMin, yearTo: yearMax,
      langs: [cube.langIndex], ai: [...AI_ALL], genders: [...GENDER_ALL], grades: [...GRADE_ALL] }, false);
    const g = trendGaps(cube, ctx, BASELINE_YEARS);
    const names = g.words.map((wi) => cube!.meta.words[wi]);
    return { ...g, names, ctx, row: new Map(names.map((w, r) => [w, r])), first: g.range.findIndex(Boolean) };
  });
  const ny = $derived(yearMax - yearMin + 1);
  const gap = (r: number, yi: number) => data!.gaps[r * ny + yi];
  const outside = (r: number, yi: number) => {
    const b = data!.range[yi], v = gap(r, yi);
    return !b || !(v < b[0] || v > b[1]) ? 0 : v > 0 ? 1 : -1;
  };

  let width = $state(0);
  const narrow = $derived(width < 640);
  const height = $derived(narrow ? 440 : 600);
  const m = $derived({ top: 16, right: narrow ? 92 : 132, bottom: 26, left: narrow ? 30 : 40 });
  const iw = $derived(Math.max(10, width - m.left - m.right));
  const ih = $derived(height - m.top - m.bottom);
  const x = $derived(scaleLinear().domain([yearMin + (data?.first ?? 0), yearMax]).range([0, iw]));
  const y = $derived.by(() => {
    let lo = 0, hi = 0;
    if (data) for (const v of data.gaps) { if (v < lo) lo = v; if (v > hi) hi = v; }
    return scaleLinear().domain([lo * 1.03, hi * 1.03]).range([ih, 0]);
  });
  const yTicks = $derived(y.ticks(7).filter((v) => v !== 0));
  const xTicks = $derived(yearTicks(yearMin + (data?.first ?? 0), yearMax, iw, 40));
  const pp = (v: number, d = 0) => L.f.signed(v * 100, d);

  // the usual range around the trend: its two edges, and the shape between them
  const edges = $derived.by(() => {
    const pts = (data?.range ?? []).flatMap((r, yi) => (r ? [{ X: x(yearMin + yi), a: y(r[1]), b: y(r[0]) }] : []));
    return { top: pts.map((p) => `${p.X},${p.a}`).join('L'), bottom: pts.map((p) => `${p.X},${p.b}`).reverse().join('L') };
  });
  const cone = $derived(`M${edges.top}L${edges.bottom}Z`);

  let canvas = $state<HTMLCanvasElement>();
  let scheme = $state(0); // bumped when the colour scheme flips, so the canvas re-reads the tokens
  $effect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const on = () => scheme++;
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  });
  $effect(() => {
    void scheme;
    const c = canvas?.getContext('2d');
    if (!c || !canvas || !data || !width) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    c.setTransform(dpr, 0, 0, dpr, m.left * dpr, m.top * dpr);
    c.clearRect(-m.left, -m.top, width, height);
    c.lineJoin = 'round';
    const css = getComputedStyle(canvas);
    // plain values for the hot loops
    const { gaps, range, first } = data, rows = data.names.length, n = ny;
    const xs = range.map((_, yi) => x(yearMin + yi));
    const y0 = y(0), perUnit = y(1) - y0;
    const beyond = (v: number, yi: number, side: number) => { const b = range[yi]; return !!b && (side > 0 ? v > b[1] : v < b[0]); };
    const draw = (token: string, alpha: number, lw: number, side: 0 | 1 | -1) => {
      c.strokeStyle = css.getPropertyValue(token);
      c.lineWidth = lw;
      c.globalAlpha = alpha;
      // one stroke per word for the complete years, then a dotted step into the incomplete last one
      for (const [from, to] of [[first, n - 2], [n - 2, n - 1]]) {
        const partial = to === n - 1;
        c.setLineDash(partial ? [2, 3] : []);
        for (let r = 0; r < rows; r++) {
          let show = !side, pen = false;
          for (let yi = from; yi <= to && !show; yi++) show = beyond(gaps[r * n + yi], yi, side);
          if (!show) continue;
          if (partial) c.lineDashOffset = (r * 1.7) % 5; // or the dots of all words line up into stripes
          c.beginPath();
          for (let yi = from; yi <= to; yi++) {
            const v = gaps[r * n + yi];
            if (Number.isNaN(v)) pen = false;
            else if (pen) c.lineTo(xs[yi], y0 + v * perUnit);
            else { c.moveTo(xs[yi], y0 + v * perUnit); pen = true; }
          }
          c.stroke();
        }
      }
    };
    draw('--ink-3', 0.1, 0.6, 0);
    // the same lines again in colour, clipped to beyond the usual range: colour starts where a line leaves it
    for (const [side, edge, rim, token] of [[1, edges.top, -m.top, '--rise'], [-1, edges.bottom, ih + m.bottom, '--fall']] as const) {
      c.save();
      c.clip(new Path2D(`M${edge}V${rim}H${side > 0 ? xs[first] : iw}Z`));
      draw(token, 0.5, 0.85, side);
      c.restore();
    }
  });

  // direct labels: the words furthest out in the last complete year, at the end of their lines
  const lastFull = $derived(ny - 2);
  const ranked = $derived(data ? data.names.map((_, r) => r).filter((r) => outside(r, lastFull)).sort((a, b) => gap(b, lastFull) - gap(a, lastFull)) : []);
  const LABEL_H = 15;
  const endValue = (r: number) => (Number.isNaN(gap(r, ny - 1)) ? gap(r, lastFull) : gap(r, ny - 1));
  const labels = $derived.by(() => {
    if (!data) return [];
    const k = narrow ? 6 : 9;
    const up = ranked.filter((r) => gap(r, lastFull) > 0).slice(0, k), down = ranked.filter((r) => gap(r, lastFull) < 0).slice(-k);
    const out = [...new Set([...up, ...down])].map((r) => ({ r, at: y(endValue(r)), ly: 0 })).sort((a, b) => a.at - b.at);
    // push apart downwards, then back up from the bottom edge
    out.forEach((l, i) => (l.ly = Math.max(l.at, i ? out[i - 1].ly + LABEL_H : 6)));
    for (let i = out.length - 1; i >= 0; i--) out[i].ly = Math.min(out[i].ly, i === out.length - 1 ? ih - 4 : out[i + 1].ly - LABEL_H);
    return out;
  });
  // the clearest outlier before ChatGPT, if one stands well clear of the usual range
  const early = $derived.by(() => {
    if (!data) return null;
    let best: { r: number; yi: number; v: number } | null = null;
    for (let yi = data.first; yearMin + yi < 2023; yi++) {
      const b = data.range[yi];
      if (!b) continue;
      for (let r = 0; r < data.names.length; r++) if (gap(r, yi) > 2.5 * b[1] && (!best || gap(r, yi) > best.v)) best = { r, yi, v: gap(r, yi) };
    }
    return best;
  });

  let hover = $state<{ r: number; yi: number; cx: number; cy: number } | null>(null);
  function nearest(e: PointerEvent | MouseEvent) {
    if (!data) return null;
    const box = (e.currentTarget as Element).getBoundingClientRect();
    const px = e.clientX - box.left, py = e.clientY - box.top;
    const f = Math.max(data.first, Math.min(ny - 1, x.invert(px) - yearMin));
    const a = Math.floor(f), b = Math.min(ny - 1, a + 1), k = f - a;
    const v = y.invert(py);
    let best = -1, bd = Infinity;
    for (let r = 0; r < data.names.length; r++) {
      const d = Math.abs(gap(r, a) * (1 - k) + (k ? gap(r, b) * k : 0) - v);
      if (d < bd) { bd = d; best = r; }
    }
    if (best < 0 || Math.abs(y(v + bd) - y(v)) > 24) return null;
    return { r: best, yi: Math.round(f), cx: e.clientX, cy: e.clientY };
  }
  function click(e: MouseEvent) {
    const n = nearest(e);
    pinned = n && data!.names[n.r] !== pinned ? data!.names[n.r] : null;
  }

  const pinRow = $derived(pinned !== null ? data?.row.get(pinned) ?? null : null);
  const marked = $derived([
    ...(pinRow === null ? [] : [{ r: pinRow, kind: 'pin' }]),
    ...(hover && hover.r !== pinRow ? [{ r: hover.r, kind: 'hover' }] : []),
  ]);
  const path = (r: number, from: number, to: number) => {
    let d = '';
    for (let yi = from; yi <= to; yi++) if (!Number.isNaN(gap(r, yi))) d += `${d ? 'L' : 'M'}${x(yearMin + yi)},${y(gap(r, yi))}`;
    return d;
  };

  let query = $state('');
  const hits = $derived.by(() => {
    const s = query.trim().toLowerCase();
    return data && s.length > 1 ? data.names.filter((w) => w.toLowerCase().startsWith(s)).slice(0, 8) : [];
  });
  function find(e: Event) {
    e.preventDefault();
    if (hits.length) { pinned = hits.find((w) => w === query.trim()) ?? hits[0]; query = ''; }
  }
  const share = (r: number, yi: number) => data!.ctx.yearCounts[data!.words[r] * ny + yi] / data!.ctx.total[yi];
  const tableRows = $derived([...ranked.slice(0, 15), ...ranked.slice(-15)].filter((r, i, a) => a.indexOf(r) === i));
</script>

<Plate id="fan" title={L.t['play.fan.title'](L.f.int(data?.names.length ?? 0))} unit={L.t['play.fan.unit']} foot={L.t['play.fan.foot']}>
  {#snippet tools()}
    <div class="seg" role="group" aria-label={L.t['filters.language']}>
      {#each LANGS as l (l)}
        <button type="button" aria-pressed={lang === l} onclick={() => { lang = l; pinned = null; hover = null; }}>{L.t[`lang.${l}` as 'lang.cs']}</button>
      {/each}
    </div>
    <form onsubmit={find}>
      <input type="search" list="fan-words" bind:value={query} placeholder={L.t['words.search']} aria-label={L.t['words.search']}
        onchange={() => { if (data?.row.has(query)) { pinned = query; query = ''; } }} />
      <datalist id="fan-words">{#each hits as w (w)}<option value={w}></option>{/each}</datalist>
    </form>
  {/snippet}
  {#snippet table()}
    {#if data}
      <table>
        <thead><tr><th scope="col">{L.t['words.col.word']}</th><th scope="col">{L.t['words.detail.expected']} {yearMin + lastFull}</th><th scope="col">{L.t['words.detail.observed']}</th><th scope="col">±</th></tr></thead>
        <tbody>
          {#each tableRows as r (r)}
            <tr><th scope="row">{data.names[r]}{#if gloss(data.names[r])}{' '}<span class="muted">{gloss(data.names[r])}</span>{/if}</th>
              <td>{L.f.pct(share(r, lastFull) - gap(r, lastFull))}</td><td>{L.f.pct(share(r, lastFull))}</td><td>{L.t['words.pp'](pp(gap(r, lastFull), 1))}</td></tr>
          {/each}
        </tbody>
      </table>
    {/if}
  {/snippet}

  <div class="chart" bind:clientWidth={width} style:min-height="{height}px">
    {#if failed}
      <p class="status">{L.t['play.error']}</p>
    {:else if !data}
      <p class="status" role="status">{L.t['play.loading']}</p>
    {:else if width > 0}
      {#key lang}
        <svg class="under" {width} {height} aria-hidden="true">
          <g transform="translate({m.left},{m.top})">
            {#each yTicks as v (v)}<line class="grid" x1="0" x2={iw} y1={y(v)} y2={y(v)} />{/each}
            <path class="cone" d={cone} />
          </g>
        </svg>
        <canvas bind:this={canvas} style:width="{width}px" style:height="{height}px" aria-hidden="true"></canvas>
      {/key}
      <svg class="over" {width} {height} role="img" aria-label={L.t['play.fan.title'](L.f.int(data.names.length))}>
        <g transform="translate({m.left},{m.top})">
          {#each yTicks as v (v)}
            <text class="tick" x="-6" y={y(v)} dy="0.32em" text-anchor="end">{pp(v)}</text>
          {/each}
          <text class="tick" x="-6" y={y(0)} dy="0.32em" text-anchor="end">0</text>
          {#each xTicks as yr (yr)}
            <text class="tick" x={x(yr)} y={ih + 18} text-anchor="middle">{yr}</text>
          {/each}
          <line class="gpt" x1={x(CHATGPT_X)} x2={x(CHATGPT_X)} y1="0" y2={ih} />
          <text class="gpt-l" x={x(CHATGPT_X) - 6} y="10" text-anchor="end">{L.t['common.chatgpt']}</text>
          <path class="cone-edge" d="M{edges.top}M{edges.bottom}" />
          <text class="cone-l" x={x(2017.9)} y={y(data.range[data.first]![1]) - 14} text-anchor="middle">{L.t['play.fan.range']}</text>
          {#if early}
            <text class="early" x={x(yearMin + early.yi)} y={y(early.v) - 7} text-anchor="middle">{data.names[early.r]}</text>
          {/if}

          {#each labels as l (l.r)}
            <path class="lead" d="M{iw + 2},{l.at}L{iw + 12},{l.ly}" />
            <text class="lab" class:up={gap(l.r, lastFull) > 0} class:down={gap(l.r, lastFull) < 0} class:off={marked.length > 0 && !marked.some((k) => k.r === l.r)}
              x={iw + 15} y={l.ly} dy="0.32em">{data.names[l.r]}</text>
          {/each}

          {#each marked as k (k.kind)}
            <path class="halo" d={path(k.r, data.first, ny - 1)} />
            <path class="mark {k.kind}" d={path(k.r, data.first, lastFull)} />
            <path class="mark {k.kind} partial" d={path(k.r, lastFull, ny - 1)} />
            <text class="mark-l {k.kind}" x={x(yearMin + lastFull) - 8} y={y(gap(k.r, lastFull)) + (gap(k.r, lastFull) >= 0 ? -8 : 16)} text-anchor="end">{data.names[k.r]} {pp(gap(k.r, lastFull))}</text>
          {/each}
          {#if hover}<circle class="dot" cx={x(yearMin + hover.yi)} cy={y(gap(hover.r, hover.yi))} r="4" />{/if}

          <!-- pointer only; the search box and the table reach every word by keyboard -->
          <rect class="hit" width={iw} height={ih} role="presentation" onpointermove={(e) => (hover = nearest(e))}
            onpointerleave={() => (hover = null)} onclick={click} />
        </g>
      </svg>
    {/if}
  </div>
</Plate>

{#if hover && data}
  {@const w = data.names[hover.r]}
  <Tooltip x={hover.cx} y={hover.cy}>
    <div class="tt-title">{w}{#if gloss(w)}{' '}<span class="muted">{gloss(w)}</span>{/if}</div>
    <div class="tt-row"><span>{yearMin + hover.yi}</span><b>{L.f.pct(share(hover.r, hover.yi))}</b></div>
    <div class="tt-row"><span>{L.t['words.detail.expected']}</span><b>{L.f.pct(share(hover.r, hover.yi) - gap(hover.r, hover.yi))}</b></div>
  </Tooltip>
{/if}

<style>
  .chart { position: relative; }
  .status { color: var(--ink-3); }
  svg { display: block; overflow: visible; }
  .under, canvas { position: absolute; inset: 0 auto auto 0; }
  .over { position: relative; }
  /* the years unroll once: a flat bundle first, then the break */
  @media (prefers-reduced-motion: no-preference) {
    canvas { animation: unroll 2.2s cubic-bezier(0.4, 0, 0.6, 1) both; }
    @keyframes unroll { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }
  }
  .cone { fill: var(--ink); fill-opacity: 0.07; }
  .cone-edge { fill: none; stroke: var(--ink-2); stroke-width: 1; stroke-dasharray: 4 3; }
  .cone-l, .early, .gpt-l, .lab, .mark-l { font-weight: 600; paint-order: stroke; stroke: var(--paper); stroke-width: 3px; stroke-linejoin: round; }
  .cone-l { font-size: 12px; fill: var(--ink-2); }
  .early { font-size: 12px; fill: var(--rise); }
  .grid { stroke: var(--rule-soft); }
  .tick { font-size: 11px; fill: var(--ink-3); }
  .gpt { stroke: var(--ink); stroke-dasharray: 2 3; }
  .gpt-l { font-size: 12px; fill: var(--ink); }
  .lead { fill: none; stroke: var(--rule); }
  .lab { font-size: 13px; }
  .lab.up { fill: var(--rise); }
  .lab.down { fill: var(--fall); font-weight: 400; }
  .lab.off { opacity: 0.35; }
  .halo { fill: none; stroke: var(--paper); stroke-width: 6; stroke-linejoin: round; }
  .mark { fill: none; stroke: var(--ink); stroke-width: 2.4; stroke-linejoin: round; }
  .mark.pin { stroke: var(--petrol); stroke-width: 3; }
  .mark.partial { stroke-dasharray: 1.5 4; stroke-linecap: round; }
  .mark-l { font-size: 14px; font-weight: 700; fill: var(--ink); stroke-width: 4px; }
  .mark-l.pin { fill: var(--petrol); }
  .dot { fill: var(--ink); stroke: var(--paper); stroke-width: 2; }
  .hit { fill: transparent; cursor: pointer; touch-action: pan-y; }
  .seg { display: inline-flex; border: 1px solid var(--rule); border-radius: 3px; overflow: hidden; }
  .seg button { border: 0; background: none; padding: 4px 10px; min-height: 32px; cursor: pointer; font: inherit; font-size: var(--fs-sm); font-weight: 600; color: var(--ink-2); }
  .seg button[aria-pressed='true'] { background: var(--petrol); color: var(--on-petrol); }
  input { font: inherit; font-size: var(--fs-sm); color: var(--ink); background: var(--paper); border: 1px solid var(--rule); border-radius: 3px; min-height: 32px; padding: 0 8px; width: 160px; }
  @media (pointer: coarse) { .seg button, input { min-height: 44px; } }
  table { border-collapse: collapse; font-size: var(--fs-sm); width: 100%; }
  th, td { padding: 4px 10px; text-align: right; border-bottom: 1px solid var(--rule-soft); white-space: nowrap; }
  th:first-child { text-align: left; }
  .muted { color: var(--ink-3); font-weight: 400; }
</style>
