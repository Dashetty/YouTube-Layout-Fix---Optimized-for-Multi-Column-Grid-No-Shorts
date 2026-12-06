# Measuring this script's cost

Two console snippets, pasted on youtube.com with the home feed visible. Both are
read-only — they only observe `PerformanceObserver` entries.

| File | Answers |
| :--- | :--- |
| `measure.js` | How much of a fixed scroll was blocked by long tasks (>50 ms). |
| `measure-v2.js` | **Which script** occupied each long frame (`long-animation-frame` attribution). This is the one that settles arguments: Tampermonkey scripts report as `USERSCRIPT: <name>`, YouTube's own code as a `youtube.com` URL. |

`measure-v2.js` needs Chrome 123+; it falls back to plain `longtask` otherwise.

## Reproducing a before/after

The previous build is always in this repo's history:

```bash
# 5.34-era build, i.e. the last commit before the v6 rewrite
git show b344c32:"YT OLD Layout Optimizedd.js" > old.user.js
```

Install it as a separate userscript (change its `@name` so the manager treats it
as a new script), then run the same snippet against each build, **one enabled at
a time**, with a `Ctrl+F5` before every run. Running a snippet twice without a
reload is meaningless: the feed is already loaded, so the second run is cheaper
by construction.

## Results on a simulated 6,000-node DOM

Executing both builds under the same virtual clock, counting document-wide
selector walks (the hot path):

| scenario | 5.33 | 6.0 | reduction |
| :--- | ---: | ---: | ---: |
| `/results` first load, 3 s | 565 walks | 34 walks | 94.0% |
| `/watch` + live chat, 10 s | 627 walks | 4 walks | 99.4% |
| idle `/home`, 60 s | 62 walks | 4 walks | 93.5% |

On real YouTube, `long-animation-frame` attribution of a 7 s scrolled load
showed **0 ms** attributed to the script and ~5.2 s to YouTube's own
`Response.text.then` (parsing feed continuations). The script does the layout in
CSS and keeps JS to the two things CSS cannot express.
