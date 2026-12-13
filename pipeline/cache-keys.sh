#!/usr/bin/env bash
# Prints CI's cache keys as key=value lines, for $GITHUB_OUTPUT. Each hashes
# only the parts of region.json its data is built from, and the script that
# builds it, so other edits there (names, links, old pages) keep the cache.
set -euo pipefail
cd "$(dirname "$0")/.."

key() {
  local script="$1"
  shift
  {
    node --input-type=module -e '
      import { loadRegion } from "./regions/region.mjs"
      const { id, region } = loadRegion()
      console.log(JSON.stringify([id, ...process.argv.slice(1).map((field) => region[field] ?? null)]))
    ' "$@"
    cat "$script"
  } | sha256sum | cut -c1-16
}

echo "basemap=$(key pipeline/build-basemap.sh bbox)"
echo "osm=$(key pipeline/update-osm.sh routingBbox extracts replicationUrl)"
echo "elevation=$(key routing/prepare-data.sh routingBbox elevation)"
