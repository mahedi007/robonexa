#!/usr/bin/env bash
# Applies update zips dropped into updates/ (used by .github/workflows/apply-update.yml).
#
# A zip holds repo files at their normal paths (optionally inside one wrapper folder).
# Optional control files at the zip root (never copied into the repo):
#   UPDATE.txt  first line = commit message, rest = commit body
#   DELETE.txt  one repo path per line to delete (blank lines and # comments ignored)
# Refused: absolute paths, "..", symlinks, anything under .git/ or .github/
# (the GitHub Actions token cannot change workflow files; those are uploaded by hand).
#
# Leaves the result staged (git add -A) and writes:
#   $COMMIT_MSG_FILE (default $RUNNER_TEMP/commit-msg.txt or /tmp/commit-msg.txt)
#   applied=true|false to $GITHUB_OUTPUT when set.
set -euo pipefail
shopt -s nullglob

out() { if [ -n "${GITHUB_OUTPUT:-}" ]; then echo "$1" >> "$GITHUB_OUTPUT"; fi; }
fail() { echo "::error::$1" >&2; exit 1; }

MSG_FILE="${COMMIT_MSG_FILE:-${RUNNER_TEMP:-/tmp}/commit-msg.txt}"
mapfile -t zips < <(printf '%s\n' updates/*.zip | sort)
if [ "${#zips[@]}" -eq 0 ] || [ -z "${zips[0]}" ]; then
  echo "No update zips in updates/ — nothing to do."
  out "applied=false"; exit 0
fi

title=""; body=""
for z in "${zips[@]}"; do
  echo "── Applying $z"
  # 1. Validate entry names before extracting anything.
  while IFS= read -r p; do
    [ -z "$p" ] && continue
    case "$p" in /*|*\\*) fail "$z: unsafe path '$p'";; esac
    case "/$p/" in */../*) fail "$z: unsafe path '$p'";; esac
    case "/$p" in */.git/*|*/.git|*/.github/*|*/.github) fail "$z: contains '$p' — .git/.github files must be uploaded by hand";; esac
  done < <(unzip -Z1 "$z")

  tmp="$(mktemp -d)"
  unzip -q "$z" -d "$tmp"
  [ -z "$(find "$tmp" -type l)" ] || fail "$z: symlinks are not allowed"

  # 2. Strip a single wrapper folder (e.g. robonexa-update/) — but never a real repo folder like apps/.
  root="$tmp"
  mapfile -t top < <(find "$tmp" -mindepth 1 -maxdepth 1)
  if [ "${#top[@]}" -eq 1 ] && [ -d "${top[0]}" ] && [ ! -e "$(basename "${top[0]}")" ]; then root="${top[0]}"; fi

  # 3. Commit message.
  if [ -f "$root/UPDATE.txt" ]; then
    t="$(head -n1 "$root/UPDATE.txt" | tr -d '\r')"
    b="$(tail -n +2 "$root/UPDATE.txt" | tr -d '\r')"
    rm "$root/UPDATE.txt"
  else
    t="Apply $(basename "$z")"; b=""
  fi
  title="${title:+$title; }$t"
  body="${body}${b:+$b
}"

  # 4. Deletions.
  if [ -f "$root/DELETE.txt" ]; then
    while IFS= read -r d; do
      d="$(echo "$d" | tr -d '\r' | sed 's/[[:space:]]*$//')"
      case "$d" in ''|'#'*) continue;; /*|.git*|.github*) fail "$z: refusing to delete '$d'";; esac
      case "/$d/" in */../*) fail "$z: refusing to delete '$d'";; esac
      if [ -e "$d" ]; then git rm -rq -- "$d"; echo "   deleted $d"; fi
    done < "$root/DELETE.txt"
    rm "$root/DELETE.txt"
  fi

  # 5. Copy files over the repo (new + changed; unchanged files produce no diff).
  n="$(find "$root" -type f | wc -l)"
  cp -R "$root/." .
  echo "   copied $n file(s)"
  rm -rf "$tmp"
  git rm -q -- "$z"
done

git add -A
if git diff --cached --quiet; then
  echo "Update zips contained no changes."
fi
printf '%s\n\n%s' "$title" "$body" > "$MSG_FILE"
echo "── Staged changes:"; git diff --cached --stat | tail -n 25
out "applied=true"
