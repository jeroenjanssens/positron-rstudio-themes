# The previews' sample, as the previews have it: analysis.qmd in a folder of its own
sample_dir := "/tmp/positron-rstudio-themes-sample"
sample := sample_dir / "analysis.qmd"

# Preview the website, with live reload
preview:
    npm run dev:site

# Open the previews' sample (src/core/sample.qmd) as analysis.qmd in RStudio
rstudio: _sample
    open -a RStudio "{{sample}}"

# The extension is the one built from the repo, in an Extension Development
# Host window: nothing gets installed.
[doc("Open the previews' sample (src/core/sample.qmd) as analysis.qmd in Positron, with this extension")]
positron: _sample
    npm run build
    /Applications/Positron.app/Contents/Resources/app/bin/code --extensionDevelopmentPath="{{justfile_directory()}}" "{{sample_dir}}" "{{sample}}"

# A fresh copy of the sample, so that editing it doesn't change the one in the repo
_sample:
    mkdir -p "{{sample_dir}}"
    cp src/core/sample.qmd "{{sample}}"

# Release a new version: 0.1.1 → 0.1.2 (patch), 0.2.0 (minor), or 1.0.0 (major).
# First write what's new under a "## Unreleased" heading at the top of
# CHANGELOG.md (committed or not). The recipe checks, tests, and asks before it
# renames that heading to the new version, bumps package.json, commits, tags,
# and pushes; the tag starts .github/workflows/release.yml, which publishes the
# release to Open VSX and makes a GitHub release.

[doc("Release a patch version (0.1.1 → 0.1.2), from CHANGELOG.md's Unreleased section")]
patch: (_release "patch")

[doc("Release a minor version (0.1.1 → 0.2.0), from CHANGELOG.md's Unreleased section")]
minor: (_release "minor")

[doc("Release a major version (0.1.1 → 1.0.0), from CHANGELOG.md's Unreleased section")]
major: (_release "major")

_release level:
    #!/usr/bin/env bash
    set -euo pipefail
    fail() { echo "error: $*" >&2; exit 1; }

    [ "$(git branch --show-current)" = main ] || fail "not on main"
    # Everything committed, except perhaps the changelog's new section
    dirty=$(git status --porcelain | grep -v ' CHANGELOG.md$' || true)
    [ -z "$dirty" ] || fail "uncommitted changes:"$'\n'"$dirty"
    git fetch -q origin main
    [ -z "$(git rev-list HEAD..origin/main)" ] || fail "main is behind origin/main; pull first"

    current=$(node -p "require('./package.json').version")
    version=$(node -e '
      const [major, minor, patch] = process.argv[1].split(".").map(Number);
      console.log({ major: `${major + 1}.0.0`, minor: `${major}.${minor + 1}.0`, patch: `${major}.${minor}.${patch + 1}` }[process.argv[2]]);
    ' "$current" "{{level}}")
    git rev-parse -q --verify "refs/tags/v$version" >/dev/null && fail "tag v$version already exists"

    # The changelog's "## Unreleased" section, which becomes this version's
    notes=$(awk '$0 == "## Unreleased" {on = 1; next} /^## / {on = 0} on' CHANGELOG.md | grep -v '^[[:space:]]*$' || true)
    [ -n "$notes" ] || fail "no \"## Unreleased\" section with notes at the top of CHANGELOG.md"

    npm run -s build >/dev/null
    npm run -s typecheck
    npm test -s

    echo
    echo "Release $current → $version, with these notes:"
    echo "$notes"
    read -r -p "Commit, tag v$version, and push? [y/N] " answer
    [ "$answer" = y ] || [ "$answer" = Y ] || fail "nothing released"

    sed -i.bak "s/^## Unreleased\$/## $version/" CHANGELOG.md && rm CHANGELOG.md.bak
    npm version "$version" --no-git-tag-version >/dev/null
    git add CHANGELOG.md package.json package-lock.json
    git commit -q -m "Release $version"
    git tag "v$version"
    git push -q --atomic origin main "v$version"
    echo "Pushed v$version; follow the release at https://github.com/jeroenjanssens/positron-rstudio-themes/actions/workflows/release.yml"
