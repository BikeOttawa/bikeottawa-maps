#!/usr/bin/env bash
# Builds web/public/tiles/overlays.pmtiles (streets), sidewalks.pmtiles, places.pmtiles, night.pmtiles
# (lit ways + street lamps), routes.pmtiles and routes.json (signed bike routes) and
# places/<kind>.json (where each kind of place is) for the region's map area (regions/region.mjs),
# from OSM data brought up to date by pipeline/update-osm.sh.
# Needs: osmium, tippecanoe, node, and what update-osm.sh needs.
set -euo pipefail
cd "$(dirname "$0")/.."

pipeline/update-osm.sh

REGION="${OSM_DIR:-.cache/osm}/$(node regions/region.mjs id).osm.pbf"
BBOX="$(node regions/region.mjs bbox)"
TITLE="$(node regions/region.mjs shortTitle)"
WORK="${WORK_DIR:-.cache/pipeline}"
OUT=web/public/tiles
mkdir -p "$WORK" "$OUT"
# Which places to keep is defined once, in classify.mjs.
PLACE_FILTERS="$(node -e "import('./pipeline/classify.mjs').then((m) => console.log(m.placeFilters().join(' ')))")"

echo "Filtering and exporting"
# shellcheck disable=SC2086 # one filter expression per word
osmium tags-filter "$REGION" w/highway n/highway=street_lamp $PLACE_FILTERS --overwrite -o "$WORK/tagged.osm.pbf"
osmium extract --bbox "$BBOX" "$WORK/tagged.osm.pbf" --overwrite -o "$WORK/filtered.osm.pbf"
osmium export "$WORK/filtered.osm.pbf" --add-unique-id=type_id -f geojsonseq -x print_record_separator=false \
  --overwrite -o "$WORK/filtered.geojsonseq"

# Train and light rail routes, and the stop areas that tie them to stations.
osmium tags-filter "$REGION" r/route=train,light_rail,subway,tram r/public_transport=stop_area -R \
  --overwrite -o "$WORK/transit.osm.pbf"
osmium cat "$WORK/transit.osm.pbf" -f opl --overwrite -o "$WORK/transit.opl"

# Signed bike and mountain-bike routes, and the routes they are part of.
osmium tags-filter "$REGION" r/route=bicycle,mtb -R --overwrite -o "$WORK/routes.osm.pbf"
osmium cat "$WORK/routes.osm.pbf" -f opl --overwrite -o "$WORK/routes.opl"

node pipeline/transform.mjs "$WORK/filtered.geojsonseq" "$WORK" "$WORK/transit.opl" "$WORK/routes.opl"
cp "$WORK/routes.json" "$OUT/routes.json"
# Where each kind of place is, for counting the places within reach.
node pipeline/place-points.mjs "$WORK/places.geojsonseq" "$OUT/places"

echo "Building tiles"
# Streets and places in files of their own, so each loads only for its layer.
tippecanoe --force --quiet -o "$OUT/overlays.pmtiles" \
  -Z9 -z14 -r1 --read-parallel \
  --drop-densest-as-needed --extend-zooms-if-still-dropping \
  --name "$TITLE streets" --attribution "© OpenStreetMap contributors" \
  -L "ways:$WORK/ways.geojsonseq"

# Sidewalks, for the winter layer: many, so loaded only when it shows them.
tippecanoe --force --quiet -o "$OUT/sidewalks.pmtiles" \
  -Z10 -z14 -r1 --read-parallel --no-feature-limit --no-tile-size-limit \
  --name "$TITLE sidewalks" --attribution "© OpenStreetMap contributors" \
  -L "sidewalks:$WORK/sidewalks.geojsonseq"

# Each place kind has its own zoom to appear from, so nothing needs dropping.
tippecanoe --force --quiet -o "$OUT/places.pmtiles" \
  -Z9 -z14 -r1 --read-parallel --no-feature-limit --no-tile-size-limit \
  --name "$TITLE places" --attribution "© OpenStreetMap contributors" \
  -L "places:$WORK/places.geojsonseq"

# Signed bike routes, for the routes overlay: few enough to keep every one.
tippecanoe --force --quiet -o "$OUT/routes.pmtiles" \
  -Z9 -z14 -r1 --read-parallel --no-feature-limit --no-tile-size-limit \
  --name "$TITLE routes" --attribution "© OpenStreetMap contributors" \
  -L "routes:$WORK/routes.geojsonseq"

# The street lights overlay, in a file of its own so it only loads when it is on:
# every lit way from zoom 9, and the street lamps themselves from zoom 12.
tippecanoe --force --quiet -o "$OUT/night.pmtiles" \
  -Z9 -z14 -r1 --read-parallel --coalesce --reorder --no-tile-size-limit \
  --name "$TITLE night" --attribution "© OpenStreetMap contributors" \
  -L "streets:$WORK/lit.geojsonseq" -L "lamps:$WORK/lamps.geojsonseq"

# Date of the OSM data (how far the change files have been applied), km of pathway, and
# km of the comfort layer by every combination of its filters' bands.
OSM_TIMESTAMP="$(osmium fileinfo -g header.option.osmosis_replication_timestamp "$REGION")"
printf '{"osmTimestamp":"%s","builtAt":"%s","pathways":%s,"comfort":%s}\n' "$OSM_TIMESTAMP" \
  "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(cat "$WORK/pathways.json")" "$(cat "$WORK/comfort.json")" > "$OUT/meta.json"
# The city's construction forecast, when the region has one (its cityData),
# fetched by the region's own script. Its server being down leaves that layer
# empty for a day rather than failing the build.
if node regions/region.mjs cityData.construction > /dev/null 2>&1; then
  node "$(node regions/region.mjs dir)/pipeline/fetch-construction.mjs" "$OUT" ||
    echo "construction: not fetched; the layer stays empty"
else
  rm -f "$OUT/construction.geojson"
fi

ls -lh "$OUT/overlays.pmtiles" "$OUT/sidewalks.pmtiles" "$OUT/places.pmtiles" "$OUT/night.pmtiles" "$OUT/routes.pmtiles"
cat "$OUT/meta.json"
