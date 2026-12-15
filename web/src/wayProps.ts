import { classifyWay } from '../../pipeline/classify.mjs'
import { comfortBands } from '../../pipeline/comfort.mjs'
import { pathwayBands } from '../../pipeline/pathway-bands.mjs'
import type { WayProps } from './editedWays'

const isProp = (value: unknown): value is string | number | boolean =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'

/**
 * A way's tile properties for these tags, worked out as the tiles' build does
 * (`pipeline/transform.mjs`). What it measures along the way's line stays as
 * its tile has it: the lamps along it, a track beside a street mapped on its
 * own, the pathways it joins. Null when the tiles would leave the way out.
 */
export function wayProps(tags: Record<string, string>, tile: Record<string, unknown>): WayProps | null {
  const way = classifyWay(tags)
  if (!way) return null
  const { props } = way
  for (const key of Object.keys(props)) if (key.startsWith('bikeway')) delete props[key]
  for (const [key, value] of Object.entries(tile)) if (key.startsWith('bikeway') && isProp(value)) props[key] = value
  const lts = Number(props.lts)
  if (lts > 0 || props.pathway || props.sidewalk) {
    const tiled = typeof tile.lit_band === 'string' ? tile.lit_band : 'unknown'
    props.lit_band = tags.lit === undefined ? tiled : tags.lit === 'no' ? 'no' : 'yes'
  }
  if (lts > 0) Object.assign(props, comfortBands(props, tags))
  if (props.pathway) {
    if (typeof tile.island_m === 'number') props.island_m = tile.island_m
    Object.assign(props, pathwayBands(props))
  }
  return props
}
