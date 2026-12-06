import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, KeyRound, Loader2 } from 'lucide-react';
import { Button } from './ui/Button';
import { Modal } from './ui/Modal';
import { AlertBanner, FieldLabel, Input } from './ui/Surface';
import type { AuthSession } from '../types';

interface AuthModalProps {
  open: boolean;
  initialMode: 'register' | 'login';
  initialReferralCode?: string;
  onClose: () => void;
  onSuccess: (session: AuthSession) => void;
  onStartDemo: () => void;
  onOpenTerms: () => void;
}

export function AuthModal({
  open,
  initialMode,
  initialReferralCode,
  onClose,
  onSuccess,
  onStartDemo,
  onOpenTerms,
}: AuthModalProps) {
  const [mode, setMode] = useState<'register' | 'login'>(initialMode);
  const [kioscoName, setKioscoName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [referralCode, setReferralCode] = useState(initialReferralCode || '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      if (initialReferralCode) setReferralCode(initialReferralCode);
      setError(null);
    }
  }, [open, initialMode, initialReferralCode]);

  async function submitCredentials(identifier: string, pass: string) {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: identifier, password: pass }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || 'Usuario o contraseña incorrectos.');
        return;
      }
      onSuccess(data as AuthSession);
    } catch {
      setError('Error de conexión con el servidor. Intentá nuevamente.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (mode === 'login') {
      await submitCredentials(email, password);
      return;
    }

    if (!acceptedTerms) {
      setError('Debés aceptar los Términos y Condiciones para crear tu cuenta.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kioscoName,
          ownerName,
          whatsappPhone,
          referralCode: referralCode.trim() || undefined,
          email,
          password,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || 'No se pudo completar el registro.');
        return;
      }
      onSuccess(data as AuthSession);
    } catch {
      setError('Error de conexión con el servidor. Intentá nuevamente.');
    } finally {
      setLoading(false);
    }
  }

  function handleAutofillTestUser() {
    setMode('login');
    setEmail('test');
    setPassword('admin');
    setError(null);
  }

  async function handleQuickTestLogin() {
    setMode('login');
    setEmail('test');
    setPassword('admin');
    await submitCredentials('test', 'admin');
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === 'register' ? 'Creá la cuenta de tu kiosco' : 'Ingresá a tu kiosco'}
      titleId="auth-modal-title"
      closeLabel="Cerrar acceso"
      size="sm"
      footer={
        <div className="flex w-full flex-col gap-2.5">
          <Button
            type="submit"
            form="auth-modal-form"
            variant="primary"
            size="md"
            fullWidth
            disabled={loading}
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <span>{mode === 'register' ? 'Crear mi Kiosco' : 'Ingresar al Panel'}</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </Button>
          <button
            type="button"
            onClick={onStartDemo}
            className="text-center text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Entrar directo a probar la Demo sin usuario
          </button>
        </div>
      }
    >
      <div className="mb-5 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setError(null);
          }}
          className={`rounded-md py-2 text-xs font-semibold transition-colors ${
            mode === 'login'
              ? 'bg-card text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          Ingresar
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('register');
            setError(null);
          }}
          className={`rounded-md py-2 text-xs font-semibold transition-colors ${
            mode === 'register'
              ? 'bg-card text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          Crear Cuenta
        </button>
      </div>

      <form id="auth-modal-form" onSubmit={handleSubmit} className="space-y-4">
        {mode === 'login' && (
          <div className="rounded-xl border border-primary/25 bg-primary/10 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs">
                <p className="font-semibold text-foreground">
                  Acceso rápido de prueba
                </p>
                <p className="mt-0.5 font-mono-num text-primary">
                  Usuario: test · Contraseña: admin
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button variant="secondary" size="sm" onClick={handleAutofillTestUser}>
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Autocompletar</span>
                </Button>
                <Button
                  variant="accent"
                  size="sm"
                  onClick={handleQuickTestLogin}
                  disabled={loading}
                >
                  Entrar
                </Button>
              </div>
            </div>
          </div>
        )}

        {error && (
          <AlertBanner tone="error" role="alert">
            {error}
          </AlertBanner>
        )}

        {mode === 'register' && (
          <>
            <div>
              <FieldLabel htmlFor="auth-kiosco">Nombre de tu kiosco</FieldLabel>
              <Input
                id="auth-kiosco"
                type="text"
                required
                placeholder="Ej: Kiosco 24hs Las Heras"
                value={kioscoName}
                onChange={(e) => setKioscoName(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="auth-owner">Tu nombre</FieldLabel>
                <Input
                  id="auth-owner"
                  type="text"
                  required
                  placeholder="Ej: Martín Gómez"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel htmlFor="auth-wa">WhatsApp de carga</FieldLabel>
                <Input
                  id="auth-wa"
                  type="tel"
                  placeholder="+54 9 11 ..."
                  value={whatsappPhone}
                  onChange={(e) => setWhatsappPhone(e.target.value)}
                />
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="auth-ref">
                Código de colega kiosquero (opcional · 1 mes gratis)
              </FieldLabel>
              <Input
                id="auth-ref"
                type="text"
                placeholder="Ej: ELSOL-1MES"
                value={referralCode}
                onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                className="font-mono-num uppercase"
              />
            </div>
          </>
        )}

        <div>
          <FieldLabel htmlFor="auth-email">
            {mode === 'login' ? 'Usuario o correo electrónico' : 'Correo electrónico'}
          </FieldLabel>
          <Input
            id="auth-email"
            type={mode === 'login' ? 'text' : 'email'}
            required
            placeholder={mode === 'login' ? 'test o dueño@tukiosco.com' : 'dueño@tukiosco.com'}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        <div>
          <FieldLabel htmlFor="auth-password">Contraseña</FieldLabel>
          <Input
            id="auth-password"
            type="password"
            required
            minLength={mode === 'register' ? 6 : 1}
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        {mode === 'register' && (
          <label className="flex items-start gap-2.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
            />
            <span>
              Acepto los{' '}
              <button
                type="button"
                onClick={onOpenTerms}
                className="font-semibold text-primary underline underline-offset-2 hover:opacity-85"
              >
                Términos y Condiciones
              </button>{' '}
              y la Política de Privacidad de TuKiosco.
            </span>
          </label>
        )}

      </form>
    </Modal>
  );
}
