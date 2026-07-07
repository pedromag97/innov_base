import { useEffect, useState } from 'react';
import { Outlet, Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { ROLE_LABELS } from '../roles.js';
import { api } from '../api.js';
import { countReturns, flushOutbox, OUTBOX_CHANGED } from '../lib/outbox.js';
import OfflineBanner from './OfflineBanner.jsx';
import { BRAND } from '../brand.js';

export default function Layout() {
  const { user, logout, canManage, isAdmin } = useAuth();
  const isManager = user && (user.role === 'ADMIN' || user.role === 'GERENTE');
  const navigate = useNavigate();
  const location = useLocation();
  const [pending, setPending] = useState(0);
  const [outbox, setOutbox] = useState(0);         // retornos por enviar (fila offline)
  const [menuOpen, setMenuOpen] = useState(false); // menu suspenso (mobile)

  // Contador de entregas pendentes (atualiza ao mudar de página ou ao entregar).
  useEffect(() => {
    if (!user || !canManage) return;
    const refresh = () => api.listDeliveries().then((d) => setPending(d.deliveries.length)).catch(() => {});
    refresh();
    window.addEventListener('fc-deliveries-changed', refresh);
    return () => window.removeEventListener('fc-deliveries-changed', refresh);
  }, [user, canManage, location.pathname]);

  // Fila offline de retornos: conta os pendentes e reenvia-os automaticamente —
  // ao arrancar, quando a rede volta, e periodicamente enquanto a app está aberta.
  useEffect(() => {
    if (!user) return;
    const refresh = () => countReturns().then(setOutbox).catch(() => {});
    refresh();
    window.addEventListener(OUTBOX_CHANGED, refresh);
    flushOutbox();
    const onOnline = () => flushOutbox();
    window.addEventListener('online', onOnline);
    const iv = setInterval(() => { if (navigator.onLine) flushOutbox(); }, 30000);
    return () => {
      window.removeEventListener(OUTBOX_CHANGED, refresh);
      window.removeEventListener('online', onOnline);
      clearInterval(iv);
    };
  }, [user]);

  // Fecha o menu ao navegar.
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  if (!user) return <Outlet />;

  const navItems = [
    canManage && { to: '/dashboard', label: 'Dashboard' },
    canManage && { to: '/entregas', label: 'Entregas', badge: pending },
    isManager && { to: '/faturacao', label: 'Faturação' },
    { to: '/terreno', label: 'Terreno' },
    isManager && { to: '/admin', label: 'Admin' },
  ].filter(Boolean);

  const Badge = ({ n }) => n > 0 && (
    <span className="rounded-full bg-amber-400 text-amber-900 text-xs px-1.5 leading-5 min-w-5 text-center">{n}</span>
  );

  return (
    <div className="min-h-full flex flex-col bg-slate-50">
      <OfflineBanner />
      <header className="bg-ink text-white shadow relative z-40">
        <div className="mx-auto max-w-7xl px-3 sm:px-4 h-14 flex items-center justify-between gap-2 min-w-0">
          <Link to="/" className="flex items-center gap-2 font-bold text-lg tracking-tight shrink-0">
            <svg viewBox="0 0 64 64" className="h-6 w-6" aria-hidden="true">
              <path d="M14 8 H54 V22 H28 V32 H14 Z" fill="#72aec9"/>
              <path d="M54 26 V56 H14 V42 H40 V26 Z" fill="#72aec9"/>
            </svg>
            <span>{BRAND.name}{BRAND.tagline && <span className="hidden md:inline text-brand-light font-normal"> · {BRAND.tagline}</span>}</span>
          </Link>

          <div className="flex items-center gap-2 min-w-0">
          {/* Retornos por enviar (fila offline). Tocar tenta enviar já. */}
          {outbox > 0 && (
            <button onClick={() => flushOutbox()} title="Retornos guardados por enviar — toca para tentar agora"
              className="shrink-0 inline-flex items-center gap-1 rounded-full bg-amber-400 text-amber-950 text-xs font-bold px-2.5 py-1 hover:bg-amber-300">
              ⏳ {outbox}<span className="hidden sm:inline"> por enviar</span>
            </button>
          )}

          {/* ≥ md: navegação inline como sempre */}
          <nav className="hidden md:flex items-center gap-4 text-sm min-w-0">
            {navItems.map((i) => (
              <Link key={i.to} to={i.to} className="hover:underline inline-flex items-center gap-1 whitespace-nowrap">
                {i.label}<Badge n={i.badge} />
              </Link>
            ))}
            <span className="hidden lg:inline opacity-80">
              {user.email} · {ROLE_LABELS[user.role]}
            </span>
            <button
              onClick={() => { logout(); navigate('/login'); }}
              className="shrink-0 rounded bg-white/15 hover:bg-white/25 px-3 py-1"
            >
              Sair
            </button>
          </nav>

          {/* < md: botão do menu suspenso */}
          <button
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Menu" aria-expanded={menuOpen}
            className="md:hidden relative shrink-0 rounded-lg p-2 text-xl leading-none hover:bg-white/10"
          >
            {menuOpen ? '✕' : '☰'}
            {!menuOpen && pending > 0 && (
              <span className="absolute -top-0.5 -right-0.5 h-4 min-w-4 rounded-full bg-amber-400 text-amber-900 text-[10px] font-bold leading-4 px-1 text-center">
                {pending}
              </span>
            )}
          </button>
          </div>
        </div>

        {/* Menu suspenso (mobile) */}
        {menuOpen && (
          <nav className="md:hidden absolute inset-x-0 top-full bg-ink-dark shadow-lg border-t border-white/10">
            {navItems.map((i) => (
              <Link key={i.to} to={i.to}
                className={`flex items-center gap-2 px-4 py-3 text-sm border-b border-white/10 hover:bg-white/10 ${
                  location.pathname.startsWith(i.to) ? 'bg-white/10 font-semibold' : ''}`}>
                {i.label}<Badge n={i.badge} />
              </Link>
            ))}
            <div className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
              <span className="opacity-80 truncate">{user.email} · {ROLE_LABELS[user.role]}</span>
              <button
                onClick={() => { logout(); navigate('/login'); }}
                className="shrink-0 rounded bg-white/15 hover:bg-white/25 px-3 py-1"
              >
                Sair
              </button>
            </div>
          </nav>
        )}
      </header>
      <main className="flex-1 min-h-0">
        <Outlet />
      </main>
    </div>
  );
}
