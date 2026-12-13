import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { VisitorContent } from '../i18n/content';
import { COUNTRY_CENTROIDS } from '../lib/countryCentroids';
import { countryName, loadVisitorStats, peekVisitorStats, type VisitorStats } from '../lib/visitorStats';
import { LAND_ROWS } from '../lib/worldDots';
import { GRID, buildMarkers, landDots, nearestMarker, project, type RadarMarker } from '../lib/worldMap';
import { MixedText } from './MixedText';

interface Props { content: VisitorContent; }

type State =
  | { status: 'loading' }
  | { status: 'ready'; stats: VisitorStats }
  | { status: 'error' };

const LAND = landDots(LAND_ROWS);
const HOVER_REACH = 2.2; // grid units (about 6px) beyond a marker's edge
const TIP_GAP = 6;

// Faint graticule: the equator plus a meridian every 60°.
const EQUATOR_Y = project(0, 0).y;
const MERIDIANS = [-120, -60, 0, 60, 120].map(lon => project(0, lon).x);

export default function VisitorRadar({ content }: Props) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);

  // After a page swap the stats are already in memory: draw them before paint.
  useLayoutEffect(() => {
    const cached = peekVisitorStats();
    if (cached) setState({ status: 'ready', stats: cached });
  }, []);

  useEffect(() => {
    let active = true;
    void loadVisitorStats().then(stats => {
      if (active) setState(stats ? { status: 'ready', stats } : { status: 'error' });
    });
    return () => { active = false; };
  }, []);

  const stats = state.status === 'ready' ? state.stats : null;
  const markers = useMemo(() => (stats ? buildMarkers(stats.countries, COUNTRY_CENTROIDS) : []), [stats]);
  const active = markers.find(m => m.country === activeCode) ?? null;
  const visitorCentroid = stats ? COUNTRY_CENTROIDS[stats.visitor] : undefined;
  const visitorPoint = visitorCentroid ? project(visitorCentroid[0], visitorCentroid[1]) : null;

  const formatCount = (value: number) => new Intl.NumberFormat(content.locale).format(value);
  const nameOf = (code: string) => countryName(code, content.locale, content.unknownRegion);

  // Float the glass tooltip above the marker (it may rise past the panel edge),
  // clamped to the panel width, flipping below only near the top of the viewport.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const svg = svgRef.current;
    const tip = tipRef.current;
    if (!stage || !svg || !tip || !active) return;
    const ctm = svg.getScreenCTM();
    if (!ctm) return;
    // The map is letterboxed inside a fixed-height screen, so map grid units
    // to pixels through the SVG's own transform rather than its box.
    const stageBox = stage.getBoundingClientRect();
    const center = new DOMPoint(active.x, active.y).matrixTransform(ctm);
    const x = center.x - stageBox.left;
    const y = center.y - stageBox.top;
    const radius = active.r * ctm.a;
    const left = Math.min(Math.max(x - tip.offsetWidth / 2, 0), stage.clientWidth - tip.offsetWidth);
    const above = y - radius - TIP_GAP - tip.offsetHeight;
    const fitsAbove = stageBox.top + above >= TIP_GAP;
    tip.style.left = `${left}px`;
    tip.style.top = `${fitsAbove ? above : y + radius + TIP_GAP}px`;
    tip.style.setProperty('--notch-x', `${x - left}px`);
    tip.dataset.side = fitsAbove ? 'above' : 'below';
  }, [active]);

  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const ctm = event.currentTarget.getScreenCTM();
    if (!ctm) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
    setActiveCode(nearestMarker(markers, point, HOVER_REACH)?.country ?? null);
  };

  const summary = stats
    ? `${content.totalLabel} ${formatCount(stats.total)}, ${content.todayLabel} ${formatCount(stats.today)}`
    : content.loading;

  const markerLabel = (m: RadarMarker) =>
    `${nameOf(m.country)}: ${content.totalLabel} ${formatCount(m.visits)}, ${content.todayLabel} ${formatCount(m.today)}`;

  return (
    <div className="radar" aria-busy={state.status === 'loading'}>
      <div className="radar-stage" ref={stageRef}>
        <div className="radar-screen">
          <svg
            ref={svgRef}
            className="radar-map"
            viewBox={`0 0 ${GRID.cols} ${GRID.rows}`}
            preserveAspectRatio="xMidYMid meet"
            role="group"
            aria-label={summary}
            onPointerMove={handlePointerMove}
            onPointerLeave={() => setActiveCode(null)}
          >
            <defs>
              <radialGradient id="radar-marker-fill" cx="35%" cy="30%" r="75%">
                <stop offset="0%" stopColor="#f4faff" />
                <stop offset="45%" stopColor="#8ec4f6" />
                <stop offset="100%" stopColor="#4a8fd4" />
              </radialGradient>
              <filter id="radar-glow" x="-100%" y="-100%" width="300%" height="300%">
                <feGaussianBlur in="SourceGraphic" stdDeviation="0.45" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            <g className="radar-graticule" aria-hidden="true">
              <line x1="0" x2={GRID.cols} y1={EQUATOR_Y} y2={EQUATOR_Y} />
              {MERIDIANS.map(x => <line key={x} x1={x} x2={x} y1="0" y2={GRID.rows} />)}
            </g>

            <g className="radar-land" aria-hidden="true">
              {LAND.map(dot => <circle key={`${dot.x},${dot.y}`} cx={dot.x} cy={dot.y} r="0.3" />)}
            </g>

            {visitorPoint && (
              <g className="radar-you" aria-hidden="true">
                <circle className="radar-you-pulse" cx={visitorPoint.x} cy={visitorPoint.y} r="1.6" />
                <circle className="radar-you-ring" cx={visitorPoint.x} cy={visitorPoint.y} r="1.6" />
              </g>
            )}

            <g className="radar-markers" filter="url(#radar-glow)">
              {markers.map(m => (
                <circle
                  key={m.country}
                  className={[
                    'radar-marker',
                    m.today > 0 ? 'is-live' : '',
                    m.country === activeCode ? 'is-active' : '',
                  ].join(' ').trim()}
                  cx={m.x}
                  cy={m.y}
                  r={m.r}
                  fill="url(#radar-marker-fill)"
                  tabIndex={0}
                  aria-label={markerLabel(m)}
                  onFocus={() => setActiveCode(m.country)}
                  onBlur={() => setActiveCode(null)}
                />
              ))}
            </g>

            {active && (
              <circle className="radar-focus" cx={active.x} cy={active.y} r={active.r + 0.8} aria-hidden="true" />
            )}
          </svg>
          <div className="radar-sweep" aria-hidden="true" />
          <div className="radar-gloss" aria-hidden="true" />
        </div>

        {active && (
          <div className="radar-tip" ref={tipRef} role="tooltip">
            <div className="radar-tip-head">
              <span className="radar-code">{active.country}</span>
              <span className="radar-tip-name"><MixedText text={nameOf(active.country)} /></span>
            </div>
            <div className="radar-tip-stats">
              <span><span className="radar-tip-label"><MixedText text={content.totalLabel} /></span> <MixedText text={formatCount(active.visits)} /></span>
              <span><span className="radar-tip-label"><MixedText text={content.todayLabel} /></span> <MixedText text={formatCount(active.today)} /></span>
            </div>
            {stats?.visitor === active.country && (
              <div className="radar-tip-you"><MixedText text={`◎ ${content.youLabel}`} /></div>
            )}
          </div>
        )}
      </div>

      <p className={state.status === 'loading' ? 'radar-status blink-text' : 'radar-status'}>
        {state.status === 'ready' ? (
          <>
            <span className="radar-status-stat">
              <span className="radar-status-label"><MixedText text={content.totalLabel} /></span>
              <span className="radar-status-value"><MixedText text={formatCount(state.stats.total)} /></span>
            </span>
            <span className="radar-status-stat">
              <span className="radar-status-label"><MixedText text={content.todayLabel} /></span>
              <span className="radar-status-value"><MixedText text={formatCount(state.stats.today)} /></span>
            </span>
            <span className="radar-status-you">
              <span className="radar-status-ring" aria-hidden="true" />
              <span className="radar-status-place"><MixedText text={`${content.youLabel} · ${nameOf(state.stats.visitor)}`} /></span>
            </span>
          </>
        ) : (
          <MixedText text={state.status === 'loading' ? content.loading : content.unavailable} />
        )}
      </p>
    </div>
  );
}
