#!/usr/bin/env bash
# Which version is this build, and is it released when every test is green?
# Needs: GITHUB_REF, GITHUB_OUTPUT, TYPED (Run workflow), BRANCH (the main branch), MESSAGE (the
# newest commit's), TAGS (every version tag so far, one a line). See windows-build.yml.
set -euo pipefail
say() { echo "::notice::$1"; }
three() { local a b c; IFS=. read -r a b c <<< "$1"; echo "${a:-0}.${b:-0}.${c:-0}"; } # 4.8 → 4.8.0
good() { [[ "$1" =~ ^[0-9]+(\.[0-9]+){0,2}$ ]]; }

own="$(sed -n 's/^ *"version": *"\([0-9.]*\)".*/\1/p' src-tauri/tauri.conf.json | head -1)"
newest="" ntag=""
while read -r t; do
  v="${t#[vV]}"
  good "$v" || continue
  v="$(three "$v")"
  if [ -z "$newest" ] || [ "$(printf '%s\n%s\n' "$newest" "$v" | sort -V | tail -1)" = "$v" ]; then newest="$v" ntag="$t"; fi
done <<< "${TAGS:-}"

release=false auto=false
if [[ "$GITHUB_REF" == refs/tags/[vV]* ]]; then
  tag="${GITHUB_REF#refs/tags/}" v="${tag#[vV]}" release=true
elif [ -n "${TYPED:-}" ]; then
  v="${TYPED#[vV]}" tag="v$v" release=true
else
  # the next one after the newest: 4.8 → 4.9 → 4.10
  from="${newest:-$(three "$own")}"
  IFS=. read -r a b _ <<< "$from"
  v="$a.$((b + 1))" tag="v$a.$((b + 1))"
  if [ "${EVENT:-push}" != push ] || [ "$GITHUB_REF" != "refs/heads/$BRANCH" ]; then
    say "A test build: it is not released."
  elif grep -qiF '[no release]' <<< "${MESSAGE:-}"; then
    say "The commit says [no release]: a test build."
  elif [ -n "$ntag" ] && git rev-parse -q --verify "refs/tags/$ntag^{commit}" >/dev/null && git diff --quiet "refs/tags/$ntag" HEAD -- . ':(exclude)*.md' ':(exclude)docs' ':(exclude).github'; then
    say "Nothing in the app changed since $ntag: a test build."
  else
    release=true auto=true
    say "When every test is green, this is released as $tag."
  fi
fi
if ! good "$v"; then echo "::error::The version must look like 2.1 or 2.1.3"; exit 1; fi
{ echo "version=$(three "$v")"; echo "tag=$tag"; echo "release=$release"; echo "auto=$auto"; } >> "$GITHUB_OUTPUT"
