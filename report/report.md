# After ChatGPT: How Student Writing Changed at Charles University

## Authors

 - Jan Altrichter
 - **[TODO: second author]**

## Used technologies

1. Python (data pipeline)
    - DuckDB
    - pandas, NumPy
    - simplemma (lemmatisation)
2. TypeScript (web application)
    - Svelte 5, Vite
    - D3.js, d3-cloud
    - SVG and Canvas
    - Vitest (tests)
3. GitHub Actions and GitHub Pages (tests, build, deployment)
4. Claude Code (AI coding assistant)

## Keywords

 - ChatGPT
 - large language models
 - academic writing
 - text analysis
 - education
 - time series

## Abstract

Did students start writing differently when ChatGPT arrived? This interactive explorer looks for the answer in 65,957 bachelor's theses defended at Charles University between 2006 and 2026. It is made for the general public, in Czech and English.

The explorer has three views. **Words** compares almost 8,000 Czech words with their own trends from before ChatGPT and shows which are suddenly used in far more, or far fewer, theses than expected. **Trends** follows nine measures of writing style, such as word length or vocabulary diversity, at each of the 15 faculties. **Grades** shows how grades developed and whether they relate to style. All views share filters for faculty, language, author gender and declared AI use, and any view can be shared as a link.

The data show a sharp break in vocabulary after 2022, a smaller shift in style and only a small change in grades. The explorer shows when writing changed; it cannot prove who used AI, and it never singles out individual theses.

## Data sources + data preprocessing

Data source:

- [cuni-bachelor-theses-style](https://huggingface.co/datasets/honza03210/cuni-bachelor-theses-style) (CC BY 4.0): our own dataset, derived from the bachelor's theses published in the [Charles University repository](https://dspace.cuni.cz). For each thesis it holds the faculty, year, language, grade, style measures, word counts and any declaration of AI use. It contains no thesis texts and no personal names.

To build the dataset, we downloaded the repository's metadata and the text extracted from each thesis PDF. We cut out the main body, from introduction to conclusion, removed headings and captions, and measured style and counted words in the remaining prose. It covers 15 of the university's 17 faculties; the other two award no bachelor's degrees.

For this project, a Python pipeline turns the dataset into small files that the browser can load directly:

- **Filtering:** We kept 2006–2026, because only 181 of the 66,138 theses are older. The Words view uses the 63,799 theses with usable text. Style measures use only the 54,455 whose body text could be cut out cleanly.
- **Cleaning:** Older PDFs produced broken Czech letters (*ţ* instead of *ž*). We repaired the ones that could be mapped safely and dropped word fragments that could not.
- **Merging word forms:** Czech is highly inflected, so *klíčová*, *klíčové* and *klíčovou* are counted as one word, *klíčový*. We corrected the dictionary lemmatiser for negated words and for verbs ending in *-ovat*.
- **Aggregation:** For each word we store how many theses use it at least twice, split by faculty, year, gender and, from 2023, AI declaration. Style and grade charts are aggregated in the browser from one compact table, so any combination of filters works without a server.
- **Unifying grades:** Two faculties have graded A–F since 2016. We mapped all grades to one scale from 1 (excellent) to 4 (fail).

Author gender is not self-reported. It is inferred from the name in the source dataset, and the application says so.

## Motivation

ChatGPT was released in November 2022, and there has been much debate about how students use it. Most evidence is either anecdotal or comes from AI detectors, which are unreliable. We wanted to look at a whole university instead: the same type of text, measured the same way, for twenty years.

We wanted anyone curious to be able to find out for themselves which words and habits changed, when, and at which faculties. It mattered just as much to show what did *not* change.

## Explanation of the design choices

**Overall layout.** A filter panel stays on the left and the three views are tabs, so the same selection can be examined from three angles. Each view opens with one sentence that states the main finding, calculated from the current selection. The basic version is kept simple, and *Show details* adds notes, tables and finer controls.

**Every word as a line.** The Words view opens with one line per word showing how far the word is from its own trend. The trend is fitted on five years and never uses data from after 2022. Drawing all words at once shows that the break is not a matter of a few hand-picked examples. The dashed band marks where 99% of words landed before ChatGPT; lines are grey inside it and coloured outside it. The idea of measuring "excess" words comes from [Kobak et al.](https://arxiv.org/abs/2406.07016), who applied it to scientific abstracts.

**Word cloud and detail.** Word clouds are imprecise, but they are familiar and invite exploration. We use ours as an entry point: size shows the gap from the trend, and clicking a word opens a line chart with the exact expected and observed values.

**Small multiples.** With 15 faculties, one line chart would be unreadable. Trends gives each faculty its own panel with a shared vertical scale and the overall average as a dashed reference. Panels are sorted by how much the faculty changed.

**Grades.** A 100% stacked area chart shows the grade distribution over time, paired bars compare faculties before and after ChatGPT, and a parallel coordinates plot relates grades to several style measures at once.

**Interaction.** Charts are linked: a word selected in one is selected in all, and dragging across years zooms every time chart. Filters, zoom and selection are stored in the URL.

**Colour and accessibility.** Colour is never the only signal. Rising words are blue *and* bold, averages are dashed and the fail grade is hatched. Most charts have a table version, and the application works with a keyboard, on phones and in dark mode.

**Honesty.** Groups under 20 theses are not drawn, the incomplete year 2026 is dotted, and uncertainty is shown as shaded bands.

### Changes compared to the Final Design Sheet

- **Colours:** green and red words became blue and orange, because red-green colour blindness is the most common type.
- **Years:** the data start in 2006 instead of 2000, because there are too few older theses.
- **Grade bars:** they are horizontal instead of vertical, because the labels of 15 faculties collided.
- **Words view:** the chart of all words now comes first. We also added a strip showing how many words left their trend each year, which doubles as the year picker.
- **Minimum frequency:** the slider moved into the detailed options, because most readers do not need it.
- **Parallel plot:** it shows the median and the middle half of theses for each grade. Tens of thousands of individual lines hid the pattern, so they are now optional.

## Interesting observations

Unless stated otherwise, the numbers are for theses written in Czech.

- **Vocabulary broke from its trend.** In 2025, 277 words were clearly above their trend and 135 clearly below it. In no year from 2011 to 2022 were there more than 13 above or 10 below.
- **The biggest rise is *klíčový* ("key, crucial").** Its trend predicted 33.7% of theses in 2023–2025, but 51.5% used it. *Zahrnovat* ("to include") and *umožňovat* ("to enable") follow.
- **Not every change is due to AI.** *Pandemie* and *covid* are among the biggest drops, simply because the pandemic years are part of the trend. *Pandemie* is also the most visible outlier before ChatGPT.
- **The change did not come at once.** Only 3 words were clearly above their trend in 2023 and 56 in 2024, before the jump to 277 in 2025.
- **Words got longer everywhere.** The share of words over six letters had been slowly falling, then rose from 38.4% (2018–2022) to 40.1% in 2025. The 2025 average was higher at all 15 faculties.
- **The em dash is mostly an English story.** In theses written in English, em dashes rose from 0.23 per 1,000 words in 2022 to 0.66 in 2025. In Czech theses they stayed very rare (0.06).
- **AI declarations are growing fast.** A declaration of AI use was found in 1% of theses in all languages in 2023, 18% in 2025 and 44% in 2026 so far. This partly reflects new rules, because some faculties now require such a statement.
- **Grades changed little.** The share of "excellent" grades rose from 54% (2018–2022) to 58% in 2025, but it was even higher in 2006 (63%). The share of fails was between 3% and 4% in both periods.
- **Style says almost nothing about the grade.** Excellent and failed theses have nearly the same typical word length, sentence length and vocabulary diversity.

These are changes over time, not proof that a particular text was written with AI.

## Lessons learned

- **A difference means little without a baseline.** Any trend extended several years ahead misses. Only by measuring how large such misses were before ChatGPT could we tell a real change from a normal one.
- **How you rank decides what you see.** Ranking words by relative growth favoured rare words. Switching to percentage points brought up words that changed in many theses.
- **Most of the work is in the data.** Broken letters in old PDFs and Czech inflection would have distorted the word charts if we had not dealt with them first.
- **Averages can hide a changing mix.** Faculties contribute different numbers of theses each year, which can shift the overall average even if nobody writes differently. That is why we show faculties separately.
- **Less text, more chart.** Our early versions explained every caveat in words. Building the caveats into the charts, as grey bands, dotted lines and missing points, worked better.
- **Precomputing pays off.** Preparing compact files in advance let us filter tens of thousands of theses in the browser without running a server.

## Contributions of each teammate

- **Jan Altrichter**
  **[TODO: contributions to ideas, design, data and implementation]**

- **[TODO: second author]**
  **[TODO: contributions to ideas, design, data and implementation]**

The application code was written with the help of Claude Code, an AI coding assistant. **[TODO: check the wording and describe how you worked with it]**

## Link to the project

[Charles University Bachelor Theses](https://honza03210.github.io/cuni-theses-project/)

Source code: [github.com/honza03210/cuni-theses-project](https://github.com/honza03210/cuni-theses-project)

## Screenshots

Figure 1: The Words view. Each line is one word and its distance from its own trend.

![Line chart of 7,957 words that stay close to their trends until 2022 and then fan out in both directions](images/words.png)

Figure 2: The year strip, the word cloud and the detail of the selected word *klíčový*.

![Year strip with counts of words off their trend, a word cloud in blue and orange, and a line chart of one word with expected and observed values](images/word-cloud.png)

Figure 3: The Trends view. The share of long words at each faculty, compared with the average.

![Fifteen small line charts, one per faculty, most rising at the end](images/trends.png)

Figure 4: The Grades view in the detailed version.

![Stacked area chart of grades over time, paired bars by faculty and a parallel coordinates plot of grade and style](images/grades.png)
