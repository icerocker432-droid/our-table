import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';
import { useToast } from '../toast';
import { Button, Modal } from '../ui';
import {
  getCustomDiceTextureMap,
  isPngFile,
  PNG_SKIN_MAX_BYTES,
  removeCustomDiceTexture,
  saveCustomDiceTexture,
} from './texture-store';

const SKINS = [4, 6, 8, 10, 12, 20, 100] as const;

interface DiceTextureDialogProps {
  open: boolean;
  onClose: () => void;
  /** Signal to rerender the current tray with the new skin. */
  onChanged: () => void;
}

export function DiceTextureDialog({ open, onClose, onChanged }: DiceTextureDialogProps) {
  const t = useT();
  const { notify } = useToast();
  const [custom, setCustom] = useState<Record<number, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const urlsRef = useRef<string[]>([]);

  const load = async () => {
    for (const url of urlsRef.current) URL.revokeObjectURL(url);
    urlsRef.current = [];
    const map = await getCustomDiceTextureMap();
    const next: Record<number, string> = {};
    for (const [sides, blob] of Object.entries(map)) {
      const url = URL.createObjectURL(blob);
      urlsRef.current.push(url);
      next[Number(sides)] = url;
    }
    setCustom(next);
  };

  useEffect(() => {
    if (!open) return undefined;
    setError('');
    void load();
    return () => {
      for (const url of urlsRef.current) URL.revokeObjectURL(url);
      urlsRef.current = [];
    };
    // The dialog reloads its small local store whenever it is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const choose = async (sides: number, file: File | undefined) => {
    if (!file) return;
    setError('');
    if (!isPngFile(file)) {
      setError(t('Для текстур кубиков подойдёт только PNG'));
      return;
    }
    if (file.size > PNG_SKIN_MAX_BYTES) {
      setError(t('PNG-файл больше 4 МБ'));
      return;
    }
    setBusy(sides);
    try {
      await saveCustomDiceTexture(sides, file);
      await load();
      onChanged();
      notify(t('Текстура к{n} сохранена на этом устройстве', { n: sides }), 'success');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Не удалось сохранить текстуру'));
    } finally {
      setBusy(null);
    }
  };

  const reset = async (sides: number) => {
    setError('');
    setBusy(sides);
    try {
      await removeCustomDiceTexture(sides);
      await load();
      onChanged();
      notify(t('Возвращена стандартная текстура к{n}', { n: sides }), 'info');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Не удалось сбросить текстуру'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      open={open}
      title={t('Текстуры 3D-кубиков')}
      onClose={onClose}
      footer={
        <>
          <span className="faint small" style={{ flex: 1 }}>
            {t('PNG · хранятся только в этом браузере')}
          </span>
          <Button onClick={onClose}>{t('Готово')}</Button>
        </>
      }
    >
      <div className="stack">
        <p className="small">
          {t('Замените фон граней собственным квадратным PNG до 4 МБ. Числа на гранях остаются и соответствуют результатам броска. d100 использует одну текстуру для пары костей десятков и единиц.')}
        </p>
        {error && <div className="notice notice--inline">{error}</div>}
        <ul className="dice-skin-grid">
          {SKINS.map((sides) => {
            const src = custom[sides] || `/dice-textures/d${sides}.png`;
            return (
              <li className="dice-skin-row" key={sides}>
                <img src={src} alt="" className="dice-skin-row__preview" />
                <div className="dice-skin-row__meta">
                  <strong>d{sides}</strong>
                  <span className="faint small">
                    {custom[sides] ? t('ваша PNG-текстура') : t('стандартная PNG-текстура')}
                  </span>
                </div>
                <label className="btn btn--ghost btn--sm dice-skin-row__pick">
                  {busy === sides ? t('Сохраняем…') : t('Выбрать PNG')}
                  <input
                    type="file"
                    accept="image/png,.png"
                    className="sr-only"
                    aria-label={t('PNG-текстура для к{sides}', { sides })}
                    disabled={busy !== null}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      void choose(sides, file);
                    }}
                  />
                </label>
                {custom[sides] && (
                  <Button
                    size="sm"
                    variant="danger"
                    loading={busy === sides}
                    disabled={busy !== null}
                    onClick={() => void reset(sides)}
                  >
                    {t('Сбросить')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}
