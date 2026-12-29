<script lang="ts">
  import { CHATGPT_X, seriesPaths, yearTicks } from '../lib/chart';
  import { scaleLinear } from 'd3';
  import { metricSeries } from '../lib/data/aggregate';
  import { metricBreak } from '../lib/data/breaks';
  import { AI_ALL, GENDER_ALL, GRADE_ALL, filterMask } from '../lib/data/select';
  import type { Theses } from '../lib/data/types';
  import { app } from '../lib/state/app.svelte';
  import { L } from '../lib/locale.svelte';
  import Plate from '../lib/ui/Plate.svelte';

  /** Every style measure as one row on a shared time axis: its yearly mean against its own pre-ChatGPT trend.
   *  All rows use the same number of pixels per "usual miss", so jumps compare across measures and a measure
   *  that stayed on its trend is a slim row. A row opens that measure's faculty charts. */
  interface Props { t: Theses }
  let { t }: Props = $props();

  const LANGS = ['cs', 'en'];
  let lang = $state(new URLSearchParams(location.search).get('tl') === 'en' ? 'en' : 'cs');
  $effect(() => {
    const u = new URL(location.href);
    if (lang === 'en') u.searchParams.set('tl', lang); else u.searchParams.delete('tl');
    history.replaceState(null, '', u);
  });

  const yearMin = $derived(t.meta.yearMin), yearMax = $derived(t.meta.yearMax);
  const lastFull = $derived(yearMax - 1);
  const measures = $derived.by(() => {
    const facs = t.meta.faculties.map((_, i) => i);
    const mask = filterMask(t, { fac: facs, yearFrom: yearMin, yearTo: yearMax, langs: [t.meta.langs.indexOf(lang)],
      ai: [...AI_ALL], genders: [...GENDER_ALL], grades: [...GRADE_ALL] });
    return t.meta.metrics.flatMap((m) => {
      const s = metricSeries(t, mask, m.key, facs, yearMin, yearMax);
      const b = metricBreak(s.overall, lastFull, yearMax);
      if (!b) return [];
      const usual = b.after.find((a) => a.year === lastFull)!.usual;
      const ys = [...s.overall.map((p) => p.mean), ...b.after.flatMap((a) => [a.expected - a.usual, a.expected + a.usual])];
      return [{ m, b, usual, pts: s.overall.map((p) => ({ year: p.year, v: p.mean })), lo: Math.min(...ys), hi: Math.max(...ys) }];
    }).sort((a, b) => Math.abs(b.b.score) - Math.abs(a.b.score));
  });

  let width = $state(0);
  const narrow = $derived(width < 700);
  const PER_USUAL = 14; // px per usual miss, the same in every row
  const labelW = $derived(narrow ? 0 : 210), valueW = $derived(narrow ? 74 : 104);
  const x = $derived(scaleLinear().domain([yearMin, yearMax]).range([labelW + 4, Math.max(labelW + 60, width - valueW)]));
  const HEAD = 34, PAD = 13;
  const rows = $derived.by(() => {
    let top = 0, out: boolean | null = null;
    return measures.map((r) => {
      const isOut = Math.abs(r.b.score) > 1;
      const head = isOut !== out;
      out = isOut;
      if (head) top += HEAD;
      const plot = Math.max(30, ((r.hi - r.lo) / r.usual) * PER_USUAL);
      const y0 = top + PAD + (narrow ? 22 : 0), h = plot + 2 * PAD + (narrow ? 22 : 0);
      const mid = (r.lo + r.hi) / 2, perUnit = PER_USUAL / r.usual;
      const y = scaleLinear().domain([mid - 1, mid + 1]).range([y0 + plot / 2 + perUnit, y0 + plot / 2 - perUnit]);
      const row = { ...r, isOut, head, top, h, y0, plot, y };
      top += h;
      return row;
    });
  });
  const total = $derived(rows.length ? rows[rows.length - 1].top + rows[rows.length - 1].h : 0);
  const xTicks = $derived(yearTicks(yearMin, yearMax, x(yearMax) - x(yearMin), 40));
  const cone = (r: (typeof rows)[number]) => {
    const start = r.b.fit.find((f) => f.year === r.b.after[0].year - 1)!;
    const p = (yr: number, v: number) => `${x(yr)},${r.y(v)}`;
    return `M${p(start.year, start.expected)}L${r.b.after.map((a) => p(a.year, a.expected + a.usual)).join('L')}L${[...r.b.after].reverse().map((a) => p(a.year, a.expected - a.usual)).join('L')}Z`;
  };
  const fmt = (r: (typeof rows)[number], v: number) => L.f.num(v, r.m.decimals);
  const arrow = (r: (typeof rows)[number]) => (r.b.score > 1 ? '▲ ' : r.b.score < -1 ? '▼ ' : '');
  const href = (key: string) => `./?l=${app.locale}&v=trends&m=${key}${lang === 'en' ? '&lg=en' : ''}`;

  let hoverYear = $state<number | null>(null);
  let hoverKey = $state<string | null>(null);
  function move(e: PointerEvent) {
    if (e.pointerType === 'touch') return;
    const yr = Math.round(x.invert(e.clientX - (e.currentTarget as Element).getBoundingClientRect().left));
    hoverYear = yr >= yearMin && yr <= yearMax ? yr : null;
  }
</script>

<Plate id="breaks" title={L.t['play.br.title']} unit={L.t['play.br.unit'](lastFull)} foot={L.t['play.br.foot']}>
  {#snippet tools()}
    <div class="seg" role="group" aria-label={L.t['filters.language']}>
      {#each LANGS as l (l)}
        <button type="button" aria-pressed={lang === l} onclick={() => (lang = l)}>{L.t[`lang.${l}` as 'lang.cs']}</button>
      {/each}
    </div>
  {/snippet}
  {#snippet table()}
    <table>
      <thead><tr><th scope="col">{L.t['grades.dots.measure']}</th><th scope="col">{L.t['words.detail.expected']} {lastFull}</th><th scope="col">{L.t['words.detail.observed']}</th><th scope="col">{L.t['play.br.times']}</th></tr></thead>
      <tbody>
        {#each rows as r (r.m.key)}
          <tr><th scope="row">{L.pick(r.m.label)} <span class="muted">{L.pick(r.m.unit)}</span></th><td>{fmt(r, r.b.expected)}</td><td>{fmt(r, r.b.observed)}</td><td>{L.f.signed(r.b.score, 1)}</td></tr>
        {/each}
      </tbody>
    </table>
  {/snippet}

  <p class="key">
    <span><svg width="26" height="10" aria-hidden="true"><line x1="0" x2="26" y1="5" y2="5" class="avg" /></svg>{L.t['play.br.avg']}</span>
    <span><svg width="26" height="14" aria-hidden="true"><rect width="26" height="14" class="cone" /><line x1="0" x2="26" y1="7" y2="7" class="trend" /></svg>{L.t['play.br.trend']}</span>
  </p>
  <div class="chart" bind:clientWidth={width}>
    {#if width > 0}
      <svg {width} height={total + 26} role="group" aria-label={L.t['play.br.title']} onpointermove={move} onpointerleave={() => (hoverYear = hoverKey = null)}>
        {#each rows as r (r.m.key)}
          {@const obsY = r.y(r.b.observed)}
          {@const expY = r.y(r.b.expected)}
          {@const paths = seriesPaths(r.pts, x, r.y, yearMax)}
          {#if r.head}<text class="group" x="0" y={r.top - 10}>{r.isOut ? L.t['play.br.out'] : L.t['play.br.in']}</text>{/if}
          <a href={href(r.m.key)}
            onpointerenter={() => (hoverKey = r.m.key)}>
            <rect class="bg" class:on={hoverKey === r.m.key} x="0" y={r.top} {width} height={r.h} />
            <line class="sep" x1="0" x2={width} y1={r.top} y2={r.top} />
            <text class="name" class:quiet={!r.isOut} x={narrow ? 0 : 6} y={narrow ? r.top + 18 : r.y0 + r.plot / 2 - 3}>{L.pick(r.m.label) + ' '}{#if narrow}<tspan class="unit" dx="6">{L.pick(r.m.unit) + ' '}</tspan>{/if}</text>
            {#if !narrow}<text class="unit" x="6" y={r.y0 + r.plot / 2 + 13}>{L.pick(r.m.unit) + ' '}</text>{/if}
            <path class="cone" d={cone(r)} />
            <path class="trend" d={'M' + r.b.fit.map((f) => `${x(f.year)},${r.y(f.expected)}`).join('L')} />
            <path class="halo" d={paths.solid} />
            <path class="avg" d={paths.solid} />
            <path class="avg dotted" d={paths.dotted} />
            <line class="gap" class:up={r.b.score > 1} class:down={r.b.score < -1} x1={x(lastFull)} x2={x(lastFull)} y1={expY} y2={obsY} />
            <circle class="exp" cx={x(lastFull)} cy={expY} r="3.5" />
            <circle class="obs" class:up={r.b.score > 1} class:down={r.b.score < -1} cx={x(lastFull)} cy={obsY} r="4.5" />
            {#if hoverYear === null}
              <text class="val" class:up={r.b.score > 1} class:down={r.b.score < -1} x={x(yearMax) + 10} y={r.y0 + r.plot / 2 - 2}>{arrow(r)}{fmt(r, r.b.observed) + ' '}</text>
              <text class="unit" x={x(yearMax) + 10} y={r.y0 + r.plot / 2 + 14}>{L.t['play.br.expected'](fmt(r, r.b.expected))}</text>
            {:else}
              {@const p = r.pts.find((q) => q.year === hoverYear)}
              {#if p}
                <circle class="hov" cx={x(p.year)} cy={r.y(p.v)} r="4" />
                <text class="val" x={x(yearMax) + 10} y={r.y0 + r.plot / 2 + 5}>{fmt(r, p.v)}</text>
              {/if}
            {/if}
          </a>
        {/each}
        <line class="gpt" x1={x(CHATGPT_X)} x2={x(CHATGPT_X)} y1={HEAD - 8} y2={total} />
        <text class="gpt-l" x={x(CHATGPT_X) - 6} y={HEAD - 14} text-anchor="end">{L.t['common.chatgpt']}</text>
        {#if hoverYear !== null}
          <line class="cross" x1={x(hoverYear)} x2={x(hoverYear)} y1={HEAD} y2={total} />
          <text class="val" x={x(yearMax) + 10} y={HEAD - 10}>{hoverYear}</text>
        {:else if rows.length}
          <text class="unit" x={x(yearMax) + 10} y={HEAD - 10}>{lastFull}</text>
        {/if}
        {#each xTicks as yr (yr)}<text class="tick" x={x(yr)} y={total + 18} text-anchor="middle">{yr}</text>{/each}
      </svg>
    {/if}
  </div>
</Plate>

<style>
  svg { display: block; overflow: visible; }
  .key { display: flex; flex-wrap: wrap; gap: var(--s2) var(--s4); margin: 0 0 var(--s2); font-size: var(--fs-sm); color: var(--ink-2); }
  .key span { display: inline-flex; align-items: center; gap: 6px; }
  .group { font-size: 13px; font-weight: 700; fill: var(--ink-2); }
  .bg { fill: transparent; }
  a:hover .bg.on { fill: var(--paper-2); }
  a:hover .name { text-decoration: underline; }
  a:focus-visible { outline: none; }
  a:focus-visible .bg { stroke: var(--petrol); stroke-width: 2; }
  .sep { stroke: var(--rule); }
  .name { font-size: 15px; font-weight: 700; fill: var(--ink); }
  .name.quiet { font-weight: 400; fill: var(--ink-2); }
  .unit { font-size: 12px; font-weight: 400; fill: var(--ink-2); }
  .cone { fill: var(--ink); fill-opacity: 0.12; }
  .trend { fill: none; stroke: var(--ink-2); stroke-width: 1.3; stroke-dasharray: 4 3; }
  .halo { fill: none; stroke: var(--paper); stroke-width: 5; }
  .avg { fill: none; stroke: var(--ink); stroke-width: 2.4; stroke-linejoin: round; }
  .dotted { stroke-dasharray: 1.5 3.5; stroke-linecap: round; }
  .gap { stroke: var(--ink-3); stroke-width: 2; }
  .gap.up { stroke: var(--rise); } .gap.down { stroke: var(--fall); }
  .exp { fill: var(--paper); stroke: var(--ink); stroke-width: 1.4; }
  .obs { fill: var(--ink); stroke: var(--paper); stroke-width: 1.5; }
  .obs.up { fill: var(--rise); } .obs.down { fill: var(--fall); }
  .hov { fill: var(--ink); stroke: var(--paper); stroke-width: 2; }
  .val { font-size: 15px; font-weight: 700; fill: var(--ink); }
  .val.up { fill: var(--rise); } .val.down { fill: var(--fall); }
  .gpt { stroke: var(--ink); stroke-dasharray: 2 3; pointer-events: none; }
  .gpt-l { font-size: 12px; font-weight: 600; fill: var(--ink); }
  .cross { stroke: var(--ink-3); pointer-events: none; }
  .tick { font-size: 11px; fill: var(--ink-3); }
  .seg { display: inline-flex; border: 1px solid var(--rule); border-radius: 3px; overflow: hidden; }
  .seg button { border: 0; background: none; padding: 4px 10px; min-height: 32px; cursor: pointer; font: inherit; font-size: var(--fs-sm); font-weight: 600; color: var(--ink-2); }
  .seg button[aria-pressed='true'] { background: var(--petrol); color: var(--on-petrol); }
  @media (pointer: coarse) { .seg button { min-height: 44px; } }
  table { border-collapse: collapse; font-size: var(--fs-sm); width: 100%; }
  th, td { padding: 4px 10px; text-align: right; border-bottom: 1px solid var(--rule-soft); white-space: nowrap; }
  th:first-child { text-align: left; }
  .muted { color: var(--ink-3); font-weight: 400; }
</style>
