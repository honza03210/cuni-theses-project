<script module lang="ts">
  // the unrolling is an entrance: once per visit, not on every return to the Words tab
  let unrolled = false;
</script>

<script lang="ts">
  import { scaleLinear } from 'd3';
  import { CHATGPT_X, yearTicks } from '../../lib/chart';
  import { trendGaps, type WordContext } from '../../lib/data/excess';
  import type { WordCube } from '../../lib/data/types';
  import { L } from '../../lib/locale.svelte';
  import { YearDrag, resetZoom, zoomed } from '../../lib/state/zoom.svelte';
  import Plate from '../../lib/ui/Plate.svelte';
  import Tooltip from '../../lib/ui/Tooltip.svelte';

  /** Every tracked word as one line: its distance from its own trend. Grey inside the range that was
   *  usual before ChatGPT, coloured outside it. Lines are drawn on canvas, everything else is SVG.
   *  `selected` is the word shared with the cloud and the word chart. */
  interface Props {
    cube: WordCube | null; ctx: WordContext | null; base: number;
    selected: string | null; onpick: (w: string) => void; gloss: (w: string) => string | undefined;
  }
  let { cube, ctx, base, selected, onpick, gloss }: Props = $props();

  const yearMin = $derived(ctx?.yearMin ?? 0), yearMax = $derived(ctx?.yearMax ?? 0);
  const data = $derived.by(() => {
    if (!cube || !ctx) return null;
    const g = trendGaps(cube, ctx, base);
    const names = g.words.map((wi) => cube!.meta.words[wi]);
    return { ...g, names, ctx, row: new Map(names.map((w, r) => [w, r])), first: g.range.findIndex(Boolean) };
  });
  const ny = $derived(yearMax - yearMin + 1);
  const gap = (r: number, yi: number) => data!.gaps[r * ny + yi];
  const outside = (r: number, yi: number) => {
    const b = data!.range[yi], v = gap(r, yi);
    return !b || !(v < b[0] || v > b[1]) ? 0 : v > 0 ? 1 : -1;
  };

  const uid = $props.id();
  let width = $state(0);
  const narrow = $derived(width < 640);
  const height = $derived(narrow ? 400 : 520);
  const m = $derived({ top: 16, right: narrow ? 92 : 132, bottom: 26, left: narrow ? 30 : 40 });
  const iw = $derived(Math.max(10, width - m.left - m.right));
  const ih = $derived(height - m.top - m.bottom);
  // the shared zoom narrows the visible years; everything drawn is clipped to the plot
  const span = $derived(zoomed(yearMin + Math.max(0, data?.first ?? 0), yearMax));
  const x = $derived(scaleLinear().domain(span).range([0, iw]));
  const y = $derived.by(() => {
    let lo = 0, hi = 0;
    if (data) for (const v of data.gaps) { if (v < lo) lo = v; if (v > hi) hi = v; }
    return scaleLinear().domain([lo * 1.03, hi * 1.03]).range([ih, 0]);
  });
  const yTicks = $derived(y.ticks(7).filter((v) => v !== 0));
  const xTicks = $derived(yearTicks(span[0], span[1], iw, 40));
  // clear of the edge at its highest before ChatGPT
  const rangeTop = $derived(Math.max(0, ...(data?.range ?? []).filter((r, yi) => r && yearMin + yi < 2023).map((r) => r![1])));
  const pp = (v: number, d = 0) => L.f.signed(v * 100, d);

  // the usual range around the trend: its two edges, and the shape between them
  const edges = $derived.by(() => {
    const pts = (data?.range ?? []).flatMap((r, yi) => (r ? [{ X: x(yearMin + yi), a: y(r[1]), b: y(r[0]) }] : []));
    return { top: pts.map((p) => `${p.X},${p.a}`).join('L'), bottom: pts.map((p) => `${p.X},${p.b}`).reverse().join('L') };
  });
  const cone = $derived(`M${edges.top}L${edges.bottom}Z`);

  let canvas = $state<HTMLCanvasElement>();
  let scheme = $state(0); // bumped when the theme changes, so the canvas re-reads the colour tokens
  $effect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const on = () => scheme++;
    const mo = new MutationObserver(on);
    mo.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    mq.addEventListener('change', on);
    return () => { mo.disconnect(); mq.removeEventListener('change', on); };
  });
  const entrance = !unrolled;
  $effect(() => { if (data) unrolled = true; });
  // thousands of lines take a moment: let the filter and the lighter charts update first, then paint
  $effect(() => {
    void [scheme, canvas, data, width, height, m, iw, ih, x, y, edges];
    let later = 0;
    const frame = requestAnimationFrame(() => (later = window.setTimeout(paint)));
    return () => { cancelAnimationFrame(frame); clearTimeout(later); };
  });
  function paint() {
    const c = canvas?.getContext('2d');
    if (!c || !canvas || !data || !width) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    c.setTransform(dpr, 0, 0, dpr, m.left * dpr, m.top * dpr);
    c.clearRect(-m.left, -m.top, width, height);
    c.lineJoin = 'round';
    c.beginPath();
    c.rect(-1, -m.top, iw + 2, height);
    c.clip();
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
      c.clip(new Path2D(`M${edge}V${rim}H${side > 0 ? xs[first] : xs[n - 1]}Z`));
      draw(token, 0.5, 0.85, side);
      c.restore();
    }
  }

  // direct labels: the words furthest out in the last complete year, at the end of their lines
  const lastFull = $derived(ny - 2);
  const ranked = $derived(data ? data.names.map((_, r) => r).filter((r) => outside(r, lastFull)).sort((a, b) => gap(b, lastFull) - gap(a, lastFull)) : []);
  const LABEL_H = 15;
  const endValue = (r: number) => (Number.isNaN(gap(r, ny - 1)) ? gap(r, lastFull) : gap(r, ny - 1));
  const labels = $derived.by(() => {
    if (!data || span[1] < yearMax) return []; // zoomed in: the line ends are out of view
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
    return best && yearMin + best.yi >= span[0] && yearMin + best.yi <= span[1] ? best : null;
  });

  const drag = new YearDrag();
  const yearAt = (e: PointerEvent) => x.invert(Math.max(0, Math.min(iw, e.clientX - (e.currentTarget as Element).getBoundingClientRect().left)));
  let hover = $state<{ r: number; yi: number; cx: number; cy: number } | null>(null);
  function nearest(e: PointerEvent | MouseEvent) {
    if (!data) return null;
    const box = (e.currentTarget as Element).getBoundingClientRect();
    const px = e.clientX - box.left, py = e.clientY - box.top;
    const f = Math.max(data.first, Math.min(ny - 1, x.invert(Math.max(0, Math.min(iw, px))) - yearMin));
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
  function move(e: PointerEvent) {
    drag.move(yearAt(e));
    // touch picks with a tap; a tooltip under the finger would only stay behind
    hover = drag.active || e.pointerType === 'touch' ? null : nearest(e);
  }
  function click(e: MouseEvent) {
    if (drag.zoomedNow) { drag.zoomedNow = false; return; }
    const n = nearest(e);
    if (n) onpick(data!.names[n.r]);
  }

  // a word without a value in the last complete year has no line end to mark
  const pinRow = $derived.by(() => {
    const r = selected !== null ? data?.row.get(selected) ?? null : null;
    return r !== null && !Number.isNaN(gap(r, lastFull)) ? r : null;
  });
  const marked = $derived([
    ...(pinRow === null ? [] : [{ r: pinRow, kind: 'pin' }]),
    ...(hover && hover.r !== pinRow && !Number.isNaN(gap(hover.r, lastFull)) ? [{ r: hover.r, kind: 'hover' }] : []),
  ]);
  const path = (r: number, from: number, to: number) => {
    let d = '';
    for (let yi = from; yi <= to; yi++) if (!Number.isNaN(gap(r, yi))) d += `${d ? 'L' : 'M'}${x(yearMin + yi)},${y(gap(r, yi))}`;
    return d;
  };

  const share = (r: number, yi: number) => data!.ctx.yearCounts[data!.words[r] * ny + yi] / data!.ctx.total[yi];
  const tableRows = $derived([...ranked.slice(0, 15), ...ranked.slice(-15)].filter((r, i, a) => a.indexOf(r) === i));
</script>

{#if !data || data.first >= 0}
<Plate id="w-fan" title={data ? L.t['words.fan.title'](L.f.int(data.names.length)) : L.t['words.fan.loading']} unit={L.t['words.fan.unit']} foot={L.t['words.fan.foot']}>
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
    {#if data && width > 0}
        <svg class="under" {width} {height} aria-hidden="true">
          <clipPath id="{uid}-plot"><rect width={iw} height={height} y={-m.top} /></clipPath>
          <g transform="translate({m.left},{m.top})">
            {#each yTicks as v (v)}<line class="grid" x1="0" x2={iw} y1={y(v)} y2={y(v)} />{/each}
            <path class="cone" d={cone} clip-path="url(#{uid}-plot)" />
          </g>
        </svg>
        <canvas bind:this={canvas} class:entrance style:width="{width}px" style:height="{height}px" aria-hidden="true"></canvas>
      <svg class="over" {width} {height} role="img" aria-label={L.t['words.fan.title'](L.f.int(data.names.length))}>
        <g transform="translate({m.left},{m.top})">
          {#each yTicks as v (v)}
            <text class="tick" x="-6" y={y(v)} dy="0.32em" text-anchor="end">{pp(v)}</text>
          {/each}
          <text class="tick" x="-6" y={y(0)} dy="0.32em" text-anchor="end">0</text>
          {#each xTicks as yr (yr)}
            <text class="tick" x={x(yr)} y={ih + 18} text-anchor="middle">{yr}</text>
          {/each}
          {#if CHATGPT_X >= span[0] && CHATGPT_X <= span[1]}
          <line class="gpt" x1={x(CHATGPT_X)} x2={x(CHATGPT_X)} y1="0" y2={ih} />
          <text class="gpt-l" x={x(CHATGPT_X) - 6} y="10" text-anchor="end">{L.t['common.chatgpt']}</text>
          {/if}
          <path class="cone-edge" d="M{edges.top}M{edges.bottom}" clip-path="url(#{uid}-plot)" />
          <text class="cone-l" x={span[0] < 2014 ? x(2016.5) : 6} y={y(rangeTop) - 14} text-anchor={span[0] < 2014 ? 'middle' : 'start'}>{L.t['words.fan.range']}</text>
          {#if early}
            <text class="early" x={x(yearMin + early.yi)} y={y(early.v) - 7} text-anchor="middle">{data.names[early.r]}</text>
          {/if}

          {#each labels as l (l.r)}
            <path class="lead" d="M{iw + 2},{l.at}L{iw + 12},{l.ly}" />
            <text class="lab" class:up={gap(l.r, lastFull) > 0} class:down={gap(l.r, lastFull) < 0} class:off={hover && hover.r !== l.r}
              x={iw + 15} y={l.ly} dy="0.32em" role="presentation" onclick={() => onpick(data.names[l.r])}>{data.names[l.r]}</text>
          {/each}

          {#each marked as k (k.kind)}
            <g clip-path="url(#{uid}-plot)">
              <path class="halo" d={path(k.r, data.first, ny - 1)} />
              <path class="mark {k.kind}" d={path(k.r, data.first, lastFull)} />
              <path class="mark {k.kind} partial" d={path(k.r, lastFull, ny - 1)} />
            </g>
            {#if span[1] >= yearMin + lastFull && !(hover && k.kind === 'pin' && hover.r !== k.r)}
              <text class="mark-l {k.kind}" x={x(yearMin + lastFull) - 8} y={y(gap(k.r, lastFull)) + (gap(k.r, lastFull) >= 0 ? -8 : 16)} text-anchor="end">{data.names[k.r]} {pp(gap(k.r, lastFull))}</text>
            {/if}
          {/each}
          {#if drag.active}<rect class="zsel" x={x(drag.lo)} width={Math.max(0, x(drag.hi) - x(drag.lo))} y="0" height={ih} />{/if}
          {#if hover}<circle class="dot" cx={x(yearMin + hover.yi)} cy={y(gap(hover.r, hover.yi))} r="4" />{/if}

          <!-- pointer only; the search box below and the table reach words by keyboard -->
          <rect class="hit" width={iw} height={ih} role="presentation" onpointermove={move} onpointerleave={() => (hover = null)}
            onpointerdown={(e) => drag.begin(e, yearAt(e))} onpointerup={() => drag.end()} onpointercancel={() => drag.cancel()}
            ondblclick={resetZoom} onclick={click} />
        </g>
      </svg>
    {/if}
  </div>
</Plate>
{/if}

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
  svg { display: block; overflow: visible; }
  .under, canvas { position: absolute; inset: 0 auto auto 0; }
  .over { position: relative; }
  /* the years unroll once: a flat bundle first, then the break */
  @media (prefers-reduced-motion: no-preference) {
    canvas.entrance { animation: unroll 2.2s cubic-bezier(0.4, 0, 0.6, 1) both; }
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
  .lab { font-size: 13px; cursor: pointer; }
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
  table { border-collapse: collapse; font-size: var(--fs-sm); width: 100%; }
  th, td { padding: 4px 10px; text-align: right; border-bottom: 1px solid var(--rule-soft); white-space: nowrap; }
  th:first-child { text-align: left; }
  .muted { color: var(--ink-3); font-weight: 400; }
</style>
