# Plugin market index

`index.json` is a format-1 DSH plugin market index for the plugins in this
repository. DSH has no central store: users add index URLs in **Discover**, and
the app reads and validates this file directly.

Index URL (use exactly this one):

```text
https://raw.githubusercontent.com/YuanYuan-JC/permanent-session-delete/main/market/index.json
```

`raw.githubusercontent.com` answers with a `200` and no redirect. That matters:
the market fetcher uses `redirect: 'error'`, so a URL that redirects (for
example `cdn.jsdelivr.net/gh/...`, which `301`s to raw) is refused before the
document is read. `github.com/.../raw/...` also redirects and cannot be the
index URL.

## Add it in DSH

1. Open **Discover** (the plugin market bundle must be enabled in the profile).
2. Add the index URL above.
3. Search for **Permanent delete** / **永久删除对话**, then install.

Without the market, the same version installs from the git source:

```sh
dsh plugin --profile <profile> add github:YuanYuan-JC/permanent-session-delete
```

## Entries

Each plugin entry pins an exact commit (`source.type: "git"`), so an install
never follows a moving branch. `engines.dsh` carries the same range as the
package manifest, which is what the Plugin Manager checks before installing.

## Releasing a new version

1. Bump `version` in `package.json` and add a `CHANGELOG.md` entry.
2. Merge the release pull request, then tag the merged commit:
   `git tag -a vX.Y.Z -m "vX.Y.Z" && git push origin vX.Y.Z`.
3. Refresh the index from that commit:
   `node scripts/sync-market-index.mjs --version X.Y.Z --commit <tagged commit>`
4. Commit `market/index.json` in its own pull request and merge it. The entry
   keeps pointing at the tagged commit, not at the index commit.

`node scripts/sync-market-index.mjs --check` verifies that the index already
carries the packaged version at the expected commit, so it can gate a release
checklist.
