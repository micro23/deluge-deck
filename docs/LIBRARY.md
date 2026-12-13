# Finding and reading live transfers

## See what is moving right now

Press **/** to focus the library search. Choose **All torrents** and enter `is:transferring` to show torrents with a positive download or upload rate. **Active now** includes torrents in the Downloading and Seeding states even when the current rate is zero.

For the same view from any library filter, open **Find torrents and commands** with Ctrl+K or ⌘K and choose **Transferring now**. Use the keyboard button in the search field on a phone. Choosing a live filter searches the whole library.

When the command palette previews matching torrents, press **Ctrl+Enter** or **⌘Enter** to see all matches in the library. Arrow keys move through commands, search tips and transfer results in the order they appear.

| What you want to see | Search |
| --- | --- |
| Downloads moving at 1 MiB/s or faster | `down:>=1MiB/s` |
| Downloads reporting zero traffic | `state:"Downloading" down:0` |
| Downloads with advertised seeds but no seed connections | `state:"Downloading" seeds:>0 connected-seeds:0` |
| First five queue positions with no peer connections | `queue:<=5 connected-peers:0` |
| Downloads expected to finish within 15 minutes | `state:"Downloading" eta:<=15m` |
| Nearly finished torrents with a known progress value | `progress:>=95% progress:<100%` |
| Large torrents reporting no seeds | `size:>2GiB seeds:0` |
| Seeding for a week or more with a ratio under one | `state:"Seeding" seeded:>=7d ratio:<1` |
| Uploading now with at least 1 GiB already sent | `up:>0 uploaded:>=1GB` |
| A phrase in a particular folder, excluding previews | `name:"Live set" path:"My Downloads" -preview` |
| A tracker host or a fragment of a known hash | `tracker:example.org` or `hash:a4f7` |

Each space-separated term narrows the results. Put phrases in double quotes and prefix an unwanted term with a minus sign. A plain word matches the name, tracker host or hash. Use `path:` for the download folder. Quoting the state matches the whole state name.

Numeric filters accept `<`, `<=`, `=`, `>=` and `>`. Leaving out the comparison means equality. The other numeric field is `peers`. Both `peers` and `seeds` use swarm totals. A missing value appears as a dash and falls outside numeric comparisons, including `down:0`.

- Sizes use bytes and rates use bytes per second by default. The units KB, MB, GB and TB use powers of 1024. For example, `1MB` and `1MiB` are equivalent.
- Durations default to seconds. Use `s`, `m`, `h` or `d` for seconds, minutes, hours or days.
- The progress display reserves 100% for a finished transfer. A torrent at 99.99% reads `>99.9%`. Filters compare the value received from Deluge before display rounding.

## Pin searches you use often

Enter a filter in the library search, then press **Ctrl+K** or **⌘K**, type `pin` and choose **Pin current search in this browser**. On a phone, use the keyboard button beside search. The command palette shows the current number of matches beside each pin, even when the result is zero.

Choose a pin to apply its search to **All torrents**. If you want to keep a particular state, include it in the query, for example `state:"Downloading" queue:<=5`. Queue positions start at 1. The filters `seeds` and `peers` use swarm totals. The filters `connected-seeds` and `connected-peers` use current connections reported by Deluge. Missing values never count as zero.

Pinning saves the search text, including any paths or names, in this browser. Anyone using the same browser profile on this site can see it. Use the unpin button beside an entry to remove it. Ordinary searches are not saved to this list.

## Arrange a busy library

Open **Find torrents and commands** and choose **Compact dashboard** to put the transfer list above the fold. The banner and summary cards disappear while your columns, search and selection stay in place. Choose **Restore dashboard** in the same menu, click the panel icon beside search, or use **Show stats** in Darkhand. Deck remembers this choice in the current browser when storage is available.

On desktop, open **Choose visible columns** at the right edge of the heading row. **Essentials** keeps state, progress, both rates and ETA next to the name. **Downloading** adds swarm and queue information. **Seeding** focuses on uploaded bytes, upload rate, ratio and time spent seeding. **Undo preset** restores your prior layout while the menu is open.

Choose **Download limit**, **Upload limit**, **Max ratio** or **Finished** to see each torrent’s limits and completion date. Click a heading to sort. An infinity symbol means unlimited speed, **Off** means Deluge will not stop at a share ratio, and a dash means the value is unavailable. Hover over a short date to see the time.

On narrow screens, read across one line at a time. The fields follow the same order as the headings above. A shared divider resizes all fields in its vertical strip. Drag it to preview, release to save, or press Escape to cancel. Focus a divider and use Left or Right for keyboard adjustments. Double-click the divider or press Home to restore automatic sizing. Shift+Left or Shift+Right moves a focused heading.

Wide and stacked layouts keep separate widths in this browser. Deck remembers up to 24 stacked arrangements based on the visible fields, their order and the number of lines. **Reset layout** clears both sets of widths. Choose **Undo reset** before closing the menu to bring them back.

To group by state and show the fastest downloads first within each group, click **State** and Shift-click **Download**. Shift+Enter works on a focused heading. Repeat the second action to reverse its direction. Shift-click **State** to remove the second field. On any device, search for `sort` in **Find torrents and commands** to set both fields and directions. To return to queue order choose **Queue**, **Ascending**, and **No second sort**.

## Check the queue

Open a torrent’s actions to see its current queue position. The first torrent is number 1. Top and Up are disabled there. A torrent outside the queue has no position to change. The message after a move shows the position Deluge reports, even if it stayed the same. Sorting by a different column only changes the order on screen.

## Find a busy peer or tracker

Open a torrent and choose **Peers**. Turn on **Active only** to hide idle peers, then sort by **Download** or **Upload** to put the fastest connections first. Search by address, client or country to narrow the list.

**Trackers** has its own search and sort controls. Both lists show up to 50 entries per page. Use the page picker between **Previous** and **Next** to jump directly to a page. If a refresh fails, Deck labels the previous results so you know the numbers may be out of date.

## Retry a batch

When Deluge confirms only some adds, those torrents leave the review list. Explicitly rejected items stay selected. If the reply is incomplete or interrupted, Deck unchecks every unconfirmed item and keeps its file choices. Check your library before using **Include torrent** to try again.

## Navigate a large file list

In **Files**, use the page picker to jump through a large torrent. If the first file on a page is inside a folder from a previous page, the path appears above the list. Changing pages preserves your file selections.

## Check a selection before acting

Select several transfers to see their total size and combined download and upload speeds. The rates include selected transfers outside the visible area and update with the library. A dash means a selected transfer is missing that rate. A reported zero appears as **0 B/s**.

Use the down arrow from search to reach the first result. Hold Shift while moving through the list to extend a selection. Ctrl+A or ⌘A on a focused row selects the entire filtered result, including rows outside the visible window. Confirm the selected count and size in the action bar. Escape clears the selection when a row has focus.

In **Files**, choose a completion filter to narrow a folder or bulk priority change. Deck rechecks progress before sending the change, skips files that have left the filter, and verifies priorities afterward. A file can still finish while Deluge processes a request. Refresh the file list if the connection drops before verification.
