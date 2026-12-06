/*
 * ATTRIBUTION benchmark (v2) — paste this whole block into the DevTools console
 * on youtube.com with the HOME feed visible.
 *
 * The plain "longtask" observer only tells you something blocked. This uses
 * `long-animation-frame`, which reports WHICH SCRIPT occupied each long frame.
 * Tampermonkey scripts show up as "USERSCRIPT: <name>". YouTube's own code
 * shows up as a youtube.com URL. That is the difference that matters.
 *
 * Same snippet for baseline / A / B — with a Ctrl+F5 between each.
 */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const supported = PerformanceObserver.supportedEntryTypes || [];
  const useLoaf = supported.includes("long-animation-frame");

  const shortUrl = (u) => {
    if (!u) return "(anonymous / inline)";
    if (u.includes("userscript.html")) {
      const m = u.match(/[?&]name=([^&]+)/);
      return "USERSCRIPT: " + (m ? decodeURIComponent(m[1]) : "unknown");
    }
    if (u.startsWith("chrome-extension://")) return "extension: " + u.split("/").pop();
    try {
      const x = new URL(u);
      return x.hostname.replace(/^www\./, "") + x.pathname.slice(0, 34);
    } catch {
      return u.slice(0, 58);
    }
  };

  window.scrollTo(0, 0);
  await sleep(2000); // let first render / preload finish

  const frames = [];
  const plain = [];
  const po = new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      if (e.entryType === "long-animation-frame") frames.push(e);
      else plain.push(Math.round(e.duration));
    }
  });
  po.observe({ type: useLoaf ? "long-animation-frame" : "longtask", buffered: false });

  const t0 = performance.now();
  for (let i = 0; i < 40; i++) {
    window.scrollBy(0, innerHeight * 0.9);
    await sleep(120);
  }
  po.disconnect();
  const wall = Math.round(performance.now() - t0);

  if (!useLoaf) {
    console.log(
      "%c long-animation-frame not supported (needs Chrome 123+) - falling back to plain longtask ",
      "background:#600;color:#fff",
    );
    console.log(
      `long tasks: ${plain.length} | total: ${plain.reduce((a, b) => a + b, 0)} ms | longest: ${Math.max(0, ...plain)} | wall: ${wall} ms`,
    );
    return;
  }

  // ---- per-frame table, worst first ----
  const rows = frames
    .map((e) => {
      const top = e.scripts.slice().sort((a, b) => b.duration - a.duration)[0];
      const layout =
        e.styleAndLayoutStart > 0
          ? Math.round(e.startTime + e.duration - e.styleAndLayoutStart)
          : 0;
      return {
        "frame ms": Math.round(e.duration),
        "layout ms": layout,
        culprit: top ? shortUrl(top.sourceURL) : "(no script)",
        fn: top ? top.functionName || top.invoker || "-" : "-",
        "script ms": top ? Math.round(top.duration) : 0,
      };
    })
    .sort((a, b) => b["frame ms"] - a["frame ms"]);

  // ---- total time attributed to each script across the whole run ----
  const totals = new Map();
  let userScriptMs = 0;
  let otherScriptMs = 0;
  for (const e of frames) {
    for (const s of e.scripts) {
      const key = shortUrl(s.sourceURL) + (s.functionName ? "  ::  " + s.functionName : "");
      totals.set(key, (totals.get(key) || 0) + s.duration);
      if (s.sourceURL && s.sourceURL.includes("userscript.html")) userScriptMs += s.duration;
      else otherScriptMs += s.duration;
    }
  }
  const top = [...totals]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([script, ms]) => ({ script, "total ms": Math.round(ms) }));

  const blocked = Math.round(frames.reduce((a, e) => a + e.blockingDuration, 0));

  console.log(
    `%c long frames: ${frames.length} | blocked total: ${blocked} ms | wall: ${wall} ms | USERSCRIPT: ${Math.round(
      userScriptMs,
    )} ms | YouTube/other: ${Math.round(otherScriptMs)} ms `,
    "background:#111;color:#0f0;padding:2px 4px",
  );
  console.table(rows);
  console.table(top);
})();
