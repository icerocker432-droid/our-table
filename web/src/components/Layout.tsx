import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { appServer, changeServer, isApp, serverLabel } from '../bridge';
import { useT } from '../i18n';
import { setMode, useMode } from '../mode';
import { useAuth } from '../store';
import { Button } from '../ui';
import { LangSwitch } from './LangSwitch';
import { SUPPORT_URL } from '../support';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

export function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const mode = useMode();
  const t = useT();
  const isTable = location.pathname.startsWith('/session/');
  const inApp = isApp();
  const local = mode === 'local';

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const switchMode = () => {
    if (local) {
      const confirmed = window.confirm(
        t(
          'Выйти из локального режима и подключиться к серверу?\n\nПерсонажи и приключения останутся на этом устройстве.',
        ),
      );
      if (!confirmed) return;
      setMode('server');
      // Same as on the tables page: without an address the app can only show
      // the login screen, so open the address dialog while we are here.
      if (isApp() && !appServer()) changeServer();
    } else {
      const confirmed = window.confirm(
        t(
          'Перейти в локальный режим?\n\nСтолы, общий чат и инициатива будут недоступны, пока вы не вернётесь на сервер. Персонажи и приключения создаются прямо на устройстве.',
        ),
      );
      if (!confirmed) return;
      setMode('local');
    }
    navigate('/', { replace: true });
  };

  return (
    <div className={`app${isTable ? ' app--table' : ''}`}>
      <header className="topbar">
        <LangSwitch />
        <NavLink to="/" className="brand">
          <img className="brand__mark" src="/icons/mark-64.png" alt="" aria-hidden="true" />
          <span className="brand__text">
            Our Table
            <span className="brand__sub"> {t('· правила 2024')}</span>
          </span>
        </NavLink>

        <nav className="mainnav" aria-label={t('Основная навигация')}>
          <NavLink to="/" end className={({ isActive }) => (isActive ? 'is-active' : '')}>
            {t('Столы')}
          </NavLink>
          <NavLink to="/adventures" className={({ isActive }) => (isActive ? 'is-active' : '')}>
            {t('Приключения')}
          </NavLink>
          <NavLink to="/characters" className={({ isActive }) => (isActive ? 'is-active' : '')}>
            {t('Персонажи')}
          </NavLink>
          <NavLink to="/compendium" className={({ isActive }) => (isActive ? 'is-active' : '')}>
            {t('Компендиум')}
          </NavLink>
          <NavLink to="/generators" className={({ isActive }) => (isActive ? 'is-active' : '')}>
            {t('Генераторы')}
          </NavLink>
          <NavLink to="/translator" className={({ isActive }) => (isActive ? 'is-active' : '')}>
            {t('Толмач')}
          </NavLink>
        </nav>

        <div className="topbar__spacer" />
        <a
          className="support-link"
          href={SUPPORT_URL}
          target="_blank"
          rel="noopener noreferrer"
          title={t('Поддержать проект на Lava.top')}
          aria-label={t('Поддержать проект на Lava.top')}
          data-support-link="topbar"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M12 20.2 4.4 13A5.1 5.1 0 0 1 11.6 5.8l.4.4.4-.4A5.1 5.1 0 0 1 19.6 13Z" />
          </svg>
          <span className="support-link__label">{t('Поддержать')}</span>
          <span className="support-link__external" aria-hidden="true">↗</span>
        </a>
        <button
          type="button"
          className={`mode-chip ${local ? 'mode-chip--local' : 'mode-chip--server'}`}
          onClick={switchMode}
          title={
            local
              ? t('Локальный режим: данные на устройстве. Нажмите, чтобы подключиться к серверу.')
              : t('Серверный режим: столы и общий чат. Нажмите, чтобы играть без сервера.')
          }
        >
          <span className="mode-chip__dot" aria-hidden="true" />
          <span className="mode-chip__label">{local ? t('Локально') : t('Сервер')}</span>
        </button>
        {inApp && !local && (
          <Button
            variant="subtle"
            size="sm"
            onClick={changeServer}
            title={t('Сервер: {host}. Нажмите, чтобы изменить адрес.', { host: serverLabel() })}
          >
            {t('Адрес')}
          </Button>
        )}
        {user && (
          <div className="userchip">
            <span className="small nowrap">{t(user.displayName)}</span>
            <span className="userchip__avatar" aria-hidden="true">
              {initials(user.displayName)}
            </span>
            <Button
              variant="subtle"
              size="sm"
              onClick={handleLogout}
              title={local ? t('Выйти из локального режима') : t('Выйти из аккаунта')}
            >
              {t('Выйти')}
            </Button>
          </div>
        )}
      </header>

      <Outlet />

      {!isTable && (
        <footer className="footer">
          <span>
            {t('Our Table · самостоятельно размещённый сервер без подписок')}
            {local
              ? t('· локальный режим, данные на устройстве')
              : inApp
                ? t('· сервер {host}', { host: serverLabel() })
                : ''}
            {' · '}
            <a
              className="footer__support"
              href={SUPPORT_URL}
              target="_blank"
              rel="noopener noreferrer"
              title={t('Поддержать проект на Lava.top')}
              data-support-link="footer"
            >
              {t('Поддержать проект на Lava.top')} ↗
            </a>
          </span>
          <span>
            {t('Тексты статей — оригинальные пересказы Our Table. Названия и правила вдохновлены SRD 5.2.1')}{' '}
            © Wizards of the Coast,{' '}
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
              CC BY 4.0
            </a>
            .{' '}
            <a href="https://www.dndbeyond.com/srd" target="_blank" rel="noreferrer">
              {t('Первоисточник SRD')}
            </a>
          </span>
        </footer>
      )}
    </div>
  );
}
