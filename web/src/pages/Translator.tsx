import { useMemo, useState } from 'react';
import { api } from '../api';
import { useT } from '../i18n';
import { useToast } from '../toast';
import { Button, TextArea } from '../ui';
import {
  THIEF_SIGNS,
  TRANSLATOR_TARGETS,
  transcribe,
  translate,
  translatorText,
  type InputLang,
} from '../translator/engine';

async function copyPlain(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to a temporary textarea (works in older WebViews and HTTP LAN pages).
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

function glyphCanvas(text: string, transcription: string, title: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  const maxWidth = 960;
  const padding = 64;
  const titleHeight = 100;
  const font = '44px "Segoe UI Historic", "Segoe UI Symbol", "Noto Sans Symbols 2", "DejaVu Sans", serif';
  const wrap = (value: string, wrapFont: string): string[] => {
    ctx.font = wrapFont;
    const wrapped: string[] = [];
    for (const raw of value.split('\n')) {
      let line = '';
      for (const char of [...raw]) {
        if (ctx.measureText(line + char).width > maxWidth && line) {
          wrapped.push(line);
          line = '';
        }
        line += char;
      }
      wrapped.push(line);
    }
    return wrapped.length ? wrapped : [''];
  };
  const lines = wrap(text, font);
  const transcriptionFont = '26px "Segoe UI", Arial, sans-serif';
  const transcriptionLines = transcription ? wrap(transcription, transcriptionFont) : [];
  const lineHeight = 66;
  const glyphBottom = padding + titleHeight + Math.max(1, lines.length) * lineHeight;
  const translationTop = glyphBottom + 10;
  const transcriptionHeight = transcription ? 100 + Math.max(1, transcriptionLines.length) * 38 : 0;
  const height = Math.max(320, (transcription ? translationTop + transcriptionHeight : glyphBottom) + padding);
  canvas.width = maxWidth + padding * 2;
  canvas.height = height;
  ctx.fillStyle = '#101722';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const glow = ctx.createRadialGradient(canvas.width * 0.8, 0, 0, canvas.width * 0.8, 0, canvas.width);
  glow.addColorStop(0, 'rgba(217,164,65,0.17)');
  glow.addColorStop(1, 'rgba(217,164,65,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = 'rgba(217,164,65,0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(22, 22, canvas.width - 44, canvas.height - 44);
  ctx.fillStyle = '#e8c985';
  ctx.font = '600 23px Georgia, serif';
  ctx.fillText(`Our Table · Толмач · ${title}`, padding, padding + 10);
  ctx.fillStyle = '#f2e8d3';
  ctx.font = font;
  lines.forEach((line, index) => ctx.fillText(line, padding, padding + titleHeight + index * lineHeight));
  if (transcription) {
    ctx.strokeStyle = 'rgba(217,164,65,0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padding, translationTop);
    ctx.lineTo(canvas.width - padding, translationTop);
    ctx.stroke();
    ctx.fillStyle = '#e8c985';
    ctx.font = '600 19px "Segoe UI", Arial, sans-serif';
    ctx.fillText('ENGLISH TRANSCRIPTION', padding, translationTop + 42);
    ctx.fillStyle = '#d4d9e2';
    ctx.font = transcriptionFont;
    transcriptionLines.forEach((line, index) => ctx.fillText(line, padding, translationTop + 90 + index * 38));
  }
  return canvas;
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export default function Translator() {
  const t = useT();
  const { notify } = useToast();
  const [inputLang, setInputLang] = useState<InputLang>('ru');
  const [targetKey, setTargetKey] = useState('dwarvish');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const target = TRANSLATOR_TARGETS.find((item) => item.key === targetKey) ?? TRANSLATOR_TARGETS[0];
  const isGlyphOutput = target.kind === 'sound' || target.kind === 'script';
  const groups = [...new Set(TRANSLATOR_TARGETS.map((item) => item.group))];
  const output = useMemo(() => translate(text, targetKey, inputLang), [text, targetKey, inputLang]);
  const transcription = useMemo(
    () => isGlyphOutput ? transcribe(text, inputLang, targetKey) : '',
    [text, inputLang, target.kind, targetKey],
  );

  const insertSign = (sign: string) => {
    const area = document.getElementById('translator-input') as HTMLTextAreaElement | null;
    const start = area?.selectionStart ?? text.length;
    const end = area?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + sign + ' ' + text.slice(end);
    if (next.length > 5000) return;
    setText(next);
    window.requestAnimationFrame(() => {
      const nextArea = document.getElementById('translator-input') as HTMLTextAreaElement | null;
      nextArea?.focus();
      const cursor = start + sign.length + 1;
      nextArea?.setSelectionRange(cursor, cursor);
    });
  };

  const copyTranslation = async () => {
    if (!output) return;
    const ok = await copyPlain(transcription ? `${output}\n\nEnglish transcription:\n${transcription}` : output);
    notify(ok ? t('Перевод скопирован') : t('Не удалось скопировать. Выделите текст вручную.'), ok ? 'success' : 'error');
  };

  const copyImage = async () => {
    if (!output) return;
    try {
      const canvas = glyphCanvas(output, transcription, target.label);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('PNG unavailable');
      try {
        if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          notify(t('Изображение с письменами скопировано'), 'success');
          return;
        }
      } catch {
        // Insecure LAN origins and some WebViews lack image clipboard: download instead.
      }
      downloadBlob(blob, 'our-table-translator.png');
      notify(t('Буфер для картинок недоступен — изображение скачано в PNG'), 'info');
    } catch {
      notify(t('Не удалось подготовить изображение'), 'error');
    }
  };

  const saveFile = async () => {
    if (!output) return;
    setBusy(true);
    try {
      await api.uploadFile(new Blob([translatorText(target, output, inputLang, transcription || undefined)], { type: 'text/markdown;charset=utf-8' }), 'translator.md');
      notify(t('Перевод сохранён в «Мои файлы»: translator.md'), 'success');
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : t('Не удалось сохранить файл'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page translator-page">
      <div className="page-head">
        <div className="page-head__text">
          <span className="eyebrow">{t('Толмач · вымышленные языки')}</span>
          <h1>{t('D&D Переводчик')}</h1>
          <p>{t('Переведите русский или английский текст на игровые диалекты, запишите его собственными рунами или посмотрите английские слова и фразы для стола.')}</p>
        </div>
      </div>

      <section className="translator-shell card">
        <div className="translator-toolbar">
          <div>
            <span className="field__label">{t('Исходный язык')}</span>
            <div className="translator-inputlang" role="group" aria-label={t('Исходный язык')}>
              <button type="button" className={inputLang === 'ru' ? 'is-active' : ''} onClick={() => setInputLang('ru')} aria-pressed={inputLang === 'ru'}>Русский</button>
              <button type="button" className={inputLang === 'en' ? 'is-active' : ''} onClick={() => setInputLang('en')} aria-pressed={inputLang === 'en'}>English</button>
            </div>
          </div>
          <label className="field translator-target">
            <span className="field__label">{t('Язык перевода')}</span>
            <select value={targetKey} onChange={(event) => setTargetKey(event.target.value)}>
              {groups.map((group) => (
                <optgroup key={group} label={t(group)}>
                  {TRANSLATOR_TARGETS.filter((item) => item.group === group).map((item) => <option key={item.key} value={item.key}>{t(item.label)}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
        </div>

        <div className="translator-target-note"><span className="translator-orb" aria-hidden="true">✦</span><span>{t(target.note)}</span></div>

        {target.kind === 'thief' && (
          <div className="translator-palette">
            <div className="eyebrow">{t('Знаки для вставки в текст')}</div>
            <div className="translator-signs">
              {THIEF_SIGNS.map((item) => (
                <button type="button" key={item.sign} onClick={() => insertSign(item.sign)} title={t(item.meaning)}>
                  <b>{item.sign}</b><span>{t(item.meaning)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="translator-workbench">
          <div className="translator-pane">
            <div className="translator-pane__head">
              <label htmlFor="translator-input"><strong>{t('Текст для перевода')}</strong></label>
              <span className="faint small">{text.length} / 5000</span>
            </div>
            <TextArea
              id="translator-input"
              value={text}
              onChange={(event) => setText(event.target.value.slice(0, 5000))}
              rows={9}
              maxLength={5000}
              placeholder={inputLang === 'ru' ? t('Например: Добро пожаловать, герой! Как тебя зовут?') : t('For example: Welcome, hero! What is your name?')}
            />
            <div className="translator-actions">
              <Button variant="ghost" size="sm" onClick={() => setText('')}>{t('Очистить')}</Button>
              <span className="faint small">{t('Перевод обновляется автоматически')}</span>
            </div>
          </div>
          <div className={`translator-pane translator-output${isGlyphOutput ? ' is-glyphs' : ''}`}>
            <div className="translator-pane__head">
              <strong>{t('Перевод')} · {t(target.label)}</strong>
              <span className="translator-direction">{inputLang === 'ru' ? 'RU' : 'EN'} → {target.kind === 'english' ? 'EN' : isGlyphOutput ? 'ᚨᛚ' : '✦'}</span>
            </div>
            <pre aria-live="polite" aria-label={t('Результат перевода')}>{output || t('Здесь появится перевод…')}</pre>
            {isGlyphOutput && (
              <div className="translator-transcription" data-transcription>
                <span className="translator-transcription__label">English transcription</span>
                <p lang="en" aria-live="polite">{transcription || t('Здесь появится английская транскрипция…')}</p>
              </div>
            )}
            <div className="translator-actions translator-actions--output">
              <Button size="sm" onClick={() => void copyTranslation()} disabled={!output}>{t('Скопировать перевод')}</Button>
              {isGlyphOutput && <Button size="sm" variant="subtle" onClick={() => void copyImage()} disabled={!output}>{t('Скопировать картинку')}</Button>}
              <Button size="sm" variant="ghost" onClick={() => void saveFile()} disabled={!output} loading={busy}>{t('Сохранить в Мои файлы')}</Button>
            </div>
          </div>
        </div>
        {isGlyphOutput && <p className="faint small translator-footnote">{target.kind === 'sound' ? t('Слова записаны собственными письменами этого языка. English transcription под ними — чтение этих слов в выбранном говоре. Каждый язык строит слова из своих слогов; это художественная стилизация, а не грамматика D&D и не смысловой перевод.') : t('Письмена — оригинальные шифры Our Table, а не каноничные глифы PHB/BGDIA. English transcription под ними показывает, как читаются руны в выбранном диалекте. Это фонетическая стилизация, а не смысловой перевод. Транскрипция входит в копируемый текст, сохраняемый файл и PNG.')}</p>}

        <details className="translator-help">
          <summary>{t('Как пользоваться и что означают режимы')}</summary>
          <div>
            <p><strong>{t('Обычные языки')}</strong> — {t('каждый говор строит собственные слова из своих слогов: гортанный инфернальный, клацающий гоблинский, певучий эльфийский и другие. Показаны письмена этого языка, под ними — English transcription, то есть как слова читаются. Это художественный вымышленный говор, а не грамматика D&D и не перевод смысла.')}</p>
            <p><strong>{t('Оригинальные письмена')}</strong> — {t('пять собственных буквенных шифров для рукописей, писем и газет. Их можно скопировать текстом или как картинку.')}</p>
            <p><strong>{t('Английский')}</strong> — {t('русский текст переводится по встроенному словарю стола: фразы, классы, оружие, монстры, места и частые команды. Незнакомые слова остаются без изменений. Для английского ввода режим возвращает текст как есть.')}</p>
            <p><strong>{t('Воровской жаргон')}</strong> — {t('оригинальный код из десяти знаков. Нажмите знак, чтобы вставить его в поле ввода; известные слова «уходи», «опасность», «помощь» и другие также заменяются знаком.')}</p>
            <p>{t('Обратного перевода из вымышленных языков нет. Каждый режим заменяет исходное слово словом своего вымышленного говора. Результат детерминирован: одно и то же слово в одном языке читается одинаково.')}</p>
          </div>
        </details>
      </section>
    </main>
  );
}
