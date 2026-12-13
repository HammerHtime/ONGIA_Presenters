#!/bin/bash
# Netlify runs this before every build (netlify.toml, [build] ignore).
# Exit 0 = skip the build, anything else = build.
#
# A production deploy costs 15 Netlify credits (Andrew, 13 Dec 2026), so a
# commit that changes only notes and docs should not rebuild a site that would
# come out identical. Nothing is lost by skipping: the next real build
# publishes the repo as it stands, notes included.
#
# When in doubt this builds: no earlier build to compare with, or a commit
# git can't find, both mean "build".

[ -n "$CACHED_COMMIT_REF" ] || exit 1
[ "$CACHED_COMMIT_REF" != "$COMMIT_REF" ] || exit 1
git cat-file -e "$CACHED_COMMIT_REF^{commit}" 2>/dev/null || exit 1
git cat-file -e "$COMMIT_REF^{commit}" 2>/dev/null || exit 1

# Everything changed since the last build, leaving out notes and docs:
# markdown in the top folder (CLAUDE.md, README.md) and the folders below.
# Markdown deeper in (public/, assets/) ships with the site, so it still builds.
git diff --quiet "$CACHED_COMMIT_REF" "$COMMIT_REF" -- . \
  ':(exclude,glob)*.md' \
  ':(exclude)docs' \
  ':(exclude)newsroom/NIGHTLY.md' \
  ':(exclude)reports/README.md'
