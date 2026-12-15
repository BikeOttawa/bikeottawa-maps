import type { ExpressionSpecification, FilterSpecification } from 'maplibre-gl'
import LENGTHS from '../../pipeline/pathway-lengths.json'
import { type BandTotals, bandKm, formatBy, formatPicks, type Picks, parseBy, parsePicks, shownKm } from './bands'

/**
 * The pathways layer: every path bikes are not kept off, coloured by the
 * filter row open in the legend (surface at first), those without that tag in
 * yellow so they can be mapped. The winter layer draws the same pathways with
 * only the snow clearing and lighting rows, coloured by snow clearing at first,
 * and the unpaved ones, and the sidewalks too, only when their boxes are ticked.
 * The pipeline bands each pathway by surface,
 * type, width and smoothness (pipeline/pathway-bands.mjs), reads its snow
 * clearing and whether it is lit,
 * and measures the island it is part of (`island_m`): all the pathways joined
 * to it, crossings included, so that short stubs can be left out.
 */

/** Each set's groups, the best first; unknown is a pathway without the tag. */
export const PATHWAY_GROUPS = {
  surface: ['asphalt', 'concrete', 'paving_stones', 'fine_gravel', 'gravel', 'ground', 'other', 'unknown'],
  type: ['cycleway', 'path', 'footway'],
  width: ['3.5', '2.5', '1.5', '0', 'unknown'],
  snow: ['yes', 'no', 'unknown'],
  smoothness: ['excellent', 'good', 'intermediate', 'bad', 'unknown'],
  lit: ['yes', 'no', 'unknown'],
} as const
export type PathwaySet = keyof typeof PATHWAY_GROUPS
export const PATHWAY_SETS = Object.keys(PATHWAY_GROUPS) as PathwaySet[]

export type SurfaceId = (typeof PATHWAY_GROUPS.surface)[number]
export type KnownSurfaceId = Exclude<SurfaceId, 'unknown'>
export type WidthBand = Exclude<(typeof PATHWAY_GROUPS.width)[number], 'unknown'>

/** The tile property each set reads. */
const PROPERTY: Record<PathwaySet, string> = {
  surface: 'surface_group',
  type: 'path_type',
  width: 'width_band',
  snow: 'winter',
  smoothness: 'smooth_band',
  lit: 'lit_band',
}

/** A pathway's group in one set, unknown where it is not tagged, as a map expression. */
export const pathwayGroupOf = (set: PathwaySet): ExpressionSpecification => [
  'coalesce',
  ['get', PROPERTY[set]],
  'unknown',
]

/** What a view leaves out until its box is ticked: the sidewalks, which no other layer draws, and the unpaved pathways. */
export const PATHWAY_EXTRAS = ['sidewalks', 'unpaved'] as const
export type PathwayExtra = (typeof PATHWAY_EXTRAS)[number]

/** A map drawn from the pathways: the filter rows it offers, and the one it is coloured by at first and with none open. */
export interface PathwayView {
  sets: readonly PathwaySet[]
  initial: PathwaySet
  /** Not tagged in grey, under the rest: a map for riding, not for mapping. */
  greyUnknown?: boolean
  /** Every pathway, short stubs too, with no length slider. */
  allLengths?: boolean
  /** Left out until ticked. Without it, unpaved pathways are always in and sidewalks never. */
  extras?: readonly PathwayExtra[]
}

export const PATHWAY_VIEWS = {
  pathways: { sets: PATHWAY_SETS, initial: 'surface' },
  winter: { sets: ['snow', 'lit'], initial: 'snow', greyUnknown: true, allLengths: true, extras: PATHWAY_EXTRAS },
} as const satisfies Record<string, PathwayView>
export type PathwayViewId = keyof typeof PATHWAY_VIEWS

/** The layers drawn from the pathways. */
export function isPathwayView(layer: string): layer is PathwayViewId {
  return Object.hasOwn(PATHWAY_VIEWS, layer)
}

export interface PathwayFilters {
  picks: Picks<PathwaySet>
  /** Only pathways joined up into at least this much pathway, in metres. */
  minLength: number
  /** The legend's open row, which the map is coloured by; none open colours it by the view's first. */
  by: PathwaySet | null
  /** The view's extras that are ticked. */
  extras: readonly PathwayExtra[]
}

export const DEFAULT_PATHWAY_FILTERS: PathwayFilters = { picks: {}, minLength: 300, by: 'surface', extras: [] }

export const defaultPathwayFilters = (view: PathwayView): PathwayFilters => ({
  picks: {},
  minLength: view.allLengths ? 0 : DEFAULT_PATHWAY_FILTERS.minLength,
  by: view.initial,
  extras: [],
})

/** Whether a view draws its unpaved pathways. */
export const showsUnpaved = (f: PathwayFilters, view: PathwayView): boolean =>
  !view.extras?.includes('unpaved') || f.extras.includes('unpaved')

/** Whether a view draws the sidewalks. */
export const showsSidewalks = (f: PathwayFilters, view: PathwayView): boolean =>
  Boolean(view.extras?.includes('sidewalks')) && f.extras.includes('sidewalks')

/** The set the map is coloured by. */
export const colorBy = (f: PathwayFilters, view: PathwayView = PATHWAY_VIEWS.pathways): PathwaySet =>
  f.by ?? view.initial

/** Only the picks of the view's sets. */
function picksIn(picks: Picks<PathwaySet>, view: PathwayView): Picks<PathwaySet> {
  return Object.fromEntries(Object.entries(picks).filter(([set]) => view.sets.includes(set as PathwaySet)))
}

/** Width a pathway is drawn at when its width is not tagged. */
export const UNKNOWN_WIDTH = 1.5

/** The length slider's steps, in metres: short stubs first, then whole neighbourhoods. */
export const LENGTH_STEPS: readonly number[] = LENGTHS

/** The width band of a pathway this wide, as the pipeline bands it. */
export function widthBand(metres: number): WidthBand {
  return metres < 1.5 ? '0' : metres < 2.5 ? '1.5' : metres < 3.5 ? '2.5' : '3.5'
}

/** The picks, as map filters. */
const pickFilters = (f: PathwayFilters) =>
  PATHWAY_SETS.filter((set) => f.picks[set]?.length).map((set) => [
    'in',
    pathwayGroupOf(set),
    ['literal', [...(f.picks[set] ?? [])]],
  ])

/** Which pathways the filters let through. */
export function pathwayFilter(f: PathwayFilters, view: PathwayView = PATHWAY_VIEWS.pathways): FilterSpecification {
  return [
    'all',
    ['has', 'pathway'],
    ...pickFilters(f),
    ...(showsUnpaved(f, view) ? [] : [['!', ['has', 'unpaved']]]),
    // Tiles from before islands were measured keep every pathway.
    ['>=', ['coalesce', ['get', 'island_m'], Number.MAX_SAFE_INTEGER], f.minLength],
  ] as unknown as FilterSpecification
}

/** Which sidewalks the filters let through. */
export const sidewalkFilter = (f: PathwayFilters) => ['all', ...pickFilters(f)] as unknown as FilterSpecification

/** The pipeline's km of pathway, and of sidewalk, for every combination of bands and island length step. */
export type PathwayTotals = BandTotals

/** Rows the view draws, of islands at least as long as the slider asks. */
const drawn = (totals: PathwayTotals, f: PathwayFilters, view: PathwayView) => {
  const length = totals.sets.indexOf('length')
  const extra = totals.sets.indexOf('extra')
  return (row: readonly (string | number)[]) => {
    if (row[extra] === 'sidewalks' && !showsSidewalks(f, view)) return false
    if (row[extra] === 'unpaved' && !showsUnpaved(f, view)) return false
    return length < 0 || Number(row[length]) >= f.minLength
  }
}

/** Km in each group of one set, under the other sets' picks and with none; both of what the view draws. */
export const pathwayKm = (
  totals: PathwayTotals,
  f: PathwayFilters,
  set: PathwaySet,
  view: PathwayView = PATHWAY_VIEWS.pathways,
) => bandKm(totals, f.picks, set, drawn(totals, f, view))

/** Km the filters show. */
export const pathwayShownKm = (totals: PathwayTotals, f: PathwayFilters, view: PathwayView = PATHWAY_VIEWS.pathways) =>
  shownKm(totals, f.picks, drawn(totals, f, view))

/** Km of one of the extras under the picks, ticked or not. */
export const extraKm = (totals: PathwayTotals, f: PathwayFilters, extra: PathwayExtra) => {
  const at = totals.sets.indexOf('extra')
  return shownKm(totals, f.picks, (row) => row[at] === extra)
}

/** A length as people say it: metres up to a kilometre, then km. */
export function formatLength(metres: number, locale: string): string {
  if (metres < 1000) return `${Math.round(metres).toLocaleString(locale)} m`
  return `${(metres / 1000).toLocaleString(locale, { maximumFractionDigits: 1 })} km`
}

/** The step nearest a length, so the slider can show it. */
export function nearestLength(metres: number): number {
  return LENGTH_STEPS.reduce((best, step) => (Math.abs(step - metres) < Math.abs(best - metres) ? step : best))
}

/**
 * In the URL as `pathways=surface:ground,gravel;width:2.5;length:1000;by:snow`:
 * the groups picked of each of the view's sets, then the least island length,
 * the extras ticked (`with:sidewalks,unpaved`) and the row the map is coloured
 * by (`none` for none open), each unless it is the default.
 */
export function formatPathwayFilters(f: PathwayFilters, view: PathwayView = PATHWAY_VIEWS.pathways): string | null {
  const parts = formatPicks(PATHWAY_GROUPS, picksIn(f.picks, view))
  if (!view.allLengths && f.minLength !== DEFAULT_PATHWAY_FILTERS.minLength) parts.push(`length:${f.minLength}`)
  const extras = view.extras?.filter((extra) => f.extras.includes(extra)) ?? []
  if (extras.length) parts.push(`with:${extras.join(',')}`)
  const by = formatBy(f.by, view.initial)
  if (by) parts.push(by)
  return parts.join(';') || null
}

export function parsePathwayFilters(
  text: string | undefined,
  view: PathwayView = PATHWAY_VIEWS.pathways,
): PathwayFilters {
  const entry = (key: string) =>
    (text ?? '')
      .split(';')
      .find((part) => part.startsWith(`${key}:`))
      ?.slice(key.length + 1)
  const metres = Number(entry('length') || Number.NaN)
  const ticked = entry('with')?.split(',') ?? []
  return {
    picks: picksIn(parsePicks(PATHWAY_GROUPS, text), view),
    minLength: view.allLengths ? 0 : metres >= 0 ? nearestLength(metres) : DEFAULT_PATHWAY_FILTERS.minLength,
    by: parseBy(text, view.sets, view.initial),
    extras: view.extras?.filter((extra) => ticked.includes(extra)) ?? [],
  }
}
