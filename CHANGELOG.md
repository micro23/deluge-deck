## 1.0.120 — responsive library updates from Torrent Deck 2.19.37

- Wide and stacked layouts remember separate column widths. Drag a divider or use the arrow keys to resize the fields above and below it together. The nearest columns give up space first.
- Add **Download limit**, **Upload limit**, **Max ratio** and **Finished** from the column chooser. Sort by any of them in the plugin and the standalone companion. Existing column selections stay in place.
- Keep your place in large libraries when rows wrap. Keyboard navigation accounts for the full heading, and the heading scrolls away when a short pane leaves too little room to read a transfer.

## 1.0.119 — live library filters, safer batch actions and smoother updates

- On phones, download and upload speeds line up across rows. A clock marks the time remaining so long estimates fit beside both speeds in portrait and landscape.
- Pin a library search in this browser and see how many transfers currently match. Filter by queue position or connected seeds and peers separately from reported swarm totals.
- Large file lists now have a page picker and show the folder path when a page starts inside a folder. Preferences search finds visible labels, keyboard shortcuts and plugin names. Arrow keys move through matching sections.
- The selection bar shows live combined download and upload speeds, including selected transfers outside the visible area.
- Use Ctrl+Enter or ⌘Enter to show all command palette matches in the library. Jump directly to any page of peers or trackers in torrent details.
- The actions menu shows the current queue position. After a move, Deck checks the new position before reporting it. Transfers outside the queue have their movement controls disabled.
- An interrupted batch reply leaves unconfirmed transfers unchecked in review so you can check the library before retrying.
- Choose Compact dashboard in Find torrents and commands to fit more transfers on screen. Restoring the dashboard brings back the theme artwork and statistics. Paper’s mobile toolbar remains readable in long libraries, and Terminal gives the phone search field more space.
- A folder or bulk priority change under Complete or Incomplete now skips files that left the filter before the update.
- Fixed blank rows in the middle of long Darkhand lists on tablets. The confirmation for unsaved preferences stays clickable in WebKit.
- Sort by two fields on desktop or phone. Shift-click a different heading to order ties, or type `sort` in Find torrents and commands to choose both fields and directions.
- Search themes by full team name, jump to the selected theme, and browse previews with the phone keyboard open. Torrent details wrap long paths and tracker messages, offer copy controls, and preserve rename drafts if another client changes the name.
- The companion checks cached compressed files after an upgrade or rollback so an old copy cannot replace the updated dashboard.
- Keep “Downloading” on one line when all columns are enabled and improve contrast behind Darkhand’s progress labels. Reopening a tab during an unfinished refresh no longer risks a 30-second wait for the next update.
- Keyboard focus follows file priority changes and the Add Torrent review list. A late clipboard response leaves a newer typed link alone.
- Jump to the end of the library without hiding the last transfer behind bulk controls. Darkhand on phones now scrolls to the focused row even with thousands of torrents.
- Choose Essentials, Downloading, Seeding or All columns and undo a preset without losing your layout. Drag a divider to preview a width, release to save or press Escape to cancel. Fixed overlapping search and session controls on Forest and short desktop windows.
- Click a speed heading to see the fastest transfers first. Open Find torrents and commands for live filters or combine terms such as `name:"live set" -demo`, `state:downloading eta:<15m` and `seeded:>7d uploaded:>=1GB`. Missing rates stay distinct from zero. Nearly complete transfers no longer read as 100%.
- Tracker badges now use local initials. Fetching icons directly from tracker sites is an optional browser setting in Choose columns. Deck no longer sends tracker domains to a third-party icon service.
- Review selected bytes, find blocked items across batch pages, skip and restore transfers, and retry partial failures. Removing a pending torrent cancels its browser read. Bulk removal shows the full action scope and requires confirmation before deleting data for multiple torrents.
- Filter files by completion, keep selections through reordering, and inspect active peers and sorted trackers. Search settings and discard edits in one section without losing other drafts.
- Inspect Darkhand history with the keyboard, pointer or touch. Corrected clock changes and corrupted history files no longer disrupt the recorder.
- Live updates reuse measured rows and overlapping companion requests share compression work. Switching daemons or signing out cancels stale reconnects.

## 1.0.118 — readable transfer lists across themes

- Keep enabled columns in view on narrow screens. A torrent name spans its rows of metrics, and the sticky headings follow the same layout. Dragging a divider resizes the fields that share it.
- Give running transfers more room on tablets and short laptop screens. Live rates and progress use larger text, and the column menu lines up with row actions.
- Long names use up to three lines. Hover over a desktop name or open its details to see the full title. On phones, the rates, progress bar and ETA use the full card width.

## 1.0.117 — live history, file previews, and connection recovery

- Darkhand shows browser speed samples collected while using other themes. Disabling the daemon recorder returns the chart to live browser data. Confirmed outages break the line, and one-minute charts label seconds. If the daemon restarts after a clock correction, its long-range history retains the samples from the elapsed part of the bucket.
- Add Torrent previews the distinct filenames Deluge assigns when names collide. File priorities still target the original indexes, and Unicode searches match equivalent spellings while displaying the original names.
- Switching library filters keeps selected torrents that remain visible. Infinite share ratios display as ∞, and long ETAs supplied by Deluge stay visible.
- A companion with an invalid default Web address lets you correct it on the sign-in screen. Returning online refreshes the visible library immediately and preserves the choice to review a connection changed by another tab. If a daemon switch fails and Deck confirms it has reconnected to the original daemon, the browser speed chart retains its history and marks the interruption.
- Native Preferences updates its category list when plugins are enabled or disabled. Removing the category you are editing returns keyboard focus to a remaining category.

## 1.0.116 — torrent intake, library continuity, and speed history

- Add different torrents that share a filename together. In a 64-file batch, identifying duplicates read 16 MiB, down from 756 MiB. Deck excludes legacy BitComet padding from file selection and disk estimates and explains invalid v2 metadata before upload.
- Keep your place, keyboard focus, and selection range when changing themes. Saved column layouts recover from malformed settings, respect changes made in another tab, and can be reset and undone.
- Keep partially recorded minutes from skewing the speed history. The chart shows isolated samples and labels the hours across a day. It also detects when the daemon recorder becomes available.
- Tabs sharing a companion login now share overlapping library reads. Opening the theme gallery again reuses its installed stylesheet, and the hosted plugin delivers compressed dashboard styles and theme packs.
- Turning Deck off in its native plugin settings returns the tab to standard Deluge. Other open Deck clients can switch back when ready. Failed plugin builds preserve the previous installable package and checksum.
- Drop a magnet or torrent URL onto the dashboard. Deck recognizes base32 and hybrid magnets, opens an existing transfer when its hash matches, and explains the file requirement for v2-only magnets.
- Keep keyboard focus on the same transfer when switching between table and cards. Arrow Down from search reaches the first result in long lists. Action menus follow live queue changes and close when their transfer leaves the current filter.
- Retry just the fields Deluge rejected when saving Preferences, global limits, or file priorities. Discard a rejected Preferences edit while keeping other sections. Deluge-normalized storage paths now confirm a successful move.
- Companion tabs detect when another tab switches the active Deluge connection. Reopening the current library clears stale drafts, and closing the connection manager cancels unfinished host checks.

## 1.0.115 — large libraries, trustworthy transfer status, and session recovery

- Keep large name-sorted libraries responsive during live speed updates. Search finds equivalent Unicode spellings, and keyboard focus follows the list when a torrent disappears.
- Check the daemon's actual storage path, file priorities, and transfer options after a change. When a move is still unconfirmed, recheck its status without resubmitting it. Review every target before a bulk removal.
- Preserve the Web session during temporary upstream failures and keep the last recorded chart visible as it retries. A new session discards pending actions from the old one.
- Open the dashboard in Forest when a saved theme is slow to download. The saved theme can finish in the background while you search or use the app.
- Preferences takes you to the field that needs correction. A proxy conflict can reload just the server's proxy settings while other edits stay in place.
- Browse native plugin information and toggle plugins with the keyboard. Native folder, network, interface, and ratio controls use their visible Deluge labels for screen readers.

## 1.0.114 — keyboard navigation, phone layouts, and recovery

- Use arrow keys to browse the theme gallery in its displayed rows and columns. Find queue and removal actions in short landscape windows.
- Keep sign-in, host editing, transfer actions, and Preferences usable when the on-screen keyboard opens. Preferences asks before discarding unsaved daemon settings.
- Reach every native Deluge settings category by keyboard on desktop or through a category picker on phones. Closing native settings restores the dashboard controls.
- Retry a rejected storage move with its destination intact. Retry an interrupted rename inspection in place, and return to the review after a long list of failed additions.
- Show the daemon's actual connection state in Account and report a refused global pause or resume. Restore keyboard focus after a host removal.

## 1.0.113 — finding transfers, inspecting peers, and recovering interrupted work

- Open a torrent directly from the command palette, even when the current filter hides it. Search by state or download folder and select all filtered results from the keyboard.
- Search and page through peers and trackers in every theme. On narrow screens, each peer’s address, client, progress, and speeds have their own labels.
- Retry the remaining files after a partially successful Add. Transfers Deluge already accepted leave the review queue.
- Jump directly to a Preferences section and save several sections together. If a save fails, Deck keeps the remaining edits and shows which section needs attention.
- Recover the current Web session after a temporary outage. The companion compresses large library updates and cancels an upstream read when the requesting browser leaves.
- Load the shared dashboard styles once at startup. A failed theme download uses a complete Forest fallback and preserves the saved theme choice.

## 1.0.112 — adding torrents, managing files, and navigating large queues

- Preview v2 and hybrid torrents, including large file lists. Add Torrent keeps the interface responsive during inspection, remembers file selections across pages, and respects the daemon’s add defaults.
- Review large batches in order. Retry failed removals individually and apply a folder’s file priority to just the files matching your search.
- Preserve changes made in another Deluge client when saving preferences, file priorities, transfer options, and top-level renames.
- Navigate large torrent lists with the keyboard on desktop and in compact windows. Open actions for the focused torrent and copy its daemon-provided magnet link.
- Keep dialogs open when Deluge reloads the plugin interface, restore the active daemon after a failed connection attempt, and preserve speed history across restarts and clock changes.
- Load the standalone companion faster with precompressed assets and conditional requests. Both the hosted plugin and companion use the same torrent and file workflows.

## 1.0.111 — a refresh for all 38 themes

- Refine the eight regular themes, from Darkhand’s instrumentation and Ocean’s sonar to Paper’s notebook and Sunset’s railway manifest.
- Restyle the six holiday themes with clearer telemetry, search focus, selection, and transfer actions.
- Give all 24 sports themes full-width venue mastheads, club-specific typography and scorecards, and matching Details panels.
- Refresh every theme gallery preview and carry the new styling through Add Torrent and Files on phones and short windows.

## 1.0.110 — folder selection and safer file edits

- Expand or collapse folders in Add Torrent. Select an entire folder or just the files that match your search.
- Edit file priorities using the latest values from Deluge, preserving changes another client already made to other files.
- Catch file and folder name collisions even when capitalization differs. Refresh the file list when paths change before an edit.
- Keep the active Torrent Details tab open when switching torrents.

## 1.0.109 — Add Torrent and Files on phones and short windows

- Keep Add to Deluge visible while you scroll through the review or use the on-screen keyboard.
- Switch between Contents, Queue, and Options in compact windows. Paste a magnet link or torrent URL directly from the clipboard.
- Keep file rows in view in short landscape windows and show incomplete file selections before submission.
- Filter files by Wanted or Skipped, tap a filename to select it, and set priorities from a toolbar that stays in reach.
- Keep the file list visible while Deluge confirms a rename. Catch duplicate destination names before submitting a rename.

## 1.0.108 — searchable files and faster live updates

- See progress, downloaded size, and ETA in torrent details at desktop and compact sizes.
- Search large file lists in torrent details and before adding a transfer. Browse folders and set priorities for all matching files.
- Keep folder renames and priority changes within the selected folder. Wait for Deluge to confirm new names and display file completion accurately.
- Clear the previous daemon’s transfers, selection, and speed history when switching hosts.
- Load theme previews as you scroll and skip column measurements when changing rates leave the table layout unchanged.

## 1.0.107 — dashboard themes for full and compact windows

- Browse all 38 themes in a larger gallery with dashboard previews, category filters, and search by theme, team, or sport.
- Keep transfers in view in short desktop windows with smaller artwork and telemetry, narrower navigation rails, and a wider Terminal search field.
- Give Forest wider transfer-rate instruments and clearer status colors at full size.
- Add live download and seeding filters to the Matrix masthead while keeping its city artwork and code-rain progress bars.
- Run the same release egg against a real Deluge 2.2 daemon and WebUI on Linux, macOS, and Windows before attaching the release assets.

## 1.0.106 — transfer review, mobile navigation and companion sessions

- Feature the current download in the Forest dashboard, with progress and a direct link to its details. Fall back to the most recently added torrent when the download queue is idle.
- Paste a magnet link or torrent URL in the library to review it. The Add dialog validates the source, keeps download options accessible from the keyboard and confirms successful additions.
- Search by multiple words across torrent names, hashes and tracker hosts. Recover from empty filters, clear a bulk selection, and move between rows with the keyboard in small and large libraries.
- Keep Add and filters within reach on phones, expose bulk action labels, and preserve readable telemetry and numeric column headers at narrow widths.
- Give each companion browser its own session, try another available daemon when a connection fails, and stop repeated idle connection checks in the hosted plugin.
- Build demo mode when launched from a fresh checkout and make its launcher portable across Windows, macOS and Linux.

## 1.0.105 — four distinct dashboard themes

- Turn Paper into a leather-bound notebook with metal rings, ruled sheets, and ledger lines that follow the live table columns.
- Give Ocean a submersible console with live bandwidth, a connection gauge, and interactive sonar that groups torrents by state and completion.
- Rebuild Sunset as a desert railway poster with horizontal navigation, perforated metric tickets, and a printed transfer manifest.
- Move Midnight’s filters to the right and put its brass star dial and session telemetry below the transfer log.
- Refresh all four theme previews and fit the Add Torrent options on narrow phones.

## 1.0.104 — Paper, Ocean, and Sunset theme redesigns

- Give Paper an ivory letterpress layout, an architectural photo spread, and an oxblood sidebar.
- Bring an underwater observatory, seafloor contours, and color-coded instrument panels to Ocean.
- Pair Sunset’s desert panorama with apricot poster lettering and plum transfer panels.
- Carry each theme into the torrent details drawer, refresh its theme-picker preview, and keep the first transfer visible in phone landscape.

## 1.0.103 — mobile layout, safer bulk actions, and faster startup

- Restore Darkhand’s Add Torrent and filter controls on phones, recover the empty sidebar space in landscape, and keep column dividers usable at tablet widths.
- Keep bulk actions within the current search and filter results, preserve new selections while a request is in flight, and show when only some results are selected.
- Load the active sports theme’s logo on demand. The packaged dashboard JavaScript is 30% smaller than in 1.0.102.
- Review single-file hybrid torrents, exclude padding from the file picker and disk-space estimate, and preserve the original file indexes when applying priorities.
- Confirm sign-out with Deluge, show a retryable error when confirmation fails, and preserve a newer companion login if an earlier logout finishes late.

## 1.0.102 — readable columns and a more reliable Deluge Web plugin

- Keep enabled columns within the pane, preserve readable widths when resizing, and support keyboard column reordering. Fix clipped Terminal telemetry at tablet widths.
- Give torrent rows accessible Details buttons, keep keyboard focus in dialogs, and make the command palette search and run commands.
- Keep the end of large torrent libraries stable while scrolling. Preserve Web authentication when the daemon is offline and clear stale dashboard state when a session expires.
- Resume speed history in the current aggregation bucket after a restart.
- Isolate the hosted bundle from Deluge WebUI globals so native dialogs work correctly, and update build dependencies to address audit findings.

## 1.0.101 — full-width left-aligned torrent names

- Left-align wrapped torrent names, use all remaining cell width, and reduce space around the row controls.

## 1.0.100 — optional Uploaded column

- Add an optional Uploaded column showing total uploaded bytes, with numeric sorting and saved visibility preferences. Upload continues to show transfer speed.

## 1.0.99 — columns that fit the available pane

- Redistribute visible column widths to fill the available pane, including saved oversized preferences.
- Keep resizing within the pane and wrap long values vertically.
- Align the WebUI and desktop fitting policy across all themes.

## 1.0.98

- Restore an existing hosted login by reconnecting the Deluge daemon before entering the dashboard.
- Keep authenticated users on the dashboard with access to the Connection Manager when their daemon is offline, instead of asking for their password again.

## 1.0.97

- Confirm torrent IDs and per-file results before reporting successful adds; retain failed torrents for retry without resubmitting successful ones.
- Reject incomplete uploads and empty payload selections, and explain when the daemon cannot access the download folder.
- Repair collapsed magnet previews, preserve percent characters in magnet names, and keep the magnet field accessible after an error.
- Make demo batch uploads and URL adds follow the real Deluge response contracts.

## 1.0.96

- Align menu spacing and preference controls across desktop and mobile themes, and keep floating dialogs above the dashboard.
- Isolate the classic Deluge layout from torrent table styles; repair collapsed folder inputs, resized settings pages, native footer alignment, and nested-dialog dismissal.
- Map torrent controls to Deluge's writable auto-management, first/last-piece, and storage-allocation options. Show disk cache in the original 16 KiB units.
- Wait for settings to load before editing, confirm saves by reading the connected daemon, and report per-torrent removal failures.

## 1.0.95

- Replace all sports club stadium backdrops with 100% authentic, real photographs of the actual home venues (sourced from Wikimedia Commons / public domain).
- Precision crop and encode all 24 stadium photographs to clean, lightweight WebP assets (~80–350 KB).
- Rebuild the versioned WebUI resources and Python plugin egg.

## 1.0.94

- Fix stadium artwork asset resolution inside hosted Deluge WebUI plugin mode using base-aware resource paths.
- Rebuild the versioned WebUI resources and Python plugin egg.

## 1.0.93

- Refactor sports team themes across all 24 clubs: remove duplicate team logos and wordmarks from the main dashboard masthead while preserving full team marks in the left sidebar.
- Add real, high-quality stadium and arena photography thumbnails to the main masthead alongside the founding year badges.
- Rebuild the versioned WebUI resources and Python 3.14 source-only plugin egg.

## 1.0.92

- Center stat card metrics, labels, and icons horizontally.
- Redesign Forest stat icons and remove corner filigrees for a clean, modern aesthetic.
- Tighten checkbox column spacing across all themes to remove dead whitespace next to row state icons.
- Polish Darkhand dashboard inline details, footer action spacing, and interaction scripts.
- Rebuild the versioned WebUI resources and Python 3.14 source-only plugin egg.

## 1.0.91

- Overhaul Forest theme with AAA design: sacred Tree of Life botanical mark, Sylvan Canopy identity, mycelium/seedling stat icons, living vine progress bar with glowing sap nodes, bioluminescent firefly overlay, and cinematic redwood masthead.
- Center the search box across all themes in the top navigation bar.
- Rebuild the versioned WebUI resources and Python 3.14 source-only plugin egg.

## 1.0.90

- Remove theme names from the Midnight, Paper, Ocean, Forest, and Sunset sidebar identities and mastheads.
- Recreate the five core theme masthead illustrations; refresh Midnight, Paper, Ocean, and Forest palettes while preserving Sunset’s palette and leaving Matrix unchanged.
- Rebuild the versioned WebUI resources and Python 3.14 source-only plugin egg.

## 1.0.89

- Refresh the in-app theme gallery screenshots for all regular and holiday themes, plus the Yankees, Knicks, Giants, and Rangers as one representative team for each sport.
- Replace the README’s outdated screenshot set with the current theme gallery previews, showing one team per sport.
- Rebuild the versioned WebUI resources and source-only Python 3.14 plugin egg.

## 1.0.88

- Rebuild Midnight, Paper, Ocean, Forest, and Sunset with distinct named identities, original vector symbols and engraving, and dedicated artwork mastheads.
- Replace translucent data surfaces with opaque palettes, refined typography, clearer dashboard cards, custom vector icons, and desktop search in the toolbar.
- Add theme-specific progress meters: segmented moonlight, ruled ink, flowing water, growing leaves, and layered twilight.
- Give Forest a deep-green navigation rail and Paper a warm letterpress finish; refine panel geometry and controls across all five themes.
- Add restrained ambient motion with reduced-motion support and accessible progress values, without decorative slogans.
- Refresh all five theme previews, versioned WebUI resources, and the source-only Python 3.14 plugin egg.

## 1.0.87

- Remove the parentheses around M in the Terminal theme's bottom-left Menu label.
- Refresh the versioned WebUI resources and source-only Python 3.14 plugin egg.

## 1.0.86

- Replace Matrix transfer fills with crisp green code that reveals the actual completion width in desktop rows, mobile cards, and the detail drawer.
- Animate falling code for active downloads; keep paused, queued, completed, and reduced-motion progress static, with accessible numeric progress semantics.
- Add seamless code rain over the city artwork, circuit-style telemetry icons, refined panel lighting, and a sharper selected-row accent.
- Remove the remaining decorative Matrix footer label and refresh the theme preview, WebUI resources, and source-only plugin egg.

## 1.0.85

- Remove the Matrix masthead's decorative slogan, source connection phrases, system number, and transmission phrases.
- Remove the source slogan from the Matrix theme preview and refresh its gallery images.
- Refresh the versioned WebUI resources and source-only Python 3.14 plugin egg.

## 1.0.84

- Give all 24 sports themes factual heritage mastheads: establishment year, current venue opening year, and World Series, NBA, Super Bowl, or Stanley Cup title counts.
- Remove sports slogans and refresh the Yankees and Mets identities with the same factual treatment.
- Add crisp baseball, basketball, football, and hockey vector icons with distinct dashboard action marks and stronger contrast.
- Refine responsive heritage panels, preserve team-specific artwork and materials, and refresh all sports theme previews.
- Document official history sources and verify all 24 themes at five viewport sizes, including 7:1 heritage text contrast and visible icon sizing.
- Refresh the versioned WebUI resources and source-only Python 3.14 plugin egg.

## 1.0.83

- Fix the USA theme footer eagle asset path in packaged Deluge eggs so the artwork displays in the installed plugin.

## 1.0.82

- Remove the Yankees theme's unwanted sidebar and masthead slogans.
- Fix low contrast in the dashboard stat icons and add red baseball stitching details to their navy badges.
- Refresh the versioned WebUI resources and source-only Python 3.14 plugin egg.

## 1.0.81

- Give the Yankees theme a dedicated Bronx identity and stadium-history masthead, with stronger pinstripe, navy, and chalk details throughout the dashboard.
- Add Yankees heritage copy including the 1923 Stadium opening, 27 World Series championships, and “The House that Ruth Built.”
- Refresh the versioned WebUI resources and source-only Python 3.14 plugin egg.

## 1.0.80

- Update the USA sidebar flag to the current 50-star design.
- Restore the flag-shaped torrent progress bar, filling left to right with transfer progress.
- Bring back the detailed bald eagle artwork at the bottom center of the USA theme, with a compact mobile treatment.
- Refresh the versioned WebUI resources and source-only Python 3.14 plugin egg.

## 1.0.79

- Replace Independence with the USA heritage theme while preserving saved theme selections.
- Add original flag and American monument engraving in a compact masthead, with ivory paper, navy ink, and muted red controls.
- Remove fireworks, medallions, striped rows, and flag progress bars; improve compact telemetry and responsive layouts.
- Package the USA theme and artwork in refreshed versioned WebUI resources and the Python 3.14 source-only plugin egg.

## 1.0.78

- Rebuild The Matrix theme around original cinematic city and code-rain artwork, ivory typography, charcoal panels, and restrained emerald accents.
- Add a responsive Matrix masthead and brand identity, with connection-aware status and reduced-motion support.
- Redesign telemetry cards, improve torrent table legibility, and pin row actions while optional columns scroll.
- Add Matrix search guidance and update responsive layout checks for the new card design.
- Refresh versioned WebUI resources and the Python 3.14 source-only plugin egg.

## 1.0.77

- Add The Matrix as a complete selectable theme, with a cinematic phosphor-green dashboard, responsive branding, reduced-motion support, and original code-rain artwork.
- Tighten torrent table spacing and keep the Matrix theme palette in the automated theme checks.
- Refresh the versioned WebUI resources and Python 3.14 source-only plugin egg.

## 1.0.76

- Make Darkhand the default theme and first theme in the picker.
- Add D as a direct shortcut to return to Darkhand.
- Focus the login password field automatically on first page load.

## 1.0.75

- Kept the Darkhand details pane empty until a torrent is selected.
- Tightened torrent name column spacing in compact layouts.

# Changelog

## 1.0.74

- Set the same default torrent columns in every theme, in the requested order: Name, State, Size, Progress, Download, Upload, ETA, Ratio, Seeds, Peers, and Seeding time.
- Hide Queue, Added, and Tracker by default while retaining them in the column chooser.
- Apply a one-time default-column update without resetting saved column widths.
- Tighten the gap after torrent selection checkboxes across desktop and mobile tables.
- Shrink Darkhand's short-list table to its content while keeping long lists scrollable, removing the unused area beneath the last row.
- Rebuild versioned resources and the Python 3.14 source-only egg.

## 1.0.73

- Remove Darkhand's bottom dashboard padding and reduce the top frame spacing.
- Place the column menu in a compact, integrated toolbar above the torrent headers.
- Align the Darkhand right-side torrent details panel flush with the viewport, open or collapsed, across desktop and narrow screens.
- Refresh versioned plugin resources and the Python 3.14 source-only egg.

## 1.0.72

- Make T advance one theme and Shift+T go back one theme in the exact theme-switcher order, wrapping through all 37 themes.
- Allow theme shortcuts throughout the interface, including focused controls, menus, preferences, and torrent details, while preserving typing in text inputs and editable content.
- Update the keyboard shortcut guide and add browser checks for the complete theme cycle in standalone and hosted plugin fixtures.
- Rebuild the versioned plugin resources and source-only Python 3.14 egg.

## 1.0.71

- Preserve the active theme when Deluge executes the stylesheet bootstrap again, preventing Terminal from flashing into a broken generic layout.
- Remove sidebar slogans and masthead side captions from all 24 sports themes; retain team branding and the sport/city caption below each sidebar logo.
- Let Darkhand wheel scrolling continue from torrent lists and details into the dashboard, using one details scroll area.
- Automatically fit and reveal bottom torrent details when opened, collapse them with Escape, and restore automatic sizing when reopened; retain pointer and keyboard resizing.
- Move Darkhand's right panel closer to the viewport edge and refresh the affected theme previews.
- Reconcile the superseded 1.0.11 branch while retaining current layout ownership and package versioning.
- Rebuild the versioned WebUI resources and Python 3.14 source-only plugin egg.

## 1.0.70

- Include the bespoke sports identities, mastheads, motifs, and refreshed gallery artwork from the parallel theme work.
- Reduce repeated torrent processing, hidden-page polling, inactive decorations, and legacy code.

- Render a scrolling window of torrent rows in large desktop and mobile libraries, preserving full-library selection and keyboard navigation.
- Load the selected theme and its artwork on demand; cache resources and retain the prior theme while the next one loads.
- Serve theme resources through the existing Deluge Web origin, including reverse-proxy base paths, with shared rules stored once and their original cascade order retained.
- Keep versioned UI resources fresh after the loader change.

## 1.0.69

- Arrange Darkhand placement controls, search, and actions in a stable themed top bar; remove the page heading, breadcrumb, and duplicate Add torrent button.
- Fix stats/details placement, responsive detail resizing, and sidebar count alignment; reduce the sidebar width by 15% and enable collapse.
- Optimize theme backgrounds, decorations, and gallery thumbnails with quality 82 WebP at their original dimensions; preserve the original artwork files.
- Rebuild the versioned WebUI resources and release egg with the smaller artwork payload.

## 1.0.68

- Add Darkhand as the second Regular theme, independently recreated with local fonts and scoped charcoal/blue card styling.
- Add live read-only peer/trackers detail tabs without external GeoIP calls or displayed tracker passkeys.
- Add persistent aggregate speed history (up to 90 days), range presets/custom ranges, six session stats, and remembered stats/details placement, collapse and accessible resizing.
- Review the upstream root installer and exclude it from Deck; document privileged discovery/credential/configuration risks. History writes use private atomic temporary files and bounded read-only RPC responses.

- Add a bespoke New York Mets theme under Baseball, bringing Sports to 24 teams and the gallery to 37 themes.
- Create a Mets-only Queens skyline masthead, illuminated cap badge, orange-trimmed cobalt enamel cards, and skyline/Home Run Apple decorations instead of the shared baseball artwork.
- Add a separately generated Citi Field exterior illustration with the rotunda, plaza reflections, and Home Run Apple; retain a clean, opaque torrent list.
- Add desktop and phone branding, a real demo preview, masthead clipping checks, and focused theme verification; preserve all existing theme designs.
- Rebuild the versioned WebUI resources and release egg.

## 1.0.66

- Expand Sports to 23 team themes, with Baseball, Basketball, Football, and Hockey subgroups; retain all 15 established themes and their styling.
- Add Dodgers, Red Sox, Blue Jays, Cubs, Lakers, Warriors, Bulls, Cavaliers, Heat, Cowboys, Eagles, Patriots, Chiefs, Steelers, Rangers, Blackhawks, Penguins, Bruins, Maple Leafs, and Canadiens themes.
- Give every added team its own generated stadium or arena backdrop, official local logo, team palette, and live telemetry card treatment. Add hockey rink decorations and ice-finished Rangers, Bruins, Toronto, and Montréal cards.
- Add actual dashboard previews, responsive identity marks, contrast checks for all 35 palettes and 23 sports card treatments, and browser checks for grouped navigation, persistence, and packaged assets.
- Keep the new themes' compact phone card labels and values centered with clear spacing inside their borders.
- Document the social-audience snapshots used for team selection, the built-in artwork generation prompts, and official logo sources.
- Rebuild the versioned WebUI resources and source-only release egg.

## 1.0.65

- Organize the theme picker into Regular, Holiday, and Sports categories, preserving keyboard navigation and saved selections.
- Add New York Yankees, Giants, and Knicks themes with team marks, cinematic stadium backdrops, and baseball, football, and basketball card artwork.
- Give Yankees cards an ivory pinstripe finish, Giants cards blue and red framing, and Knicks cards cobalt and orange detailing. Keep the four shared telemetry cards and clean torrent surfaces.
- Add compact team branding on phones, actual demo previews, AAA palette/card contrast checks, and grouped-menu browser verification.
- Restore theme-button focus on Escape before the shared menu dismissal runs. Existing theme styling remains unchanged.
- Bundle the new artwork in the versioned plugin resources and release egg; record image-generation prompts and official logo sources.

## 1.0.64

- Remove the decorative symbols at the right end of the Christmas and New Year status bars, and refresh their theme previews.

## 1.0.63

- Center Terminal's desktop sidebar commands, Library heading, filter labels, and bottom controls, with balanced dot and count columns.
- Refresh the Terminal theme preview.

## 1.0.62

- Move Terminal's Live sync and IP status to the right side of the desktop footer.
- Remove the line beside Name and center Terminal's column headings while keeping the resize controls available.
- Refresh the Terminal theme preview.

## 1.0.61

- Make the New Year banner year-independent by displaying "HAPPY NEW YEAR" without a date, and refresh its theme preview.

## 1.0.60

- Reduce the Independence Day table seal and fireworks opacity by 25%, including the seal's mobile styling.

## 1.0.59

- Give Midnight, Paper, Ocean, Forest, Sunset, Christmas, Valentine's, and New Year opaque torrent table surfaces without background artwork or decorative overlays.
- Preserve the existing clean St. Patrick's table and the Terminal, Halloween, and Independence Day designs.

## 1.0.58

- Remove the conservatory artwork from the St. Patrick's torrent table body for a cleaner, distraction-free list.

## 1.0.57

- Remove the extra eagle from the Independence sidebar while keeping the bottom-center eagle.
- Reduce Independence fireworks opacity to 20% and increase the central seal opacity by 10 percentage points on desktop and mobile.

## 1.0.56

- Publish one source-only Python 3.14-built egg and its checksum instead of four equivalent builds.
- Verify that the exact same artifact loads all five plugin entry points and WebUI resources on Python 3.11–3.14 using Deluge 2.2 base classes.
- Reject native extensions and Python bytecode in the shared egg, and gate release uploads on all compatibility checks.
- Explain that Deluge 2 accepts eggs built with another Python version; the filename suffix identifies the build interpreter.

## 1.0.55

- Replace Independence Day vector eagle decorations and fireworks with generated cinematic wildlife and realistic pyrotechnic artwork.
- Add a sculpted bronze eagle medallion to the table backdrop and stat cards, and refine the ivory fabric card materials and framing.
- Apply generated woven fabric shading to the accurate 13-stripe, 50-star progress flag while preserving its real download-progress clipping.
- Make Independence flag progress meters taller on phones and retain shared sidebar geometry.
- Save the built-in image-generation prompts in `docs/art/independence-prompts.json`.

## 1.0.54

- Replace Python 3.9 CI builds with separate eggs for Python 3.11, 3.12, 3.13, and 3.14.
- Automatically attach all eggs and SHA-256 checksums when a matching GitHub release is published.
- Pin GitHub actions and legacy egg packaging tools, keep build jobs read-only, and restrict release write access to the upload job.
- Reject mismatched release tags and check every packaged Python source file for syntax errors under the build interpreter.
- Document current Python build targets and local build instructions. Packaging checks do not establish live Deluge runtime compatibility.

## 1.0.53

- Add fuller red, white, and blue fireworks to the Independence Day dashboard background.
- Replace the top-left and bottom-center Independence Day eagle artwork with a more detailed matching illustration.

## 1.0.52

- Restore the Terminal dashboard's full Download, Upload, Connections, and Library card labels and keep their legends clear of the card borders.
- Remove the duplicate workspace Add torrent command while retaining the sidebar Add torrent control.
- Render a legible ASCII CLI mark in the Terminal sidebar with stable spacing at desktop sizes.

## 1.0.51

- Restore Independence Day navigation expansion, labels, sizing, and spacing using the shared sidebar layout.
- Reveal an American flag with thirteen stripes and fifty stars as actual torrent progress fills from 0 to 100 percent, including mobile meters.
- Add browser regression checks for sidebar toggling, persisted expansion, shared geometry, and flag fill levels.

## 1.0.50

- Remove the duplicate embedded artwork from the plugin's companion CSS resource, reducing the Python 3.9 egg from about 11.26 MB to 5.78 MB.
- Preserve the existing synchronous style loader, all artwork, and the optional stylesheet path for Deluge compatibility.
- Add visual package checks for all twelve themes on desktop and phone, including both stylesheet registration orders.

## 1.0.49

- Match the Independence Day theme to the reference flag, parchment, fireworks, and eagle treatment without adding a July 4th banner.
- Keep Independence styling isolated from every other theme, including responsive card and sidebar layouts.
- Raise the Terminal selected-torrent command bar above the bottom status rail so it no longer clips or collides.

## 1.0.48

- Keep every column resize handle visible with a contrasting marker and a wider pointer target in all twelve themes, including Terminal.
- Improve card label readability and contrast, reserve space for paired theme seals, and keep large speed values readable on small screens.
- Use real telemetry history for seasonal Connections graphs and Terminal sparklines instead of decorative traces.
- Unify shared artwork sizing and responsive card layout, refine Terminal tablet spacing, and refresh all twelve theme previews.
- Add browser verification at five screen widths for paired artwork, large speed values, and every column's pointer, keyboard, and reset controls.

## 1.0.47

- Finish the isolated Terminal CRT theme with a beveled monitor frame, dedicated narrow font, CLI logo, compact telemetry, and responsive mobile layout.
- Keep Terminal column widths, ordering, and layout storage separate from every other theme.
- Refresh the Terminal preview and packaged plugin assets.

## 1.0.46

- Reject malformed or truncated torrent metadata promptly instead of freezing the browser; validate payload sizes and UTF-8 paths and report unsupported pure-v2 previews clearly.
- Correct Deluge host status and add-host response handling, verify daemon connections, and retain visible host-removal errors.
- Save numeric Deluge proxy types while preserving existing credentials and routing flags, including authenticated proxies, SOCKS4, and I2P.
- Reject invalid RPC responses, bound network waits, preserve useful authentication errors, and align hosted torrent option fields with companion mode.
- Prevent stale refreshes from replacing newer data, clear library and overlay state on logout, and remove obsolete selections.
- Keep operation dialogs open while actions are pending; prevent empty magnet/URL tabs from submitting local files and preserve parent paths during nested-folder rename.
- Keep preferences usable when browser storage is unavailable and validate saved refresh timing.
- Tighten loopback origin and hostname validation, isolate cookies when changing Deluge endpoints, validate RPC inputs, and correct static asset responses.
- Refine Terminal with a dedicated narrow CRT font, compact console layout, theme-specific table settings, search controls, and responsive styling.
- Fix hosted fixture resource filenames, improve Windows startup failures, enable pull-request CI, and generate release checksums automatically.
- Add 26 behavior tests and isolated standalone/hosted browser reliability checks. The suite now contains 136 passing tests.

## 1.0.45

- Make the top Pause and Resume controls act on checked torrents, with selection counts in their labels. Disable selected-torrent controls while a request runs, preserve selection on failure, and show session errors and confirmations outside the closed session panel.
- Suppress right-click menus throughout the main dashboard.
- Add browser regression checks for selected and bulk pause/resume, pending requests, visible errors, and session actions in companion and hosted-plugin modes.
- Refresh all twelve theme previews to match the shared dashboard sizing.
- Use Midnight's shared expanded and collapsed sidebar sizing, centered icons, and control spacing in all twelve themes.
- Use Christmas's shared dashboard scale across all twelve themes: compact metric cards, consistent text and controls, and 40px desktop table rows. Preserve measured and manually resized columns across palettes.

## 1.0.44

- Remove the square shadow around the Valentine Seeding heart.

- Pin the table column menu to the table viewport during both horizontal and vertical scrolling in every theme.
- Replace the Halloween status-rail ornament with pumpkins and candles in reserved space above the status text.
- Replace Christmas progress bars with red-and-white striped candy canes; fill follows actual progress along the stem and curved hook.
- Change Halloween potion bottle glass, outlines, and reflections to neutral grey while retaining the orange liquid.
- Replace theme picker mockups with current dashboard screenshots for all twelve themes, using only the fictional demo library and larger previews.
- Remove all six core-theme table watermarks and seasonal floating corner symbols; keep remaining table decoration beneath torrent data.
- Add bespoke decorative seals to all twelve themes, with radar sweeps, drifting ocean details, botanical glimmers, and a monochrome Terminal cursor.
- Give Midnight, Paper, Ocean, Forest, Sunset, and St. Patrick's distinct card materials, icon frames, and progress meters.
- Refine seasonal navigation and Christmas, Independence Day, and New Year progress treatments.
- Keep decorations out of the input layer, compact them on phones, and respect reduced-motion preferences.
- Keep the theme picker above sticky table headers and reveal scrolled options below its heading.
- Update stale favicon and hosted login-mask source assertions to match the existing implementation.

## 1.0.43

- Replace the Halloween Seeding circle with an orange pumpkin badge and readable checkmark.

## 1.0.42

- Remove the small bordered graph boxes from the Halloween Download, Upload, and Library cards.
- Give all four Halloween card graphs the same transparent, full-width treatment as Connections.

## 1.0.41

- Change Halloween Seeding labels and checkmark badges to orange.
- Change the Halloween potion liquid, highlights, glow, and completed bulb to orange on desktop and mobile.

## 1.0.40

- Remove the decorative sidebar key and lower-right table star from the Halloween theme.

## 1.0.39

- Fill the Halloween potion vial's round end at 100% progress on desktop and mobile.

## 1.0.38

- Hide Deluge's legacy `mainPanel` behind the hosted dashboard so mobile overscroll cannot expose the old interface.
- Center the phone search bar and fit all five library filters on one row without horizontal scrolling.
- Restore the Halloween potion fill height on phones and fill the vial bulb when a torrent reaches 100%.

## 1.0.37

- Fixed the hosted mobile login blocker by suppressing Deluge's remaining legacy login mask and shadow, so the password field receives touch input.
- Reworked phone summary cards, torrent rows, details, preferences, and seasonal theme controls for narrow screens.
- Reduced repeated torrent refresh failures with retry backoff on unstable mobile connections.
- Reduced hosted plugin stylesheet size by embedding each theme artwork asset once.

## 1.0.36

- Refined all twelve themes with dedicated summary card details, richer table surfaces, and theme gallery previews.
- Reworked Terminal's desktop header and dense table layout while preserving its isolated styling.
- Improved Halloween and Valentine's Day cards and mobile layouts; kept seasonal ornaments behind readable torrent rows.
- Added responsive tablet layouts and corrected St. Patrick's mobile summary contrast.
- Replaced failed tracker favicons with a neutral fallback icon.
- Embedded seasonal SVG artwork in the hosted plugin stylesheet.

## 1.0.35

- Added theme-specific ornamental card corners, stronger firework art, and clearer New Year rooftop imagery.
- Refined Christmas card icons and revealed more of its winter forest scene through the torrent panel.
- Centered seasonal stat cards at phone widths and prevented the New Year ribbon from overlapping them.


## 1.0.34

- Added standalone Christmas, New Year’s, and Independence Day themes with isolated artwork, layouts, seasonal card treatments, and responsive styling.
- Centered and evenly spaced the Connections graph for all three themes.


## 1.0.33

- Refined the Halloween summary cards and centered its Connections graph.
- Kept Halloween web corner art proportional across window sizes.
- Refined the Valentine Connections graph and responsive table filigree.
- Replaced the Valentine Seeding marker with a glossy heart icon.

## 1.0.32

- Added standalone Valentine and Halloween themes with theme-scoped artwork and layout treatments.
- Recreated the Valentine dashboard with bespoke heart, book, filigree, and brocade artwork.
- Added the Halloween graveyard dashboard, glass potion-vial progress meters, and an orange, copper, and black palette.
- Expanded the isolated Terminal layout to follow its command-line reference more closely.
- Fixed the completion-celebration preference so changes apply immediately and isolated seasonal table-column preferences by theme.

## 1.0.31

- Avoid opening the password manager automatically on first load so the Deluge Web password field is ready for deliberate input.

## 1.0.30

- Added public-release privacy guidance and stronger ignore rules for local credentials, browser captures, torrent metadata, and Deluge runtime state.
- Audited tracked source, packaged plugin assets, Git branches and tags, and dangling Git objects for private hostnames and credential patterns before publication.

## 1.0.29

- Replaced oversized mobile cards with a compact torrent list, with names, progress, rates, size, ratio, sorting, and selection always available.
- Rebuilt mobile details and action menus to fit portrait and landscape screens without hiding controls behind the header.
- Simplified mobile navigation and summary statistics while preserving the desktop table and layout.
- Moved Terminal into an isolated theme stylesheet and rebuilt it as a monochrome CLI console with bracketed controls, thin borders, ASCII-style progress bars, and matching dialogs.
- Verified non-Terminal themes keep their existing computed styles while Terminal receives the new visual treatment.
- Included the mobile rebuild in the versioned Deluge plugin assets and egg.

## 1.0.28

- Rebuilt the Terminal theme as a high-contrast operator console with hard-edged monochrome panels, scanlines, square controls, and terminal-style navigation.
- Removed the remaining soft dashboard styling from Terminal stat cards, tables, dialogs, and status rails.
- Included the updated Terminal theme in the generated Deluge plugin egg.

## 1.0.27

- Prevented Deluge's stock Connection Manager from appearing during first-launch daemon connection.

## 1.0.26

- Added the high-contrast Terminal monochrome black-and-white theme.

## 1.0.25

- Removed all stat-card gradient backgrounds and decorative wash overlays.

## 1.0.24

- Removed the distracting left-edge gradient overlay from dashboard stat cards.

## 1.0.23

- Centralized release versioning across the UI, server, plugin, and generated egg.
- Split API/session transport and theme configuration into dedicated frontend modules.
- Added release verification, pinned dependencies, expanded CI checks, and release documentation.

## 1.0.22

- Added hosted-daemon auto-connect after native Deluge Web authentication.
- Suppressed the legacy Deluge connection manager in favor of Deck controls.
- Refined table controls, responsive layouts, themes, dialogs, and plugin packaging.
- Added the current polling, accessibility, hosted-bridge, and plugin contract coverage.

Earlier release details are preserved in the git history and tagged releases.
