/*
 * A/B scroll benchmark — paste this whole block into the DevTools console on
 * youtube.com with the HOME feed visible. Use the exact same snippet for
 * baseline / A / B so the numbers are comparable.
 *
 * What it measures: long tasks (>50 ms main-thread blocks) during a fixed,
 * scripted scroll of the feed. This is the closest console-only proxy for
 * "does the page stutter", and it needs no DevTools expertise.
 *
 * Run it 3x per configuration and keep the median.
 */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Let the page settle and pre-load so we do not measure first-paint work.
  window.scrollTo(0, 0);
  await sleep(2000);

  const tasks = [];
  const maybeObserver = new PerformanceObserver((list) =>
    list.getEntries().forEach((e) => tasks.push(Math.round(e.duration))),
  );
  maybeObserver.observe({ entryTypes: ["longtask"] });

  const t0 = performance.now();
  for (let i = 0; i < 40; i++) {
    window.scrollBy(0, window.innerHeight * 0.9);
    await sleep(120);
  }
  maybeObserver.disconnect();

  const total = tasks.reduce((a, b) => a + b, 0);
  console.log(
    `%c long tasks: ${tasks.length} | total: ${total} ms | longest: ${Math.max(0, ...tasks)} ms | wall: ${Math.round(
      performance.now() - t0,
    )} ms `,
    "background:#111;color:#0f0;padding:2px 4px",
  );
  console.table(tasks); // every entry is one main-thread block, in ms
})();
