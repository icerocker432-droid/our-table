import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { changeServer, isApp } from '../bridge';
import { useT } from '../i18n';
import { setMode as setAppMode, useMode } from '../mode';
import { useAuth } from '../store';
import { useToast } from '../toast';
import { Button, TextField } from '../ui';
import { LangSwitch } from '../components/LangSwitch';

type Mode = 'login' | 'register';

export default function Login() {
  const { login, register } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const mode_ = useMode();
  const t = useT();

  const [mode, setMode] = useState<Mode>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  /** Older errors describe a field the user is already fixing. */
  const edit = (setter: (value: string) => void) => (event: { target: { value: string } }) => {
    setter(event.target.value);
    if (error) setError('');
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'login') {
        await login(username.trim(), password);
      } else {
        await register(username.trim(), password, displayName.trim() || username.trim());
      }
      navigate('/', { replace: true });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : t('Не удалось войти');
      setError(message);
      notify(message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const switchMode = () => {
    setMode((current) => (current === 'login' ? 'register' : 'login'));
    setError('');
  };

  return (
    <div className="auth">
      <section className="auth__hero">
        <div className="auth__top">
          <LangSwitch />
        </div>
        <span className="eyebrow">Our Table · 2024</span>
        <h1>{t('Ваш стол. Ваш сервер. Без подписок.')}</h1>
        <p>
          {t(
            'Полноценный инструмент для настольных приключений: компендиум с оригинальными пересказами, листы персонажей, инициатива и кубики в реальном времени. Всё работает на вашем компьютере.',
          )}
        </p>
        <ul className="auth__points">
          <li>
            <span aria-hidden="true">✦</span>
            <span>{t('Неограниченное число сессий и игроков — ограничений нет')}</span>
          </li>
          <li>
            <span aria-hidden="true">✦</span>
            <span>{t('Компендиум: заклинания, бестиарий, предметы, классы, виды и глоссарий')}</span>
          </li>
          <li>
            <span aria-hidden="true">✦</span>
            <span>{t('Общий чат, броски кубиков и инициатива синхронизируются у всех участников')}</span>
          </li>
          <li>
            <span aria-hidden="true">✦</span>
            <span>{t('Полностью на русском, данные хранятся только у вас')}</span>
          </li>
        </ul>
      </section>

      <section className="auth__panel">
        <div className="card auth__card">
          <h2>{mode === 'login' ? t('Вход за стол') : t('Новый аккаунт')}</h2>
          <p className="muted small">
            {mode === 'login'
              ? t('Введите логин и пароль, чтобы вернуться к своим столам.')
              : t('Аккаунт хранится на этом сервере. Никаких внешних сервисов.')}
          </p>

          <form className="stack" onSubmit={submit} style={{ marginTop: '0.9rem' }}>
            <TextField
              label={t('Логин')}
              name="username"
              autoComplete="username"
              value={username}
              onChange={edit(setUsername)}
              placeholder="latinitsa_i_tsifry"
              hint={mode === 'register' ? t('3–32 символа: латиница, цифры, «_ . -»') : undefined}
              required
            />

            {mode === 'register' && (
              <TextField
                label={t('Как вас зовут за столом')}
                name="displayName"
                autoComplete="nickname"
                value={displayName}
                onChange={edit(setDisplayName)}
                placeholder={t('Мастер игры')}
              />
            )}

            <TextField
              label={t('Пароль')}
              name="password"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={edit(setPassword)}
              placeholder="••••••"
              hint={mode === 'register' ? t('Минимум 6 символов') : undefined}
              required
            />

            {error && <div className="notice">{error}</div>}

            <Button type="submit" loading={busy} className="btn--block">
              {mode === 'login' ? t('Войти') : t('Создать аккаунт')}
            </Button>
          </form>

          <p className="auth__switch">
            {mode === 'login' ? t('Ещё нет аккаунта? ') : t('Уже есть аккаунт? ')}
            <button type="button" onClick={switchMode}>
              {mode === 'login' ? t('Зарегистрироваться') : t('Войти')}
            </button>
          </p>

          <div className="auth__offline">
            <span className="eyebrow">{t('Без сервера')}</span>
            <p className="faint small">
              {t(
                'Создайте персонажа или приключение прямо на устройстве. Когда все соберутся за одним Wi-Fi, подключитесь к серверу и перенесите готовое в общий стол.',
              )}
            </p>
            <Button
              variant="ghost"
              className="btn--block"
              onClick={() => {
                setAppMode('local');
                navigate('/', { replace: true });
              }}
            >
              {t('Играть локально')}
            </Button>
            {isApp() && mode_ === 'server' && (
              <>
                <Button variant="subtle" className="btn--block" onClick={changeServer}>
                  {t('Указать адрес сервера')}
                </Button>
                <p className="faint small" style={{ marginBottom: 0 }}>
                  {t('Адрес показан в консоли сервера, например http://192.168.1.10:3000.')}
                </p>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
