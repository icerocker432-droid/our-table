import { useEffect, useRef, useState } from 'react';
import type { RollResult } from '../types';
import { useT } from '../i18n';
import { rollItems } from './roll-items';

interface DiceRollStageProps {
  roll: RollResult;
  /** Increment to replay/re-render after a local texture change. */
  revision: number;
  onFinished: () => void;
}

/**
 * This is the only chat-side WebGL boundary. The Three.js module is loaded
 * with a dynamic import after the local slider enables it; when the slider is
 * off this component is not mounted and no renderer code or canvas exists.
 */
export function DiceRollStage({ roll, revision, onFinished }: DiceRollStageProps) {
  const t = useT();
  const hostRef = useRef<HTMLDivElement>(null);
  const finishedRef = useRef(onFinished);
  finishedRef.current = onFinished;
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const preview = rollItems(roll);
  const shown = preview.total - preview.truncated;

  useEffect(() => {
    let cancelled = false;
    let mounted: { dispose: () => void } | null = null;
    const host = hostRef.current;
    if (!host) return undefined;
    setState('loading');
    setError('');
    import('./renderDiceRoll')
      .then(async (module) => {
        const scene = await module.mountDiceRoll(host, roll, {
          onFinished: () => {
            if (!cancelled) finishedRef.current();
          },
        });
        if (cancelled) scene.dispose();
        else {
          mounted = scene;
          setState('ready');
        }
      })
      .catch((caught) => {
        if (cancelled) return;
        setState('error');
        setError(caught instanceof Error ? caught.message : t('Не удалось запустить 3D-рендер'));
      });
    return () => {
      cancelled = true;
      mounted?.dispose();
      host.replaceChildren();
    };
    // Roll and revision describe the animation identity; callbacks live in refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roll, revision]);

  return (
    <div className="dice3d-tray" data-dice3d-state={state} data-dice3d-shown={shown}>
      <div className="dice3d-tray__caption">
        <span className="dice3d-tray__title">{t('3D-бросок')}</span>
        {preview.truncated > 0 && (
          <span className="faint small">{t('Показано {shown} из {total} костей', { shown, total: preview.total })}</span>
        )}
      </div>
      {state === 'error' ? (
        <div className="dice3d-tray__fallback small faint">
          {t('3D-кубики недоступны на этом устройстве: {error}', { error })}
        </div>
      ) : (
        <>
          {state === 'loading' && <div className="dice3d-tray__loading faint small">{t('Готовим кубики…')}</div>}
          <div className="dice3d-canvas-host" ref={hostRef} />
        </>
      )}
    </div>
  );
}
