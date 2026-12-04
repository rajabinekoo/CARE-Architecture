#!/usr/bin/env bash
set -euo pipefail

# Usage: scripts/run-formal-v2.sh /absolute/path/to/tla2tools.jar smoke|full
if [[ $# -ne 2 ]]; then
  echo "Usage: $0 /path/to/tla2tools.jar smoke|full" >&2
  exit 2
fi
jar_dir=$(cd "$(dirname "$1")" && pwd)
jar="$jar_dir/$(basename "$1")"
profile=$2
case "$profile" in smoke|full) ;; *) echo "Unknown profile: $profile" >&2; exit 2;; esac
[[ -f "$jar" ]] || { echo "Missing TLC jar: $jar" >&2; exit 2; }
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
out="$root/results/revision-v2/formal"
mkdir -p "$out"
run=$(mktemp -d "$out/$profile-XXXXXXXX")
cd "$root/formal/v2"
config="CARECoreV2-$profile.cfg"
# Keep a snapshot and the original TLC output together for later reporting.
cp CARECoreV2.tla "$config" "$run/"
{
  printf 'profile=%s\nworkers=%s\n' "$profile" "${TLC_WORKERS:-4}"
  java -version
  if command -v sha256sum >/dev/null; then
    sha256sum CARECoreV2.tla "$config" "$jar"
  else
    shasum -a 256 CARECoreV2.tla "$config" "$jar"
  fi
} > "$run/metadata.txt" 2>&1
printf 'Run directory: %s\n' "$run"
# pipefail propagates TLC's exit status; logs are not overwritten on reruns.
java -cp "$jar" tlc2.TLC -workers "${TLC_WORKERS:-4}" \
  -metadir "$run/states" -config "$config" CARECoreV2.tla 2>&1 | tee "$run/tlc.txt"
if ! grep -Fq 'Model checking completed. No error has been found.' "$run/tlc.txt" ||
   ! grep -Eq '(^|[^0-9])0 states left on queue' "$run/tlc.txt"; then
  echo 'TLC did not report completed error-free exploration with an empty queue.' >&2
  exit 1
fi
printf 'Completed %s; evidence: %s/tlc.txt\n' "$profile" "$run"
