// Reads `osmium export` output (one GeoJSON feature per line) and writes
// ways, sidewalks, places, lamps, lit (lit ways, for the street lights overlay) and
// routes (ways on signed bike routes) .geojsonseq files ready for tippecanoe, routes.json,
// and comfort.json and pathways.json, the km of every combination of their bands.
// Usage: node pipeline/transform.mjs <input.geojsonseq> <output-dir> [transit.opl] [routes.opl]

import { once } from 'node:events'
import { createReadStream, createWriteStream, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import {
  bikewayProps,
  centreOf,
  classifyPlace,
  classifyWay,
  isPathway,
  isStreetLamp,
  middleOf,
  parseOsmId,
} from './classify.mjs'
import { comfortBands, comfortTotals } from './comfort.mjs'
import { isCrossing, islandIndex } from './islands.mjs'
import { isLit, lampIndex } from './lamps.mjs'
import { pathwayBands, pathwayTotals } from './pathway-bands.mjs'
import { ROUTE_LEVELS, routeIndex } from './routes.mjs'
import { sidepathIndex } from './sidepaths.mjs'
import { stationLines } from './stations.mjs'

const [input, outDir, transit, routesOpl] = process.argv.slice(2)
if (!input || !outDir) {
  console.error('Usage: node pipeline/transform.mjs <input.geojsonseq> <output-dir> [transit.opl] [routes.opl]')
  process.exit(1)
}
/** Lines stopping at each station, from route and stop-area relations. */
const linesAt = transit ? stationLines(readFileSync(transit, 'utf8').split('\n')) : new Map()
/** Signed bike and mountain-bike routes, and the ways on them. */
const bikeRoutes = routeIndex(routesOpl ? readFileSync(routesOpl, 'utf8').split('\n') : [])
/** Every route shows from as far out as the map goes. */
const ROUTE_MINZOOM = 9

const ways = createWriteStream(path.join(outDir, 'ways.geojsonseq'))
const sidewalks = createWriteStream(path.join(outDir, 'sidewalks.geojsonseq'))
const places = createWriteStream(path.join(outDir, 'places.geojsonseq'))
const lamps = createWriteStream(path.join(outDir, 'lamps.geojsonseq'))
const lit = createWriteStream(path.join(outDir, 'lit.geojsonseq'))
const routeWays = createWriteStream(path.join(outDir, 'routes.geojsonseq'))
const counts = { ways: 0, sidewalks: 0, lit: 0, places: 0, lamps: 0, routeWays: 0, byLts: [0, 0, 0, 0, 0] }
/** Metres of each way on a route, within the map area. */
const routeWayLength = new Map()
const comfort = comfortTotals()
const pathwayKm = pathwayTotals()

function metres(coords) {
  let sum = 0
  for (let i = 1; i < coords.length; i++) {
    const [a, b] = [coords[i - 1], coords[i]]
    const kx = 111_320 * Math.cos((a[1] * Math.PI) / 180)
    sum += Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * 111_320)
  }
  return sum
}

async function write(stream, feature) {
  if (!stream.write(`${JSON.stringify(feature)}\n`)) await once(stream, 'drain')
}

/** Not lit only when tagged so; without a tag or lamps, unknown. */
const litBand = (tags, isLitWay) => (isLitWay ? 'yes' : tags.lit === 'no' ? 'no' : 'unknown')

/** Sidewalks show from as far out as the pathways do. */
const SIDEWALKS_MINZOOM = 10

/** Further out than this the street lights show as lit streets, not single lamps. */
const LAMPS_MINZOOM = 12

const lines = () => createInterface({ input: createReadStream(input), crlfDelay: Infinity })

// First pass: where the street lamps are, so that ways can be told whether they
// are lit; the cycleways, so that streets can be told they have one alongside;
// and which pathways join up into islands, and how long each island is.
const lampPositions = []
const cycleways = []
const islands = islandIndex()
const PATH_LINE = /"highway":"(?:path|cycleway|footway)"/
for await (const line of lines()) {
  const lamp = line.includes('"street_lamp"')
  if (!lamp && !line.includes('"cycleway"') && !PATH_LINE.test(line)) continue
  const feature = JSON.parse(line)
  const tags = feature.properties
  if (lamp && feature.geometry.type === 'Point' && isStreetLamp(tags)) {
    lampPositions.push(feature.geometry.coordinates)
  } else if (feature.geometry.type === 'LineString') {
    const coords = feature.geometry.coordinates
    if (tags.highway === 'cycleway') cycleways.push(coords)
    if (isPathway(tags) && classifyWay(tags)?.props.pathway) islands.add(coords, metres(coords))
    else if (isCrossing(tags)) islands.add(coords, 0)
  }
}
const { litShare } = lampIndex(lampPositions)
const hasSidepath = sidepathIndex(cycleways)

for await (const line of lines()) {
  if (!line) continue
  const feature = JSON.parse(line)
  const { type, id } = parseOsmId(feature.id)
  const geomType = feature.geometry.type
  const tags = feature.properties

  if (geomType === 'LineString' && type === 'way') {
    // A few places are mapped as lines (stairs with a bike ramp); they become a point.
    const linePlace = classifyPlace(tags)
    if (linePlace?.line) {
      counts.places++
      await write(places, {
        type: 'Feature',
        tippecanoe: { minzoom: linePlace.minzoom },
        properties: { ...linePlace.props, osm: `${type}/${id}` },
        geometry: { type: 'Point', coordinates: middleOf(feature.geometry.coordinates) },
      })
    }
    // Ways on signed routes go to a file of their own, whatever else they are.
    const onRoute = bikeRoutes.wayProps(String(id))
    if (onRoute) {
      counts.routeWays++
      routeWayLength.set(String(id), metres(feature.geometry.coordinates))
      await write(routeWays, {
        type: 'Feature',
        tippecanoe: { minzoom: ROUTE_MINZOOM },
        properties: onRoute,
        geometry: feature.geometry,
      })
    }
    const way = classifyWay(tags)
    if (!way) continue
    // Sidewalks go to a file of their own, loaded only when the winter layer shows them.
    if (way.props.sidewalk) {
      counts.sidewalks++
      way.props.lit_band = litBand(tags, isLit(tags, litShare(feature.geometry.coordinates)))
      pathwayKm.add(way.props, metres(feature.geometry.coordinates))
      await write(sidewalks, {
        type: 'Feature',
        id,
        tippecanoe: { minzoom: SIDEWALKS_MINZOOM },
        properties: way.props,
        geometry: feature.geometry,
      })
      continue
    }
    // A street's track that is also mapped on its own is drawn once, as that way.
    if (way.props.kind === 'street' && way.props.bikeway === 'dedicated' && hasSidepath(feature.geometry.coordinates)) {
      for (const key of Object.keys(way.props)) if (key.startsWith('bikeway')) delete way.props[key]
      Object.assign(way.props, bikewayProps(tags, { ignoreTrack: true }))
    }
    counts.ways++
    counts.byLts[way.props.lts]++
    // Lit by its tag, or by the street lamps along it: for the lights overlay
    // and the comfort and pathways filters.
    const isLitWay = isLit(tags, litShare(feature.geometry.coordinates))
    if (way.props.lts > 0 || way.props.pathway) way.props.lit_band = litBand(tags, isLitWay)
    // The comfort layer's filters: its bands, and their km for the legend.
    if (way.props.lts > 0) {
      Object.assign(way.props, comfortBands(way.props, tags))
      comfort.add(way.props, metres(feature.geometry.coordinates))
    }
    if (way.props.pathway) {
      way.props.island_m = Math.round(islands.length(feature.geometry.coordinates))
      Object.assign(way.props, pathwayBands(way.props))
      pathwayKm.add(way.props, metres(feature.geometry.coordinates))
    }
    // Lit ways glow on the street lights overlay. They go in a file of their own,
    // bare, so that all of them can show however far out the map is zoomed.
    if (isLitWay) {
      counts.lit++
      await write(lit, { type: 'Feature', properties: {}, geometry: feature.geometry })
    }
    await write(ways, {
      type: 'Feature',
      id,
      tippecanoe: { minzoom: way.minzoom },
      properties: way.props,
      geometry: feature.geometry,
    })
  } else if (geomType === 'Point' && isStreetLamp(tags)) {
    counts.lamps++
    await write(lamps, {
      type: 'Feature',
      tippecanoe: { minzoom: LAMPS_MINZOOM },
      properties: {},
      geometry: feature.geometry,
    })
  } else if (geomType === 'Point' || geomType === 'Polygon' || geomType === 'MultiPolygon') {
    const place = classifyPlace(tags)
    if (!place || place.line) continue
    counts.places++
    const geometry =
      geomType === 'Point' ? feature.geometry : { type: 'Point', coordinates: centreOf(feature.geometry) }
    const lines = place.props.kind === 'station' ? linesAt.get(`${type}/${id}`) : undefined
    await write(places, {
      type: 'Feature',
      tippecanoe: { minzoom: place.minzoom },
      properties: { ...place.props, ...(lines && { lines }), osm: `${type}/${id}` },
      geometry,
    })
  }
}

ways.end()
sidewalks.end()
places.end()
lamps.end()
lit.end()
routeWays.end()
await Promise.all([ways, sidewalks, places, lamps, lit, routeWays].map((stream) => once(stream, 'finish')))

// The routes with any length in the map area, and the routes those are part of,
// each with its length here: that of every way on it or on a route within it.
const waysOf = new Map()
for (const [way, ids] of bikeRoutes.wayRoutes) {
  if (!routeWayLength.has(way)) continue
  const climb = (id, seen) => {
    if (seen.has(id) || !bikeRoutes.routes.has(id)) return
    seen.add(id)
    if (!waysOf.has(id)) waysOf.set(id, new Set())
    waysOf.get(id).add(way)
    for (const parent of bikeRoutes.routes.get(id).parents) climb(parent, seen)
  }
  for (const id of ids) climb(id, new Set())
}
const routesOut = {}
for (const [id, wayIds] of waysOf) {
  const { parents, ...route } = bikeRoutes.routes.get(id)
  let sum = 0
  for (const way of wayIds) sum += routeWayLength.get(way)
  routesOut[id] = { ...route, km: Math.round(sum / 100) / 10, ...(parents.length && { parents }) }
}
writeFileSync(path.join(outDir, 'routes.json'), JSON.stringify(routesOut))
writeFileSync(path.join(outDir, 'comfort.json'), JSON.stringify(comfort))
// Km of pathway by every combination of the pathways layer's bands, for its legend's bars.
writeFileSync(path.join(outDir, 'pathways.json'), JSON.stringify(pathwayKm))
const byLevel = ROUTE_LEVELS.map((level) => Object.values(routesOut).filter((r) => r.level === level).length)
console.log(
  `ways: ${counts.ways} (LTS 1-4: ${counts.byLts.slice(1).join(', ')}; paths closed to bikes: ${counts.byLts[0]}; lit: ${counts.lit}), sidewalks: ${counts.sidewalks}, places: ${counts.places}, street lamps: ${counts.lamps}, routes: ${Object.keys(routesOut).length} (national, regional, local, mtb: ${byLevel.join(', ')}) over ${counts.routeWays} ways`,
)
