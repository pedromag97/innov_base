import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { BRAND } from '../brand.js';

export default function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (user) navigate('/', { replace: true });
  }, [user, navigate]);

  async function onSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message || 'Falha no login');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-900 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-xl">
        <div className="text-center">
          <div className="mx-auto mb-4 h-16 w-16 rounded-xl bg-ink flex items-center justify-center">
            <svg viewBox="0 0 64 64" className="h-10 w-10" aria-hidden="true">
              <path d="M14 8 H54 V22 H28 V32 H14 Z" fill="#72aec9"/>
              <path d="M54 26 V56 H14 V42 H40 V26 Z" fill="#72aec9"/>
            </svg>
          </div>
          <h1 className="text-xl font-bold text-slate-800">{BRAND.name}</h1>
          {BRAND.tagline && <p className="text-xs tracking-widest text-brand font-semibold">{BRAND.tagline}</p>}
          <p className="mt-1 text-sm text-slate-500">{BRAND.subtitle}</p>
        </div>

        <form onSubmit={onSubmit} className="mt-6 space-y-3">
          <label className="block">
            <span className="block text-xs font-medium text-slate-500 mb-1">Email</span>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
              autoComplete="username" placeholder="nome@empresa.pt"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand" />
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-slate-500 mb-1">Palavra-passe</span>
            <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password" placeholder="••••••••"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand" />
          </label>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <button type="submit" disabled={submitting}
            className="w-full rounded-lg bg-brand text-white py-2.5 font-medium hover:bg-brand-dark disabled:opacity-50">
            {submitting ? 'A entrar…' : 'Entrar'}
          </button>
        </form>


        <p className="mt-6 text-center text-xs text-slate-400">
          Acesso restrito. A tua conta é criada pelo administrador.
        </p>
      </div>
    </div>
  );
}
