# The Daily Mission: content guide

These files are the Daily Mission's content. Edit them in any text editor; the site reads them when it starts
(restart or redeploy after editing). `npm run admin -- daily-check` checks every entry and lists any problems.
`npm run admin -- daily-runway` shows how many entries are left in each pool.

## The soft line (Kennon, 2026-12-01)

- **The Protocol** (the 8 lessons) is inspired by one book: Wallace D. Wattles, *The Science of Getting Rich* (1910).
- **The Daily Mission** draws on the best of the whole field: the classic prosperity and money-mindset teachers,
  and the modern voices who carried their work forward. The goal is a daily page that champions the money mindset
  and keeps the practice rich, never thin.

## Two kinds of voice

1. **Quotes** (the exact words shown on the page, in the `quote:` field) come only from sources listed in
   `sources.md` as `use: quote`. Those are public domain in both the US and Canada, so we can print their words.
   Every quote is checked word for word against the original text before it goes in, and the entry records where
   (`where:`) and how it was checked (`checked:`). An entry without `checked:`, or quoting a source that isn't
   cleared, will not load.
2. **Modern voices** (Bob Proctor, and anyone still in copyright, including Napoleon Hill's *Think and Grow Rich*
   until its US status is confirmed) appear in the `reflection:` in our own words, credited by name:
   "Bob Proctor taught for decades that…". Never their sentences, never a "quote" from a quote website
   (many are misattributed), and never anything that suggests they endorse Mission Abundance.

## Files

- `vision.md` (Monday), `gratitude.md` (Tuesday), `release.md` (Wednesday), `work.md` (Thursday), `give.md` (Friday),
  `unhurried.md` (Saturday), `lookback.md` (Sunday): one pool per theme. The member's real weekday picks the pool;
  each morning they get the next entry in that pool they haven't had before. Order in the file is the serving order.
- `reserve.md`: light days (a quote and a one-line mission), used only if a pool ever runs dry. Never repeats.
- `sources.md`: the approved sources.

## One entry

```
## vision-002
quote: The exact words, copied from the original.
source: wattles-1910
where: Chapter 8, Thinking in the Certain Way
checked: 2026-12-01, Wikisource text of the 1910 edition
reflection: Two or three sentences in our voice. Modern teachers can be credited here, in our own words.
mission: One small real-world action for today.
prompt: The private journal question.
```

- The id is the theme's file name, a dash and a number, and never changes once a member has seen it
  (members' history is stored by id). To retire an entry, delete it; to fix a typo, edit it in place.
- **Light days** are allowed: `quote`, `source`, `where`, `checked` and a one-line `mission`; leave out
  `reflection` and `prompt`.
- A long value can continue on the next lines; they are joined with a space. A blank line ends it.
- Excerpts: when the original sentence continues (for example past a semicolon), say so in `where:`.
