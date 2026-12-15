import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  bikeway,
  centreOf,
  classifyPlace,
  classifyWay,
  isPathway,
  isStreetLamp,
  middleOf,
  parseOsmId,
  pathwayProps,
  placeFilters,
  surfaceGroup,
} from './classify.mjs'

test('cycleways are low-stress paths shown from far out', () => {
  const { props, minzoom } = classifyWay({ highway: 'cycleway', surface: 'asphalt', winter_service: 'yes' })
  assert.deepEqual(props, {
    lts: 1,
    kind: 'path',
    highway: 'cycleway',
    surface: 'asphalt',
    bikeway: 'dedicated',
    bikeway_width: 3,
    pathway: true,
    surface_group: 'asphalt',
    winter: 'yes',
  })
  assert.equal(minzoom, 10)
})

test('pathways are paths bikes are not kept off, including bare ones', () => {
  assert.equal(isPathway({ highway: 'cycleway' }), true)
  assert.equal(isPathway({ highway: 'path' }), true)
  assert.equal(isPathway({ highway: 'path', bicycle: 'yes' }), true)
  assert.equal(isPathway({ highway: 'path', bicycle: 'no' }), false)
  assert.equal(isPathway({ highway: 'path', bicycle: 'dismount' }), false)
  assert.equal(isPathway({ highway: 'footway' }), false)
  assert.equal(isPathway({ highway: 'footway', footway: 'sidewalk' }), false)
  assert.equal(isPathway({ highway: 'footway', bicycle: 'yes' }), true)
  assert.equal(isPathway({ highway: 'footway', footway: 'sidewalk', bicycle: 'designated' }), true)
  assert.equal(isPathway({ highway: 'residential' }), false)
})

test('a bare path is kept, its surface and width left unknown', () => {
  const { props, minzoom } = classifyWay({ highway: 'path' })
  assert.equal(props.pathway, true)
  assert.equal(props.surface_group, undefined)
  assert.equal(props.width_m, undefined)
  assert.equal(minzoom, 10)
})

test('sidewalks bikes may use are pathways', () => {
  const way = classifyWay({ highway: 'footway', footway: 'sidewalk', bicycle: 'yes' })
  assert.equal(way?.props.pathway, true)
})

test('surfaces fall into groups by how they ride', () => {
  assert.equal(surfaceGroup('asphalt'), 'paved')
  assert.equal(surfaceGroup('paving_stones'), 'paved')
  assert.equal(surfaceGroup('fine_gravel'), 'stone_dust')
  assert.equal(surfaceGroup('compacted'), 'stone_dust')
  assert.equal(surfaceGroup('gravel'), 'gravel')
  assert.equal(surfaceGroup('unpaved'), 'gravel')
  assert.equal(surfaceGroup('ground'), 'dirt')
  assert.equal(surfaceGroup('asphalt;fine_gravel'), 'paved')
  assert.equal(surfaceGroup('henderson_boulevard'), undefined)
  assert.equal(surfaceGroup(undefined), undefined)
})

test('a pathway is as wide as tagged, the bike side first, and unknown otherwise', () => {
  assert.equal(pathwayProps({ width: '3.5' }).width_m, 3.5)
  assert.equal(pathwayProps({ width: '4', 'cycleway:width': '2' }).width_m, 2)
  assert.equal(pathwayProps({ width: '3 m' }).width_m, 3)
  assert.equal(pathwayProps({ width: "6'" }).width_m, undefined)
  assert.equal(pathwayProps({}).width_m, undefined)
})

test('pathways without a usable winter_service tag are unknown', () => {
  assert.equal(classifyWay({ highway: 'path' }).props.winter, 'unknown')
  assert.equal(classifyWay({ highway: 'path', winter_service: 'sometimes' }).props.winter, 'unknown')
  assert.equal(classifyWay({ highway: 'path', winter_service: 'no' }).props.winter, 'no')
})

test('unpaved pathways count as unplowed unless tagged otherwise', () => {
  for (const surface of ['gravel', 'fine_gravel', 'ground', 'unpaved', 'sand', 'grass', 'dirt']) {
    assert.equal(classifyWay({ highway: 'path', surface }).props.winter, 'no', surface)
  }
  assert.equal(classifyWay({ highway: 'path', surface: 'fine_gravel', winter_service: 'yes' }).props.winter, 'yes')
  assert.equal(classifyWay({ highway: 'path', surface: 'asphalt' }).props.winter, 'unknown')
  assert.equal(classifyWay({ highway: 'path', surface: 'wood' }).props.winter, 'unknown')
})

test('unpaved pathways are marked, for the winter layer to leave out', () => {
  assert.equal(classifyWay({ highway: 'cycleway', surface: 'fine_gravel' }).props.unpaved, true)
  assert.equal(classifyWay({ highway: 'path', surface: 'grass', winter_service: 'yes' }).props.unpaved, true)
  assert.equal('unpaved' in classifyWay({ highway: 'path', surface: 'wood' }).props, false)
  assert.equal('unpaved' in classifyWay({ highway: 'path' }).props, false)
  // Streets are no pathways.
  assert.equal('unpaved' in classifyWay({ highway: 'residential', surface: 'gravel' }).props, false)
})

test('sidewalks count as plowed unless tagged otherwise, those bikes may use too', () => {
  const sidewalk = { highway: 'footway', footway: 'sidewalk' }
  assert.deepEqual(classifyWay({ ...sidewalk, surface: 'concrete' }).props, {
    lts: 0,
    kind: 'path',
    highway: 'footway',
    footway: 'sidewalk',
    surface: 'concrete',
    sidewalk: true,
    winter: 'yes',
  })
  assert.equal(classifyWay({ ...sidewalk, bicycle: 'no' }).props.sidewalk, true)
  assert.equal(classifyWay({ ...sidewalk, winter_service: 'no' }).props.winter, 'no')
  assert.equal(classifyWay({ ...sidewalk, access: 'private' }), null)
  // One bikes may use is a pathway, drawn with those.
  const shared = classifyWay({ ...sidewalk, bicycle: 'yes' }).props
  assert.deepEqual([shared.pathway, shared.winter, 'sidewalk' in shared], [true, 'yes', false])
})

test('indoor walkways have no winter status', () => {
  assert.equal('winter' in classifyWay({ highway: 'footway', indoor: 'yes' }).props, false)
  assert.equal('winter' in classifyWay({ highway: 'footway', indoor: 'yes', winter_service: 'no' }).props, false)
  assert.equal(classifyWay({ highway: 'footway', indoor: 'no' }).props.winter, 'unknown')
})

test('streets get a stress level and no winter property', () => {
  const { props, minzoom } = classifyWay({ highway: 'primary', maxspeed: '60', lanes: '4', name: 'Bank Street' })
  assert.equal(props.kind, 'street')
  assert.equal(props.lts, 4)
  assert.equal(props.name, 'Bank Street')
  assert.equal('winter' in props, false)
  assert.equal(minzoom, 9)
})

test('ways keep the sub-type that names them', () => {
  assert.equal(classifyWay({ highway: 'service', service: 'driveway' }).props.service, 'driveway')
  assert.equal(classifyWay({ highway: 'footway', footway: 'sidewalk', bicycle: 'yes' }).props.footway, 'sidewalk')
})

test('bikeways are kept by their tags, even where the stress model rates them closed', () => {
  // The stress model takes only bicycle=yes as opening a sidewalk to bikes.
  const { props, minzoom } = classifyWay({ highway: 'path', footway: 'sidewalk', bicycle: 'designated' })
  assert.equal(props.lts, 0)
  assert.equal(props.bikeway, 'dedicated')
  assert.equal(minzoom, 10)
})

test('ways closed to bikes are dropped, off-street paths too, but for sidewalks', () => {
  assert.equal(classifyWay({ highway: 'motorway' }), null)
  assert.equal(classifyWay({ highway: 'residential', bicycle: 'no' }), null)
  assert.equal(classifyWay({ highway: 'steps' }), null)
  assert.equal(classifyWay({ building: 'yes' }), null)
  assert.equal(classifyWay({ highway: 'footway', bicycle: 'no' }), null)
})

test('private and closed ways are dropped unless bikes or people on foot are let in', () => {
  // People on foot let in, on a path bikes are not kept off.
  assert.equal(classifyWay({ highway: 'footway', access: 'private' }), null)
  assert.equal(classifyWay({ highway: 'service', access: 'private' }), null)
  assert.equal(classifyWay({ highway: 'path', access: 'no' }), null)
  assert.equal(classifyWay({ highway: 'path', access: 'private', bicycle: 'yes' }).props.kind, 'path')
  assert.equal(classifyWay({ highway: 'path', access: 'no', foot: 'designated' }).props.kind, 'path')
  assert.notEqual(classifyWay({ highway: 'service', access: 'destination' }), null)
})

test('pedestrian crossings are dropped unless bikes are explicitly allowed', () => {
  assert.equal(classifyWay({ highway: 'footway', footway: 'crossing' }), null)
  assert.equal(classifyWay({ highway: 'footway', footway: 'crossing', crossing: 'traffic_signals' }), null)
  assert.equal(classifyWay({ highway: 'footway', footway: 'crossing', bicycle: 'yes' }).props.kind, 'path')
  assert.equal(classifyWay({ highway: 'cycleway', cycleway: 'crossing' }).props.lts, 1)
})

test('places are recognised by kind and private ones skipped', () => {
  assert.deepEqual(classifyPlace({ amenity: 'bicycle_parking', capacity: '10', bicycle_parking: 'stands' }).props, {
    kind: 'parking',
    capacity: '10',
    bicycle_parking: 'stands',
  })
  assert.equal(classifyPlace({ shop: 'bicycle', name: 'Shop' }).props.kind, 'shop')
  assert.equal(classifyPlace({ amenity: 'bicycle_parking', access: 'private' }), null)
  assert.equal(classifyPlace({ amenity: 'bank' }), null)
})

test('places keep their note for the card, and not a fixme', () => {
  const { props } = classifyPlace({ amenity: 'drinking_water', note: 'Off for winter', fixme: 'check' })
  assert.deepEqual(props, { kind: 'water', note: 'Off for winter' })
})

test('every place kind from the original amenities map is recognised', () => {
  const cases = [
    [{ amenity: 'compressed_air' }, 'air'],
    [{ amenity: 'shelter' }, 'shelter'],
    [{ amenity: 'telephone' }, 'telephone'],
    [{ leisure: 'picnic_table' }, 'picnic'],
    [{ amenity: 'bench', backrest: 'yes' }, 'bench'],
    [{ amenity: 'bbq' }, 'bbq'],
    [{ amenity: 'pub' }, 'pub'],
    [{ craft: 'brewery' }, 'brewery'],
    [{ amenity: 'restaurant', cuisine: 'thai' }, 'restaurant'],
    [{ amenity: 'fast_food' }, 'fast_food'],
    [{ amenity: 'cafe' }, 'cafe'],
    [{ amenity: 'ice_cream' }, 'ice_cream'],
    [{ leisure: 'playground', playground: 'splash_pad' }, 'splash'],
    [{ leisure: 'splash_pad' }, 'splash'],
    [{ tourism: 'information', information: 'map' }, 'information'],
    [{ tourism: 'viewpoint' }, 'viewpoint'],
  ]
  for (const [tags, kind] of cases) assert.equal(classifyPlace(tags)?.props.kind, kind, JSON.stringify(tags))
  assert.equal(classifyPlace({ amenity: 'restaurant', cuisine: 'thai' }).props.cuisine, 'thai')
})

test('beaches need a name; swimming spots count as beaches', () => {
  assert.equal(classifyPlace({ natural: 'beach', name: 'Westboro Beach' }).props.kind, 'beach')
  assert.equal(classifyPlace({ natural: 'beach' }), null)
  assert.equal(classifyPlace({ natural: 'beach', name: 'Private Beach', access: 'private' }), null)
  assert.equal(classifyPlace({ leisure: 'swimming_area' }).props.kind, 'beach')
})

test('artwork takes in statues, war memorials and named monuments, not plaques or ghost bikes', () => {
  const art = (tags) => classifyPlace(tags)?.props
  assert.equal(art({ tourism: 'artwork', artwork_type: 'mural', artist_name: 'X' }).art, 'mural')
  assert.equal(art({ tourism: 'artwork', artist_name: 'X' }).artist_name, 'X')
  assert.equal('art' in art({ tourism: 'artwork' }), false)
  assert.equal(art({ historic: 'memorial', memorial: 'war_memorial' }).art, 'war_memorial')
  assert.equal(art({ historic: 'memorial', memorial: 'statue', tourism: 'artwork' }).art, 'statue')
  assert.equal(art({ historic: 'memorial', name: 'Stittsville Cenotaph' }).art, 'memorial')
  assert.equal(art({ historic: 'memorial' }), undefined)
  assert.equal(art({ historic: 'memorial', memorial: 'plaque', name: 'Roy Brown' }), undefined)
  assert.equal(art({ historic: 'memorial', memorial: 'ghost_bike' }), undefined)
  assert.equal(art({ historic: 'monument', name: 'National War Memorial' }).art, 'monument')
  assert.equal(art({ historic: 'monument', 'building:part': 'yes' }), undefined)
  // A bench in memory of someone is a bench.
  assert.equal(art({ amenity: 'bench', historic: 'memorial', memorial: 'bench' }).kind, 'bench')
})

test('stations say what runs through them and whether they are still being built', () => {
  const light = { railway: 'station', station: 'light_rail', light_rail: 'yes', wheelchair: 'yes' }
  assert.deepEqual(classifyPlace(light).props, { kind: 'station', wheelchair: 'yes', station: 'light_rail' })
  assert.equal(classifyPlace({ railway: 'station', train: 'yes' }).props.station, 'train')
  assert.equal('station' in classifyPlace({ railway: 'station' }).props, false)
  const built = classifyPlace({ ...light, 'construction:railway': 'station', opening_date: '2026' }).props
  assert.equal(built.construction, 'yes')
  assert.equal(built.opening_date, '2026')
  // A station that has opened keeps its opening date to itself.
  assert.equal('opening_date' in classifyPlace({ ...light, opening_date: '2024-11' }).props, false)
})

test('stops, connections and obstacles useful on a ride are recognised', () => {
  const cases = [
    [{ amenity: 'bicycle_rental' }, 'rental'],
    [{ shop: 'bakery', name: 'Boulangerie' }, 'bakery'],
    [{ amenity: 'marketplace' }, 'market'],
    [{ shop: 'supermarket' }, 'grocery'],
    [{ shop: 'convenience' }, 'convenience'],
    [{ amenity: 'fuel', brand: 'Esso' }, 'convenience'],
    [{ tourism: 'camp_site' }, 'camping'],
    [{ railway: 'station', station: 'light_rail' }, 'station'],
    [{ amenity: 'ferry_terminal' }, 'ferry'],
    [{ barrier: 'cycle_barrier' }, 'barrier'],
    [{ barrier: 'kissing_gate' }, 'barrier'],
    [{ highway: 'elevator' }, 'elevator'],
  ]
  for (const [tags, kind] of cases) assert.equal(classifyPlace(tags)?.props.kind, kind, JSON.stringify(tags))
  assert.equal(classifyPlace({ barrier: 'gate' }), null)
})

test('general stores are dollar stores plus a few department store chains', () => {
  assert.equal(classifyPlace({ shop: 'variety_store', brand: 'Dollarama' }).props.kind, 'general')
  assert.equal(classifyPlace({ shop: 'department_store', brand: 'Canadian Tire' }).props.kind, 'general')
  assert.equal(classifyPlace({ shop: 'department_store', name: 'Tigre Géant' }).props.kind, 'general')
  assert.equal(classifyPlace({ shop: 'department_store', brand: 'Winners' }), null)
  assert.equal(classifyPlace({ shop: 'department_store' }), null)
  assert.equal(classifyPlace({ amenity: 'pharmacy', name: 'Pharmasave' }).props.kind, 'pharmacy')
})

test('stairs are a place only with a bike ramp, placed at their middle', () => {
  const ramp = classifyPlace({ highway: 'steps', 'ramp:bicycle': 'yes' })
  assert.equal(ramp.props.kind, 'ramp')
  assert.equal(ramp.line, true)
  assert.equal(classifyPlace({ highway: 'steps' }), null)
  assert.equal(classifyPlace({ highway: 'steps', 'ramp:bicycle': 'no' }), null)
  assert.equal(classifyPlace({ amenity: 'cafe' }).line, false)
  assert.deepEqual(
    middleOf([
      [0, 0],
      [1, 1],
      [2, 2],
    ]),
    [1, 1],
  )
  assert.deepEqual(
    middleOf([
      [0, 0],
      [1, 1],
    ]),
    [0, 0],
  )
})

test('the osmium filter covers every place kind, grouped by key', () => {
  const filters = placeFilters()
  assert.ok(filters.some((f) => f.startsWith('nw/shop=') && f.includes('bicycle') && f.includes('bakery')))
  assert.ok(filters.includes('nw/craft=brewery'))
  assert.ok(filters.includes('nw/natural=beach'))
  assert.ok(filters.includes('nw/railway=station'))
  assert.ok(filters.some((f) => f.startsWith('nw/barrier=') && f.includes('cycle_barrier')))
  assert.ok(filters.includes('nw/leisure=picnic_table,splash_pad,swimming_area'))
  assert.ok(filters.some((f) => f.startsWith('nw/amenity=') && f.includes('bench') && f.includes('bicycle_parking')))
})

test('street lamps are recognised and are not places', () => {
  assert.equal(isStreetLamp({ highway: 'street_lamp', lamp_type: 'led' }), true)
  assert.equal(isStreetLamp({ highway: 'crossing' }), false)
  assert.equal(classifyPlace({ highway: 'street_lamp' }), null)
})

test('osmium ids map back to OSM types', () => {
  assert.deepEqual(parseOsmId('n12'), { type: 'node', id: 12 })
  assert.deepEqual(parseOsmId('w34'), { type: 'way', id: 34 })
  assert.deepEqual(parseOsmId('a68'), { type: 'way', id: 34 })
  assert.deepEqual(parseOsmId('a69'), { type: 'relation', id: 34 })
})

test('centreOf returns the middle of the bounding box', () => {
  const square = [
    [
      [0, 0],
      [2, 0],
      [2, 4],
      [0, 4],
      [0, 0],
    ],
  ]
  assert.deepEqual(centreOf({ type: 'Polygon', coordinates: square }), [1, 2])
  assert.deepEqual(
    centreOf({
      type: 'MultiPolygon',
      coordinates: [
        square,
        [
          [
            [4, 0],
            [6, 0],
            [6, 2],
            [4, 0],
          ],
        ],
      ],
    }),
    [3, 2],
  )
})

test('bike lanes: dedicated ways, painted lanes and shared lanes', () => {
  const cases = [
    [{ highway: 'cycleway', foot: 'designated', segregated: 'no' }, 'dedicated'],
    [{ highway: 'cycleway', foot: 'no' }, 'dedicated'],
    [{ highway: 'path', bicycle: 'designated' }, 'dedicated'],
    [{ highway: 'path', bicycle: 'yes' }, undefined],
    [{ highway: 'footway', footway: 'sidewalk' }, undefined],
    [{ highway: 'secondary', 'cycleway:right': 'lane', 'cycleway:left': 'no' }, 'lane'],
    [{ highway: 'secondary', 'cycleway:left': 'shared_lane', 'cycleway:right': 'lane' }, 'lane'],
    [{ highway: 'residential', 'cycleway:both': 'shared_lane' }, 'shared'],
    [{ highway: 'primary', cycleway: 'track' }, 'dedicated'],
    [{ highway: 'primary', 'cycleway:both': 'separate' }, undefined],
    [{ highway: 'tertiary', cycleway: 'shoulder' }, 'shoulder'],
    [{ highway: 'secondary', 'cycleway:right': 'shoulder', 'cycleway:left': 'lane' }, 'lane'],
  ]
  for (const [tags, kind] of cases) assert.equal(bikeway(tags), kind, JSON.stringify(tags))
  assert.equal(classifyWay({ highway: 'tertiary', cycleway: 'lane' }).props.bikeway, 'lane')
  // Each side of a street is kept, to be drawn down that side.
  const mixed = classifyWay({ highway: 'residential', 'cycleway:right': 'lane', 'cycleway:left': 'shared_lane' }).props
  assert.deepEqual([mixed.bikeway, mixed.bikeway_left, mixed.bikeway_right], ['lane', 'shared', 'lane'])
  const oneSide = classifyWay({ highway: 'residential', 'cycleway:right': 'lane', 'cycleway:left': 'no' }).props
  assert.equal('bikeway_left' in oneSide, false)
  const both = classifyWay({ highway: 'residential', 'cycleway:both': 'lane' }).props
  assert.deepEqual([both.bikeway_left, both.bikeway_right], ['lane', 'lane'])
  // Paths are one line.
  assert.equal('bikeway_left' in classifyWay({ highway: 'cycleway' }).props, false)
  // One-way streets: each lane on its own side; a plain tag with the traffic, a contraflow lane against it.
  const sides = (tags) => {
    const p = classifyWay({ highway: 'secondary', ...tags }).props
    return [p.bikeway_left, p.bikeway_right]
  }
  assert.deepEqual(sides({ oneway: 'yes', cycleway: 'lane' }), [undefined, 'lane'])
  assert.deepEqual(sides({ oneway: '-1', cycleway: 'lane' }), ['lane', undefined])
  assert.deepEqual(sides({ oneway: 'yes', cycleway: 'opposite_lane' }), ['lane', undefined])
  assert.deepEqual(sides({ oneway: 'yes', 'cycleway:left': 'lane', 'cycleway:left:oneway': '-1' }), ['lane', undefined])
  assert.deepEqual(sides({ oneway: 'yes', 'cycleway:both': 'lane' }), ['lane', 'lane'])
  assert.deepEqual(sides({ oneway: 'yes', cycleway: 'shared_lane' }), [undefined, 'shared'])
  assert.equal('bikeway' in classifyWay({ highway: 'residential' }).props, false)
})

test('bike lanes: width in metres, from the tags or a default for the kind', () => {
  const props = (tags) => classifyWay(tags).props
  const width = (tags) => props(tags).bikeway_width
  // Paths: the bike side of a segregated path, else the whole path.
  assert.equal(width({ highway: 'cycleway', width: '4' }), 4)
  assert.equal(width({ highway: 'cycleway', width: '5', segregated: 'yes', 'cycleway:width': '2.5' }), 2.5)
  assert.equal(width({ highway: 'path', bicycle: 'designated', width: '2 m' }), 2)
  assert.equal(width({ highway: 'cycleway' }), 3)
  assert.equal(width({ highway: 'cycleway', oneway: 'yes' }), 1.5)
  // Zero and feet are not widths.
  assert.equal(width({ highway: 'cycleway', width: '0' }), 3)
  assert.equal(width({ highway: 'cycleway', width: "10'" }), 3)
  // Streets: both sides together, each side on its own where drawn on its own.
  assert.equal(width({ highway: 'secondary', 'cycleway:both': 'lane' }), 3)
  assert.equal(width({ highway: 'secondary', 'cycleway:right': 'lane' }), 1.5)
  assert.equal(width({ highway: 'secondary', cycleway: 'lane', 'cycleway:width': '1.8' }), 3.6)
  const oneway = props({ highway: 'secondary', oneway: 'yes', cycleway: 'track', 'cycleway:right:width': '2' })
  assert.deepEqual([oneway.bikeway_right_width, 'bikeway_left_width' in oneway], [2, false])
  const mixed = props({ highway: 'residential', 'cycleway:right': 'lane', 'cycleway:left': 'shared_lane' })
  assert.deepEqual([mixed.bikeway_left_width, mixed.bikeway_right_width], [1.5, 1.5])
  const tracks = props({ highway: 'primary', oneway: 'yes', 'cycleway:left': 'track', 'cycleway:left:oneway': 'no' })
  assert.equal(tracks.bikeway_left_width, 3)
  assert.equal(width({ highway: 'primary', cycleway: 'track' }), 3)
})
