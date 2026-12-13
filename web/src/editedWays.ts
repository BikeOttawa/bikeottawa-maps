/**
 * Ways this person edited from their cards, drawn with their new tags in this
 * browser until the tiles have them: those are built from OSM once a night.
 */

export type WayProps = Record<string, string | number | boolean>

export interface EditedWay {
  id: number
  /** Its tile properties, from its tags as saved (`wayProps.ts`). */
  props: WayProps
  /** When it was saved, as an ISO date. */
  edited: string
}

const KEY = 'edited-ways'
const DAY = 86_400_000
/** Past this, an edit is dropped even if the tiles seem not to have it: they may have stopped updating. */
const KEEP_DAYS = 14

export function storedEditedWays(): EditedWay[] {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(stored) ? stored : []
  } catch {
    return []
  }
}

export function rememberEditedWays(ways: readonly EditedWay[]): void {
  try {
    if (ways.length) localStorage.setItem(KEY, JSON.stringify(ways))
    else localStorage.removeItem(KEY)
  } catch {
    // Kept for this visit only.
  }
}

/** Those saved after the OSM data the tiles were built from, and not long ago. */
export function editsNotInTiles(ways: readonly EditedWay[], tilesOsmTime: string | undefined, now = Date.now()) {
  const tiles = tilesOsmTime ? Date.parse(tilesOsmTime) : Number.NaN
  return ways.filter((way) => {
    const edited = Date.parse(way.edited)
    return (Number.isNaN(tiles) || edited > tiles) && now - edited < KEEP_DAYS * DAY
  })
}

/** The ways with this one's edit, in place of an earlier one. */
export function withEdit(ways: readonly EditedWay[], edit: EditedWay): EditedWay[] {
  return [...ways.filter((way) => way.id !== edit.id), edit]
}
