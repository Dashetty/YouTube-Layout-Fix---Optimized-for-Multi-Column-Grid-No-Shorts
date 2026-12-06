// ==UserScript==
// @name         YouTube Layout Fix - Optimized for Multi-Column Grid + No Shorts
// @namespace    http://tampermonkey.net/
// @version      6.1.0
// @description  Forces a multi-column grid, hides ads/Shorts/unwanted shelves, fixes channel/search/watch layout bugs, and adjusts text spacing.
// @author       Hardeep Shetty
// @match        https://www.youtube.com/*
// @noframes
// @grant        GM_addStyle
// @grant        GM_registerMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_info
// @run-at       document-start
// @license      MIT
// @downloadURL https://update.greasyfork.org/scripts/604093/YouTube%20Layout%20Fix%20-%20Optimized%20for%20Multi-Column%20Grid%20%2B%20No%20Shorts.user.js
// @updateURL https://update.greasyfork.org/scripts/604093/YouTube%20Layout%20Fix%20-%20Optimized%20for%20Multi-Column%20Grid%20%2B%20No%20Shorts.meta.js
// ==/UserScript==

/*
 * v6.0.0 - performance rewrite
 * -----------------------------------------------------------------------------
 * The rendering (CSS) is intentionally close to 5.34 so nothing looks different.
 * What changed is *when* and *how much* JavaScript runs:
 *
 *  1. Strategy is styled with CSS only. JS now does just the two things CSS
 *     cannot express: removing otherwise-empty search ad sections and hiding
 *     the "Shorts" chip (which needs a text match).
 *  2. The MutationObserver callback is now O(number of inserted nodes) and does
 *     no DOM queries at all. It only flips two bit flags.
 *  3. The expensive work happens in a single debounced flush (200 ms quiet
 *     period) instead of once per animation frame (up to 60x/sec).
 *  4. Flush runs only the work whose flag was raised - search scans never run on
 *     the home page, chip scans never run on the watch page, etc.
 *  5. Observer is disconnected while the tab is hidden and re-armed on return.
 *  6. Non-element insertions (text nodes) are rejected before any string work.
 *  7. Node tag comparisons use `localName` instead of `tagName.toLowerCase()`.
 *  8. @noframes - the script no longer boots inside /embed/ iframes.
 *  9. Two chained `:has()` guards collapsed into one (halves style invalidation
 *     cost for the grid metadata rules).
 * 10. Chips are latched per element (expando, no attribute writes) instead of a
 *     global boolean, so re-rendered chip bars are handled correctly.
 * 11. Search ad sections are remembered per node but re-validated on removal, and
 *     every step is individually try/catch'ed so one failure cannot cascade.
 *
 * 6.0.1 - reverted the extra ad-renderer selectors added in 6.0.0. Hiding ad
 *         slots that YouTube is still measuring risks a layout/retry loop, and
 *         it was never part of the original behaviour. Exactly 5.34's set now.
 *
 * 6.1.0 - CSS pass against good-css.com. No visual change in LTR:
 *         - overflow-x: clip on ytd-app. `hidden` made it a scroll container in
 *           both axes, which breaks position: sticky inside it.
 *         - logical properties (inline/block) replace every left/right, so the
 *           grid mirrors correctly in RTL. YouTube ships Arabic/Hebrew/Urdu.
 *         - aspect-ratio: 16/9 replaces the JS-computed shelf thumbnail height.
 *         - overflow-wrap: break-word on titles, so an unbroken string cannot
 *           widen a card past its grid cell.
 *         - min-inline-size: 0 on the search text column, so it can shrink.
 *         - Kept `overflow: hidden` (not clip) on the clamped/ellipsis rows:
 *           clip only draws the ellipsis in Chrome 150+/Safari 27.
 * -----------------------------------------------------------------------------
 */

(function () {
  "use strict";

  const VERSION =
    typeof GM_info !== "undefined" && GM_info && GM_info.script
      ? GM_info.script.version
      : "6.1.0";

  // ===========================================================================
  // 1. PREFS
  //    Values live in GM storage so they can be changed from the Tampermonkey
  //    menu. The constants below are the defaults used on a fresh install.
  // ===========================================================================

  const DEFAULTS = Object.freeze({
    columns: 6, // 3 - 8
    hideUnwanted: 1, // 1 = hide Shorts, ad shelves and unwanted shelves
    fullTitles: 0, // 1 = never truncate video titles
    fullChannels: 0, // 1 = never truncate channel names
    disableHovers: 1, // 1 = kill watch-page button/description hover feedback
    contentVisibility: 0, // 1 = skip painting off-screen grid cards (experiment)
    debugTiming: 0, // 1 = record flush time in performance.getEntriesByName("gm-cleanup")
  });

  function readPrefs() {
    const out = Object.assign({}, DEFAULTS);
    if (typeof GM_getValue !== "function") return out;
    for (const key of Object.keys(DEFAULTS)) {
      const raw = GM_getValue(key, DEFAULTS[key]);
      const num = Number(raw);
      if (Number.isFinite(num)) out[key] = num;
    }
    out.columns = Math.min(8, Math.max(3, Math.round(out.columns) || 6));
    return out;
  }

  const prefs = readPrefs();

  function savePref(key, value) {
    try {
      if (typeof GM_setValue === "function") GM_setValue(key, value);
    } catch (_) {
      /* storage unavailable - nothing sensible to do */
    }
    location.reload();
  }

  function togglePref(key) {
    savePref(key, prefs[key] ? 0 : 1);
  }

  function registerMenus() {
    if (typeof GM_registerMenuCommand !== "function") return;
    const flag = (v) => (v ? "ON" : "OFF");

    GM_registerMenuCommand(`Columns: ${prefs.columns} (click to change)`, () => {
      const answer = prompt("How many columns? (3 to 8)", String(prefs.columns));
      const n = parseInt(answer, 10);
      if (Number.isFinite(n) && n >= 3 && n <= 8) savePref("columns", n);
    });
    GM_registerMenuCommand(
      `Hide Shorts & ads: ${flag(prefs.hideUnwanted)} (click to toggle)`,
      () => togglePref("hideUnwanted"),
    );
    GM_registerMenuCommand(
      `Full video titles: ${flag(prefs.fullTitles)} (click to toggle)`,
      () => togglePref("fullTitles"),
    );
    GM_registerMenuCommand(
      `Full channel names: ${flag(prefs.fullChannels)} (click to toggle)`,
      () => togglePref("fullChannels"),
    );
    GM_registerMenuCommand(
      `Disable watch hovers: ${flag(prefs.disableHovers)} (click to toggle)`,
      () => togglePref("disableHovers"),
    );
    GM_registerMenuCommand(
      `Skip off-screen cards: ${flag(prefs.contentVisibility)} (click to toggle)`,
      () => togglePref("contentVisibility"),
    );
    GM_registerMenuCommand(
      `Timing debug: ${flag(prefs.debugTiming)} (click to toggle)`,
      () => togglePref("debugTiming"),
    );
  }

  // ===========================================================================
  // 2. TUNABLES (static values - change these in the file if you want)
  // ===========================================================================

  // === General Grid Layout ===
  const desiredColumnCount = prefs.columns;
  const columnsMedium = Math.min(desiredColumnCount, 5); // under 1500px wide
  const columnsSmall = Math.min(desiredColumnCount, 4); // under 1200px wide
  const gridEdgePadding = "24px";
  const gridItemHorizontalMargin = "6px";
  const gridItemBottomMargin = "24px";

  // === Grid Items - Text & Spacing ===
  const gridTitleScale = 1.08;
  const gridChannelScale = 1.15;
  const gridMetadataScale = 1.2;
  const gridChannelMarginTop = "-1px";
  const gridMetaMarginTop = "-4px";
  const gridBylineMarginBottom = "5px";

  // === Channel Page Specifics ===
  const channelShelfItemWidth = 230;

  // === Search Results Page - Layout ===
  const searchThumbnailWidth = "350px";
  const searchResultsSectionMarginBottom = "0px";

  // === Search Results Page - Text Sizes ===
  const searchTitleScale = 1.4;
  const searchChannelScale = 1.2;
  const searchVideoViewsDateScale = 1.6;
  const searchMetaSnippetScale = 1.35;
  const searchChannelSubMetaScale = 1.6;
  const searchPlaylistMetaSizeOffset = 2;

  // === Search Results Page - Channel Item Layout ===
  const searchChannelAvatarMaxWidth = "362px";
  const searchChannelTextMaxWidth = "630px";

  // === Watch Page - Below Video Player ===
  const watchOwnerChannelScale = 1.5;
  const watchTopRowMarginTop = "5px";
  const watchBottomRowMarginTop = "10px";
  const watchSubCountMarginTop = "-3.5px";

  // === Sidebar ===
  const sidebarTitleScale = 1.05;
  const sidebarChannelNameScale = 1.3;
  const sidebarViewsDateScale = 1.2;
  const sidebarTitleMarginBottom = "6px";
  const sidebarBadgeScale = 0.85;
  const sidebarBadgeMarginTop = "2px";
  const sidebarBadgeMarginBottom = "0px";
  const sidebarThumbnailPercent = 35;

  // === Comment Section ===
  const commentTextScale = 1.25;
  const commentMetaScale = 1.1;

  // --- Technical Values ---
  const minimalPxReduction = "0.01px";

  // ===========================================================================
  // 3. STYLESHEET
  //    Built once, injected once, before first paint.
  // ===========================================================================

  const css = [];
  const push = (block) => css.push(block);

  push(`
        :root {
           --gm-cols: ${desiredColumnCount};
           --gm-grid-title-size: ${gridTitleScale}em;
           --gm-grid-channel-size: ${gridChannelScale}em;
           --gm-grid-metadata-size: ${gridMetadataScale}em;
           --gm-grid-metadata-final-size: calc(1.3rem * ${gridMetadataScale});
           --gm-watch-owner-channel-size: ${watchOwnerChannelScale}em;
           --gm-watch-title-size: 1.5rem;
           --gm-sidebar-title-size: ${sidebarTitleScale}em;
           --gm-sidebar-channel-size: ${sidebarChannelNameScale}em;
           --gm-sidebar-viewsdate-size: ${sidebarViewsDateScale}em;
           --gm-sidebar-badge-size: ${sidebarBadgeScale}em;
           --gm-search-title-scale: ${searchTitleScale};
           --gm-search-channel-scale: ${searchChannelScale};
           --gm-search-title-size: calc(1.0rem * var(--gm-search-title-scale));
           --gm-search-channel-size: calc(0.8em * var(--gm-search-channel-scale));
           --gm-search-metasnippet-size: calc(0.8em * ${searchMetaSnippetScale});
           --gm-search-video-views-date-size: calc(0.78rem * ${searchVideoViewsDateScale});
           --gm-search-channel-submeta-size: calc(0.8rem * ${searchChannelSubMetaScale});
           --gm-comment-text-final-size: calc(1rem * ${commentTextScale});
           --gm-comment-meta-final-size: calc(0.8rem * ${commentMetaScale});
           --gm-search-playlist-meta-final-size: calc(var(--gm-search-video-views-date-size) + ${searchPlaylistMetaSizeOffset}px);
        }

        /* Fewer columns on smaller windows */
        @media (max-width: 1500px) {
            :root { --gm-cols: ${columnsMedium}; }
        }
        @media (max-width: 1200px) {
            :root { --gm-cols: ${columnsSmall}; }
        }

        /* === GLOBAL FIXES & STYLES === */

        /* Hide Verified & Artist Badges */
        ytd-badge-supported-renderer:has(.badge.badge-style-type-verified),
        ytd-badge-supported-renderer:has(.badge.badge-style-type-verified-artist),
        ytd-author-comment-badge-renderer yt-icon,
        .yt-core-attributed-string__image-element:not(img),
        .ytAttributedStringImageElement,
        .ytAttributedStringInlineBlockMod,
        .ytContentMetadataViewModelIcon {
            display: none !important;
        }

        /* UI Annoyance Fixes */
        /* clip, not hidden: overflow-x: hidden makes ytd-app a scroll container
           in both axes, which breaks position: sticky inside it and swallows
           scroll chaining. clip cuts the same overflow and makes no scroll
           container. hidden stays first as the fallback. */
        ytd-app {
            overflow-x: hidden !important;
            overflow-x: clip !important;
        }
        html.fullscreen,
        html.fullscreen body {
            overflow-x: hidden !important;
            overflow-x: clip !important;
        }
        .ytp-fullscreen-button::after,
        #contentContainer::after,
        .ytp-play-button::before {
            content: none !important;
        }
        /* Home header height (gm-home class toggled by JS on navigation) */
        html.gm-home #frosted-glass.with-chipbar {
            height: 56px !important;
        }

        /* === MAIN GRID LAYOUT & STYLING === */

        /* Hide Unwanted Grid Items, Shelves & Ads */
        #masthead-ad,
        ytd-rich-item-renderer:has(ytd-ad-slot-renderer),
        ytd-rich-section-renderer {
            display: none !important;
        }

        /* Grid Container */
        #contents.ytd-rich-grid-renderer {
            padding-inline: ${gridEdgePadding} !important;
            box-sizing: border-box !important;
            width: 100% !important;
        }
        ytd-browse[page-subtype="channels"] #contents.ytd-rich-grid-renderer,
        ytd-browse[page-subtype="channels"] ytd-item-section-renderer #contents > ytd-rich-grid-renderer {
            padding-inline: ${gridEdgePadding} !important;
            box-sizing: border-box !important;
            width: 100% !important;
        }

        /* Force single row to wrap vertically (History / metadata row) */
        .ytContentMetadataViewModelMetadataRowMetadataRowPadding {
            display: flex !important;
            flex-wrap: wrap !important;
            height: auto !important;
            line-height: normal !important;
        }
        .ytContentMetadataViewModelMetadataRowMetadataRowPadding .ytContentMetadataViewModelMetadataText:first-of-type,
        .ytContentMetadataViewModelMetadataRowMetadataRowPadding .ytContentMetadataViewModelMetadataText:first-of-type a {
            display: block !important;
            width: 100% !important;
            font-size: var(--gm-grid-channel-size) !important;
            margin-bottom: 2px !important;
        }
        .ytContentMetadataViewModelMetadataRowMetadataRowPadding .ytContentMetadataViewModelMetadataText:not(:first-of-type),
        .ytContentMetadataViewModelMetadataRowMetadataRowPadding .ytContentMetadataViewModelDelimiter,
        .ytContentMetadataViewModelMetadataRowMetadataRowPadding .ytContentMetadataViewModelLeadingIcon {
            font-size: var(--gm-grid-metadata-size) !important;
        }

        /* Force row wrap on Home grid lockup items (non-playlist) */
        ytd-rich-item-renderer yt-lockup-view-model:not(:has(.ytLockupViewModelCollectionStack2, a[href*="/playlist"])) .ytContentMetadataViewModelMetadataRow {
            display: flex !important;
            flex-wrap: wrap !important;
            height: auto !important;
            line-height: normal !important;
        }
        ytd-rich-item-renderer yt-lockup-view-model:not(:has(.ytLockupViewModelCollectionStack2, a[href*="/playlist"])) .ytContentMetadataViewModelMetadataRow .ytContentMetadataViewModelMetadataText:first-of-type,
        ytd-rich-item-renderer yt-lockup-view-model:not(:has(.ytLockupViewModelCollectionStack2, a[href*="/playlist"])) .ytContentMetadataViewModelMetadataRow .ytContentMetadataViewModelMetadataText:first-of-type a {
            display: block !important;
            width: 100% !important;
            font-size: var(--gm-grid-channel-size) !important;
            margin-bottom: 2px !important;
        }
        ytd-rich-item-renderer yt-lockup-view-model:not(:has(.ytLockupViewModelCollectionStack2, a[href*="/playlist"])) .ytContentMetadataViewModelMetadataRow .ytContentMetadataViewModelMetadataText:not(:first-of-type),
        ytd-rich-item-renderer yt-lockup-view-model:not(:has(.ytLockupViewModelCollectionStack2, a[href*="/playlist"])) .ytContentMetadataViewModelMetadataRow .ytContentMetadataViewModelDelimiter {
            font-size: var(--gm-grid-metadata-size) !important;
        }

        /* Unified Grid Item Layout (ALL feeds) */
        #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer {
            margin-inline: ${gridItemHorizontalMargin} !important;
            margin-bottom: ${gridItemBottomMargin} !important;
            max-width: calc(100% / var(--gm-cols) - ${gridItemHorizontalMargin} * 2 - ${minimalPxReduction}) !important;
        }
        :is(ytd-browse[page-subtype="home"],
            ytd-browse[page-subtype="subscriptions"],
            ytd-browse[page-subtype="channels"])
            #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer {
            border: none !important;
        }

        /* Title styling (all rich items) */
        ytd-rich-item-renderer .yt-lockup-metadata-view-model-wiz__title,
        ytd-rich-item-renderer .ytLockupMetadataViewModelTitle,
        ytd-rich-item-renderer .ytLockupMetadataViewModelTitle span {
            font-size: var(--gm-grid-title-size) !important;
            line-height: 1.2em !important;
            max-height: 2.4em !important;
            overflow: hidden !important;
            text-overflow: ellipsis !important;
            display: -webkit-box !important;
            -webkit-line-clamp: 2 !important;
            -webkit-box-orient: vertical !important;
            margin-bottom: 1px !important;
        }

        /* Metadata text styling (all rich items) */
        ytd-rich-item-renderer .yt-content-metadata-view-model-wiz__metadata-text,
        ytd-rich-item-renderer .ytContentMetadataViewModelMetadataText,
        ytd-rich-item-renderer .ytContentMetadataViewModelMetadataText a,
        ytd-rich-item-renderer .ytAttributedStringHost,
        ytd-rich-item-renderer .ytAttributedStringLink {
            font-size: var(--gm-grid-metadata-size) !important;
            line-height: 1.3em !important;
            display: inline !important;
        }
        ytd-rich-item-renderer .yt-lockup-metadata-view-model-wiz__metadata {
            margin-top: ${gridMetaMarginTop} !important;
            line-height: 1.3em;
        }
        ytd-rich-item-renderer a.yt-core-attributed-string__link--call-to-action-color {
            font-size: 0.9em !important;
            margin-top: 2px !important;
        }

        /* A long unbroken string (a URL, a slug, a CJK compound) must not widen a
           card past its grid cell. break-word and never anywhere: anywhere also
           lowers the element's min-content width, which lets a sized box
           collapse. Ignored on the single-line ellipsis rows, so it is safe
           to apply broadly here. */
        ytd-rich-item-renderer :is(.ytLockupMetadataViewModelTitle,
            .yt-lockup-metadata-view-model-wiz__title,
            #video-title),
        ytd-search :is(.ytLockupMetadataViewModelTitle,
            a#video-title.ytd-video-renderer,
            #channel-title yt-formatted-string),
        ytd-compact-video-renderer #video-title,
        ytd-browse[page-subtype="channels"] ytd-grid-video-renderer #video-title {
            overflow-wrap: break-word !important;
        }

        /* Rule Set 1A: Legacy renderer (home / subs / channels) */
        :is(ytd-browse[page-subtype="home"],
            ytd-browse[page-subtype="subscriptions"],
            ytd-browse[page-subtype="channels"])
            ytd-rich-item-renderer #video-title.ytd-rich-grid-media {
            font-size: var(--gm-grid-title-size) !important;
            line-height: 1.2em !important;
            max-height: 2.4em !important;
            overflow: hidden;
            text-overflow: ellipsis;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
            margin-bottom: 1px !important;
        }
        :is(ytd-browse[page-subtype="home"],
            ytd-browse[page-subtype="subscriptions"],
            ytd-browse[page-subtype="channels"])
            ytd-rich-item-renderer #byline-container {
            white-space: nowrap !important;
            overflow: hidden !important;
            text-overflow: ellipsis !important;
            display: flex !important;
            align-items: center !important;
            margin-top: ${gridChannelMarginTop} !important;
            line-height: 1.2em !important;
            gap: 0 !important;
        }
        :is(ytd-browse[page-subtype="home"],
            ytd-browse[page-subtype="subscriptions"],
            ytd-browse[page-subtype="channels"])
            ytd-rich-item-renderer ytd-channel-name {
            font-size: var(--gm-grid-channel-size) !important;
            line-height: 1.25em !important;
            display: inline-block !important;
            overflow: hidden !important;
            text-overflow: ellipsis !important;
            flex-grow: 1 !important;
            min-inline-size: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            vertical-align: baseline !important;
        }
        :is(ytd-browse[page-subtype="home"],
            ytd-browse[page-subtype="subscriptions"],
            ytd-browse[page-subtype="channels"])
            ytd-rich-item-renderer #metadata-line {
            line-height: 1.3em !important;
            margin-top: ${gridMetaMarginTop} !important;
            display: block !important;
            white-space: nowrap !important;
            overflow: hidden !important;
            text-overflow: ellipsis !important;
        }
        :is(ytd-browse[page-subtype="home"],
            ytd-browse[page-subtype="subscriptions"],
            ytd-browse[page-subtype="channels"])
            ytd-rich-item-renderer #metadata-line > span {
            font-size: var(--gm-grid-metadata-final-size) !important;
            line-height: 1.2em !important;
            display: inline !important;
            vertical-align: baseline !important;
        }
        :is(ytd-browse[page-subtype="home"],
            ytd-browse[page-subtype="subscriptions"],
            ytd-browse[page-subtype="channels"])
            ytd-rich-item-renderer #metadata-line > span:first-of-type {
            margin-inline-end: 0.5em !important;
        }
        :is(ytd-browse[page-subtype="home"],
            ytd-browse[page-subtype="subscriptions"],
            ytd-browse[page-subtype="channels"])
            ytd-rich-item-renderer #metadata-line > span:first-of-type::after {
            content: none !important;
        }

        /* Rule Set 1B: Modern renderer (home / subs) */
        :is(ytd-browse[page-subtype="home"],
            ytd-browse[page-subtype="subscriptions"])
            ytd-rich-item-renderer .yt-lockup-metadata-view-model__title,
        ytd-rich-item-renderer .ytLockupMetadataViewModelTitle,
        ytd-rich-item-renderer .ytLockupMetadataViewModelTitle .ytAttributedStringHost {
            font-size: var(--gm-grid-title-size) !important;
            line-height: 1.2em !important;
            max-height: 2.4em !important;
            -webkit-line-clamp: 2 !important;
            margin-bottom: 1px !important;
        }
        :is(ytd-browse[page-subtype="home"],
            ytd-browse[page-subtype="subscriptions"])
            ytd-rich-item-renderer .yt-lockup-metadata-view-model__metadata {
            margin-top: ${gridChannelMarginTop} !important;
        }
        :is(ytd-browse[page-subtype="home"],
            ytd-browse[page-subtype="subscriptions"])
            ytd-rich-item-renderer .yt-content-metadata-view-model__metadata-row:first-of-type .yt-core-attributed-string > span,
        ytd-rich-item-renderer .ytContentMetadataViewModelMetadataRow:first-of-type .yt-core-attributed-string,
        ytd-rich-item-renderer .ytContentMetadataViewModelMetadataRow:first-of-type .ytAttributedStringHost,
        ytd-rich-item-renderer .ytContentMetadataViewModelMetadataRow:first-of-type .ytAttributedStringLink {
            font-size: var(--gm-grid-channel-size) !important;
            line-height: 1.25em !important;
        }
        :is(ytd-browse[page-subtype="home"],
            ytd-browse[page-subtype="subscriptions"])
            ytd-rich-item-renderer .yt-content-metadata-view-model__metadata-row:last-of-type .yt-core-attributed-string,
        ytd-rich-item-renderer .ytContentMetadataViewModelMetadataRow:not(:only-child):last-of-type .yt-core-attributed-string,
        ytd-rich-item-renderer .ytContentMetadataViewModelMetadataRow:not(:only-child):last-of-type .ytAttributedStringHost,
        ytd-rich-item-renderer .ytContentMetadataViewModelDelimiter {
            font-size: var(--gm-grid-metadata-final-size) !important;
            line-height: 1.2em !important;
            display: inline !important;
            vertical-align: baseline !important;
        }
        :is(ytd-browse[page-subtype="home"],
            ytd-browse[page-subtype="subscriptions"])
            ytd-rich-item-renderer .yt-content-metadata-view-model__metadata-row {
            margin-top: 0 !important;
            margin-bottom: 0 !important;
        }

        /* === CHANNEL PAGE SPECIFIC STYLES === */

        ytd-browse[page-subtype="channels"] ytd-rich-grid-renderer > #contents > ytd-grid-video-renderer {
            max-width: calc(100% / var(--gm-cols) - ${gridItemHorizontalMargin} * 2 - ${minimalPxReduction}) !important;
        }
        ytd-browse[page-subtype="channels"] ytd-grid-video-renderer #video-title {
            font-size: var(--gm-grid-title-size) !important;
            line-height: 1.2em !important;
            max-height: 2.4em !important;
            overflow: hidden;
            text-overflow: ellipsis;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
            margin-bottom: 1px !important;
        }
        ytd-browse[page-subtype="channels"] ytd-grid-video-renderer #metadata-line {
            line-height: 1.3em !important;
            margin-top: ${gridMetaMarginTop} !important;
            display: block !important;
            white-space: nowrap !important;
            overflow: hidden !important;
            text-overflow: ellipsis !important;
        }
        ytd-browse[page-subtype="channels"] ytd-shelf-renderer .ytContentMetadataViewModelMetadataText,
        ytd-browse[page-subtype="channels"] ytd-shelf-renderer .ytContentMetadataViewModelDelimiter {
            font-size: var(--gm-grid-metadata-size) !important;
        }
        ytd-browse[page-subtype="channels"] ytd-grid-video-renderer #metadata-line > span {
            font-size: var(--gm-grid-metadata-size) !important;
            line-height: 1.2em !important;
            display: inline !important;
            vertical-align: baseline !important;
        }
        ytd-browse[page-subtype="channels"] ytd-grid-video-renderer #byline-container {
            margin-bottom: ${gridBylineMarginBottom} !important;
        }
        ytd-shelf-renderer:not(:has(ytd-thumbnail[size="large"])) yt-horizontal-list-renderer ytd-grid-video-renderer {
            margin-block: 0 !important;
            margin-inline: ${gridItemHorizontalMargin} !important;
        }
        ytd-shelf-renderer ytd-grid-video-renderer:has(ytd-thumbnail[size="large"]),
        yt-horizontal-list-renderer[grid-video-width="354"] yt-lockup-view-model {
            width: ${channelShelfItemWidth}px !important;
            margin-block: 0 !important;
            margin-inline: ${gridItemHorizontalMargin} !important;
        }
        /* The box keeps 16:9 at any card width, so there is no height constant
           to keep in sync in JS. */
        ytd-shelf-renderer ytd-grid-video-renderer:has(ytd-thumbnail[size="large"]) ytd-thumbnail,
        yt-horizontal-list-renderer[grid-video-width="354"] .ytLockupViewModelContentImage {
            width: 100% !important;
            height: auto !important;
            aspect-ratio: 16 / 9 !important;
        }

        /* === SEARCH RESULTS PAGE (/results) === */

        ytd-search-header-renderer[has-chip-bar] {
            margin-bottom: 16px !important;
        }
        ytd-search ytd-item-section-renderer {
            margin-bottom: ${searchResultsSectionMarginBottom} !important;
            margin-top: 0 !important;
        }

        /* Video Items */
        ytd-search ytd-item-section-renderer ytd-video-renderer[is-search] {
            display: flex !important;
            margin-bottom: 0 !important;
            align-items: flex-start !important;
        }
        ytd-search ytd-item-section-renderer ytd-video-renderer[is-search] #dismissible ytd-thumbnail.ytd-video-renderer {
            width: ${searchThumbnailWidth} !important;
            min-width: ${searchThumbnailWidth} !important;
            max-width: ${searchThumbnailWidth} !important;
            flex-basis: ${searchThumbnailWidth} !important;
            flex-shrink: 0 !important;
        }
        ytd-search ytd-video-renderer[is-search] #dismissible {
            display: flex !important;
            width: 100% !important;
        }
        ytd-search ytd-video-renderer[is-search] #dismissible .text-wrapper {
            margin-inline-start: 12px !important;
            flex-grow: 1 !important;
            /* Without this the default min-width: auto keeps the column at its
               longest line and the title/snippet overflow the row. */
            min-inline-size: 0 !important;
            display: flex !important;
            flex-direction: column !important;
        }
        ytd-search ytd-item-section-renderer ytd-video-renderer[is-search] a#video-title.ytd-video-renderer,
        ytd-search ytd-item-section-renderer ytd-video-renderer[is-search] a#video-title.ytd-video-renderer yt-formatted-string {
            font-size: var(--gm-search-title-size) !important;
            line-height: 1.25em !important;
            max-height: 2.5em !important;
            -webkit-line-clamp: 2 !important;
            display: -webkit-box !important;
            -webkit-box-orient: vertical !important;
            overflow: hidden !important;
            text-overflow: ellipsis !important;
            margin-bottom: 3px !important;
        }
        ytd-search ytd-item-section-renderer ytd-video-renderer[is-search] #metadata-line.ytd-video-meta-block span.inline-metadata-item {
            font-size: var(--gm-search-video-views-date-size) !important;
            line-height: 1.3em !important;
        }
        ytd-search ytd-item-section-renderer ytd-video-renderer[is-search] #channel-name.ytd-video-renderer yt-formatted-string > a,
        ytd-search ytd-item-section-renderer ytd-video-renderer[is-search] #channel-name.ytd-video-renderer yt-formatted-string {
            font-size: var(--gm-search-channel-size) !important;
            line-height: 1.3em !important;
        }
        ytd-search ytd-item-section-renderer ytd-video-renderer[is-search] #channel-thumbnail.ytd-video-renderer {
            width: 20px !important;
            height: 20px !important;
        }
        ytd-search ytd-item-section-renderer ytd-video-renderer[is-search] .metadata-snippet-container.ytd-video-renderer yt-formatted-string.metadata-snippet-text,
        ytd-search ytd-item-section-renderer ytd-video-renderer[is-search] .metadata-snippet-container-one-line.ytd-video-renderer yt-formatted-string.metadata-snippet-text {
            font-size: 1.2rem !important;
            line-height: 1.3em !important;
            max-height: 2.6em !important;
            overflow: hidden !important;
            display: -webkit-box !important;
            -webkit-line-clamp: 2 !important;
            -webkit-box-orient: vertical !important;
        }
        ytd-search ytd-item-section-renderer ytd-video-renderer[is-search] .metadata-snippet-container.ytd-video-renderer,
        ytd-search ytd-item-section-renderer ytd-video-renderer[is-search] .metadata-snippet-container-one-line.ytd-video-renderer {
            width: 100% !important;
            max-width: none !important;
            display: block !important;
            margin-top: 4px !important;
        }
        ytd-search ytd-item-section-renderer ytd-video-renderer[is-search] #expandable-metadata.ytd-video-renderer {
            display: none !important;
        }

        /* Playlist Items (in Search) */
        ytd-search ytd-item-section-renderer yt-lockup-view-model .yt-lockup-view-model--horizontal,
        ytd-search ytd-item-section-renderer yt-lockup-view-model .ytLockupViewModelHorizontal {
            display: flex !important;
            align-items: flex-start !important;
            margin-bottom: 0 !important;
        }
        ytd-search ytd-item-section-renderer yt-lockup-view-model a.yt-lockup-view-model__content-image,
        ytd-search ytd-item-section-renderer yt-lockup-view-model a.ytLockupViewModelContentImage {
            width: ${searchThumbnailWidth} !important;
            min-width: ${searchThumbnailWidth} !important;
            max-width: ${searchThumbnailWidth} !important;
            flex-basis: ${searchThumbnailWidth} !important;
            flex-shrink: 0 !important;
            margin-inline-end: 12px !important;
        }
        ytd-search ytd-item-section-renderer yt-lockup-view-model .yt-lockup-view-model__metadata,
        ytd-search ytd-item-section-renderer yt-lockup-view-model .ytLockupViewModelMetadata {
            position: relative !important;
            flex: 1 !important;
            width: auto !important;
            max-width: none !important;
        }
        ytd-search ytd-item-section-renderer yt-lockup-view-model .yt-lockup-metadata-view-model,
        ytd-search ytd-item-section-renderer .ytLockupMetadataViewModel {
            width: 100%;
        }
        ytd-search ytd-item-section-renderer yt-lockup-view-model .yt-lockup-metadata-view-model__text-container,
        ytd-search ytd-item-section-renderer .ytLockupMetadataViewModelTextContainer {
            width: 100% !important;
            padding-inline-end: 44px !important;
            box-sizing: border-box !important;
        }
        ytd-search ytd-item-section-renderer yt-lockup-view-model .yt-lockup-metadata-view-model__menu-button,
        ytd-search ytd-item-section-renderer .ytLockupMetadataViewModelMenuButton {
            position: absolute !important;
            inset-block-start: -11px !important;
            inset-inline-end: 0px !important;
            width: 40px !important;
            height: 40px !important;
            z-index: 5 !important;
            display: flex !important;
            align-items: center !important;
            justify-content: center !important;
        }
        ytd-search ytd-item-section-renderer yt-lockup-view-model .yt-lockup-metadata-view-model__menu-button button-view-model > button.yt-spec-button-shape-next {
            width: 40px !important;
            height: 40px !important;
            padding: 8px !important;
            box-sizing: border-box !important;
            display: flex !important;
            align-items: center !important;
            justify-content: center !important;
        }
        ytd-search ytd-item-section-renderer yt-lockup-view-model .yt-lockup-metadata-view-model__menu-button button-view-model > button.yt-spec-button-shape-next .yt-spec-button-shape-next__icon {
            margin: 0 !important;
        }
        ytd-search ytd-item-section-renderer yt-lockup-view-model .yt-lockup-metadata-view-model__title,
        ytd-search ytd-item-section-renderer .ytLockupMetadataViewModelTitle {
            font-size: var(--gm-search-title-size) !important;
            line-height: 1.25em !important;
            max-height: 2.5em !important;
            -webkit-line-clamp: 2 !important;
            display: -webkit-box !important;
            -webkit-box-orient: vertical !important;
            overflow: hidden !important;
            text-overflow: ellipsis !important;
            margin-bottom: 4px !important;
        }
        ytd-search ytd-item-section-renderer yt-lockup-view-model .yt-content-metadata-view-model > .yt-content-metadata-view-model__metadata-row:not(:first-of-type) .yt-content-metadata-view-model__metadata-text {
            font-size: var(--gm-search-metasnippet-size) !important;
            line-height: 1.3em !important;
        }
        ytd-search ytd-item-section-renderer yt-lockup-view-model .yt-content-metadata-view-model > .yt-content-metadata-view-model__metadata-row:first-of-type .yt-content-metadata-view-model__metadata-text,
        ytd-search ytd-item-section-renderer yt-lockup-view-model .yt-content-metadata-view-model > .yt-content-metadata-view-model__metadata-row:last-of-type .yt-content-metadata-view-model__metadata-text,
        ytd-search ytd-item-section-renderer .ytContentMetadataViewModelMetadataText {
            font-size: var(--gm-search-playlist-meta-final-size) !important;
            line-height: 1.3em !important;
        }
        ytd-search ytd-item-section-renderer yt-lockup-view-model .yt-content-metadata-view-model__metadata-row {
            margin-bottom: 2px;
        }

        /* Channel Items (in Search) */
        ytd-search ytd-item-section-renderer ytd-channel-renderer {
            display: block;
            margin-bottom: 0 !important;
            width: 100%;
        }
        ytd-search ytd-item-section-renderer ytd-channel-renderer #content-section {
            display: flex !important;
            flex-direction: row !important;
            align-items: flex-start !important;
        }
        ytd-search ytd-item-section-renderer ytd-channel-renderer #avatar-section {
            max-width: ${searchChannelAvatarMaxWidth} !important;
            min-width: 240px !important;
            margin-inline-end: 16px !important;
            flex-shrink: 0 !important;
        }
        ytd-search ytd-item-section-renderer ytd-channel-renderer[use-bigger-thumbs][bigger-thumb-style=BIG] #avatar-section,
        ytd-search ytd-item-section-renderer ytd-channel-renderer[use-bigger-thumbs] #avatar-section {
            max-width: ${searchChannelAvatarMaxWidth} !important;
        }
        ytd-search ytd-item-section-renderer ytd-channel-renderer #info-section {
            flex-grow: 1 !important;
            min-inline-size: 0;
            display: flex !important;
            flex-direction: row !important;
            align-items: flex-start !important;
        }
        ytd-search ytd-item-section-renderer ytd-channel-renderer #info-section a#main-link {
            max-width: ${searchChannelTextMaxWidth} !important;
            flex-grow: 1;
            min-inline-size: 0;
            display: block;
        }
        ytd-search ytd-item-section-renderer ytd-channel-renderer #buttons {
            display: flex !important;
            align-items: center !important;
            flex-shrink: 0 !important;
            margin-inline-start: 16px !important;
            padding-inline-end: 72px !important;
            box-sizing: border-box !important;
        }
        ytd-search ytd-item-section-renderer ytd-channel-renderer #channel-title yt-formatted-string {
            font-size: var(--gm-search-title-size) !important;
            line-height: 1.3em !important;
            display: -webkit-box !important;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical !important;
            overflow: hidden !important;
            text-overflow: ellipsis !important;
        }
        ytd-search ytd-item-section-renderer ytd-channel-renderer #metadata yt-formatted-string,
        ytd-search ytd-item-section-renderer ytd-channel-renderer #metadata span {
            font-size: var(--gm-search-channel-submeta-size) !important;
            line-height: 1.4em !important;
        }
        ytd-search ytd-item-section-renderer ytd-channel-renderer #metadata {
            margin-top: 2px !important;
        }
        ytd-search ytd-item-section-renderer ytd-channel-renderer #description {
            font-size: 1.2rem !important;
            line-height: 1.3em !important;
            -webkit-line-clamp: 2 !important;
            display: -webkit-box !important;
            -webkit-box-orient: vertical !important;
            overflow: hidden !important;
            text-overflow: ellipsis !important;
            margin-top: 4px !important;
        }

        /* === WATCH PAGE (/watch) === */

        .title.ytd-video-primary-info-renderer h1.ytd-video-primary-info-renderer {
            font-size: var(--gm-watch-title-size) !important;
            line-height: 1.2em !important;
        }
        #top-row.ytd-watch-metadata {
            margin-top: ${watchTopRowMarginTop} !important;
        }
        #bottom-row.ytd-watch-metadata {
            margin-top: ${watchBottomRowMarginTop} !important;
        }
        ytd-video-owner-renderer ytd-channel-name {
            font-size: var(--gm-watch-owner-channel-size) !important;
            line-height: 1.05em !important;
            margin: 0 !important;
            padding: 0 !important;
            display: block !important;
        }
        #owner-sub-count.ytd-video-owner-renderer {
            margin-top: ${watchSubCountMarginTop} !important;
            margin-bottom: 0 !important;
        }
        #description-inner #description .content.ytd-video-secondary-info-renderer,
        .ytd-expander.ytd-video-secondary-info-renderer {
            font-size: 0.8em !important;
            line-height: 1.35em !important;
        }
        #info-text.ytd-video-primary-info-renderer {
            font-size: 0.8em !important;
        }
    `);

  // === OPTIONAL: DISABLE WATCH PAGE HOVER EFFECTS ===
  if (prefs.disableHovers === 1) {
    push(`
            /* Subscribe Button (with fallback so obfuscated var misses don't break it) */
            .yt-spec-button-shape-next--mono.yt-spec-button-shape-next--filled:hover {
                background: var(--tffc2fd3a644f6275, transparent) !important;
                border-color: transparent !important;
            }

            /* Like, share and other tonal buttons */
            .yt-spec-button-shape-next--mono.yt-spec-button-shape-next--tonal:hover {
                background: var(--t7f4f2c6d54836ce0, transparent) !important;
                border-color: transparent !important;
            }

            /* Description Box (dark-mode only) */
            ytd-watch-metadata[description-collapsed] #description.ytd-watch-metadata:hover {
                background-color: #272727 !important;
                background: #272727 !important;
            }

            /* Global cleanup of feedback layers */
            yt-touch-feedback-shape, yt-interaction {
                display: none !important;
            }
        `);
  }

  push(`
        /* === SIDEBAR (Watch Page) === */

        #related a.ytLockupViewModelContentImage {
            width: ${sidebarThumbnailPercent}% !important;
            max-width: ${sidebarThumbnailPercent}% !important;
            flex-basis: ${sidebarThumbnailPercent}% !important;
            flex-shrink: 0 !important;
        }
        #related .ytContentMetadataViewModelMetadataRow:first-of-type .ytContentMetadataViewModelMetadataText {
            font-size: var(--gm-sidebar-channel-size) !important;
        }
        #related .ytContentMetadataViewModelMetadataRow:nth-child(2) .ytContentMetadataViewModelMetadataText,
        #related .ytContentMetadataViewModelDelimiter,
        #related .ytContentMetadataViewModelLeadingIcon {
            font-size: var(--gm-sidebar-viewsdate-size) !important;
        }
        ytd-compact-video-renderer h3.ytd-compact-video-renderer {
            margin-bottom: ${sidebarTitleMarginBottom} !important;
            margin-top: 0 !important;
        }
        #video-title.ytd-compact-video-renderer {
            font-size: var(--gm-sidebar-title-size) !important;
            line-height: 1.3em !important;
            max-height: 2.6em !important;
            overflow: hidden;
            text-overflow: ellipsis;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
        }
        ytd-compact-video-renderer ytd-channel-name {
            font-size: var(--gm-sidebar-channel-size) !important;
            line-height: 1.35em !important;
            margin-bottom: 1px !important;
        }
        ytd-compact-video-renderer #metadata-line span.inline-metadata-item {
            font-size: var(--gm-sidebar-viewsdate-size) !important;
            line-height: 1.45em !important;
        }
        ytd-compact-video-renderer ytd-badge-supported-renderer.badges {
            margin-top: ${sidebarBadgeMarginTop} !important;
            margin-bottom: ${sidebarBadgeMarginBottom} !important;
            font-size: var(--gm-sidebar-badge-size) !important;
            line-height: 1.2 !important;
        }

        /* === COMMENT SECTION === */

        ytd-comment-replies-renderer ytd-comment-view-model[is-reply] > #main > #expander {
            font-size: 1rem !important;
        }
        ytd-comment-view-model #expander > #content > yt-attributed-string#content-text {
            font-size: var(--gm-comment-text-final-size) !important;
            line-height: 1.5em !important;
        }
        ytd-comments ytd-comment-thread-renderer > ytd-comment-view-model:not([is-reply]) #header-author #author-text,
        ytd-comments ytd-comment-thread-renderer > ytd-comment-view-model:not([is-reply]) #header-author .published-time-text.ytd-comment-view-model a {
            font-size: var(--gm-comment-meta-final-size) !important;
            line-height: 1.4em !important;
        }
        ytd-comments ytd-comment-replies-renderer ytd-comment-view-model[is-reply] #header-author #author-text,
        ytd-comments ytd-comment-replies-renderer ytd-comment-view-model[is-reply] #header-author .published-time-text.ytd-comment-view-model a {
            font-size: calc(var(--gm-comment-meta-final-size) + 3px) !important;
            line-height: 1.4em !important;
        }
        #toolbar.ytd-comment-action-buttons-renderer {
            font-size: var(--gm-comment-meta-final-size) !important;
        }
        #header-author #author-text.ytd-comment-renderer {
            color: #aaa !important;
        }
    `);

  // === HIDE UNWANTED SHELVES & SHORTS ===
  if (prefs.hideUnwanted === 1) {
    push(`
            ytd-search ytd-shelf-renderer,
            ytd-search ytd-horizontal-list-renderer,
            ytd-search ytd-reel-shelf-renderer,
            ytd-search grid-shelf-view-model,
            ytd-search ytd-horizontal-card-list-renderer,
            ytd-search ytd-video-renderer[is-search]:has(a#thumbnail[href^="/shorts/"]),
            ytd-guide-entry-renderer:has(a#endpoint[title="Shorts"]),
            ytd-mini-guide-entry-renderer[aria-label="Shorts"],
            yt-chip-cloud-chip-renderer:has(yt-formatted-string#text[title="Shorts"]),
            yt-horizontal-list-renderer ytm-shorts-lockup-view-model-v2,
            ytd-rich-item-renderer:has(a[href^="/shorts/"]),
            yt-lockup-view-model:has(a[href^="/shorts/"]),
            yt-tab-shape[tab-title="Shorts"] {
                display: none !important;
            }
        `);
  }

  // === SHOW FULL TITLES ===
  if (prefs.fullTitles === 1) {
    push(`
            :is(ytd-browse[page-subtype="home"],
                ytd-browse[page-subtype="subscriptions"],
                ytd-browse[page-subtype="channels"])
                ytd-rich-item-renderer .yt-lockup-metadata-view-model__title,
            :is(ytd-browse[page-subtype="home"],
                ytd-browse[page-subtype="subscriptions"],
                ytd-browse[page-subtype="channels"])
                ytd-rich-item-renderer .ytLockupMetadataViewModelTitle,
            ytd-browse[page-subtype="channels"] ytd-grid-video-renderer #video-title,
            .ytLockupMetadataViewModelTitle,
            .yt-lockup-metadata-view-model__title,
            .yt-lockup-metadata-view-model-wiz__title,
            #video-title,
            ytd-search ytd-video-renderer[is-search] a#video-title.ytd-video-renderer,
            ytd-search ytd-video-renderer[is-search] a#video-title.ytd-video-renderer yt-formatted-string {
                display: block !important;
                -webkit-line-clamp: initial !important;
                -webkit-box-orient: unset !important;
                height: auto !important;
                max-height: none !important;
                overflow: visible !important;
                white-space: normal !important;
            }
            ytd-rich-item-renderer .ytLockupMetadataViewModelTitle .ytAttributedStringHost,
            ytd-browse[page-subtype="channels"] ytd-rich-item-renderer .ytLockupMetadataViewModelTitle .ytAttributedStringHost,
            .ytLockupMetadataViewModelTitle .ytAttributedStringHost {
                display: block !important;
                -webkit-line-clamp: initial !important;
                -webkit-box-orient: unset !important;
                max-height: none !important;
                height: auto !important;
                overflow: visible !important;
                white-space: normal !important;
            }
            .ytLockupMetadataViewModelHeadingReset,
            .yt-lockup-metadata-view-model__heading-reset,
            ytd-grid-video-renderer h3 {
                display: block !important;
                height: auto !important;
                max-height: none !important;
                overflow: visible !important;
                margin-bottom: 4px !important;
            }
            .ytLockupMetadataViewModelTextContainer,
            .yt-lockup-metadata-view-model__text-container {
                display: flex !important;
                flex-direction: column !important;
                height: auto !important;
                max-height: none !important;
            }
            .ytLockupMetadataViewModelMetadata,
            .yt-lockup-metadata-view-model__metadata,
            ytd-browse[page-subtype="channels"] ytd-grid-video-renderer #metadata-line,
            ytd-browse[page-subtype="channels"] ytd-grid-video-renderer #metadata-container,
            ytd-search ytd-video-renderer ytd-video-meta-block {
                position: relative !important;
                display: block !important;
                margin-top: 5px !important;
                clear: both !important;
                height: auto !important;
            }
            .yt-lockup-view-model--vertical,
            .yt-horizontal-list-renderer yt-lockup-view-model,
            ytd-grid-video-renderer {
                height: auto !important;
                min-height: 0 !important;
            }
        `);
  }

  // === SHOW FULL CHANNEL NAMES ===
  if (prefs.fullChannels === 1) {
    push(`
            .yt-content-metadata-view-model__metadata-row:first-of-type .yt-core-attributed-string,
            .yt-content-metadata-view-model__metadata-row:first-of-type .yt-core-attributed-string a,
            .yt-content-metadata-view-model__metadata-row:first-of-type .yt-core-attributed-string span {
                max-height: none !important;
                -webkit-line-clamp: initial !important;
                height: auto !important;
                overflow: visible !important;
                white-space: normal !important;
            }
        `);
  }

  // === OPTIONAL: SKIP DRAWING OFF-SCREEN CARDS ===
  if (prefs.contentVisibility === 1) {
    push(`
            ytd-rich-item-renderer {
                content-visibility: auto;
                contain-intrinsic-size: auto 260px;
            }
        `);
  }

  const cssText = css.join("");

  // ===========================================================================
  // 4. INJECT (document-start, so there is no layout flash)
  // ===========================================================================

  function injectStyle() {
    try {
      if (typeof GM_addStyle === "function") {
        GM_addStyle(cssText);
        return;
      }
    } catch (_) {
      /* fall through to the manual path */
    }
    try {
      const style = document.createElement("style");
      style.textContent = cssText;
      (document.head || document.documentElement).appendChild(style);
    } catch (_) {
      /* nothing else we can do */
    }
  }

  injectStyle();

  // ===========================================================================
  // 5. HOME-PAGE CLASS (lets us replace an expensive ytd-app:has() selector)
  // ===========================================================================

  function updateHomeClass() {
    const root = document.documentElement;
    if (!root) return;
    const isHome = location.pathname === "/";
    if (isHome !== root.classList.contains("gm-home")) {
      root.classList.toggle("gm-home", isHome);
    }
  }

  updateHomeClass();

  // ===========================================================================
  // 6. CLEANUP ENGINE
  //
  //    Design notes:
  //      - onMutations() never touches the DOM. It folds every mutation record
  //        into two bits and returns.
  //      - The real work is throttled to at most one pass per FLUSH_DELAY.
  //        The first mutation of a burst starts the timer and later mutations
  //        do not extend it, so a continuously mutating page still flushes on a
  //        steady 5 passes/second instead of starving.
  //      - Each bit gates an independent, page-specific routine, so nothing is
  //        scanned that the current page cannot need.
  // ===========================================================================

  const FLUSH_DELAY = 200; // minimum gap between cleanup passes (ms)
  const SHORTS_TEXT = "Shorts";

  const NEED_SEARCH = 1; // search ad sections / stuck spinners
  const NEED_CHIPS = 2; // "Shorts" filter chip
  const ALL_NEEDS = NEED_SEARCH | NEED_CHIPS;

  // Tag -> bit mask. Anything not in here is ignored without a DOM query.
  // The observer reports the *root* of an inserted subtree, so containers are
  // listed too; their children are found later in the (rare) flush.
  const TAG_NEEDS = Object.assign(Object.create(null), {
    "ytd-item-section-renderer": NEED_SEARCH,
    "ytd-section-list-renderer": NEED_SEARCH,
    "ytd-two-column-search-results-renderer": NEED_SEARCH,
    "ytd-video-renderer": NEED_SEARCH,
    "ytd-ad-slot-renderer": NEED_SEARCH,
    "ytd-continuation-item-renderer": NEED_SEARCH,
    "ytd-search": NEED_SEARCH,
    "ytd-search-header-renderer": NEED_CHIPS,
    "yt-chip-cloud-renderer": NEED_CHIPS,
    "ytd-feed-filter-chip-bar-renderer": NEED_CHIPS,
    "yt-chip-cloud-chip-renderer": NEED_CHIPS,
  });

  let pending = 0;
  let timer = 0;
  let observer = null;
  let observeTarget = null;

  const seenAdSections = new WeakSet();

  const debugTiming = prefs.debugTiming === 1;
  const hideUnwanted = prefs.hideUnwanted === 1;

  function cleanupSearchAds() {
    const sections = document.querySelectorAll("ytd-item-section-renderer");
    for (let i = 0, len = sections.length; i < len; i++) {
      const section = sections[i];
      if (seenAdSections.has(section)) continue;
      // Once a section holds a real result it can be trusted, and re-checking it
      // on every flush would be pure waste.
      if (section.querySelector("ytd-video-renderer")) {
        seenAdSections.add(section);
        continue;
      }
      // Still empty: memory it for this pass only, so late ads are not missed.
      if (section.querySelector("ytd-ad-slot-renderer")) {
        seenAdSections.add(section);
        section.remove();
      }
    }
  }

  function cleanupStuckSpinners() {
    const spinners = document.querySelectorAll(
      "ytd-continuation-item-renderer",
    );
    for (let i = 0, len = spinners.length; i < len; i++) {
      const spinner = spinners[i];
      const next = spinner.nextElementSibling;
      // localName is already lower-case for HTML elements - no toLowerCase().
      if (next && next.localName === "ytd-item-section-renderer") {
        spinner.remove();
      }
    }
  }

  function hideShortsChip() {
    const chips = document.querySelectorAll("yt-chip-cloud-chip-renderer");
    for (let i = 0, len = chips.length; i < len; i++) {
      const chip = chips[i];
      // Expando latch: no attribute write, so no extra style invalidation.
      if (chip.__gmHidden) continue;
      // textContent is a cheap string read; innerText would force layout.
      const text = chip.textContent;
      if (text && text.trim() === SHORTS_TEXT) {
        chip.style.setProperty("display", "none", "important");
        chip.__gmHidden = true;
      }
    }
  }

  function flush() {
    timer = 0;
    const work = pending;
    if (!work) return;
    // Background tabs keep YouTube mutating; do not burn CPU for them.
    if (document.hidden) return;
    pending = 0;

    const t0 = debugTiming ? performance.now() : 0;

    if (work & NEED_SEARCH && location.pathname === "/results") {
      try {
        cleanupSearchAds();
      } catch (_) {}
      try {
        cleanupStuckSpinners();
      } catch (_) {}
    }

    if (work & NEED_CHIPS && hideUnwanted) {
      try {
        hideShortsChip();
      } catch (_) {}
    }

    if (debugTiming) {
      try {
        performance.measure("gm-cleanup", { start: t0, end: performance.now() });
      } catch (_) {}
    }
  }

  function schedule(delay) {
    if (timer) return;
    timer = setTimeout(flush, delay == null ? FLUSH_DELAY : delay);
  }

  // Safety net for the one thing a childList observer cannot see: YouTube
  // replacing an entire container. MutationObserver reports only the root of an
  // inserted subtree, so a chip bar delivered inside a wrapper whose tag we do
  // not track would be invisible. Three cheap idle sweeps per navigation close
  // that hole without any polling loop.
  const SETTLE_DELAYS = [250, 1000, 2500];

  function armSettle() {
    for (let i = 0; i < SETTLE_DELAYS.length; i++) {
      setTimeout(() => {
        const sweep = () => {
          pending |= ALL_NEEDS;
          schedule(0);
        };
        if (typeof requestIdleCallback === "function") {
          requestIdleCallback(sweep, { timeout: 1000 });
        } else {
          sweep();
        }
      }, SETTLE_DELAYS[i]);
    }
  }

  // Hot path: keep this allocation-free and DOM-free.
  function onMutations(records) {
    let bits = 0;
    for (let i = 0, rlen = records.length; i < rlen; i++) {
      const added = records[i].addedNodes;
      const alen = added.length;
      if (alen === 0) continue; // removals never need re-scanning
      for (let j = 0; j < alen; j++) {
        const node = added[j];
        if (node.nodeType !== 1) continue; // skip text/comment nodes early
        bits |= TAG_NEEDS[node.localName] || 0;
      }
      if (bits === ALL_NEEDS) break; // nothing left to learn
    }
    if (bits) {
      pending |= bits;
      schedule();
    }
  }

  function connect() {
    if (!observer || !observeTarget) return;
    observer.observe(observeTarget, { childList: true, subtree: true });
  }

  function disconnect() {
    if (observer) observer.disconnect();
  }

  // ===========================================================================
  // 7. BOOT
  // ===========================================================================

  function start() {
    try {
      observeTarget =
        document.getElementById("page-manager") ||
        document.getElementById("content") ||
        document.body;
    } catch (_) {
      observeTarget = null;
    }

    if (!observeTarget) {
      // Rare: DOM not ready yet. Retry shortly instead of observing body.
      setTimeout(start, 250);
      return;
    }

    try {
      observer = new MutationObserver(onMutations);
      connect();
    } catch (_) {
      observer = null;
    }

    // First pass: everything the current page can need, run synchronously so
    // the page is clean before the user can interact with it.
    pending = ALL_NEEDS;
    flush();
    armSettle();
  }

  // SPA navigation: caches are page-scoped, so re-arm everything.
  function onNavigate() {
    updateHomeClass();
    // Rare, but cheap to guard: if the page manager node itself was replaced,
    // the observer is attached to a detached subtree and must be re-armed.
    try {
      if (!observeTarget || observeTarget.isConnected === false) {
        const fresh = document.getElementById("page-manager");
        if (fresh) {
          observeTarget = fresh;
          disconnect();
          connect();
        }
      }
    } catch (_) {}
    pending = ALL_NEEDS;
    schedule(0);
    armSettle();
  }

  try {
    window.addEventListener("yt-navigate-finish", onNavigate, { passive: true });
    window.addEventListener("popstate", onNavigate, { passive: true });
  } catch (_) {}

  // Suspend the observer while the tab is hidden, re-arm on return.
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) {
        disconnect();
      } else {
        connect();
        pending = ALL_NEEDS;
        schedule(0);
      }
    },
    { passive: true },
  );

  registerMenus();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }

  try {
    console.info(
      `[YT Layout Fix] v${VERSION} active - ${desiredColumnCount} columns`,
    );
  } catch (_) {}
})();
