import { Suspense, lazy, useEffect, useState, type MouseEvent } from 'react';
import { AuthModal } from './components/AuthModal';
import { LandingPage } from './components/LandingPage';
import { LegalModal } from './components/LegalModal';

const DashboardApp = lazy(() =>
  import('./components/DashboardApp').then((m) => ({ default: m.DashboardApp }))
);
const LegalPage = lazy(() =>
  import('./components/LegalPage').then((m) => ({ default: m.LegalPage }))
);
const NotFoundPage = lazy(() =>
  import('./components/NotFoundPage').then((m) => ({ default: m.NotFoundPage }))
);
const UsageDashboard = lazy(() =>
  import('./components/UsageDashboard').then((m) => ({ default: m.UsageDashboard }))
);
import {
  applyThemeToDocument,
  getStoredDarkMode,
  getStoredTheme,
  setStoredDarkMode,
  setStoredTheme,
  startThemeTransition,
  type ThemeId,
} from './lib/themes';
import { getVerticalByPath } from './lib/verticals';
import type { AuthSession, BillingCycle, PlanTier } from './types';

const KNOWN_PUBLIC_PATHS = new Set([
  '/',
  '/maxikioscos',
  '/despensas',
  '/polirrubros',
  '/demo',
  '/terminos',
  '/privacidad',
  '/panel',
  '/consumos',
]);

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [activeTheme, setActiveTheme] = useState<ThemeId>(() => getStoredTheme());
  const [darkMode, setDarkMode] = useState<boolean>(() => getStoredDarkMode());
  const [pathname, setPathname] = useState(() => window.location.pathname || '/');
  const [restoringSession, setRestoringSession] = useState<boolean>(() => {
    const initialPath = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
    return initialPath === '/panel';
  });
  const [authModal, setAuthModal] = useState<{
    open: boolean;
    mode: 'register' | 'login';
    referralCode?: string;
    planTier?: PlanTier;
    billingCycle?: BillingCycle;
  }>({ open: false, mode: 'login' });
  const [legalModal, setLegalModal] = useState<{
    open: boolean;
    tab: 'terms' | 'privacy';
  }>({ open: false, tab: 'terms' });

  // Global Theme & Light/Dark mode
  useEffect(() => {
    applyThemeToDocument(activeTheme, darkMode);
  }, [activeTheme, darkMode]);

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

    const robotsMeta = document.querySelector('meta[name="robots"]');
    if (normalizedPath === '/consumos') {
      document.title = 'Consumos internos — TuKiosco';
      if (robotsMeta) {
        robotsMeta.setAttribute('content', 'noindex, nofollow, noarchive');
      }
      return;
    }
    if (robotsMeta) {
      robotsMeta.setAttribute('content', 'index, follow, max-image-preview:large');
    }

    if (isLegalPage) {
      const seoTitle =
        normalizedPath === '/terminos'
          ? 'Términos y Condiciones — TuKiosco'
          : 'Política de Privacidad — TuKiosco';
      const seoDescription =
        normalizedPath === '/terminos'
          ? 'Condiciones de uso de TuKiosco: carga por WhatsApp, candado de 1 hora para cajeros, exportación a Excel y vencimiento del servicio.'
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

  async function restoreSessionFromCookie(openLoginOnFail = true) {
    setRestoringSession(true);
    try {
      const res = await fetch('/api/auth/me', {
        method: 'GET',
        credentials: 'include',
      });
      if (res.ok) {
        const data = (await res.json()) as AuthSession;
        if (data?.token && data?.profile && data?.tenant) {
          setSession(data);
          return;
        }
      }
      setSession(null);
      window.history.replaceState({}, '', '/');
      setPathname('/');
      if (openLoginOnFail) {
        setAuthModal({ open: true, mode: 'login' });
      }
    } catch {
      setSession(null);
    } finally {
      setRestoringSession(false);
    }
  }

  async function handleLogout() {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // ignore network error and clear local state anyway
    }
    setSession(null);
    navigateTo('/');
  }

  useEffect(() => {
    const handlePopState = () => {
      const next = window.location.pathname || '/';
      const cleanNext = next === '/' ? '/' : next.replace(/\/+$/, '');
      setPathname(next);
      if (next === '/' && session) {
        setSession(null);
      } else if (cleanNext === '/panel' && !session) {
        void restoreSessionFromCookie(true);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [session]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const currentPath = window.location.pathname || '/';
    const cleanPath = currentPath === '/' ? '/' : currentPath.replace(/\/+$/, '');
    const refParam = params.get('ref')?.trim();
    if (
      currentPath === '/demo' ||
      params.get('autostart') === '1' ||
      params.get('demo') === '1'
    ) {
      setRestoringSession(false);
      void handleStartDemo();
    } else if (cleanPath === '/panel') {
      void restoreSessionFromCookie(true);
    } else if (refParam) {
      setAuthModal({ open: true, mode: 'register', referralCode: refParam.toUpperCase() });
    }
  }, []);

  return (
    <>
      {normalizedPath === '/consumos' ? (
        <Suspense fallback={<div className="min-h-screen bg-background" />}>
          <UsageDashboard
            darkMode={darkMode}
            onToggleTheme={handleToggleDarkMode}
          />
        </Suspense>
      ) : restoringSession && !session && normalizedPath === '/panel' ? (
        <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
          Recuperando sesión...
        </div>
      ) : session ? (
        <Suspense
          fallback={
            <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
              Cargando tablero...
            </div>
          }
        >
          <DashboardApp
            session={session}
            darkMode={darkMode}
            activeTheme={activeTheme}
            onToggleTheme={handleToggleDarkMode}
            onSelectTheme={handleSelectTheme}
            onSessionChange={setSession}
            onLogout={() => void handleLogout()}
            onOpenLegal={(tab) => setLegalModal({ open: true, tab })}
          />
        </Suspense>
      ) : isLegalPage ? (
        <Suspense fallback={<div className="min-h-screen bg-background" />}>
          <LegalPage
            tab={normalizedPath === '/privacidad' ? 'privacy' : 'terms'}
            darkMode={darkMode}
            onToggleTheme={handleToggleDarkMode}
            onNavigate={(to) => navigateTo(to)}
            onStartDemo={handleStartDemo}
          />
        </Suspense>
      ) : isNotFound ? (
        <Suspense fallback={<div className="min-h-screen bg-background" />}>
          <NotFoundPage
            path={normalizedPath}
            darkMode={darkMode}
            onToggleTheme={handleToggleDarkMode}
            onNavigate={(to) => navigateTo(to)}
            onStartDemo={handleStartDemo}
          />
        </Suspense>
      ) : (
        <LandingPage
          vertical={activeVertical}
          darkMode={darkMode}
          onToggleTheme={handleToggleDarkMode}
          onStartDemo={handleStartDemo}
          onOpenAuth={(mode, options) =>
            setAuthModal({
              open: true,
              mode,
              planTier: options?.planTier,
              billingCycle: options?.billingCycle,
            })
          }
          onNavigate={(to) => navigateTo(to)}
          onNavigateLegal={(tab) => navigateTo(tab === 'terms' ? '/terminos' : '/privacidad')}
        />
      )}

      <AuthModal
        open={authModal.open}
        initialMode={authModal.mode}
        initialReferralCode={authModal.referralCode}
        initialPlanTier={authModal.planTier}
        initialBillingCycle={authModal.billingCycle}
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
