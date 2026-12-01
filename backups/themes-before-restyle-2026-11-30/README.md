# Deluge Deck theme backup

This snapshot contains all 38 themes at release 1.0.110, including their source, artwork, gallery previews, and packaged assets. The local Git tag `themes-before-restyle-2026-11-30` and the published tag `v1.0.110` both point to commit `38b10dd1d17f2412cd955b2e5696809157f50e38`.

The local archive is `deluge-deck-1.0.110.tar.gz` in this directory. Verify it with `shasum -a 256 -c SHA256SUMS`. Extract it into a separate directory to inspect or copy the original theme files.

To open the baseline as a separate Git working tree, run this from the repository root:

```sh
git worktree add --detach ../deluge-deck-theme-baseline themes-before-restyle-2026-11-30
```

Use `v1.0.110` in a clone that only has the published tags.
