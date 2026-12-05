<img width="1440" height="720" alt="ytlayout_header" src="https://github.com/user-attachments/assets/420b7fb5-714a-4963-b477-4921b5117bb4" />
This userscript sets the YouTube desktop layout to a 6-column grid, hides Shorts, and adjusts text spacing.

<img width="1280" height="720" alt="1" src="https://github.com/user-attachments/assets/23620adc-8e5c-4fa4-83bd-6ca18fd47f66" />
<img width="1280" height="720" alt="2" src="https://github.com/user-attachments/assets/3ec86517-5f2d-434e-a18b-a00c58c60dcf" />


## Features

- Sets a 6-column video grid on Home, Subscriptions, and Channel pages.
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

Open the script in your userscript manager. Edit the values under `ADJUSTABLE VALUES`, then save the file.

| Setting | Default | Function |
| :--- | :---: | :--- |
| `desiredColumnCount` | `6` | Sets the number of video columns in the grid. |
| `hideUnwantedContent` | `1` | `1` hides Shorts and extra shelves. `0` keeps defaults. |
| `disableWatchHoverEffects` | `1` | `1` disables Watch page hover effects. `0` keeps defaults. |
| `showFullTitles` | `0` | `1` shows full video titles. `0` uses default truncation. |
| `showFullChannelNames` | `0` | `1` shows full channel names. `0` uses default truncation. |

You can also adjust text scales, margins, and thumbnail widths in the same section.

## License

MIT License — Hardeep Shetty
