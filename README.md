<img width="1440" height="720" alt="ytlayout_header" src="https://github.com/user-attachments/assets/420b7fb5-714a-4963-b477-4921b5117bb4" />
This userscript sets the YouTube desktop layout to a 6-column grid, hides Shorts, and adjusts text spacing.

<img width="1280" height="720" alt="1" src="https://github.com/user-attachments/assets/23620adc-8e5c-4fa4-83bd-6ca18fd47f66" />
<img width="1280" height="720" alt="2" src="https://github.com/user-attachments/assets/3ec86517-5f2d-434e-a18b-a00c58c60dcf" />


## Features

- Sets a video grid on Home, Subscriptions, and Channel pages, 3 to 8 columns, chosen from the userscript manager menu.
- Hides Shorts from feeds, search results, the sidebar, and channel tabs.
- Hides masthead ads, feed ads, and ad-only search sections.
- Removes stuck loading spinners on the Search page.
- Hides verified and artist badges.
- Adjusts thumbnail widths, font sizes, and spacing across Home, Channel, Search, Watch, Sidebar, and Comment sections.
- Disables hover effects on Watch page buttons and the collapsed description box.

## Requirements

- A desktop web browser
- A userscript manager (for example, Tampermonkey or Violentmonkey)

## Installation

1. Make sure you have a userscript manager installed (like [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/)).
2. Install the script from [Greasy Fork](https://greasyfork.org/en/scripts/604093-youtube-layout-fix-optimized-for-multi-column-grid-no-shorts).
3. Refresh YouTube and enjoy!

## Configuration

Click the userscript manager's toolbar icon while on youtube.com. The script's
commands are listed there:

| Command | Default | Function |
| :--- | :---: | :--- |
| `Columns: 6 (click to change)` | `6` | Video columns in the grid, 3 to 8. Reloads the page. |
| `Hide Shorts & ads` | ON | Shorts cards and chip, shelves, and ad-only search sections. |
| `Full video titles` | OFF | Stop truncating grid and search titles. |
| `Full channel names` | OFF | Stop truncating channel names. |
| `Disable watch hovers` | ON | Remove hover feedback on Watch page buttons and the collapsed description. |
| `Skip off-screen cards` | OFF | `content-visibility: auto` on grid cards. Worth testing on a slow machine. |
| `Timing debug` | OFF | Record every cleanup pass; read it with `performance.getEntriesByName("gm-cleanup")`. |

Settings are stored by the userscript manager, so they survive updates. The
fallback defaults are the `DEFAULTS` object at the top of the script, and text
scales, margins and thumbnail widths are still constants in the same section.

## Performance

The layout is CSS. JavaScript is limited to the two things CSS cannot express:
removing search sections that hold only an ad, and hiding the Shorts chip, which
needs a text match. The `MutationObserver` callback touches no DOM — it folds
mutation records into two flags — and the real work runs at most once per 200 ms,
only for the page that needs it. The observer is suspended while the tab is
hidden.

`ab-test/` holds the two measurement snippets, the results, and the one-liner to
fetch the previous build for a comparison run.

## Releasing

Greasy Fork is the distribution channel: it serves the `@updateURL` that every
installed copy polls, so a release is only "out" once Greasy Fork has it. It
does **not** read this repository by itself. A push reaches it only through the
sync webhook, which is one-time setup:

1. Sign in on Greasy Fork and open <https://greasyfork.org/en/users/webhook-info>.
   The page prints your personal **Payload URL** and **Secret**, and lets you
   point an existing script at a sync URL.
2. Sync URL — the raw file, three hyphens, spaces percent-encoded:
   ```
   https://raw.githubusercontent.com/Dashetty/YouTube-Layout-Fix---Optimized-for-Multi-Column-Grid-No-Shorts/refs/heads/main/YT%20OLD%20Layout%20Optimizedd.js
   ```
3. On GitHub: **Settings → Webhooks → Add webhook**. Content type
   `application/json`, the secret from step 1, and event **Just the push event**.

After that, any push that modifies the script file updates Greasy Fork on its
own. Two things it will not forgive:

- **Bump `@version` with every content change.** Greasy Fork needs a version
  higher than the one already published.
- **The repo name has three hyphens** (`Fix---Optimized`). The old 5.33 header
  carried a two-hyphen raw URL, which 404s.

A one-off, without the webhook: paste the file at
<https://greasyfork.org/en/scripts/604093/versions/new>.

## License

MIT License — Hardeep Shetty
