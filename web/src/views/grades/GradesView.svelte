<script lang="ts">
  import { gradesByFaculty, gradesByFacultyRange, gradesByYear, sumCounts, type GradeFac } from '../../lib/data/aggregate';
  import type { Theses } from '../../lib/data/types';
  import { app } from '../../lib/state/app.svelte';
  import { L } from '../../lib/locale.svelte';
  import { GRADE_DASH, GRADE_SHAPES, GRADE_VARS } from '../../lib/chart';
  import Plate from '../../lib/ui/Plate.svelte';
  import GradeArea from './GradeArea.svelte';
  import GradeBars from './GradeBars.svelte';
  import ParallelPlot from './ParallelPlot.svelte';
  import GradeDots from './GradeDots.svelte';
  import Lede from '../../lib/ui/Lede.svelte';
  import { yearsLabel } from '../../lib/state/zoom.svelte';
  import EmptyNote from '../../lib/ui/EmptyNote.svelte';
  import { gradeShift, preSpan, PRE, POST_FROM } from '../../lib/data/answers';
  import { aiFilterActive, MIN_CELL_N } from '../../lib/data/select';
  import { aiWho } from '../../lib/aiWho';

  interface Props { theses: Theses; mask: Uint8Array }
  let { theses, mask }: Props = $props();

  const meta = $derived(theses.meta);
  const aiOn = $derived(aiFilterActive(app.ai) && app.yearTo >= meta.aiYear);
  const byYear = $derived(gradesByYear(theses, mask, app.yearFrom, app.yearTo));
  const barYear = $derived(app.gradeYear !== null && app.gradeYear >= app.yearFrom && app.gradeYear <= app.yearTo
    ? app.gradeYear : app.yearTo);
  const facs = $derived([...app.fac].sort((a, b) => a - b));
  // Bars: before vs after ChatGPT by default; clicking a year in the area chart switches to that year.
  const postTo = $derived(Math.min(app.yearTo, meta.yearMax - 1));
  const canCompare = $derived(app.yearFrom <= PRE[1] && postTo >= POST_FROM);
  const compare = $derived(canCompare && app.gradeYear === null);
  const gshift = $derived(gradeShift(theses, mask, postTo));
  // when the change sits in the last year alone, compare that year: pooling 2023 on would hide it
  const step = $derived(aiOn ? null : gshift?.step ?? null);
  const postFrom = $derived(step?.year ?? POST_FROM);
  const preLabel = $derived(preSpan(app.yearFrom));
  const postLabel = $derived(postTo === postFrom ? `${postTo}` : `${postFrom}–${postTo}`);
  const byFac = $derived(compare
    ? gradesByFacultyRange(theses, mask, postFrom, postTo, facs)
    : gradesByFaculty(theses, mask, barYear, facs));
  const prevFac = $derived(compare ? gradesByFacultyRange(theses, mask, PRE[0], PRE[1], facs) : null);
  const total = (rows: GradeFac[]): GradeFac => ({ fac: -1, counts: sumCounts(rows), total: rows.reduce((s, r) => s + r.total, 0) });
  const allRow = $derived(total(byFac));
  const prevAll = $derived(prevFac ? total(prevFac) : null);
  const hasData = $derived(byYear.some((r) => r.total > 0));
  // Privacy and reliability: no grade breakdown is ever shown for fewer than MIN_CELL_N theses
  const pct = (c: number, t: number) => (t >= MIN_CELL_N ? L.f.pct(c / t) : '–');
  const nText = (t: number) => (t > 0 && t < MIN_CELL_N ? `<${MIN_CELL_N}` : L.f.int(t));
  /** the excellent share in words: a jump in the last year, no change, too few theses, or up/down */
  const verdict = $derived.by(() => {
    if (!gshift) return '';
    const up = (step?.late ?? gshift.post[0]) >= gshift.pre[0] ? 'up' as const : 'down' as const;
    if (step) return L.t[`mag.step.${up}`](step.year);
    if (Math.abs(gshift.post[0] - gshift.pre[0]) < 0.015) return L.t['mag.none'];
    return gshift.topClear ? L.t[`mag.${up}`] : L.t['mag.unclear'];
  });
</script>

{#snippet gradeLegend()}
  <!-- the one grade key for the whole view: colour + hatch (areas, bars), dash (lines), shape (markers) -->
  <ul class="glegend" aria-label={L.t['common.legend']}>
    {#each [1, 2, 3, 4] as g (g)}
      <li>
        <span class="sw" class:hatch={g === 4} style:background={GRADE_VARS[g - 1]}></span>
        <svg class="full-only" width="22" height="10" aria-hidden="true"><line x1="0" x2="22" y1="5" y2="5" stroke={GRADE_VARS[g - 1]} stroke-width="2.4" stroke-dasharray={GRADE_DASH[g - 1]} /></svg>
        <svg width="12" height="12" aria-hidden="true"><path d={GRADE_SHAPES[g - 1](4.3)} transform="translate(6,6)" fill={GRADE_VARS[g - 1]} stroke="var(--ink)" stroke-width="1" /></svg>
        <span>{g} {L.t[`grade.${g}` as 'grade.1']}</span>
      </li>
    {/each}
  </ul>
{/snippet}

{#if !hasData}
  <div class="empty"><EmptyNote {theses} /></div>
{:else}
  <Lede howto={`${L.t['grades.howto']} ${L.t['zoom.how']}`}>
    {#if gshift && aiOn}
      <span class="lead-note">{L.t['ai.lede.note']}</span>
      <b>{L.t['ai.lede.grades'](aiWho(), gshift.postSpan, L.f.pct(gshift.pre[0]), L.f.pct(gshift.post[0]))}</b>
    {:else if gshift}
      <b>{L.t['trends.lede'](L.t['grades.excellent'], verdict)}</b>{L.t['lede.vals'](L.f.pct(gshift.pre[0]), preLabel, L.f.pct(step?.late ?? gshift.post[0]), `${step?.year ?? gshift.postSpan}`)}
    {:else}
      <span class="muted">{L.t['trends.lede.na']}</span>
    {/if}
  </Lede>
  {@render gradeLegend()}
  <div class="grades">
    <div class="area">
      <Plate id="g-area" grow title={L.t['grades.area.title']} unit={`${L.t['grades.area.unit']} · ${yearsLabel(app.yearFrom, app.yearTo)}`}
        foot={L.t['grades.foot']}>
        {#snippet table()}
          <table>
            <thead><tr><th>{L.t['common.year']}</th>{#each [1, 2, 3, 4] as g (g)}<th>{g}</th>{/each}<th>{L.t['common.n']}</th></tr></thead>
            <tbody>
              {#each byYear as r (r.year)}
                <tr><td>{r.year}</td>{#each r.counts as c, i (i)}<td>{pct(c, r.total)}</td>{/each}<td class="muted">{nText(r.total)}</td></tr>
              {/each}
            </tbody>
          </table>
        {/snippet}
        <GradeArea rows={byYear} selected={barYear} marked={!compare} aiYear={aiOn ? meta.aiYear : null} fill yearMax={meta.yearMax} avg={gshift && !aiOn ? { share: gshift.pre[0], from: Math.max(PRE[0], app.yearFrom) } : null} onselect={(y) => (app.gradeYear = y)} />
      </Plate>
    </div>
    <div class="bars">
      <Plate id="g-bars" title={compare ? L.t['grades.bars.titleCmp'](preLabel, postLabel) : L.t['grades.bars.title'](barYear)} unit={L.t['grades.bars.unit']} foot={L.t['grades.bars.small']}>
        {#snippet tools()}
          {#if canCompare}
            <div class="seg" role="group" aria-label={L.t['grades.bars.mode']}>
              <button type="button" aria-pressed={compare} onclick={() => (app.gradeYear = null)}>{aiOn ? L.t['grades.bars.cmpAi'](preLabel, postLabel) : L.t['grades.bars.cmp']}</button>
              <button type="button" aria-pressed={!compare} onclick={() => (app.gradeYear = barYear)}>{L.t['grades.bars.year'](barYear)}</button>
            </div>
          {/if}
        {/snippet}
        {#snippet table()}
          <table>
            <thead><tr><th>{L.t['common.faculty']}</th>{#if compare}<th>{L.t['common.year']}</th>{/if}{#each [1, 2, 3, 4] as g (g)}<th>{g}</th>{/each}<th>{L.t['common.n']}</th></tr></thead>
            <tbody>
              {#each byFac.length > 1 ? [allRow, ...byFac] : byFac as r (r.fac)}
                {@const p = compare ? (r.fac < 0 ? prevAll : prevFac?.find((x) => x.fac === r.fac)) : null}
                {#if p}
                  <tr><td>{r.fac < 0 ? L.t['common.all'] : meta.faculties[r.fac].abbr}</td><td class="muted">{preLabel}</td>{#each p.counts as c, i (i)}<td>{pct(c, p.total)}</td>{/each}<td class="muted">{nText(p.total)}</td></tr>
                {/if}
                <tr><td>{p ? '' : r.fac < 0 ? L.t['common.all'] : meta.faculties[r.fac].abbr}</td>{#if compare}<td class="muted">{postLabel}</td>{/if}{#each r.counts as c, i (i)}<td>{pct(c, r.total)}</td>{/each}<td class="muted">{nText(r.total)}</td></tr>
              {/each}
            </tbody>
          </table>
        {/snippet}
        <GradeBars rows={byFac} all={allRow} faculties={meta.faculties} prev={prevFac} prevAll={prevAll} tags={[preLabel, postLabel]} />
      </Plate>
    </div>
    {#if app.detailed}
      <!-- detailed only: the dot plot below carries the same finding in a simpler form -->
      <div class="par">
        <ParallelPlot {theses} {mask} />
      </div>
    {/if}
    <div class="par">
      <GradeDots {theses} {mask} keys={['repeated_trigram_ratio', 'mean_sentence_len', 'std_sentence_len', 'mean_word_len', 'long_word_ratio', 'mattr']} />
    </div>
  </div>
{/if}

<style>
  .grades {
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
    gap: var(--s6) var(--s6);
  }
  .area, .bars { display: flex; min-width: 0; }
  /* the bars plate follows its content (one faculty = short); it does not stretch to the area chart */
  .bars { align-items: flex-start; }
  .area > :global(.plate), .bars > :global(.plate) { flex: 1 1 auto; }
  .par { grid-column: 1 / -1; min-width: 0; }
  .empty { color: var(--ink-2); padding: var(--s6) 0; }
  .seg { display: inline-flex; border: 1px solid var(--rule); border-radius: 3px; overflow: hidden; }
  .seg button { border: 0; background: transparent; padding: 3px 10px; font-size: var(--fs-sm); cursor: pointer; color: var(--ink-2); }
  .seg button + button { border-left: 1px solid var(--rule); }
  .seg button[aria-pressed='true'] { background: var(--petrol); color: var(--on-petrol); }
  @media (pointer: coarse), (max-width: 639px) { .seg button { min-height: 44px; } }
  .glegend { display: flex; flex-wrap: wrap; gap: 4px 22px; list-style: none; margin: 0 0 var(--s4); padding: 0; font-size: var(--fs-sm); color: var(--ink-2); }
  .glegend li { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
  .sw { width: 11px; height: 11px; border-radius: 1px; box-shadow: inset 0 0 0 1px var(--swatch-edge); }
  .sw.hatch { background-image: repeating-linear-gradient(135deg, rgb(255 255 255 / 0.55) 0 1.5px, transparent 1.5px 4px) !important; background-color: var(--grade-4); }
  @media (max-width: 1279px) {
    .grades { grid-template-columns: minmax(0, 1fr); }
  }
</style>
