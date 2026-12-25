import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Spinner } from './ui';
import { useAuth } from './store';
import Login from './pages/Login';
import Sessions from './pages/Sessions';
import SessionView from './pages/SessionView';
import Compendium from './pages/Compendium';
import CompendiumList from './pages/CompendiumList';
import RecordDetail from './pages/RecordDetail';
import Characters from './pages/Characters';
import CharacterSheetPage from './pages/CharacterSheetPage';
import NewCharacter from './pages/NewCharacter';
import Adventures from './pages/Adventures';
import AdventureEditor from './pages/AdventureEditor';
import Generators from './pages/Generators';
import Translator from './pages/Translator';

function Protected({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="splash">
        <Spinner label="Проверяем вход…" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return (
      <div className="splash">
        <Spinner label="Проверяем вход…" />
      </div>
    );
  }
  if (user) {
    const target = (location.state as { from?: string } | null)?.from;
    return <Navigate to={target && target !== '/login' ? target : '/'} replace />;
  }
  return <>{children}</>;
}

/**
 * Every screen starts at the top. Without this the browser keeps the scroll
 * offset across routes, so a character sheet opened from the end of a long
 * constructor used to land on its last section instead of the header.
 */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route
          path="/login"
          element={
            <GuestOnly>
              <Login />
            </GuestOnly>
          }
        />
        <Route
          element={
            <Protected>
              <Layout />
            </Protected>
          }
        >
          <Route index element={<Sessions />} />
          <Route path="/session/:id" element={<SessionView />} />
          <Route path="/compendium" element={<Compendium />} />
          <Route path="/compendium/:category" element={<CompendiumList />} />
          <Route path="/compendium/:category/:slug" element={<RecordDetail />} />
          <Route path="/generators" element={<Generators />} />
          <Route path="/translator" element={<Translator />} />
          <Route path="/characters" element={<Characters />} />
          <Route path="/characters/new" element={<NewCharacter />} />
          <Route path="/characters/:id" element={<CharacterSheetPage />} />
          <Route path="/adventures" element={<Adventures />} />
          <Route path="/adventures/new" element={<AdventureEditor />} />
          <Route path="/adventures/:id" element={<AdventureEditor />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </>
  );
}
