import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { STATES, stateColor } from '../states.js';

const wkLabel = (iso) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
};

// Estatísticas de produção: concluídos por semana e por equipa, tempo médio
// até entrega, taxa de NOK e distribuição por estado.
export default function Stats() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.getStats().then(setData).catch((e) => setError(e.message));
  }, []);

  if (error) return <p className="p-4 text-sm text-red-600">{error}</p>;
  if (!data) return <p className="p-4 text-sm text-slate-500">A carregar…</p>;

  const { weeks, teams, nok, cycle, estados } = data;
  const maxWeek = Math.max(1, ...weeks.map((w) => w.n));
  const maxTeam = Math.max(1, ...teams.map((t) => t.n));
  const nokRate = nok.total ? ((nok.nok / nok.total) * 100).toFixed(0) : null;
  const totalAtivos = estados.reduce((s, e) => s + e.n, 0);
  const stateLabel = (code) => STATES.find((s) => s.code === code)?.label || code;

  return (
    <div className="mx-auto max-w-4xl p-4 space-y-4">
      <div className="flex items-center gap-2">
        <button onClick={() => navigate('/dashboard')} className="rounded-lg border border-slate-300 px-2 py-1 text-sm hover:bg-slate-50">← Dashboard</button>
        <h1 className="text-lg font-bold text-slate-800">📊 Estatísticas de produção</h1>
      </div>

      {/* Cartões-resumo */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
          <div className="text-xs font-medium text-emerald-700">Concluídos (FEITO) — últimos 30 dias</div>
          <div className="text-2xl font-bold text-emerald-900">{teams.reduce((s, t) => s + t.n, 0)}</div>
        </div>
        <div className="rounded-xl border border-sky-200 bg-sky-50 p-3">
          <div className="text-xs font-medium text-sky-700">Tempo médio até entrega (90 dias)</div>
          <div className="text-2xl font-bold text-sky-900">{cycle.avg_days != null ? `${cycle.avg_days} dias` : '—'}</div>
          <div className="text-xs text-sky-700">{cycle.n} trabalho{cycle.n !== 1 ? 's' : ''} entregues</div>
        </div>
        <div className={`rounded-xl border p-3 ${nokRate > 15 ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-white'}`}>
          <div className="text-xs font-medium text-slate-500">Taxa de NOK (90 dias)</div>
          <div className={`text-2xl font-bold ${nokRate > 15 ? 'text-red-700' : 'text-slate-800'}`}>{nokRate != null ? `${nokRate}%` : '—'}</div>
          <div className="text-xs text-slate-500">{nok.nok} NOK em {nok.total} retornos</div>
        </div>
      </div>

      {/* Concluídos por semana */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-700 mb-3">Concluídos por semana (12 semanas)</h2>
        {weeks.length === 0 ? (
          <p className="text-sm text-slate-400">Ainda sem retornos concluídos.</p>
        ) : (
          <div className="flex items-end gap-1.5 h-32">
            {weeks.map((w) => (
              <div key={w.week} className="flex-1 flex flex-col items-center justify-end gap-1" title={`Semana de ${w.week}: ${w.n}`}>
                <span className="text-xs font-medium text-slate-600">{w.n}</span>
                <div className="w-full rounded-t bg-emerald-500" style={{ height: `${(w.n / maxWeek) * 100}%`, minHeight: 4 }} />
                <span className="text-[10px] text-slate-400">{wkLabel(w.week)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {/* Por equipa */}
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-700 mb-2">Concluídos por equipa (30 dias)</h2>
          {teams.length === 0 ? <p className="text-sm text-slate-400">Sem dados.</p> : teams.map((t) => (
            <div key={t.team} className="flex items-center gap-2 text-xs mb-1.5">
              <span className="w-28 truncate text-slate-600">{t.team}</span>
              <div className="flex-1 h-2.5 rounded bg-slate-100 overflow-hidden">
                <div className="h-full bg-sky-500" style={{ width: `${(t.n / maxTeam) * 100}%` }} />
              </div>
              <span className="w-6 text-right font-semibold text-slate-700">{t.n}</span>
            </div>
          ))}
        </div>

        {/* Distribuição por estado */}
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-700 mb-2">Trabalhos por estado ({totalAtivos})</h2>
          {estados.map((e) => (
            <div key={e.estado} className="flex items-center gap-2 text-xs mb-1.5">
              <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: stateColor(e.estado) }} />
              <span className="w-36 truncate text-slate-600">{stateLabel(e.estado)}</span>
              <div className="flex-1 h-2.5 rounded bg-slate-100 overflow-hidden">
                <div className="h-full" style={{ width: `${(e.n / totalAtivos) * 100}%`, background: stateColor(e.estado) }} />
              </div>
              <span className="w-6 text-right font-semibold text-slate-700">{e.n}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
