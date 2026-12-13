import { describe, expect, it } from 'vitest'
import { type EditedWay, editsNotInTiles, withEdit } from './editedWays'

const way = (id: number, edited: string): EditedWay => ({ id, props: { lit_band: 'yes' }, edited })

describe('editsNotInTiles', () => {
  const now = Date.parse('2026-12-13T12:00:00Z')

  it('keeps edits saved after the data the tiles were built from, for two weeks at most', () => {
    const before = way(1, '2026-12-12T10:00:00Z')
    const after = way(2, '2026-12-13T09:00:00Z')
    expect(editsNotInTiles([before, after], '2026-12-13T02:00:00Z', now)).toEqual([after])
    expect(editsNotInTiles([way(3, '2026-11-20T09:00:00Z')], undefined, now)).toEqual([])
  })
})

describe('withEdit', () => {
  it('puts a way’s new edit in place of its last', () => {
    const edit = way(1, '2026-12-13T10:00:00Z')
    expect(withEdit([way(1, '2026-12-13T09:00:00Z'), way(2, '2026-12-13T09:00:00Z')], edit)).toEqual([
      way(2, '2026-12-13T09:00:00Z'),
      edit,
    ])
  })
})
