import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { errorMessage } from '../services/api';
import Input from '../components/common/Input';
import Button from '../components/common/Button';

export default function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || '/';
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const isLogin = mode === 'login';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (isLogin) await login(email, password);
      else await register(username, email, password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth">
      <div className="auth__glow" aria-hidden />
      <form className="auth__card glass" onSubmit={submit}>
        <h1>{isLogin ? 'Bienvenido de nuevo' : 'Crea tu cuenta'}</h1>
        <p className="muted">{isLogin ? 'Tu diario musical te espera.' : 'Registra, puntúa y descubre música.'}</p>
        {!isLogin && (
          <Input id="auth-username" label="Nombre de usuario" value={username} onChange={(e) => setUsername(e.target.value)} required minLength={3} autoComplete="username" />
        )}
        <Input id="auth-email" label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        <Input id="auth-password" label="Contraseña" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} autoComplete={isLogin ? 'current-password' : 'new-password'} />
        {error && <p className="error">{error}</p>}
        <Button id="auth-submit" type="submit" loading={loading} className="btn--block">{isLogin ? 'Entrar' : 'Registrarme'}</Button>
        <p className="muted small center">
          {isLogin ? <>¿No tienes cuenta? <Link id="auth-switch" to="/register">Regístrate</Link></> : <>¿Ya tienes cuenta? <Link id="auth-switch" to="/login">Inicia sesión</Link></>}
        </p>
      </form>
    </div>
  );
}
