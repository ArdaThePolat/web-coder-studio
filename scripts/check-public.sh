#!/bin/bash
# Fails if a file of the repository carries something that belongs to one person's machine: home
# paths, email addresses, keys and tokens. Run it before every commit.
#   scripts/check-public.sh [--staged]
set -u
cd "$(dirname "$0")/.." || exit 2
if [[ "${1:-}" == "--staged" ]]; then files="$(git diff --cached --name-only --diff-filter=ACMR)"; content() { git show ":$1" 2>/dev/null; }
else files="$(git ls-files)"; content() { cat "$1" 2>/dev/null; }; fi
allow='noreply@anthropic.com|users.noreply.github.com|/Users/me\b'
patterns=('/Users/[A-Za-z0-9._-]+' '/home/[A-Za-z0-9._-]+' '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.(com|net|org|io|dev|co|tr)\b' '(AKIA|ASIA)[0-9A-Z]{16}' 'gh[pousr]_[A-Za-z0-9]{30,}' 'hf_[A-Za-z0-9]{30,}' 'sk-[A-Za-z0-9_-]{20,}' 'xox[abpr]-[A-Za-z0-9-]{10,}' '-----BEGIN [A-Z ]*PRIVATE KEY-----')
fail=0
while IFS= read -r f; do
  case "$f" in ''|web/vendor/*|*.png|*.jpg|*.webp|package-lock.json) continue ;; esac      # look at pictures yourself
  for p in "${patterns[@]}"; do
    hits="$(content "$f" | grep -noE -- "$p" | grep -vE "$allow" | head -3)"
    [[ -n "$hits" ]] && { echo "  $f: $(tr '\n' ' ' <<<"$hits")"; fail=1; }
  done
done <<<"$files"
email="$(git config user.email)"
if [[ "${1:-}" == "--staged" && "$email" != *users.noreply.github.com ]]; then echo "  git config user.email: \"$email\" would be published with the commit; use your GitHub noreply address"; fail=1; fi
[[ $fail == 0 ]] && echo "check-public: clean" || echo "check-public: fix the lines above"
exit $fail
