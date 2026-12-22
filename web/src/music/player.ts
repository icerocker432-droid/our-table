/**
 * Фоновый плейлист стола.
 *
 * Сцена может состоять из нескольких слоёв (эмбиент, музыка, эффекты): у каждого
 * свой источник и своя громкость, все идут через общий кроссфейд. Если слоёв нет,
 * сцена играет одним файлом.
 *
 * Треки — самодостаточные лупы: генератор сводит их так, что конец совпадает с
 * началом, поэтому `loop = true` не даёт щелчка. MP3 добавляет по краям тишину,
 * её срезаем при загрузке.
 *
 * Звук включается только после действия пользователя — так требует политика
 * автовоспроизведения браузеров и WebView на телефоне.
 */

export interface MusicLayer {
  key: string;
  title: string;
  file: string;
}

export interface MusicTrack {
  id: string;
  title: string;
  file?: string;
  blob?: Blob;
  layers?: MusicLayer[];
  mine?: boolean;
  /** Короткий сигнал: играет один раз и уступает место прежней сцене. */
  once?: boolean;
  /** Боевой пульс, который подмешивается поверх сцены ползунком интенсивности. */
  overlay?: boolean;
}

type AudioContextCtor = typeof AudioContext;

const FADE_IN = 1.4;
const FADE_OUT = 1.1;
const FADE_SWITCH = 2.0;

function contextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const candidate =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
  return candidate ?? null;
}

/** Срезает тишину по краям, которую оставляет MP3-кодек. */
function trimSilence(buffer: AudioBuffer): AudioBuffer {
  const threshold = 0.002;
  const data = buffer.getChannelData(0);
  let start = 0;
  let end = data.length - 1;
  while (start < data.length && Math.abs(data[start]) < threshold) start += 1;
  while (end > start && Math.abs(data[end]) < threshold) end -= 1;
  if (start >= end) return buffer;

  const padding = Math.round(buffer.sampleRate * 0.004);
  const from = Math.max(0, start - padding);
  const to = Math.min(data.length, end + padding);
  const trimmedLength = to - from;
  if (data.length - trimmedLength < buffer.sampleRate * 0.02) return buffer;

  const trimmed = new AudioBuffer({
    numberOfChannels: buffer.numberOfChannels,
    length: trimmedLength,
    sampleRate: buffer.sampleRate,
  });
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    trimmed.copyToChannel(buffer.getChannelData(channel).slice(from, to), channel);
  }
  return trimmed;
}

interface PlayingLayer {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

interface PlayingTrack {
  gain: GainNode;
  layers: Map<string, PlayingLayer>;
}

export class MusicPlayer {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private current: PlayingTrack | null = null;
  private cache = new Map<string, AudioBuffer>();
  private volume = 0.6;
  private layerVolumes: Record<string, number> = {};
  private fadeOutTimer: number | null = null;
  /** Вызывается, когда одноразовый сигнал доиграл: плеер сам ничего не включает. */
  onEnded: (() => void) | null = null;
  /** Боевой пульс поверх любой сцены: громкость задаётся ползунком интенсивности. */
  private overlay: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private overlayLevel = 0;
  private overlayTrack: MusicTrack | null = null;

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = contextCtor();
    if (!Ctor) return null;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    return this.ctx;
  }

  get playing(): boolean {
    return this.current !== null;
  }

  private async buffer(key: string, blob?: Blob, file?: string): Promise<AudioBuffer> {
    const cached = this.cache.get(key);
    if (cached) return cached;
    const ctx = this.ensureContext();
    if (!ctx) throw new Error('Звук недоступен в этом браузере');

    let data: Blob;
    if (blob) {
      data = blob;
    } else if (file) {
      const response = await fetch(file);
      if (!response.ok) throw new Error('Не удалось загрузить трек');
      data = await response.blob();
    } else {
      throw new Error('У трека нет источника звука');
    }

    const decoded = await ctx.decodeAudioData(await data.arrayBuffer());
    const ready = trimSilence(decoded);
    this.cache.set(key, ready);
    return ready;
  }

  setVolume(value: number): void {
    this.volume = Math.min(1, Math.max(0, value));
    if (this.master && this.ctx) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.linearRampToValueAtTime(this.volume, this.ctx.currentTime + 0.12);
    }
  }

  /** Громкость отдельного слоя: 0 — слой молчит, 1 — играет в полную силу. */
  setLayerVolume(key: string, value: number): void {
    this.layerVolumes[key] = Math.min(1, Math.max(0, value));
    const layer = this.current?.layers.get(key);
    if (layer && this.ctx) {
      layer.gain.gain.cancelScheduledValues(this.ctx.currentTime);
      layer.gain.gain.linearRampToValueAtTime(this.layerVolumes[key], this.ctx.currentTime + 0.1);
    }
  }

  /**
   * Подмешивает бой в текущую сцену, не переключая её.
   * value = 0 — пульса нет, 1 — в полную силу.
   */
  async setIntensity(track: MusicTrack | null, value: number): Promise<void> {
    const level = Math.min(1, Math.max(0, value));
    this.overlayLevel = level;
    const ctx = this.overlay ? this.ctx : this.ensureContext();
    if (!ctx || !this.master) return;

    if (!this.overlay) {
      if (level < 0.01 || !track) return;
      if (ctx.state === 'suspended') await ctx.resume();
      const buffer = await this.buffer(`overlay:${track.id}`, track.blob, track.file);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(this.master);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(gain);
      source.start(0);
      this.overlay = { source, gain };
    }
    this.overlayTrack = track;

    const overlay = this.overlay;
    overlay.gain.gain.cancelScheduledValues(ctx.currentTime);
    overlay.gain.gain.setValueAtTime(overlay.gain.gain.value, ctx.currentTime);
    overlay.gain.gain.linearRampToValueAtTime(level, ctx.currentTime + 0.6);

    if (level < 0.01) {
      const fading = overlay;
      this.overlay = null;
      window.setTimeout(() => {
        try {
          fading.source.stop();
        } catch {
          /* уже остановлен */
        }
        fading.source.disconnect();
        fading.gain.disconnect();
      }, 700);
    }
  }

  get intensity(): number {
    return this.overlayLevel;
  }

  /** Плавно гасит текущую сцену и запускает новую. */
  async play(track: MusicTrack): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx || !this.master) throw new Error('Звук недоступен в этом браузере');
    if (ctx.state === 'suspended') await ctx.resume();

    const list: MusicLayer[] = track.layers?.length
      ? track.layers
      : [{ key: 'main', title: track.title, file: track.file ?? '' }];

    // Сначала декодируем всё: если файл битый, текущая сцена продолжит играть.
    const buffers = await Promise.all(
      list.map((layer) => this.buffer(`${track.id}:${layer.key}`, track.blob, layer.file)),
    );

    if (this.fadeOutTimer !== null) {
      window.clearTimeout(this.fadeOutTimer);
      this.fadeOutTimer = null;
    }

    const previous = this.current;

    const trackGain = ctx.createGain();
    trackGain.gain.value = 0;
    trackGain.connect(this.master);

    const layers = new Map<string, PlayingLayer>();
    list.forEach((layer, index) => {
      const gain = ctx.createGain();
      // У однокомпонентной сцены слой играет в полную силу независимо от микшера.
      const level = list.length === 1 ? 1 : (this.layerVolumes[layer.key] ?? 0.7);
      gain.gain.value = level;
      gain.connect(trackGain);

      const source = ctx.createBufferSource();
      source.buffer = buffers[index];
      const once = Boolean(track.once);
      source.loop = !once;
      source.loopStart = 0;
      source.loopEnd = buffers[index].duration;
      source.connect(gain);
      source.start(0);
      layers.set(layer.key, { source, gain });
    });

    trackGain.gain.linearRampToValueAtTime(1, ctx.currentTime + (previous ? FADE_SWITCH : FADE_IN));

    // После паузы боевой пульс возвращаем, если интенсивность не сбрасывали.
    if (this.overlayLevel > 0.01 && !this.overlay && this.overlayTrack) {
      void this.setIntensity(this.overlayTrack, this.overlayLevel);
    }
    const playing = { gain: trackGain, layers };
    this.current = playing;

    if (track.once) {
      // Сигнал доиграл сам: отпускаем сцену и отдаём управление наружу.
      const first = layers.values().next().value as PlayingLayer | undefined;
      if (first) {
        first.source.onended = () => {
          if (this.current !== playing) return;
          this.current = null;
          this.onEnded?.();
        };
      }
    }

    if (previous) {
      const old = previous;
      old.gain.gain.cancelScheduledValues(ctx.currentTime);
      old.gain.gain.setValueAtTime(old.gain.gain.value, ctx.currentTime);
      old.gain.gain.linearRampToValueAtTime(0, ctx.currentTime + FADE_SWITCH);
      for (const layer of old.layers.values()) {
        try {
          layer.source.stop(ctx.currentTime + FADE_SWITCH + 0.05);
        } catch {
          /* уже остановлен */
        }
      }
      this.fadeOutTimer = window.setTimeout(() => {
        for (const layer of old.layers.values()) {
          try {
            layer.source.disconnect();
          } catch {
            /* уже отключён */
          }
          layer.gain.disconnect();
        }
        old.gain.disconnect();
      }, (FADE_SWITCH + 0.2) * 1000);
    }
  }

  /** Плавно выключает звук, сохраняя контекст для следующего запуска. */
  pause(): void {
    const ctx = this.ctx;
    const current = this.current;
    if (!ctx || !current) return;
    current.gain.gain.cancelScheduledValues(ctx.currentTime);
    current.gain.gain.setValueAtTime(current.gain.gain.value, ctx.currentTime);
    current.gain.gain.linearRampToValueAtTime(0, ctx.currentTime + FADE_OUT);
    for (const layer of current.layers.values()) {
      try {
        layer.source.stop(ctx.currentTime + FADE_OUT + 0.05);
      } catch {
        /* уже остановлен */
      }
    }
    // Пульс интенсивности гасим вместе со сценой, иначе он продолжает играть.
    if (this.overlay) {
      const overlay = this.overlay;
      this.overlay = null;
      overlay.gain.gain.cancelScheduledValues(ctx.currentTime);
      overlay.gain.gain.setValueAtTime(overlay.gain.gain.value, ctx.currentTime);
      overlay.gain.gain.linearRampToValueAtTime(0, ctx.currentTime + FADE_OUT);
      try {
        overlay.source.stop(ctx.currentTime + FADE_OUT + 0.05);
      } catch {
        /* уже остановлен */
      }
    }

    this.current = null;
    this.fadeOutTimer = window.setTimeout(() => {
      for (const layer of current.layers.values()) {
        try {
          layer.source.disconnect();
        } catch {
          /* уже отключён */
        }
        layer.gain.disconnect();
      }
      current.gain.disconnect();
    }, (FADE_OUT + 0.15) * 1000);
  }
}

export const musicPlayer = new MusicPlayer();
