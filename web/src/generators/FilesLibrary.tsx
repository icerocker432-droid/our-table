import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useT } from '../i18n';
import { useToast } from '../toast';
import type { UserFile, UserFilesData } from '../types';
import { Button, EmptyState, Spinner } from '../ui';

const ACCEPT = '.pdf,.txt,.md,.markdown,.json,.jsonl,.csv,.tsv,.yaml,.yml,.xml,.log,.ini,.toml,.tex,.rst';

function formatBytes(size: number): string {
  if (size < 1024) return `${size} Б`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} КБ`;
  return `${(size / (1024 * 1024)).toFixed(1)} МБ`;
}

export function FilesLibrary({ revision }: { revision: number }) {
  const t = useT();
  const { notify } = useToast();
  const [data, setData] = useState<UserFilesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .files()
      .then((next) => {
        if (cancelled) return;
        setData(next);
        setError('');
      })
      .catch((caught) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : t('Не удалось загрузить файлы'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [revision, reload, t]);

  const upload = async (list: FileList | null) => {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    setBusy(true);
    setError('');
    let stored = 0;
    try {
      for (const file of files) {
        await api.uploadFile(file, file.name);
        stored += 1;
      }
      notify(t('Сохранено в личные файлы: {n}', { n: stored }), 'success');
      setReload((value) => value + 1);
    } catch (caught) {
      if (stored > 0) {
        notify(t('Сохранено файлов: {n}. Следующий файл не загружен.', { n: stored }), 'info');
        setReload((value) => value + 1);
      }
      setError(caught instanceof Error ? caught.message : t('Не удалось загрузить файл'));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const download = async (file: UserFile) => {
    try {
      const blob = await api.downloadFile(file.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = file.name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Не удалось скачать файл'));
    }
  };

  const remove = async (file: UserFile) => {
    if (!window.confirm(t('Удалить файл «{name}» из личного хранилища?', { name: file.name }))) return;
    try {
      await api.deleteFile(file.id);
      setReload((value) => value + 1);
      notify(t('Файл удалён'), 'info');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Не удалось удалить файл'));
    }
  };

  return (
    <section className="generator-panel card files-library" data-tool="files">
      <div className="generator-panel__head">
        <div>
          <span className="eyebrow">{t('Личное хранилище')}</span>
          <h2 style={{ margin: '0 0 .3rem' }}>{t('Мои файлы')}</h2>
          <p className="muted small" style={{ margin: 0, maxWidth: '68ch' }}>
            {t('Загружайте сюда PDF, заметки, таблицы и другие текстовые материалы. Файлы доступны только владельцу аккаунта: другие игроки и мастер их не видят.')}
          </p>
        </div>
        <span className="files-library__count">
          {data ? `${data.files.length} / ${data.limits.maxFiles}` : '—'}
        </span>
      </div>

      <label className={`files-drop${busy ? ' is-busy' : ''}`}>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT}
          disabled={busy}
          className="sr-only"
          onChange={(event) => void upload(event.target.files)}
          aria-label={t('Выбрать PDF или текстовые файлы')}
        />
        <span className="files-drop__icon" aria-hidden="true">⇧</span>
        <span>
          <strong>{busy ? t('Загружаем…') : t('Выбрать файлы на устройстве')}</strong>
          <span className="faint small">
            {t('PDF или UTF‑8 текст: TXT, MD, JSON, CSV, TSV, YAML, XML, LOG, INI, TOML, TEX, RST. До 25 МБ каждый.')}
          </span>
        </span>
      </label>
      {error && <div className="notice notice--inline" role="alert">{error}</div>}

      {loading && !data ? (
        <Spinner label={t('Открываем личные файлы…')} />
      ) : data && data.files.length === 0 ? (
        <EmptyState
          title={t('Здесь пока пусто')}
          text={t('Добавьте PDF или текстовый файл — он останется в вашем личном хранилище на этом сервере.')}
        />
      ) : (
        <ul className="files-list">
          {data?.files.map((file) => (
            <li className="files-row" key={file.id} data-file-name={file.name}>
              <span className={`files-row__icon${file.mime === 'application/pdf' ? ' is-pdf' : ''}`} aria-hidden="true">
                {file.mime === 'application/pdf' ? 'PDF' : 'TXT'}
              </span>
              <span className="files-row__meta">
                <strong>{file.name}</strong>
                <span className="faint small">
                  {formatBytes(file.size)} · {new Date(file.createdAt).toLocaleDateString('ru-RU')} · {t('только вы')}
                </span>
              </span>
              <span className="files-row__actions">
                <Button size="sm" variant="ghost" onClick={() => void download(file)}>
                  {t('Скачать')}
                </Button>
                <Button size="sm" variant="danger" onClick={() => void remove(file)} disabled={busy}>
                  ×
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
