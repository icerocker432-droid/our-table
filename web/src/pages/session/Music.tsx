import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import type { MusicTrack } from '../../music/player';
import { musicPlayer } from '../../music/player';
import type { SessionState } from '../../types';
import {
  deleteStoredTrack,
  loadBundledTracks,
  loadStoredTracks,
  makeTitle,
  saveStoredTrack,
} from '../../music/library';

const VOLUME_KEY = 'music.volume';
const SCENE_KEY = 'music.scene';

/** Рисунок сцены: тонкая золотая графика в духе книги правил. */
function SceneArt({ id }: { id: string }) {
  const common = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  switch (id) {
    case 'tavern':
      return (
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <path d="M18 22h22v26a4 4 0 0 1-4 4H22a4 4 0 0 1-4-4Z" {...common} />
          <path d="M40 27h6a6 6 0 0 1 0 12h-6" {...common} />
          <path d="M18 30h22M22 16c0-3 2-4 2-7 0 3 2 4 2 7" {...common} />
        </svg>
      );
    case 'town':
      return (
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <path d="M10 30 22 20l12 10v20H10Z" {...common} />
          <path d="M30 34 40 26l12 8v16H30Z" {...common} />
          <path d="M16 50V38h6v12M38 50V40h6v10" {...common} />
          <circle cx="49" cy="16" r="4" {...common} />
        </svg>
      );
    case 'forest':
      return (
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <path d="M22 46 32 12l10 34Z" {...common} />
          <path d="M32 46v8M14 50l6-12 6 12Z" {...common} />
          <path d="M38 52l6-14 6 14Z" {...common} />
        </svg>
      );
    case 'camp':
      return (
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <path d="M32 14c6 8 10 12 10 20a10 10 0 0 1-20 0c0-8 4-12 10-20Z" {...common} />
          <path d="M24 50h16M32 40c0 4-3 6-6 8" {...common} />
        </svg>
      );
    case 'dungeon':
      return (
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <path d="M14 52V30a18 18 0 0 1 36 0v22" {...common} />
          <path d="M24 52V34a8 8 0 0 1 16 0v18" {...common} />
          <path d="M14 52h36" {...common} />
        </svg>
      );
    case 'mystery':
      return (
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <path d="M32 12a16 16 0 1 0 16 20 13 13 0 0 1-16-20Z" {...common} />
          <circle cx="44" cy="18" r="1.4" fill="currentColor" />
          <circle cx="50" cy="26" r="1" fill="currentColor" />
        </svg>
      );
    case 'water':
      return (
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <path d="M8 26c6-5 12-5 18 0s12 5 18 0 12-5 12 0M8 38c6-5 12-5 18 0s12 5 18 0 12-5 12 0M8 50c6-5 12-5 18 0s12 5 18 0 12-5 12 0" {...common} />
        </svg>
      );
    case 'cemetery':
      return (
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <path d="M24 54V26a8 8 0 0 1 16 0v28" {...common} />
          <path d="M32 20v10M28 24h8" {...common} />
          <path d="M16 54h32" {...common} />
          <path d="M14 44c4-3 8-3 12 0M38 44c4-3 8-3 12 0" {...common} />
        </svg>
      );
    case 'wedding':
      return (
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <circle cx="26" cy="34" r="10" {...common} />
          <circle cx="40" cy="34" r="10" {...common} />
          <path d="M32 12v6M29 15h6" {...common} />
          <path d="M48 16l2 4M50 18l-4 2" {...common} />
        </svg>
      );
    case 'combat':
      return (
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <path d="M16 48 46 18M24 18l26 26" {...common} />
          <path d="M14 50l4-2-2-4M50 14l-4 2 2 4" {...common} />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <circle cx="32" cy="32" r="10" {...common} />
          <circle cx="32" cy="32" r="20" {...common} />
        </svg>
      );
  }
}

function Equalizer() {
  return (
    <span className="music-eq" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

interface MusicTabProps {
  state: SessionState | null;
  isDm: boolean;
  onChange: (patch: Partial<SessionState>) => Promise<string | null>;
}

export function MusicTab({ state, isDm, onChange }: MusicTabProps) {
  const t = useT();
  const [bundled, setBundled] = useState<MusicTrack[]>([]);
  const [mine, setMine] = useState<MusicTrack[]>([]);
  const [activeId, setActiveId] = useState<string | null>(() => localStorage.getItem(SCENE_KEY));
  const [playing, setPlaying] = useState(() => musicPlayer.playing);
  const [busy, setBusy] = useState<string | null>(null);
  const [volume, setVolume] = useState(() => {
    const stored = Number.parseFloat(localStorage.getItem(VOLUME_KEY) ?? '');
    return Number.isFinite(stored) ? Math.min(1, Math.max(0, stored)) : 0.6;
  });
  const [error, setError] = useState('');
  const [layerVolumes, setLayerVolumes] = useState<Record<string, number>>({});
  const [intensity, setIntensity] = useState(() => {
    const stored = Number.parseFloat(localStorage.getItem('music.intensity') ?? '');
    return Number.isFinite(stored) ? Math.min(1, Math.max(0, stored)) : 0;
  });
  const fileInput = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [bundledTracks, storedTracks] = await Promise.all([loadBundledTracks(), loadStoredTracks()]);
      if (!alive) return;
      setBundled(bundledTracks);
      setMine(storedTracks.map(({ id, title, blob, file }) => ({ id, title, blob, file, mine: true })));
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    musicPlayer.setVolume(volume);
    localStorage.setItem(VOLUME_KEY, String(volume));
  }, [volume]);

  // Одноразовые сигналы (победа) живут отдельно от сцен: их не зацикливаем.
  const victory = bundled.find((track) => track.once) ?? null;
  const tension = bundled.find((track) => track.overlay) ?? null;
  const tracks = [...bundled.filter((track) => !track.once && !track.overlay), ...mine];
  const active = tracks.find((track) => track.id === activeId) ?? null;
  const beforeVictory = useRef<MusicTrack | null>(null);

  // Громкости слоёв помним отдельно для каждой сцены.
  useEffect(() => {
    if (!active?.layers?.length) return;
    const next: Record<string, number> = {};
    for (const layer of active.layers) {
      const stored = Number.parseFloat(localStorage.getItem(`music.layer.${active.id}.${layer.key}`) ?? '');
      next[layer.key] = Number.isFinite(stored) ? Math.min(1, Math.max(0, stored)) : 0.7;
      musicPlayer.setLayerVolume(layer.key, next[layer.key]);
    }
    setLayerVolumes(next);
  }, [active?.id]);

  const changeLayer = (key: string, value: number) => {
    setLayerVolumes((current) => ({ ...current, [key]: value }));
    musicPlayer.setLayerVolume(key, value);
    if (active) localStorage.setItem(`music.layer.${active.id}.${key}`, String(value));
  };

  const remote = state?.music ?? null;
  const remoteTrack = remote ? tracks.find((track) => track.id === remote.trackId) ?? null : null;
  const showRemote = !isDm && Boolean(remote?.playing) && remote?.trackId !== activeId;

  const stop = useCallback(
    (track?: MusicTrack) => {
      musicPlayer.pause();
      setPlaying(false);
      if (isDm && track) {
        void onChange({ music: { trackId: track.id, title: track.title, playing: false } });
      }
    },
    [isDm, onChange],
  );

  const start = useCallback(
    async (track: MusicTrack) => {
      setBusy(track.id);
      setError('');
      try {
        await musicPlayer.play(track);
        setActiveId(track.id);
        setPlaying(true);
        // Возвращаем панель к карточке сцены: иначе после нажатия на нижнюю
        // карточку ползунки слоёв остаются выше экрана.
        panel.current?.scrollTo({ top: 0, behavior: 'smooth' });
        localStorage.setItem(SCENE_KEY, track.id);
        if (isDm) {
          void onChange({ music: { trackId: track.id, title: track.title, playing: true } });
        }
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : t('Не удалось включить трек'));
      } finally {
        setBusy(null);
      }
    },
    [isDm, onChange, t],
  );

  // Ползунок интенсивности: подмешиваем боевой пульс к любой сцене.
  useEffect(() => {
    localStorage.setItem('music.intensity', String(intensity));
    void musicPlayer.setIntensity(tension, intensity);
  }, [intensity, tension]);

  const playVictory = async () => {
    if (!victory) return;
    setBusy(victory.id);
    setError('');
    try {
      beforeVictory.current = active;
      musicPlayer.onEnded = () => {
        musicPlayer.onEnded = null;
        const previous = beforeVictory.current;
        beforeVictory.current = null;
        if (previous) void start(previous);
        else setPlaying(false);
      };
      await musicPlayer.play(victory);
      setPlaying(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('Не удалось включить трек'));
    } finally {
      setBusy(null);
    }
  };

  const toggle = (track: MusicTrack) => {
    if (activeId === track.id && playing) {
      stop(track);
      return;
    }
    void start(track);
  };

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('audio/') && !/\.(mp3|ogg|oga|m4a|aac|wav|flac|opus|webm)$/i.test(file.name)) {
        setError(t('Это не аудиофайл: {name}', { name: file.name }));
        continue;
      }
      const id = `mine-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const track = { id, title: makeTitle(file.name), blob: file, addedAt: Date.now() };
      await saveStoredTrack(track);
      setMine((current) => [...current, { id, title: track.title, blob: file, mine: true }]);
    }
    if (fileInput.current) fileInput.current.value = '';
  };

  const removeMine = async (track: MusicTrack) => {
    if (activeId === track.id) stop(track);
    await deleteStoredTrack(track.id);
    setMine((current) => current.filter((item) => item.id !== track.id));
  };

  return (
    <div className="music" ref={panel}>
      {showRemote && remote && (
        <div className="music__remote">
          <span>
            {t('Мастер включил: {title}', {
              title: remoteTrack ? t(remoteTrack.title) : remote.title,
            })}
          </span>
          {remoteTrack ? (
            <button type="button" className="chip is-active" onClick={() => void start(remoteTrack)}>
              {t('Слушать')}
            </button>
          ) : (
            <span className="faint small">{t('Этого трека нет на вашем устройстве')}</span>
          )}
        </div>
      )}

      <div className={`music-hero${active ? ` scene--${active.id}` : ''}`}>
        <div className="music-hero__art">
          <SceneArt id={active?.id ?? ''} />
        </div>
        <div className="music-hero__info">
          <span className="music__label">{t('Фон стола')}</span>
          <span className="music-hero__title">
            {active ? t(active.title) : t('Тишина')}
            {playing && <Equalizer />}
          </span>
          <div className="music-hero__bar">
            <button
              type="button"
              className="music__play"
              onClick={() => (active ? (playing ? stop(active) : void start(active)) : void start(tracks[0]))}
              disabled={!tracks.length || busy !== null}
              aria-label={playing ? t('Пауза') : t('Включить музыку')}
            >
              {playing ? '❚❚' : '▶'}
            </button>
            <label className="music__volume">
              <span className="faint small">{t('Звук')}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(volume * 100)}
                onChange={(event) => setVolume(Number(event.target.value) / 100)}
                aria-label={t('Громкость музыки')}
              />
            </label>
            {victory && (
              <button
                type="button"
                className="chip chip--victory"
                onClick={() => void playVictory()}
                disabled={busy !== null}
                title={t('Короткий сигнал победы, после него вернётся прежняя сцена')}
              >
                ⚔ {t('Победа')}
              </button>
            )}
          </div>
          <label className="music-intensity">
            <span className="faint small">{t('Интенсивность')}</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(intensity * 100)}
              onChange={(event) => setIntensity(Number(event.target.value) / 100)}
              aria-label={t('Интенсивность боя')}
            />
            <span className="faint small">{Math.round(intensity * 100)}%</span>
          </label>
          {active?.layers && active.layers.length > 1 && (
            <div className="music-layers">
              {active.layers.map((layer) => (
                <label key={layer.key} className="music-layers__row">
                  <span>{t(layer.title)}</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round((layerVolumes[layer.key] ?? 0.7) * 100)}
                    onChange={(event) => changeLayer(layer.key, Number(event.target.value) / 100)}
                    aria-label={t('Громкость слоя')}
                  />
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="music-grid">
        {tracks.map((track) => {
          const isActive = track.id === activeId;
          return (
            <button
              key={track.id}
              type="button"
              className={`music-tile scene--${track.id}${isActive ? ' is-active' : ''}${isActive && playing ? ' is-playing' : ''}`}
              onClick={() => toggle(track)}
              disabled={busy !== null}
            >
              <span className="music-tile__art" aria-hidden="true">
                <SceneArt id={track.id} />
              </span>
              <span className="music-tile__title">
                {t(track.title)}
                {isActive && playing && <Equalizer />}
              </span>
              {track.mine && (
                <span
                  role="button"
                  tabIndex={0}
                  className="music-tile__remove"
                  title={t('Удалить трек')}
                  aria-label={t('Удалить трек')}
                  onClick={(event) => {
                    event.stopPropagation();
                    void removeMine(track);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    event.stopPropagation();
                    void removeMine(track);
                  }}
                >
                  ×
                </span>
              )}
              {busy === track.id && <span className="music-tile__busy">…</span>}
            </button>
          );
        })}
      </div>

      <div className="music__foot">
        <button type="button" className="chip" onClick={() => fileInput.current?.click()}>
          {t('Добавить трек')}
        </button>
        <span className="faint small">
          {t('Свои треки хранятся на этом устройстве и не попадают на сервер')}
        </span>
        <input
          ref={fileInput}
          type="file"
          accept="audio/*"
          multiple
          hidden
          onChange={(event) => void addFiles(event.target.files)}
        />
      </div>

      {error && <div className="notice notice--inline">{error}</div>}
    </div>
  );
}
