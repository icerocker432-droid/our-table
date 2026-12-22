import { useState } from 'react';
import { useT } from '../i18n';
import { Button, Modal, TextArea, TextField } from '../ui';

export interface EditorValues {
  name: string;
  qty: number;
  weight: number;
  price: number;
  notes: string;
  proficient: boolean;
  level: number;
  prepared: boolean;
}

interface SheetValueEditorProps {
  kind: 'item' | 'spell';
  initial: EditorValues;
  onSave: (values: EditorValues) => void;
  onClose: () => void;
}

const toNumber = (raw: string, fallback: number): number => {
  const parsed = Number(raw.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : fallback;
};

/**
 * Row editor opened by right click, a 1.5 s press or the `✎` button.
 *
 * It edits the same values the inline row shows, but on a phone-sized dialog
 * where the numeric fields are reachable without pinching the table.
 */
export function SheetValueEditor({ kind, initial, onSave, onClose }: SheetValueEditorProps) {
  const t = useT();
  const [name, setName] = useState(initial.name);
  const [qty, setQty] = useState(String(initial.qty));
  const [weight, setWeight] = useState(String(initial.weight));
  const [price, setPrice] = useState(String(initial.price));
  const [notes, setNotes] = useState(initial.notes);
  const [proficient, setProficient] = useState(initial.proficient);
  const [level, setLevel] = useState(String(initial.level));
  const [prepared, setPrepared] = useState(initial.prepared);

  const submit = () => {
    onSave({
      name: name.trim().slice(0, 80),
      qty: Math.max(0, Math.min(9999, Math.round(toNumber(qty, initial.qty)))),
      weight: Math.max(0, Math.min(9999, toNumber(weight, initial.weight))),
      price: Math.max(0, Math.min(9_999_999, toNumber(price, initial.price))),
      notes: notes.slice(0, 80),
      proficient,
      level: Math.max(0, Math.min(9, Math.round(toNumber(level, initial.level)))),
      prepared,
    });
    onClose();
  };

  const title = kind === 'item' ? t('Изменить предмет') : t('Изменить заклинание');

  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Отмена')}
          </Button>
          <Button variant="primary" onClick={submit}>
            {t('Сохранить')}
          </Button>
        </>
      }
    >
      <form
        className="value-editor"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <TextField
          label={kind === 'item' ? t('Название предмета') : t('Название заклинания')}
          value={name}
          maxLength={80}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
        />

        {kind === 'item' ? (
          <div className="value-editor__trio">
            <TextField
              label={t('Кол-во')}
              value={qty}
              inputMode="decimal"
              onChange={(event) => setQty(event.target.value)}
            />
            <TextField
              label={t('Вес, фнт.')}
              value={weight}
              inputMode="decimal"
              onChange={(event) => setWeight(event.target.value)}
            />
            <TextField
              label={t('Цена, ЗМ')}
              value={price}
              inputMode="decimal"
              onChange={(event) => setPrice(event.target.value)}
            />
          </div>
        ) : (
          <div className="value-editor__pair">
            <TextField
              label={t('Уровень (0 — заговор)')}
              value={level}
              inputMode="numeric"
              onChange={(event) => setLevel(event.target.value)}
            />
            <label className="value-editor__check">
              <input
                type="checkbox"
                checked={prepared}
                onChange={(event) => setPrepared(event.target.checked)}
              />
              <span>{t('Подготовлено')}</span>
            </label>
          </div>
        )}

        {kind === 'item' && (
          <label className="value-editor__check">
            <input
              type="checkbox"
              checked={proficient}
              onChange={(event) => setProficient(event.target.checked)}
            />
            <span>{t('Владею этим оружием (бросок атаки с бонусом мастерства)')}</span>
          </label>
        )}

        {kind === 'spell' && (
          <TextArea
            label={t('Заметка')}
            rows={3}
            maxLength={80}
            value={notes}
            placeholder={t('Материальные компоненты, особенности…')}
            onChange={(event) => setNotes(event.target.value)}
          />
        )}

        <p className="faint small" style={{ margin: 0 }}>
          {t(
            'На компьютере это окно открывается правой кнопкой по строке, на телефоне — удержанием строки 1,5 секунды.',
          )}
        </p>
      </form>
    </Modal>
  );
}
