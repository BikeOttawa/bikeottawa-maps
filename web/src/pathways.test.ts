import { describe, expect, it } from 'vitest'
import {
  colorBy,
  DEFAULT_PATHWAY_FILTERS,
  defaultPathwayFilters,
  extraKm,
  formatPathwayFilters,
  PATHWAY_VIEWS,
  type PathwayTotals,
  parsePathwayFilters,
  pathwayFilter,
  pathwayKm,
  pathwayShownKm,
  widthBand,
} from './pathways'

const totals: PathwayTotals = {
  sets: ['type', 'surface', 'width', 'snow', 'smoothness', 'lit', 'length'],
  rows: [
    ['path', 'asphalt', '2.5', 'yes', 'good', 'yes', '10000', 10],
    ['path', 'ground', 'unknown', 'no', 'unknown', 'no', '1000', 20],
    ['cycleway', 'asphalt', '1.5', 'unknown', 'excellent', 'yes', '500', 5],
    ['footway', 'concrete', '0', 'unknown', 'unknown', 'no', '100', 1],
  ],
}

describe('pathway filters', () => {
  it('leaves the defaults out of the URL', () => {
    expect(formatPathwayFilters(DEFAULT_PATHWAY_FILTERS)).toBeNull()
    expect(parsePathwayFilters(undefined)).toEqual(DEFAULT_PATHWAY_FILTERS)
  })

  it('round-trips through the URL', () => {
    const f = {
      picks: { surface: ['ground', 'gravel'], width: ['2.5'] },
      minLength: 1000,
      by: 'snow' as const,
      extras: [],
    }
    const text = formatPathwayFilters(f)
    expect(text).toBe('surface:ground,gravel;width:2.5;length:1000;by:snow')
    expect(parsePathwayFilters(text ?? '')).toEqual(f)
    expect(formatPathwayFilters({ ...DEFAULT_PATHWAY_FILTERS, minLength: 0 })).toBe('length:0')
    expect(parsePathwayFilters('length:0').minLength).toBe(0)
    expect(formatPathwayFilters({ ...DEFAULT_PATHWAY_FILTERS, by: null })).toBe('by:none')
    expect(parsePathwayFilters('by:none').by).toBeNull()
    expect(parsePathwayFilters('by:colour').by).toBe('surface')
  })

  it('ignores what it does not know', () => {
    expect(parsePathwayFilters('surface:paved,asphalt;colour:width').picks).toEqual({ surface: ['asphalt'] })
    expect(parsePathwayFilters('length:450').minLength).toBe(500)
    expect(parsePathwayFilters('length:far').minLength).toBe(DEFAULT_PATHWAY_FILTERS.minLength)
    expect(parsePathwayFilters('width;paved;2.5;1000').minLength).toBe(DEFAULT_PATHWAY_FILTERS.minLength)
  })

  it('filters the map by the picks, untagged as unknown, and by island length', () => {
    const filter = JSON.stringify(
      pathwayFilter({ ...DEFAULT_PATHWAY_FILTERS, picks: { snow: ['unknown'] }, minLength: 500 }),
    )
    expect(filter).toContain('["in",["coalesce",["get","winter"],"unknown"],["literal",["unknown"]]]')
    expect(filter).toContain('["get","island_m"]')
    expect(filter).toContain(',500]')
  })

  it('counts km under the other picks, as long as the slider asks', () => {
    const f = { ...DEFAULT_PATHWAY_FILTERS, picks: { surface: ['asphalt'] } }
    expect(Object.fromEntries(pathwayKm(totals, f, 'type').shown)).toEqual({ path: 10, cycleway: 5 })
    expect(Object.fromEntries(pathwayKm(totals, f, 'surface').shown)).toEqual({ asphalt: 15, ground: 20 })
    expect(pathwayShownKm(totals, f)).toBe(15)
    expect(pathwayShownKm(totals, { ...DEFAULT_PATHWAY_FILTERS, minLength: 0 })).toBe(36)
    expect(pathwayShownKm(totals, { ...DEFAULT_PATHWAY_FILTERS, minLength: 1000 })).toBe(30)
  })

  it('keeps the winter layer to snow clearing and lighting, coloured by snow at first, every length shown', () => {
    const winter = PATHWAY_VIEWS.winter
    expect(parsePathwayFilters(undefined, winter)).toEqual(defaultPathwayFilters(winter))
    expect(defaultPathwayFilters(winter).minLength).toBe(0)
    expect(parsePathwayFilters('length:1000', winter).minLength).toBe(0)
    expect(formatPathwayFilters(defaultPathwayFilters(winter), winter)).toBeNull()
    expect(colorBy({ ...DEFAULT_PATHWAY_FILTERS, by: null }, winter)).toBe('snow')
    const f = parsePathwayFilters('snow:yes;surface:gravel;lit:no;by:lit', winter)
    expect(f.picks).toEqual({ snow: ['yes'], lit: ['no'] })
    expect(f.by).toBe('lit')
    expect(parsePathwayFilters('by:surface', winter).by).toBe('snow')
    expect(formatPathwayFilters({ ...f, picks: { ...f.picks, width: ['2.5'] } }, winter)).toBe('snow:yes;lit:no;by:lit')
  })

  it('leaves unpaved pathways and sidewalks out of the winter layer until their boxes are ticked', () => {
    const winter = PATHWAY_VIEWS.winter
    const off = defaultPathwayFilters(winter)
    const on = parsePathwayFilters('with:unpaved,sidewalks,roads', winter)
    expect(on.extras).toEqual(['sidewalks', 'unpaved'])
    expect(formatPathwayFilters(on, winter)).toBe('with:sidewalks,unpaved')
    expect(parsePathwayFilters(formatPathwayFilters(on, winter) ?? '', winter)).toEqual(on)
    const unpavedOut = '["!",["has","unpaved"]]'
    expect(JSON.stringify(pathwayFilter(off, winter))).toContain(unpavedOut)
    expect(JSON.stringify(pathwayFilter(on, winter))).not.toContain(unpavedOut)
    // The pathways layer has no boxes: unpaved ones always, sidewalks never.
    expect(parsePathwayFilters('with:sidewalks').extras).toEqual([])
    expect(JSON.stringify(pathwayFilter(DEFAULT_PATHWAY_FILTERS))).not.toContain(unpavedOut)

    const km: PathwayTotals = {
      sets: [...totals.sets, 'extra'],
      rows: [
        ['path', 'asphalt', '2.5', 'yes', 'good', 'yes', '500', '-', 10],
        ['path', 'gravel', '2.5', 'no', 'good', 'no', '500', 'unpaved', 20],
        ['-', '-', '-', 'yes', '-', 'yes', '0', 'sidewalks', 300],
      ],
    }
    expect(pathwayShownKm(km, off, winter)).toBe(10)
    expect(pathwayShownKm(km, on, winter)).toBe(330)
    expect(Object.fromEntries(pathwayKm(km, { ...off, extras: ['sidewalks'] }, 'snow', winter).shown)).toEqual({
      yes: 310,
    })
    expect(pathwayShownKm(km, { ...DEFAULT_PATHWAY_FILTERS, minLength: 0 })).toBe(30)
    // Each box says its km under the picks, ticked or not.
    expect(extraKm(km, off, 'sidewalks')).toBe(300)
    expect(extraKm(km, { ...off, picks: { snow: ['no'] } }, 'sidewalks')).toBe(0)
  })

  it('bands widths as the pipeline does', () => {
    expect([1, 1.5, 3, 4].map(widthBand)).toEqual(['0', '1.5', '2.5', '3.5'])
  })
})
