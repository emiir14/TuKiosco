import { useEffect, useState, type MouseEvent } from 'react';
import { AuthModal } from './components/AuthModal';
import { DashboardApp } from './components/DashboardApp';
import { LandingPage } from './components/LandingPage';
import { LegalModal } from './components/LegalModal';
import { LegalPage } from './components/LegalPage';
import { NotFoundPage } from './components/NotFoundPage';
import {
  applyFontScaleToDocument,
  applyThemeToDocument,
  getStoredDarkMode,
  getStoredFontScale,
  getStoredTheme,
  setStoredDarkMode,
  setStoredFontScale,
  setStoredTheme,
  startThemeTransition,
  type FontScaleId,
  type ThemeId,
} from './lib/themes';
import { getVerticalByPath } from './lib/verticals';
import type { AuthSession } from './types';

const KNOWN_PUBLIC_PATHS = new Set([
  '/',
  '/maxikioscos',
  '/despensas',
  '/polirrubros',
  '/demo',
  '/terminos',
  '/privacidad',
  '/panel',
]);

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [activeTheme, setActiveTheme] = useState<ThemeId>(() => getStoredTheme());
  const [darkMode, setDarkMode] = useState<boolean>(() => getStoredDarkMode());
  const [fontScale, setFontScale] = useState<FontScaleId>(() => getStoredFontScale());
  const [pathname, setPathname] = useState(() => window.location.pathname || '/');
  const [authModal, setAuthModal] = useState<{
    open: boolean;
    mode: 'register' | 'login';
    referralCode?: string;
  }>({ open: false, mode: 'login' });
  const [legalModal, setLegalModal] = useState<{
    open: boolean;
    tab: 'terms' | 'privacy';
  }>({ open: false, tab: 'terms' });

  // Global Theme & Light/Dark mode + Font scale
  useEffect(() => {
    applyThemeToDocument(activeTheme, darkMode);
  }, [activeTheme, darkMode]);

  useEffect(() => {
    applyFontScaleToDocument(fontScale);
  }, [fontScale]);

  function handleChangeFontScale(nextScale: FontScaleId) {
    setStoredFontScale(nextScale);
    applyFontScaleToDocument(nextScale);
    setFontScale(nextScale);
  }

  function handleSelectTheme(
    nextTheme: ThemeId,
    origin?: { clientX: number; clientY: number }
  ) {
    setStoredTheme(nextTheme);
    startThemeTransition(
      () => {
        applyThemeToDocument(nextTheme, darkMode);
        setActiveTheme(nextTheme);
      },
      origin
    );
  }

  function handleToggleDarkMode(e?: MouseEvent<HTMLButtonElement>) {
    const nextDark = !darkMode;
    setStoredDarkMode(nextDark);
    startThemeTransition(
      () => {
        applyThemeToDocument(activeTheme, nextDark);
        setDarkMode(nextDark);
      },
      e ? { clientX: e.clientX, clientY: e.clientY } : undefined
    );
  }

  const normalizedPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
  const isLegalPage = !session && (normalizedPath === '/terminos' || normalizedPath === '/privacidad');
  const isNotFound = !session && !KNOWN_PUBLIC_PATHS.has(normalizedPath);
  const activeVertical = getVerticalByPath(normalizedPath);

  // Sync canonical, og:url, title and description per public SEO route (Landing, Legal, Panel)
  useEffect(() => {
    const fullUrl = `${window.location.origin}${normalizedPath}`;

    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) canonical.setAttribute('href', fullUrl);

    const ogUrl = document.querySelector('meta[property="og:url"]');
    if (ogUrl) ogUrl.setAttribute('content', fullUrl);

    if (isLegalPage) {
      const seoTitle =
        normalizedPath === '/terminos'
          ? 'Términos y Condiciones — TuKiosco'
          : 'Política de Privacidad — TuKiosco';
      const seoDescription =
        normalizedPath === '/terminos'
          ? 'Condiciones de uso de TuKiosco: carga por WhatsApp, candado de 1 hora para cajeros, exportación a Excel y pausa del servicio.'
          : 'Cómo protegemos los audios, ventas y datos de cada kiosco y despensa en TuKiosco bajo la Ley N.º 25.326.';

      document.title = seoTitle;
      const metaDesc = document.querySelector('meta[name="description"]');
      if (metaDesc) metaDesc.setAttribute('content', seoDescription);
      const ogTitle = document.querySelector('meta[property="og:title"]');
      if (ogTitle) ogTitle.setAttribute('content', seoTitle);
      const ogDesc = document.querySelector('meta[property="og:description"]');
      if (ogDesc) ogDesc.setAttribute('content', seoDescription);
    } else if (!session && !isNotFound) {
      document.title = activeVertical.seoTitle;
      const metaDesc = document.querySelector('meta[name="description"]');
      if (metaDesc) metaDesc.setAttribute('content', activeVertical.seoDescription);
      const ogTitle = document.querySelector('meta[property="og:title"]');
      if (ogTitle) ogTitle.setAttribute('content', activeVertical.seoTitle);
      const ogDesc = document.querySelector('meta[property="og:description"]');
      if (ogDesc) ogDesc.setAttribute('content', activeVertical.seoDescription);
    } else if (session) {
      document.title = `${session.tenant.name} — TuKiosco`;
    }
  }, [normalizedPath, activeVertical, session, isNotFound, isLegalPage]);

  function navigateTo(nextPath: string) {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  async function handleStartDemo() {
    const res = await fetch('/api/auth/demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'owner' }),
    });
    if (res.ok) {
      const data = (await res.json()) as AuthSession;
      setSession(data);
      setAuthModal({ open: false, mode: 'login' });
      navigateTo('/demo');
    }
  }

  useEffect(() => {
    const handlePopState = () => {
      const next = window.location.pathname || '/';
      setPathname(next);
      if (next === '/' && session) {
        setSession(null);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [session]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const currentPath = window.location.pathname || '/';
    const refParam = params.get('ref')?.trim();
    if (
      currentPath === '/demo' ||
      params.get('autostart') === '1' ||
      params.get('demo') === '1'
    ) {
      handleStartDemo();
    } else if (refParam) {
      setAuthModal({ open: true, mode: 'register', referralCode: refParam.toUpperCase() });
    }
  }, []);

  return (
    <>
      {session ? (
        <DashboardApp
          session={session}
          darkMode={darkMode}
          activeTheme={activeTheme}
          fontScale={fontScale}
          onChangeFontScale={handleChangeFontScale}
          onToggleTheme={handleToggleDarkMode}
          onSelectTheme={handleSelectTheme}
          onSessionChange={setSession}
          onLogout={() => {
            setSession(null);
            navigateTo('/');
          }}
          onOpenLegal={(tab) => setLegalModal({ open: true, tab })}
        />
      ) : isLegalPage ? (
        <LegalPage
          tab={normalizedPath === '/privacidad' ? 'privacy' : 'terms'}
          darkMode={darkMode}
          onToggleTheme={handleToggleDarkMode}
          onNavigate={(to) => navigateTo(to)}
          onStartDemo={handleStartDemo}
        />
      ) : isNotFound ? (
        <NotFoundPage
          path={normalizedPath}
          darkMode={darkMode}
          onToggleTheme={handleToggleDarkMode}
          onNavigate={(to) => navigateTo(to)}
          onStartDemo={handleStartDemo}
        />
      ) : (
        <LandingPage
          vertical={activeVertical}
          darkMode={darkMode}
          onToggleTheme={handleToggleDarkMode}
          onStartDemo={handleStartDemo}
          onOpenAuth={(mode) => setAuthModal({ open: true, mode })}
          onNavigate={(to) => navigateTo(to)}
          onNavigateLegal={(tab) => navigateTo(tab === 'terms' ? '/terminos' : '/privacidad')}
        />
      )}

      <AuthModal
        open={authModal.open}
        initialMode={authModal.mode}
        initialReferralCode={authModal.referralCode}
        onClose={() => setAuthModal({ ...authModal, open: false })}
        onSuccess={(next) => {
          setSession(next);
          setAuthModal({ open: false, mode: 'login' });
          navigateTo('/panel');
        }}
        onStartDemo={handleStartDemo}
        onOpenTerms={() => {
          setAuthModal({ ...authModal, open: false });
          navigateTo('/terminos');
        }}
      />

      <LegalModal
        open={legalModal.open}
        initialTab={legalModal.tab}
        onClose={() => setLegalModal({ ...legalModal, open: false })}
        onSwitchTab={(tab) => setLegalModal({ open: true, tab })}
      />
    </>
  );
}
