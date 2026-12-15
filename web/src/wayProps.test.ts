import { describe, expect, it } from 'vitest'
import { wayProps } from './wayProps'

const path = { highway: 'cycleway', surface: 'asphalt' }

describe('wayProps', () => {
  it('colours a pathway by its new tags', () => {
    const tile = { lit_band: 'unknown', winter: 'unknown', island_m: 4200 }
    const props = wayProps({ ...path, lit: 'yes', winter_service: 'yes', surface: 'gravel' }, tile)
    expect(props).toMatchObject({ lit_band: 'yes', winter: 'yes', surface_group: 'gravel', island_m: 4200 })
    expect(wayProps({ ...path, lit: 'no' }, tile)?.lit_band).toBe('no')
  })

  it('keeps what the tile measured along the line: the lamps, the bike lanes', () => {
    const tile = { lit_band: 'yes', bikeway_left: 'lane' }
    const props = wayProps({ highway: 'residential', maxspeed: '30' }, tile)
    expect(props).toMatchObject({ lit_band: 'yes', bikeway_left: 'lane', speed_band: '30' })
    expect(props?.bikeway).toBeUndefined()
  })

  it('keeps the lamps along a sidewalk', () => {
    const props = wayProps({ highway: 'footway', footway: 'sidewalk', winter_service: 'no' }, { lit_band: 'yes' })
    expect(props).toMatchObject({ sidewalk: true, winter: 'no', lit_band: 'yes' })
  })

  it('is null for a way the tiles leave out', () => {
    expect(wayProps({ highway: 'motorway' }, {})).toBeNull()
  })
})
