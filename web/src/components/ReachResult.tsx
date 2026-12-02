import { useI18n } from '../i18n'
import type { PlaceKind } from '../places'
import type { ReachView } from '../route/reach'
import type { PlaceCount } from '../route/reachPlaces'
import type { ReachState } from '../route/useReach'
import { visibleReach } from '../route/useReach'
import { AreaIcon, StreetsIcon } from './icons'
import { PlaceIcon } from './PlaceIcon'

interface Props {
  state: ReachState
  minutes: number
  /** Square metres covered, for the reach shown. */
  area: number
  /** Streets reached, or the area they cover. */
  view: ReachView
  onViewChange: (view: ReachView) => void
  /** The places picked on the Places layer within reach; null while counted, or none picked. */
  places: PlaceCount[] | null
  /** Whether any places are picked on the Places layer. */
  picked: boolean
  /** The kind kept picked out on the map. Pointing at a row picks it out; a click keeps it. */
  pinned: PlaceKind | null
  onPoint: (kind: PlaceKind | null) => void
  onPin: (kind: PlaceKind | null) => void
}

const REACH_VIEWS: readonly ReachView[] = ['area', 'streets']

/** Square kilometres: one decimal below ten. */
export function formatArea(area: number, lang: string): string {
  const km2 = area / 1e6
  return `${km2.toLocaleString(lang === 'fr' ? 'fr-CA' : 'en-CA', { maximumFractionDigits: km2 < 10 ? 1 : 0 })} km²`
}

/** Status of the reach map, what it covers and the places within it. */
export function ReachResult({
  state,
  minutes,
  area,
  view,
  onViewChange,
  places,
  picked,
  pinned,
  onPoint,
  onPin,
}: Props) {
  const { t, lang } = useI18n()
  if (state.status === 'error') return <p className="route-message error">{t('reachError')}</p>
  const reach = visibleReach(state)
  if (!reach) return <p className="route-message">{state.status === 'loading' ? t('reachLoading') : t('reachHint')}</p>
  const number = (n: number) => n.toLocaleString(lang === 'fr' ? 'fr-CA' : 'en-CA')
  return (
    <section className={`route-result ${state.status === 'loading' ? 'stale' : ''}`} aria-live="polite">
      <div className="reach-head">
        <dl className="route-stats">
          <div className="route-stat">
            <dd>{formatArea(area, lang)}</dd>
            <dt>{t('area')}</dt>
          </div>
          <div className="route-stat">
            <dd>{minutes} min</dd>
            <dt>{t('time')}</dt>
          </div>
          {places && (
            <div className="route-stat">
              <dd>{number(places.reduce((sum, { points }) => sum + points.length, 0))}</dd>
              <dt>{t('reach.places')}</dt>
            </div>
          )}
        </dl>
        <fieldset className="reach-view">
          <legend className="visually-hidden">{t('reachView')}</legend>
          <div className="mode-switch">
            {REACH_VIEWS.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={id === view}
                aria-label={t(`reachView.${id}`)}
                title={t(`reachView.${id}`)}
                onClick={() => onViewChange(id)}
              >
                {id === 'area' ? <AreaIcon /> : <StreetsIcon />}
              </button>
            ))}
          </div>
        </fieldset>
      </div>
      {places ? (
        <div className="reach-places">
          <ul>
            {places.map(({ kind, points }) => (
              <li key={kind}>
                <button
                  type="button"
                  className="comfort-part"
                  title={t('showOnMap')}
                  disabled={points.length === 0}
                  aria-pressed={pinned === kind}
                  // A tap is not pointing: on a touch screen only the click counts.
                  onPointerEnter={(e) => e.pointerType === 'mouse' && onPoint(kind)}
                  onPointerLeave={() => onPoint(null)}
                  onFocus={(e) => e.target.matches(':focus-visible') && onPoint(kind)}
                  onBlur={() => onPoint(null)}
                  onClick={() => {
                    // A second click lets go, even with the pointer still on the row.
                    if (pinned === kind) onPoint(null)
                    onPin(pinned === kind ? null : kind)
                  }}
                >
                  <PlaceIcon kind={kind} />
                  <span>{t(`place.${kind}`)}</span>
                  <span className="share">{number(points.length)}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="footnote">{t('reach.addHint')}</p>
        </div>
      ) : (
        !picked && <p className="footnote">{t('reach.placesHint')}</p>
      )}
      <p className="footnote">{t(view === 'area' ? 'reachAboutArea' : 'reachAbout')}</p>
    </section>
  )
}
