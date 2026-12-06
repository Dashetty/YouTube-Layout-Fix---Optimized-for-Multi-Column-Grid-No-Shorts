# A/B testing the YouTube Layout Fix rewrite

Nothing here needs a build step. Total time: ~20 minutes.

**Golden rule:** exactly **one** of these three is enabled at a time. Two enabled
scripts means two stylesheets + two observers, which invalidates every number.

---

## 0. Which script is running right now?

Open youtube.com, press `F12` → Console, look for one of these lines:

| version | console line |
|---|---|
| old | `YouTube Layout Script: v5.33 Active (6 Cols)` |
| new | `[YT Layout Fix] v6.0.0 active - 6 columns` |

That line alone tells you which build is live before you measure anything.

---

## 1. Back up what you have (30 s)

You have two independent restore paths, use either:

- **Git** (already done for you): `A-OLD-v5.33.user.js` in this folder is a
  byte-for-byte copy of the last committed version. The JS in it is identical to
  your installed 5.34 — only the `@name`/`@version` were changed so it can
  coexist.
- **Tampermonkey**: Dashboard → *Utilities* → *Export* → tick the script →
  *Export* → keep the `.zip`.

---

## 2. Install the new build **alongside** the old one (2 min)

`B-NEW-v6.0.0.user.js` was generated with a different `@name`
(`YT Layout Fix [B = NEW v6.0.0]`), so Tampermonkey treats it as a **separate
script** and will *not* overwrite/replace your current install.

Do **one** of these:

- **Drag & drop**: drag `ab-test/B-NEW-v6.0.0.user.js` from Explorer into a
  Chrome window → *Install*.
- **Double-click** the file in Explorer (Chrome opens it, Tampermonkey offers
  *Install*; if nothing happens, enable
  `chrome://extensions` → Tampermonkey → *Details* → *Allow access to file URLs*).
- **Manual**: Tampermonkey Dashboard → `+` → delete the template → open
  `ab-test/B-NEW-v6.0.0.user.js` in Notepad → Ctrl+A, Ctrl+C → paste → Ctrl+S.
  Rename it to `YT Layout Fix [B = NEW v6.0.0]` in the editor tab.

Nothing changes on YouTube yet — installation does not enable anything new,
because the original script is still the active one.

---

## 3. Baseline runs with the OLD script (5 min)

1. Tampermonkey Dashboard: make sure **only** the original script is enabled
   (green toggle). `B = NEW` must be **off**.
2. Open a fresh tab → youtube.com. Wait for the feed to render.
3. `F12` → Console → confirm you see the *old* console line.
4. Paste the whole contents of `ab-test/measure.js` → Enter. Wait ~7 s.
5. Note down: `long tasks / total ms / longest ms`.
6. **Repeat 3x**, keep the median.
7. Scroll the feed to the bottom a few times and note anything that feels wrong
   (layout jumps, empty gaps, the Shorts chip reappearing).
8. SPA navigation test: click through ~10 pages
   (home → a video → back → search → a channel → home …). Then re-run
   `measure.js` once more — this is where the old version's cost compounds,
   because it never resets its per-page work.

---

## 4. Switch to the NEW script and repeat (5 min)

1. Dashboard: **disable the original**, enable `[B = NEW v6.0.0]`.
2. **Reload the page** (disabling a script does not remove its CSS/observers
   from an already-loaded page — F5 or Ctrl+F5 is mandatory).
3. Console must now show `[YT Layout Fix] v6.0.0 active - 6 columns`.
4. Run `measure.js` **3x**, same procedure. Compare medians.
5. Repeat the 10-page SPA navigation test, then `measure.js` again.

### Optional: the script's own numbers

Click the Tampermonkey extension icon on youtube.com → you should see 7
commands under the script name. Click **"Timing debug: OFF (click to toggle)"**
→ page reloads → then in the console:

```js
const e = performance.getEntriesByName("gm-cleanup");
console.log(e.length, "passes, avg",
  (e.reduce((s, x) => s + x.duration, 0) / e.length).toFixed(2), "ms");
```

Each `gm-cleanup` entry is one cleanup pass. On the old build this runs up to
60×/s; here it is capped at 5×/s and should be well under 3 ms on a warm page.

---

## 5. Visual parity checklist (must be identical on A and B)

Check each on **both** builds and flip back and forth if anything differs:

- [ ] Home: 6 columns, no Shorts cards, no shelves, no empty gaps where a shelf was.
- [ ] Home: title / channel / views font sizes unchanged.
- [ ] Home: the **"Shorts" chip** is gone from the filter bar.
- [ ] Guide (hamburger): no Shorts entry.
- [ ] Search `/?search_query=test`: 350 px thumbnails, no Shorts shelf, **no empty
      hole where an ad section was** (this is the JS ad-section removal).
- [ ] Search: no stuck loading spinner between result blocks.
- [ ] Watch page: sidebar thumbnails at 35 %, subtitle/count spacing unchanged.
- [ ] Watch page: hovering Like / Share / Subscribe produces **no** grey hover box.
- [ ] Watch page: description box does not highlight on hover.
- [ ] Channel page: grid columns match home, shelf cards ~230 px wide.
- [ ] Fullscreen video: no horizontal scrollbar.
- [ ] Menu: change columns to 4 → reload → grid is 4 wide → set back to 6.

---

## 6. If you use Chrome's Performance panel (optional, deeper)

1. DevTools → *Performance* → gear → **CPU: 4× slowdown** (amplifies the difference).
2. Click *Record and reload*, let the page load, then scroll for ~5 s, stop.
3. In the summary look at **Scripting** ms, and use *Bottom-Up* → search
   `querySelectorAll`.
   - Old build: thousands of `querySelectorAll` calls and long `runCleanup` stacks.
   - New build: a handful of `flush` calls, ~5 per second at most.
4. Alternatively `Shift+Esc` (Chrome Task Manager) and watch the **CPU** column
   of the YouTube tab while idle on the home feed without a video playing.
   Expect new-build idle to sit at ~0 %.

---

## 7. Keeping the result

Once you are happy with B:

1. Dashboard: delete `[A = OLD v5.33]` / `[B = NEW v6.0.0]` test copies.
2. Disable (or uninstall) the original script.
3. Install the real file `YT OLD Layout Optimizedd.js` — same `@name` as your
   original, so Tampermonkey offers it as an **update** and your settings
   (`columns`, toggles) survive.
4. Push the commit so your `@updateURL` / Greasyfork build picks it up.

If B regresses anything, re-enable the original (or install
`A-OLD-v5.33.user.js`) and tell me which checklist item failed.
