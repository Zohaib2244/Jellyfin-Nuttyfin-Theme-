# Nuttyfin design preferences
- Web client only. Each person signs in with their own administrator-created Jellyfin account. No profile chooser, quick switching, shared Home profile, or TV/kids controls.
- Retain the conversational NutBot tile; do not add a second NutBot pick tile.
- Home contains essentials; organise additional widgets under Continue Watching, Recommendations, Requests, and Stats.
- No hover glows, pointer-following spotlights, or lifting cards.
- Login is its own opaque page with moving artwork and no added title labels.
- Keep the established warm palette and typography. Use compact accessible disclosure, tab, and menu patterns.
- Short on time and the weekly calendar (On TV this week) now live in the Explore tab, not Home. Mood navigation must have visible, keyboard-accessible controls and no overlapping buttons.
- The Newly Added tab (renamed from "New films" 2026-11-16) is its own tab and is the What's-new page (whats-new.html just redirects to home.html#new): summary hero, recently added with filters, on the way. Tabs: Home, Continue Watching, Explore (was Recommendations), Newly Added, Requests. No Stats tab.
- Navigation: left icon rail (Home/Library/Requests/Favourites) on desktop; section tabs sit in the top bar beside search; phones use the bottom tab bar (the same four items).
- Section tabs share one row with the date and Arrange (no separate date row); the tab bar scrolls sideways on phones.
- Home = NutBot + Next episode beside the Keep watching hero, which holds the recommendations (a rail that swaps the hero); then New this week beside a compact Continue watching list (all in-progress items, "See all" opens the tab); No separate Picked for you or full Continue watching strip on Home.
- Every tile belongs to exactly one tab; never show the same tile in two tabs.
- Tiles must never look empty: give them enough real content (or richer rows) to fill their space at every width.

- Home and Continue Watching use static artwork and loading placeholders: no continuously moving backdrops, poster collages, or blinking mascots on these two tabs. Preserve their layout while prioritising smooth scrolling and clicks.

- Nuttyfin (one spelling everywhere, wordmark "Nutty" + accent "fin") must use a separate retro play-button identity, with no nut/acorn imagery and no NutBot mascot in the branding. Owner is choosing among variations. NutBot remains the assistant only. Login includes Remember me, with persistent or browser-session sign-in according to the checkbox.

- Keep the current bento-board identity when simplifying Home. Avoid replacing it with a generic streaming hero/shelf theme; show layout prototypes for selection before implementation.

## Owner update — 21 November 2026 (replaces earlier lines where they conflict)
- Home: the Keep watching hero (with its "Up next for you" rail) is the ONLY full-width tile, on top. Below it: New this week on the left; compact Continue watching above Next episode on the right.
- No Arrange button / layout editing. No date row on Home: the clock sits at the bottom of the left rail.
- Next episode tile: show name, S·E · episode title · runtime, Play + Details. No description. Use the show's backdrop (episode stills often have the title burnt in).
- NutBot is not a Home tile any more: an "Ask NutBot" button in the top bar (next to the theme switch, every size, every signed-in page except the player) opens the chat. (Superseded 21 Nov, audit round: the floating bottom-right button is gone; it covered content on desktop and landscape phones.)
- Requests is no longer a Home tab; it is only the Requests page in the left rail. Home tabs: Home, Continue Watching, Explore, Newly Added.
- Page background: one still, tilted, very faint poster wall (an optimised variant of the New this week collage). No background picker; Page look keeps only Light/Dark/Auto. The "no moving collages" rule still holds: the wall never moves.
- Account menu holds Settings links to Jellyfin's own pages (profile, playback, subtitles, Quick Connect, all settings; owner: server dashboard and Seerr settings).
- Sign-in page: no Pause button; the poster wall shows at once and each poster fades in as it loads (small, cached images).
- Details: full-bleed, tall banner; hero holds only title/logo, one meta line, Play/Resume and a few icon buttons; overview, playability, audio/subtitles and credits sit below the banner.
- (21 Nov, later) Brand mark = the "Sticker" play tile (design/icon-variations/round-3/sticker.svg); inline copies follow the colour theme, favicon stays orange.
- Colour themes: AVN Hub's eight packs (Ember default, Slate, Moss, Plum, Reef, Berry, Circuit, Graphite), each with light and dark, picked in the account menu next to Light/Dark/Auto.
- Background: a choice of two — Dot grid (default) or Scrolling posters (the tilted wall, drifting slowly; stops under reduced motion). This replaces the "still wall only" line above.

## Owner update — 21 November 2026 (round 4)
- Home: "New this week" is now "Recently added": always the newest additions whatever their date (never empty unless the library is), a list of up to 9 (small poster, name, "Film/Show · 6 days ago") beside the still tilted collage, no big count; "See all" opens Newly Added.
- Newly Added banner shows ONLY when something was added since the last visit (first visit: the last 7 days); when nothing is new it is not rendered and the tiles below move up. The last visit is stored only after the banner has been on screen for a moment (a refresh before that keeps the news); the X marks it as seen until something new arrives.
- Newly Added "On the way": the person's own open requests with the Requests page's stages (one plain status line, a pill in the Requests chip colours, a progress bar only for a real download), "See all requests" to #/requests, an empty state that links to Discover.

## Owner update — 21 November 2026 (one navigation model)
- Rail = places (Home, Library, Requests, Favourites; "Saved" was a placeholder and is now Favourites, `#/favourites`: the person's hearted films and shows in the Library's poster grid, Films | Shows tabs in the top bar only when both exist, friendly empty state). Top-bar tabs = the sections of a place (Library: Movies, Shows, 4K Movies, Collections). No in-page tab bars, switch blocks or duplicate Movies/Shows links anywhere; Movies and Shows are reached only through Library.
- Page header: the tab names the page, so the h1 is screen-reader only and the visible header is one `.page-head` lede line (optional chips on the right). Home has none.
## Motion (21 November 2026)
Owner: "the website is missing some much needed animations": add them everywhere, but keep them purposeful. Code: `src/styles/motion.css` (the look), `src/lib/motion.ts` (pure helpers, unit-tested), `src/lib/motion-dom.ts` (one MutationObserver; no per-item timers, no markup changes in pages).
- Allowed: transform and opacity (plus tiny colour fades on small controls). Not allowed: glows, pointer-following effects, lifting cards, animated box-shadow/filter/layout, anything that loops. Home and Continue Watching stay still after their first paint.
- Durations come from `--d-*` / `--ease-*` in tokens.css; nothing over 400ms; list stagger is 20ms per item for the first 12 visible items, whole entrance under 450ms.
- Everything sits inside `prefers-reduced-motion: no-preference` in motion.css and is skipped in JS otherwise, so reduced motion gets instant, identical end states.
- What exists: page enter (View Transition, 12px rise; list items inside only fade while the page rises), thin route progress line after 150ms, list stagger (`data-enter` is stamped once on NEW, on-screen items of `.lc .sc .ep .pc .chap .person .rq-row .rq-tile .rq-gtile .rc .nli` and search results, never replayed on filter/view/season re-renders), image fade-in on `.ph`/`.pic` pictures, skeleton to content and tab-panel fades, press scale .97 on buttons/tabs/cards, heart pop, watched check draw, badge bump, progress bars grow from 0, request steppers fill in sequence, dialog/sheet/menu/NutBot open and close, rail indicator that slides between items, colour cross-fade on theme or palette change (`html.theme-switching` for ~300ms).
- Adding a list: add its item selector to `ITEM_SEL` in motion-dom.ts (give items `data-id` or a link so repeats are recognised). Opt out with `data-no-enter` on a container. A new overlay that is removed from the DOM: call `leave(el)` from `src/lib/motion.ts` and style `[data-leaving]`; one toggled with `[hidden]`: add it to the allow-discrete rule in motion.css. A forward-filling entrance (`animation-fill-mode: both`) swallows an exit transition, so use `backwards`.
- Never hide content to animate it: images wait at opacity 0 only while loading, with a timeout and an off-screen skip; nothing animated is `aria-hidden` or delays focus.

## Audit round (21 November 2026, fixer A)
- Unknown addresses (a typo, an unknown `:tab`) show a friendly 404 ("We could not find that page", NutBot sleepy, Home / Library). They never silently render Home.
- Every colour theme (8 palettes x light/dark) meets WCAG AA: 4.5:1 for text and counts, `accent-ink` on `accent` too (3:1 for the accent on the bare page backdrop, which only carries large/UI marks). `tests/contrast.test.ts` reads tokens.css + palettes.css; run it after touching a colour. Light themes therefore use deeper accents than the dark ones.
- Section-tab strips (top bar): the selected tab is scrolled into view on load, a soft edge fade shows where more tabs hide, and arrow keys / focus scroll the strip. On phones the strip sits under the sticky top bar and scrolls away with the page; on short landscape screens (height <= 500px) search collapses to an icon and the slim left rail stays.
- Home strips with many cards (Continue Watching, Picked for you, moods, New films) have back / forward buttons on desktop. A show with several new episodes is ONE row ("26 new episodes", one Play to the next unwatched). Newly Added has no in-page switch: new films are one fixed "last two months, newest first" rail.
- Library: "Shelves" is the Collections tab, not a look. The phone sheet is "Sort and filter". NutBot's Library line can be put away for the day. The A to Z handle shows on phones only while the list is moving. A letter heading is a thin full-width row, never a poster-sized cell.

## Owner update — 5 December 2026
- Subtitles: "Find or upload subtitles" on Details (Audio & subtitles card) and in the player's subtitle sheet. Search goes through the server's OpenSubtitles plugin; upload takes srt/vtt/ass/ssa/sub. The new track is switched on afterwards. Needs admin or "Allow subtitle management" on the Jellyfin account.
- Player time widget: top right, not a card at the bottom left. "Ends 10:42 pm" in big pixel digits, a thin progress bar and the time left. Always shown while paused (with a "Paused" label), and with the controls while playing.
- Watched films: account menu → Watched films. Keep / Mark / Remove, set separately for Recently added (Home + Newly Added) and Explore. Defaults: Mark and Remove. Films only (shows always stay).
- The watched mark is a green "Seen" band across the bottom of the picture with the art dimmed (replaces the round green check), everywhere.
- Missing and loading pictures are a pixel grid in the theme's tones: lit pixels twinkle in steps while loading, a still grid with the title when there is no picture. Tile skeletons use the same grid. (Replaces the colourful gradient.)
- Home: Recently added is shorter (3 rows) and is an "arrivals line" (a dashed rail with a stamp per title, posters under it), replacing the list + tilted collage. Under it, "New to request": new films / new shows / trending from Seerr that the library does not have; a card opens the usual request sheet.
- Explore: a "Your shows" tile (Watching / Not started / Caught up / Best rated) and a Both / Films / Shows switch on the mood and genre tiles.
- (later, 5 Dec) Pause screen, Netflix-style and more: a few seconds after pausing, once the controls have stepped away, the picture dims from the left and shows "You're watching", the title logo (else the title), S·E and episode name, the meta line, the synopsis, a "where you are" card (percent, bar, time left, live "Ends at", the chapter when it has a real name, "Paused N min ago"), Up next for episodes, and "Press Space to carry on". Any movement brings the controls (with the top-right Ends widget) back and the screen steps aside. Phones keep the controls while paused, so they do not get it.

## Owner update — 6 December 2026 (player)
- The top-right "Ends" time widget (5 Dec "Player time widget" rule) is replaced: it repeated the seek bar's elapsed / time left. Gone while playing and while paused. The pause screen keeps its own "where you are" card with the live "Ends at".
- "Ends at 12:41 am" is a quiet label in the bottom control row, on the right just under the time left. It updates live (every minute, on seek, on speed change) and hides while the length is unknown or the film is over. Phones show "Ends 12:41 am"; the narrowest (≤380px) show "Ends 12:41".
- The top right now holds the on-screen card that confirms key and tap actions (volume up/down, mute, seek ±10 s that adds up on repeated presses, speed, play/pause, subtitles), in the old widget's place and shape: a dark translucent rounded card with a thin border, icon, big pixel digits and, for volume, a thin level bar (Muted: mute icon, "Muted", greyed bar). It slides in from the right (transform + opacity), only its content changes while presses keep coming, and it slides out ~1.2 s after the last one. Reduced motion: instant. Code: `src/pages/watch/osd.ts` (content) and `.pl-osd` in watch.css. The centre-top flash is gone.

## Owner update — 6 December 2026 (UI round)
- Sign-in hands over with an animation: the card lifts away and the poster wall pulls back, then the rail slides in, the top bar drops in and the page rises (body.shell-enter, also after the player).
- Rail clock: time in pixel digits, AM/PM tag, and a small tear-off calendar tile (month / day / weekday).
- Request stepper: five labelled steps with their own picture (Asked, Approved, Waiting, Downloading, Ready); done = green tick, now = lit + bold, to come = dashed.
- Avatars are never circles: a square tile with pixel-stepped corners in a pixel outline (.pic-f / .pic).
- Account menu: rows arrive one by one, sub-pages slide sideways. Home tabs: direction-aware sweep of tiles (Home and Continue Watching included); the tab line "inchworms".
- Tile titles and small labels use the readable sans (bold, text colour), not the pixel font under 16px.
- Continue Watching uses 2:3 posters with no count line. The small "go" button is outlined with the play mark in its own lit square.

## Owner update — 12 December 2026 (show page and clipping)
- Episodes are a browser, not a wall of cards: season blocks with their own progress, ONE big screen for the selected episode (story, Play, watched, guests, file facts), a numbered pixel map of the season, and a film strip. Nothing expands inside a grid. (pages/details/episodes.ts)
- Marking watched/unwatched never rebuilds the page: state is patched into the existing elements and pictures are never re-created.
- Picture placeholders are background layers only. Never use ::before/::after on .ph: components own those for their gradients, and a placeholder animation there makes finished pictures flicker.
- Lists that scroll inside a tile never slice a row hard: rows keep their height (flex: 0 0 auto) and the bottom edge fades.
- Player (VLC + Netflix): the arrow keys skip 3 s by default; 3 / 5 / 10 is changed inside the player (right-click menu or Playback settings) and also drives J, L, the skip buttons and double-tap. Shift + arrows = 60 s. The seek card stays until the picture has arrived. Right-click menu, wheel volume and VLC's keys (? lists them), an episodes drawer for shows, the title in the control row on wide screens. A button clicked with the mouse gives the focus back so Space and the arrows always reach the film.
- Missing episodes are shown where they belong (dashed, dimmed, "Missing" or "Coming" with the air date), never silently skipped. A whole missing season: "Request season N" (Seerr). A single episode in a season that is partly here (Seerr cannot ask for that): the owner gets "Download this episode" / "Download all N missing" (helper -> Sonarr search, needs NUTTYFIN_SONARR_KEY), everyone else "Ask the owner for it" (a Seerr report). Specials are not counted as missing.

