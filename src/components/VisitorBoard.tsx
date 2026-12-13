import { useEffect, useState } from 'react';
import type { VisitorContent } from '../i18n/content';
import { countryName, loadVisitorStats, type VisitorStats } from '../lib/visitorStats';
import { MixedText } from './MixedText';

interface Props { content: VisitorContent; }

type State =
  | { status: 'loading' }
  | { status: 'ready'; stats: VisitorStats }
  | { status: 'error' };

export default function VisitorBoard({ content }: Props) {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    void loadVisitorStats().then(stats => {
      if (active) setState(stats ? { status: 'ready', stats } : { status: 'error' });
    });
    return () => { active = false; };
  }, []);

  const stats = state.status === 'ready' ? state.stats : null;
  const formatCount = (value: number) => new Intl.NumberFormat(content.locale).format(value);
  const nameOf = (code: string) => countryName(code, content.locale, content.unknownRegion);

  return (
    <div className="vb" aria-live="polite" aria-busy={state.status === 'loading'}>
      <div className="vb-row">
        <span className="vb-label"><MixedText text={content.totalLabel} /></span>
        <span className="vb-value"><MixedText text={stats ? formatCount(stats.total) : '—'} /></span>
      </div>
      <div className="vb-row">
        <span className="vb-label"><MixedText text={content.todayLabel} /></span>
        <span className="vb-value"><MixedText text={stats ? formatCount(stats.today) : '—'} /></span>
      </div>

      {state.status !== 'ready' ? (
        <p className={state.status === 'loading' ? 'vb-status blink-text' : 'vb-status'}>
          <MixedText text={state.status === 'loading' ? content.loading : content.unavailable} />
        </p>
      ) : (
        <>
          {state.stats.top.length > 0 && (
            <>
              <p className="vb-section"><MixedText text={content.topLabel} /></p>
              <ul className="vb-list">
                {state.stats.top.map(row => (
                  <li key={row.country} className="vb-country">
                    <span className="vb-code">{row.country}</span>
                    <span className="vb-name" title={nameOf(row.country)}><MixedText text={nameOf(row.country)} /></span>
                    <span className="vb-count"><MixedText text={formatCount(row.visits)} /></span>
                    <progress className="vb-bar" value={row.visits} max={Math.max(state.stats.total, 1)} aria-hidden="true" />
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="vb-from">
            {content.fromPrefix && <><MixedText text={content.fromPrefix} />{' '}</>}
            <span className="vb-code">{state.stats.visitor}</span>{' '}
            <MixedText text={nameOf(state.stats.visitor)} />
            {content.fromSuffix && <>{' '}<MixedText text={content.fromSuffix} /></>}
          </p>
        </>
      )}
    </div>
  );
}
