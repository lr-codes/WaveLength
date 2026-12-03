import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import * as api from '../services/api';
import { isSupabaseConfigured } from '../services/supabase';
import { USERNAME_RE } from '../utils/helpers';
import Input from '../components/common/Input';
import Button from '../components/common/Button';

type UsernameState = 'idle' | 'invalid' | 'checking' | 'available' | 'taken';

export default function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { user, loading: authLoading, login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  const [username, setUsername] = useState('');
  const [usernameState, setUsernameState] = useState<UsernameState>('idle');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  const [pendingConfirmEmail, setPendingConfirmEmail] = useState('');
  const [forgotMode, setForgotMode] = useState(false);
  const [resending, setResending] = useState(false);

  const isLogin = mode === 'login';
  const configured = isSupabaseConfigured();

  useEffect(() => {
    document.title = forgotMode
      ? 'Recuperar contraseña · Wavelength'
      : isLogin
        ? 'Iniciar sesión · Wavelength'
        : 'Crear cuenta · Wavelength';
  }, [forgotMode, isLogin]);

  useEffect(() => {
    setError('');
    setNotice('');
    setPendingConfirmEmail('');
    setForgotMode(false);
  }, [mode]);

  // Comprobación en tiempo real del nombre de usuario al registrarse
  useEffect(() => {
    if (isLogin) return;
    const clean = username.trim();
    if (!clean) {
      setUsernameState('idle');
      return;
    }
    if (!USERNAME_RE.test(clean)) {
      setUsernameState('invalid');
      return;
    }
    let alive = true;
    setUsernameState('checking');
    const t = window.setTimeout(() => {
      api
        .checkUsernameAvailable(clean)
        .then((ok) => {
          if (alive) setUsernameState(ok ? 'available' : 'taken');
        })
        .catch(() => {
          if (alive) setUsernameState('idle');
        });
    }, 350);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [username, isLogin]);

  if (!authLoading && user) {
    return <Navigate to={from || `/u/${user.username}`} replace />;
  }

  const handleResend = async (targetEmail: string) => {
    if (!targetEmail.trim()) return;
    setResending(true);
    setError('');
    try {
      await api.resendConfirmationEmail(targetEmail);
      setNotice(`Hemos reenviado el enlace de activación a ${targetEmail}. Revisa también la carpeta de spam.`);
    } catch (err) {
      setError(api.errorMessage(err));
    } finally {
      setResending(false);
    }
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      await api.requestPasswordReset(email);
      setNotice(`Si existe una cuenta con ${email.trim()}, recibirás un enlace para restablecer tu contraseña.`);
    } catch (err) {
      setError(api.errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!isLogin) {
      const cleanU = username.trim();
      if (!USERNAME_RE.test(cleanU)) {
        setError('El usuario debe tener 3-30 caracteres (solo letras, números, puntos o guiones, sin espacios).');
        return;
      }
      if (usernameState === 'taken') {
        setError(`El nombre de usuario @${cleanU} ya está ocupado.`);
        return;
      }
      if (password !== confirmPassword) {
        setError('Las contraseñas no coinciden.');
        return;
      }
    }

    setLoading(true);
    try {
      if (isLogin) {
        const loggedUser = await login(email, password);
        navigate(from && from !== '/login' && from !== '/register' ? from : `/u/${loggedUser.username}`, {
          replace: true,
        });
      } else {
        const res = await register(username.trim(), email, password);
        if (res.needsEmailConfirmation) {
          setPendingConfirmEmail(res.email || email.trim());
        } else if (res.user) {
          navigate(`/u/${res.user.username}`, { replace: true });
        } else {
          navigate('/', { replace: true });
        }
      }
    } catch (err) {
      setError(api.errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  // Pantalla de confirmación de correo tras crear cuenta
  if (pendingConfirmEmail) {
    return (
      <div className="auth">
        <div className="auth__glow" aria-hidden />
        <div className="auth__card glass stack">
          <span className="eyebrow eyebrow--green">CUENTA CREADA</span>
          <h1>Revisa tu correo</h1>
          <p className="muted">
            Hemos enviado un enlace de activación a <strong>{pendingConfirmEmail}</strong>. Pulsa el enlace para confirmar tu cuenta y ya podrás entrar a tu perfil.
          </p>
          {notice && <div className="auth__notice auth__notice--ok">{notice}</div>}
          {error && <p className="error">{error}</p>}
          <div className="stack">
            <Button type="button" className="btn--block" onClick={() => navigate('/login')}>
              Ir a Iniciar sesión
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="btn--block"
              loading={resending}
              onClick={() => handleResend(pendingConfirmEmail)}
            >
              Reenviar correo de confirmación
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Pantalla de recuperación de contraseña
  if (forgotMode) {
    return (
      <div className="auth">
        <div className="auth__glow" aria-hidden />
        <form className="auth__card glass stack" onSubmit={handleForgotSubmit}>
          <h1>Recuperar contraseña</h1>
          <p className="muted small">Introduce tu email y te enviaremos un enlace para elegir una nueva contraseña.</p>
          <Input
            id="auth-reset-email"
            label="Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            placeholder="tu@correo.com"
          />
          {notice && <div className="auth__notice auth__notice--ok">{notice}</div>}
          {error && <p className="error">{error}</p>}
          <Button type="submit" loading={loading} className="btn--block">
            Enviar enlace de recuperación
          </Button>
          <button type="button" className="auth__link-btn" onClick={() => { setForgotMode(false); setError(''); setNotice(''); }}>
            ← Volver a Iniciar sesión
          </button>
        </form>
      </div>
    );
  }

  const showResendInLogin = isLogin && error.toLowerCase().includes('activada') && email.trim().length > 3;

  return (
    <div className="auth">
      <div className="auth__glow" aria-hidden />
      <form className="auth__card glass stack" onSubmit={submit}>
        <div className="auth__tabs" role="tablist">
          <Link to="/login" className={`auth__tab ${isLogin ? 'auth__tab--active' : ''}`} role="tab" aria-selected={isLogin}>
            Iniciar sesión
          </Link>
          <Link to="/register" className={`auth__tab ${!isLogin ? 'auth__tab--active' : ''}`} role="tab" aria-selected={!isLogin}>
            Crear cuenta
          </Link>
        </div>

        <div>
          <h1>{isLogin ? 'Bienvenido de nuevo' : 'Crea tu cuenta'}</h1>
          <p className="muted small">
            {isLogin
              ? 'Accede a tu diario musical, valoraciones y listas.'
              : 'Lleva tu diario de álbumes, puntúa con medias estrellas y crea tus listas.'}
          </p>
        </div>

        {!configured && (
          <div className="auth__notice auth__notice--warn">
            Faltan las variables <code>VITE_SUPABASE_URL</code> y <code>VITE_SUPABASE_ANON_KEY</code> en Vercel para activar el registro y login.
          </div>
        )}

        {!isLogin && (
          <div>
            <Input
              id="auth-username"
              label="Nombre de usuario"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              minLength={3}
              maxLength={30}
              autoComplete="username"
              placeholder="ej: luis_music"
            />
            {usernameState === 'invalid' && (
              <p className="field__hint field__hint--err">Usa 3-30 caracteres: letras, números, puntos o guiones (sin espacios).</p>
            )}
            {usernameState === 'checking' && <p className="field__hint">Comprobando disponibilidad…</p>}
            {usernameState === 'available' && (
              <p className="field__hint field__hint--ok">✓ @{username.trim()} está disponible</p>
            )}
            {usernameState === 'taken' && (
              <p className="field__hint field__hint--err">✗ @{username.trim()} ya está en uso</p>
            )}
          </div>
        )}

        <Input
          id="auth-email"
          label="Email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="email"
          placeholder="tu@correo.com"
        />

        <div>
          <Input
            id="auth-password"
            label="Contraseña"
            type={showPass ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
            autoComplete={isLogin ? 'current-password' : 'new-password'}
            placeholder="Mínimo 6 caracteres"
          />
          <div className="auth__pass-row">
            <label className="check small muted">
              <input type="checkbox" checked={showPass} onChange={(e) => setShowPass(e.target.checked)} />
              Mostrar contraseña
            </label>
            {isLogin && (
              <button type="button" className="auth__link-btn" onClick={() => setForgotMode(true)}>
                ¿Olvidaste tu contraseña?
              </button>
            )}
          </div>
        </div>

        {!isLogin && (
          <Input
            id="auth-password-confirm"
            label="Repetir contraseña"
            type={showPass ? 'text' : 'password'}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            minLength={6}
            autoComplete="new-password"
            placeholder="Vuelve a escribir tu contraseña"
          />
        )}

        {notice && <div className="auth__notice auth__notice--ok">{notice}</div>}
        {error && <p className="error">{error}</p>}

        {showResendInLogin && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            loading={resending}
            onClick={() => handleResend(email)}
          >
            Reenviar correo de confirmación
          </Button>
        )}

        <Button id="auth-submit" type="submit" loading={loading} className="btn--block">
          {isLogin ? 'Entrar' : 'Crear mi cuenta'}
        </Button>

        <p className="muted small center">
          {isLogin ? (
            <>
              ¿No tienes cuenta? <Link id="auth-switch" to="/register">Regístrate gratis</Link>
            </>
          ) : (
            <>
              ¿Ya tienes cuenta? <Link id="auth-switch" to="/login">Inicia sesión</Link>
            </>
          )}
        </p>
      </form>
    </div>
  );
}
