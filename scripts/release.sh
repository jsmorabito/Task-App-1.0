#!/usr/bin/env bash
# Publishes what is on GitHub's main branch as a release, which is what `./taskapp update` installs.
#
#   1. Set "version" in package.json and describe it in CHANGELOG.md under "## 0.3.0 (2027-01-31)".
#   2. Push to main and let the checks pass.
#   3. ./scripts/release.sh 0.3.0
set -euo pipefail
cd "$(dirname "$0")/.."

die() { echo "$*" >&2; exit 1; }

version="${1:-}"
printf '%s' "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' || die "Which version? ./scripts/release.sh 0.3.0"
tag="v$version"

git fetch --quiet --tags origin main
sha="$(git rev-parse FETCH_HEAD)"
! git rev-parse -q --verify "refs/tags/$tag" >/dev/null || die "$tag is out already."

# Everything is read from the commit being released, never from the files here.
git show "$sha:package.json" | grep -q "\"version\": \"$version\"" ||
  die "package.json on main has another version. Set it to $version and push first."
notes="$(git show "$sha:CHANGELOG.md" |
  awk -v v="$version" '/^## /{on = ($2 == v); next} on' | sed '/./,$!d')"
[ -n "$notes" ] || die "CHANGELOG.md on main has nothing under \"## $version\"."
checks="$(gh run list --workflow checks.yml --commit "$sha" --limit 1 --json conclusion --jq '.[0].conclusion')"
[ "$checks" = "success" ] || die "The checks haven't passed for $(git log -1 --format='%h %s' "$sha")."

echo "$tag, from $(git log -1 --format='%h %s' "$sha"):"
echo
echo "$notes"
echo
if [ "${CONFIRM:-}" != "$version" ]; then
  read -r -p "Everyone can see it once published. Type $version to publish: " answer
  [ "$answer" = "$version" ] || die "Nothing was published."
fi
# This also makes the tag, which is what the updater looks for.
printf '%s\n' "$notes" | gh release create "$tag" --target "$sha" --title "Tasker $version" --notes-file -
