# Deluge Deck

Deluge Deck is a keyboard-friendly WebUI for Deluge 2.1 and 2.2. It gives you a clear torrent library, live transfer status, safe add and remove flows, detailed torrent controls, and a collection of visual themes. Use it as an installed Deluge plugin or as a standalone companion service.

[Download the latest Deluge Deck plugin](https://github.com/micro23/deluge-deck/releases/latest) · [Release history](CHANGELOG.md) · [Release and build guide](docs/RELEASE.md)

This checkout builds **1.0.120**.

On desktop, open **Choose visible columns** to show download and upload limits, the maximum share ratio or the completion date. [Adjust the dividers](docs/LIBRARY.md#arrange-a-busy-library) in a narrow window and your wide layout keeps its own widths.

To keep a frequently used filter, enter it in library search, open the command palette and type `pin`. Choose **Pin current search in this browser**. Pinned searches include live match counts. See [how to manage pins](docs/LIBRARY.md#pin-searches-you-use-often) for storage and privacy details.

## Features

The [live library guide](docs/LIBRARY.md) covers search examples, two-level sorting, narrow columns and selection shortcuts.

For more rows, press Ctrl+K (⌘K on Mac) and choose **Compact dashboard**. Open the same menu to restore the artwork and statistics. The choice stays in this browser.

- **Torrent library** shows live transfer rates and daemon status on desktop and phone. Search by name, hash, tracker or download folder. Combine filters like `name:"live set" -demo`, `path:"My Downloads" size:>2GiB` or `state:downloading down:0`. Use the state filters and sortable, resizable, reorderable columns to organize the list. Narrow tables keep the name on the left and wrap enabled columns into matching rows of headings and values. Drag a shared divider to resize both fields. Press Escape during a drag to cancel it. Choose Essentials, Downloading, Seeding or All columns in the column menu. Undo preset restores your previous choices while the menu is open.
- **Find torrents and commands** with the keyboard button in the search field or Ctrl+K (⌘K on Mac). Choose Transferring now to find torrents with actual upload or download traffic, browse other live filters, or open Search tips for examples. Open a matching torrent from anywhere in the library or run a command on the current selection.
- **Transfer rates** sort fastest first on the first click. A dash means the daemon did not supply a usable value. Try `state:downloading eta:<15m` or `seeded:>7d uploaded:>=1GB`. Durations accept seconds, minutes, hours or days (`s`, `m`, `h`, `d`). Size and speed use powers of 1024, so `MB` and `MiB` are equivalent.
- **Two-level sorting** lets you group by State and put the fastest downloads first in each group. Click State, then Shift-click Download. Shift+Enter works on a focused heading. Shift-click the first heading to clear the second sort. On any screen, open Find torrents and commands and type `sort` to choose both fields and directions. This browser remembers your choices.
- **Tracker icons** use local initials by default. Turn on **Choose columns → Fetch tracker icons** to request icons directly from tracker sites over HTTPS. Those sites can see your IP and the origin of your dashboard. Deck sends no cookies and keeps the initials when a site blocks access. This choice applies to this browser.
- **Torrent actions** are available from the row’s Actions button, right-click, or Shift+F10. Press ↓ in the search field to reach the results. Use the arrow keys to move between rows and hold Shift to select a range. With a row focused, Ctrl+A (⌘A on Mac) selects every filtered torrent and Esc clears the selection. Removing opens an explicit choice to keep or delete downloaded data. Deleting data for more than one torrent requires a separate confirmation. Filtering the review list leaves the full selection intact.
- Use **Add Torrent** to choose `.torrent` files or paste a magnet link or torrent URL. You can also drop files or a single link onto the dashboard. Deck recognizes saved torrents from their magnet hashes and lets you open their details. Deluge 2.1 and 2.2 accept magnets with a v1 hash, including hybrid magnets. Use a `.torrent` file and libtorrent 2 for a pure v2 transfer. Search large batches by filename, jump to a blocked item even when filtered out, and skip or restore individual torrents before confirming the download size. New transfers inherit the daemon’s defaults until you change an option.
- **Torrent details** shows progress, downloaded size, and ETA. Copy the save path or info hash. Filter files by priority and completion, check selected bytes and set priorities. Sort, search and page through peers and trackers, or show just peers moving data.
- **Multiple Deluge hosts:** connect to and switch between saved hosts from Deck’s host controls.
- **Preferences** lets you search for a setting, save one section, or save all pending changes together. When a server accepts only part of a change, you can retry the remaining fields or discard those edits while keeping drafts in other sections. Preferences includes shortcut help, refresh intervals, port ranges, and authenticated SOCKS5 and HTTP proxy settings.
- **38 themes:** 8 regular themes (Darkhand, Terminal, Matrix, Midnight, Paper, Ocean, Forest, Sunset), 6 holiday themes, and 24 sports team themes across baseball, basketball, football, and hockey. The team themes include team marks, venue art, founding years, and championship records. See [sports team and artwork sources](docs/art/sports-selection.md).
- **Distinct theme design:** Matrix code rain in its progress meter; seasonal artwork and motion; dedicated Yankees and Mets treatments; and recently rebuilt Midnight, Paper, Ocean, Forest, and Sunset themes. Motion follows the operating system’s reduced-motion preference.
- **Hosted WebUI support:** the plugin serves the same interface inside Deluge Web, including reverse-proxy base paths, and uses Deluge Web’s existing session and settings.
- **Local companion security:** each browser signs in separately. The companion keeps upstream Deluge cookies on the server and issues an HTTP-only session cookie to the browser. It binds to loopback by default, restricts RPC methods, limits uploads, and validates origins.


## Theme screenshots

These previews are captured from a previous demo build and are also used in the in-app theme gallery. 

I have been updating them pretty often so please check the current .egg for latest versions. 

### Regular themes

<p align="center">
  <img src="src/assets/theme-previews/darkhand-optimized.webp" alt="Darkhand theme preview" width="320">
  <img src="src/assets/theme-previews/terminal-optimized.webp" alt="Terminal theme preview" width="320">
  <img src="src/assets/theme-previews/matrix-optimized.webp" alt="Matrix theme preview" width="320">
  <img src="src/assets/theme-previews/dark-optimized.webp" alt="Midnight theme preview" width="320">
</p>
<p align="center">
  <img src="src/assets/theme-previews/light-optimized.webp" alt="Paper theme preview" width="320">
  <img src="src/assets/theme-previews/ocean-optimized.webp" alt="Ocean theme preview" width="320">
  <img src="src/assets/theme-previews/forest-optimized.webp" alt="Forest theme preview" width="320">
  <img src="src/assets/theme-previews/sunset-optimized.webp" alt="Sunset theme preview" width="320">
</p>

### Holiday themes

<p align="center">
  <img src="src/assets/theme-previews/christmas-optimized.webp" alt="Christmas theme preview" width="320">
  <img src="src/assets/theme-previews/halloween-optimized.webp" alt="Halloween theme preview" width="320">
  <img src="src/assets/theme-previews/valentine-optimized.webp" alt="Valentine theme preview" width="320">
</p>
<p align="center">
  <img src="src/assets/theme-previews/st-patricks-optimized.webp" alt="St. Patrick’s theme preview" width="320">
  <img src="src/assets/theme-previews/independence-optimized.webp" alt="USA theme preview" width="320">
  <img src="src/assets/theme-previews/new-year-optimized.webp" alt="New Year theme preview" width="320">
</p>

### Sports themes

One current preview is shown for each sport.

<p align="center">
  <img src="src/assets/theme-previews/yankees-optimized.webp" alt="Yankees baseball theme preview" width="320">
  <img src="src/assets/theme-previews/knicks-optimized.webp" alt="Knicks basketball theme preview" width="320">
  <img src="src/assets/theme-previews/giants-optimized.webp" alt="Giants football theme preview" width="320">
  <img src="src/assets/theme-previews/rangers-optimized.webp" alt="Rangers hockey theme preview" width="320">
</p>

## Install as a Deluge plugin

1. Download the `.egg` asset from the [latest GitHub release](https://github.com/micro23/deluge-deck/releases/latest).
2. In Deluge, open **Preferences → Plugins → Install Plugin** and select the egg.
3. Enable **DelugeDeck** in Deluge’s plugin settings and restart Deluge if requested.
4. If your Deluge build lists WebUI plugins separately, enable **DelugeDeck** there too, then reload Deluge Web.
5. Open your usual Deluge Web address. The plugin uses that same host, port, password, cookies, and SSL configuration; it does not start another listener.

The same egg serves Linux, macOS, and Windows. It contains Python source and WebUI assets. CI checks plugin loading against Deluge 2.2 on Python 3.11–3.14 and exercises the hosted and standalone dashboards against real Deluge 2.2 on all three platforms. The `py3.14` part of the egg filename identifies the build interpreter; it does not require Python 3.14 at runtime. Deluge 1.x / Python 2 is not supported.

## Run the standalone companion

The companion runs on the machine that can reach Deluge Web. It defaults to `http://127.0.0.1:8118` and connects to Deluge Web at `http://127.0.0.1:8112`.

```sh
npm ci
npm run build
npm start
```

Set `DELUGE_URL` if Deluge Web uses another address. The companion binds to `127.0.0.1` by default. To serve it beyond that machine, configure an authenticated reverse proxy with TLS. Do not expose an unauthenticated instance to the network.

On Windows, install Node.js 20.19+ or 22.12+, run the commands above in PowerShell, or use `start-windows.cmd` after building. Enter your Deluge Web password in Deck’s login screen; it is not written into the repository.

## Explore demo mode

Demo mode builds the interface and starts a fictional, in-memory torrent library on Windows, macOS, and Linux.

```sh
npm ci
npm run demo
```

Open [http://127.0.0.1:8118](http://127.0.0.1:8118); demo mode starts with a preconnected fictional session.

## Build the plugin from source

Install Node.js 20.19+ or 22.12+, and Python 3.14. From the repository root:

```sh
npm ci
python3 -m venv .venv-release
.venv-release/bin/python -m pip install -r plugin/build-requirements.txt
PYTHON="$PWD/.venv-release/bin/python" npm run build:plugin
```

The egg and SHA-256 file are written to `plugin/dist/`. Install the resulting egg using the Deluge plugin steps above. See [docs/RELEASE.md](docs/RELEASE.md) for versioning, verification, and publishing details.

## Development and checks

```sh
npm ci
npm run dev       # Vite UI and local service
npm run demo      # standalone fixture service
npm test          # server and UI contract tests
npm run check     # production build and JavaScript checks
npm run verify:ui # exercise the build in Chrome with a temporary demo library
npm run verify:layouts # check all themes with default columns, all columns and wide rates
npm run review:themes # create an offline, side-by-side theme gallery from the current build
```

The UI checks default to Chrome or Playwright Chromium. Set `CHROME_PATH` to select a specific Chrome executable. To try another browser engine, install it with `npx playwright install firefox webkit` and run `DECK_BROWSER=firefox npm run verify:ui` or `DECK_BROWSER=webkit npm run verify:ui`.

For a broad theme layout pass, start demo mode and, in another terminal, run `npm run verify:themes`. To focus it on selected themes, set `DECK_VERIFY_THEMES` to their comma-separated IDs, for example `DECK_VERIFY_THEMES=dark,light,ocean,forest,sunset`. `npm run verify:theme-menu` checks theme selection and persistence. After building the plugin, `npm run verify:package-styles` checks the packaged theme CSS at desktop and phone sizes. These browser checks use fictional fixture data. See `package.json` for additional focused browser and performance commands.

The automated checks do not replace testing against the Deluge version and operating system where you plan to use the plugin. Release details and limitations are documented in [docs/RELEASE.md](docs/RELEASE.md).

## Project docs

- [Release procedure and CI checks](docs/RELEASE.md)
- [Darkhand design and history details](docs/DARKHAND-REVIEW.md)
- [Performance review](docs/PERFORMANCE-REVIEW.md)
- [Theme and windowing notes](docs/WINDOWING-AND-THEMES.md)
- [Sports team selection and artwork sources](docs/art/sports-selection.md)

Questions or feedback: micro23@gmail.com
