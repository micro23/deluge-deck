# Deluge Deck release procedure

## Source of truth

`package.json` contains the release version. Do not hand-edit a second release
version in the React app, server, or plugin metadata:

- Vite imports the package version for the UI.
- The server reads it for `/api/health`.
- `plugin/setup.py` reads it when building the egg.
- Installed plugin metadata supplies the runtime WebUI resource version.

## Pre-release checks

Run from a clean checkout:

```sh
npm ci
npm test
npm run check
npm run verify:ui
npm run verify:layouts
npm run verify:release
git diff --check
```

The UI and layout checks serve the production build from a temporary loopback demo. Use installed Chrome, set `CHROME_PATH`, or install Chromium with `npx playwright install chromium`. The layout pass exercises toolbar breakpoints, wide live values and all optional columns. It also checks transfer labels against samples of their rendered backgrounds on desktop and phone, including a selected row. To reproduce a failure, set `DECK_VERIFY_THEMES` to a comma-separated list of theme IDs and run `npm run verify:layouts` again.

When bringing over [Torrent Deck library changes](https://github.com/micro23/Torrent-Deck/pull/23), compare the desktop release with the Deluge Deck version it references. Keep later WebUI fixes. The `responsive-library` check in `npm run verify:ui` covers shared dividers, saved widths, limit and completion sorting, and scroll position across a resize. Run it in Firefox and WebKit as well as Chromium when changing the table. A browser can reclaim scrollbar space on reload, so compare saved proportions against the available table width.

For visual review, run `npm run review:themes` after a production build. It saves a self-contained HTML file under `.dream-loop/<version>-review/` with 24 fictional transfers at 1280, 900 and 390 pixels. The 900-pixel view enables every column. Use Compare to select either another theme or **Compact dashboard** for the same theme. Choose **Actual size** to inspect text without scaling. The generator checks that every screenshot decodes offline.

For a plugin release, build the single source-only egg with Python 3.14:

```sh
PYTHON=python3 npm run build:plugin
```

The build stages the new package, checks all five entry points, and compares the
archived Python, scripts, artwork, and compressed resources with the build
inputs. A successful build replaces the egg and checksum in `plugin/dist/`.
A packaging or validation failure leaves the previous build available.
`npm run verify:release` checks the generated filenames, archive contents, and
SHA-256 sidecar against the current checkout.
The egg uses a fixed entry order, timestamps and file permissions so repeated
builds from the same inputs can produce the same checksum.
Install the pinned packaging tools first with
`python3 -m pip install -r plugin/build-requirements.txt` in a virtual environment.
Use that same environment's interpreter for `PYTHON`.

## CI expectations

Pull requests and pushes to `main` run tests, production checks, and one
plugin build with Python 3.14. The resulting artifact contains one egg and its
SHA-256 checksum. Separate Python 3.11–3.14 jobs download that exact artifact,
reject native extensions and bytecode, verify its checksum, and load all five
entry points using real Deluge 2.2 plugin base classes. Isolated RPC registrars
allow resource and lifecycle checks without a running daemon or GTK display.
A separate job installs that same egg into a temporary Deluge 2.2 profile on
Linux, macOS, and Windows. Chromium exercises the hosted plugin and standalone
companion at full size, in a short desktop window, and at phone width. It also
adds a paused torrent, opens the file list, and removes the torrent with the
daemon. The profile, fixture torrent, and services are disposable.

Linux also checks the library, Add Torrent review, file browser and settings
with fictional transfers. A parallel Chromium job exercises all themes with
standard and compact dashboards, wide values, long lists and narrow windows.
Both checks must pass before CI attaches the release files.

To reproduce the native check locally, install Python 3.12, npm dependencies,
and a Chromium browser. Build the application and egg, then run
`node scripts/verify-live-dashboard.mjs` with the same Python dependencies as
the dashboard smoke job. Set `PYTHON` to the virtual environment’s interpreter
and `CHROME_PATH` if using an existing Chrome installation.

To run the same check against Linux from a Mac or Linux host, start Docker,
build the egg and frontend, then run `node scripts/verify-live-dashboard.mjs --docker`.
The check starts Deluge 2.2 in an isolated container, exercises both interfaces
from the host browser, and removes the container and temporary profile on exit.
Set `CHROME_PATH` to use an existing Chromium installation.

Deluge 2 disables Python-version filtering during egg discovery. The `py3.14`
filename suffix identifies the build interpreter; users do not need a different
egg for each supported Python version. Keep that standard setuptools filename
rather than merely renaming it. See [Deluge's plugin compatibility guide](https://deluge.readthedocs.io/en/latest/devguide/how-to/update-1.3-plugin.html).

Publishing a GitHub release runs the same checks against the release tag. The
tag must equal the package version, with an optional `v` prefix. After the build, load checks, and all three native
platform jobs pass, a separate job verifies the checksum and attaches the
single egg and checksum using GitHub CLI. Builds and load checks have read-only
repository access; only the upload job has `contents: write`. It does not install
dependencies or execute repository code. The workflow uploads both verified assets. Manual runs create CI artifacts only.

## Publishing checklist

1. Update `package.json` and `package-lock.json` together.
2. Add release notes to `CHANGELOG.md`.
3. Run the pre-release checks above.
4. Build the egg once with Python 3.14 and run the same-artifact loader checks.
5. Inspect the egg filename and contents.
6. Test standalone and hosted/plugin modes with a real Deluge instance.
7. Test login, daemon switching, add, remove-with-data, file priorities, and
   session expiry.
8. Commit the source and generated release artifact, then create a version tag.
9. Publish the GitHub release and wait for CI to attach the egg and checksum.
   Keep those filenames free for CI uploads and retain the CI artifacts.

Local builds may be published when CI is unavailable. Run the loader check
with the target Deluge/Python environment, verify package integrity and the
checksum, and state the build environment and any untested platforms in the
release notes. Do not include passwords, cookies, production paths, or
production configuration in logs or artifacts.

## Privacy checks before making a repository public

Scan both the current files and every branch and tag. Deleting a file from the
latest commit does not remove it from older commits or release artifacts.
With [Gitleaks](https://github.com/gitleaks/gitleaks) installed, run:

```sh
gitleaks git --log-opts=--all --redact
npm audit
```

Also scan an unpacked copy of the release egg, inspect image metadata, and search
for personal hostnames, email addresses, account names, and machine paths. A
credential scanner does not identify every kind of personal information.
Review Git author identities and remote release attachments separately.

Publish tracked source or a Git-generated source archive, rather than a ZIP of
the working directory. Ignored environments, browser captures, local Git
metadata, caches, and logs can contain private data. Keep any audit reports
containing actual private values outside the repository. Ignore rules prevent
accidental additions; they do not remove files that are already tracked.
