#!/usr/bin/env bash
# CI-only Ubuntu X11 prerequisites. Retry downloads, never a partial dpkg transaction.
# Keep the package list, dependency resolution and apt authentication unchanged.
set -euo pipefail
export LC_ALL=C

prepare_fallback_sources() {
  local root="$1" dest="$2" source target
  mkdir -p "$dest/sources.list.d"
  chmod 755 "$dest" "$dest/sources.list.d"
  : > "$dest/sources.list"
  if [[ -f "$root/sources.list" ]]; then
    cp -L "$root/sources.list" "$dest/sources.list"
  fi
  for source in "$root"/sources.list.d/*.list "$root"/sources.list.d/*.sources; do
    [[ -f "$source" ]] || continue
    cp -L "$source" "$dest/sources.list.d/$(basename "$source")"
  done
  # Only known Ubuntu archive endpoints. Retain suites, components, Signed-By,
  # security sources and unrelated sources; never edit the system configuration.
  for target in "$dest/sources.list" "$dest"/sources.list.d/*; do
    [[ -f "$target" ]] || continue
    sed -E -i \
      -e 's#https?://([a-z0-9-]+\.)?ec2\.archive\.ubuntu\.com/ubuntu/?([[:space:]]|$)#https://archive.ubuntu.com/ubuntu/\2#g' \
      -e 's#https?://azure\.archive\.ubuntu\.com/ubuntu/?([[:space:]]|$)#https://archive.ubuntu.com/ubuntu/\1#g' \
      -e 's#mirror\+file:/etc/apt/apt-mirrors\.txt([[:space:]]|$)#https://archive.ubuntu.com/ubuntu/\1#g' \
      "$target"
  done
}

network_failure() {
  local status="$1" log="$2"
  # Authentication and integrity failures must never trigger mirror fallback.
  if grep -Eiq 'NO_PUBKEY|EXPKEYSIG|BADSIG|GPG error|not signed|signature.*(invalid|verification|failed|couldn.t be verified)|Hash Sum mismatch|Certificate verification failed|certificate.*(expired|invalid)|does not have a Release file|Release file.*(expired|not valid)|Clearsigned file.*not valid|unexpected size|size mismatch' "$log"; then
    return 1
  fi
  # GNU timeout returns 137 when its kill-after deadline requires SIGKILL.
  # This classifier is only used for update/download, never dpkg installation.
  [[ "$status" == 124 || "$status" == 137 ]] || grep -Eiq 'Could not (connect|resolve)|Temporary failure resolving|Connection (timed out|reset|failed|refused)|[Tt]imed out|[Tt]imeout|[Nn]etwork is unreachable|502 Bad Gateway|503 Service Unavailable|504 Gateway|429 Too Many Requests' "$log"
}

apt_download_phase() {
  local stage="$1" limit="$2" log="$3"
  shift 3
  local status=0
  printf 'APT %s (deadline %s)\n' "$stage" "$limit"
  sudo timeout --kill-after=10s "$limit" apt-get \
    -o Acquire::Retries=1 \
    -o Acquire::http::Timeout=15 \
    -o Acquire::https::Timeout=15 \
    -o APT::Update::Error-Mode=any \
    "$@" >"$log" 2>&1 || status=$?
  cat "$log"
  return "$status"
}

install_x11() (
  local source_root="$1" temp status stage
  local -a opts=()
  local -a packages=(xvfb imagemagick scrot)
  temp="$(mktemp -d)"
  trap 'rm -rf -- "$temp"' EXIT
  chmod 755 "$temp"
  for stage in primary canonical; do
    if [[ "$stage" == canonical ]]; then
      prepare_fallback_sources "$source_root" "$temp/fallback"
      opts=(-o "Dir::Etc::sourcelist=$temp/fallback/sources.list" -o "Dir::Etc::sourceparts=$temp/fallback/sources.list.d")
      echo "APT retry: canonical Ubuntu archive for known runner mirror URLs; signed metadata checks remain enabled."
    fi
    status=0
    apt_download_phase "$stage update" 75s "$temp/apt.log" "${opts[@]}" update || status=$?
    if [[ "$status" == 0 ]]; then
      apt_download_phase "$stage download" 120s "$temp/apt.log" "${opts[@]}" install --download-only -y "${packages[@]}" || status=$?
    fi
    if [[ "$status" == 0 ]]; then
      echo 'APT download completed; install from verified local package cache (no network retry).'
      sudo apt-get "${opts[@]}" --no-download install -y "${packages[@]}"
      return
    fi
    if [[ "$stage" == canonical ]] || ! network_failure "$status" "$temp/apt.log"; then
      echo "::error::APT prerequisite download failed ($stage, exit $status); not retrying an unclassified or integrity failure." >&2
      return "$status"
    fi
  done
)

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  [[ "$(uname -s)" == Linux && "$(uname -m)" == x86_64 ]] || { echo 'X11 CI installer requires an Ubuntu x86_64 runner' >&2; exit 1; }
  install_x11 /etc/apt
fi
