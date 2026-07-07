import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { STATES } from '../states.js';
import { listReturns, flushOutbox, retryReturn, OUTBOX_CHANGED } from '../lib/outbox.js';
import MapView from '../components/LazyMapView.jsx';
import StateBadge from '../components/StateBadge.jsx';
import CountryFlag from '../components/CountryFlag.jsx';

// Vista da equipa de terreno: mapa read-only + lista dos trabalhos atribuídos.
export default function FieldList() {
  const navigate = useNavigate();
  const [works, setWorks] = useState([]);
  const [estado, setEstado] = useState('');
  const [view, setView] = useState('mapa'); // 'mapa' | 'lista'
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [outbox, setOutbox] = useState([]);   // retornos por enviar (fila offline)

  useEffect(() => {
    setLoading(true);
    api.listWorks(estado ? { estado } : {})
      .then((d) => { setWorks(d.works); setError(''); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [estado]);

  // Fila offline de retornos: mostra os que estão por enviar, com estado.
  useEffect(() => {
    const refresh = () => listReturns().then(setOutbox).catch(() => {});
    refresh();
    window.addEventListener(OUTBOX_CHANGED, refresh);
    return () => window.removeEventListener(OUTBOX_CHANGED, refresh);
  }, []);

  const points = useMemo(
    () => works.map((w) => ({
      id: w.id, lat: w.lat, lng: w.lng, estado: w.estado, tipo: w.tipo_trabalho,
      title: `${w.id_ordem} — ${w.denominacao}`,
      subtitle: w.zona,
    })),
    [works]
  );

  return (
    <div className="flex flex-col h-[calc(100vh-3.5rem)]">
      {/* Retornos por enviar (fila offline): visível para a equipa não ficar
          sem saber se algo ficou por subir. */}
      {outbox.length > 0 && (
        <div className="bg-amber-50 border-b border-amber-200 p-2">
          <div className="flex items-center gap-2 mb-1.5">
            <span className="text-xs font-semibold text-amber-900">⏳ {outbox.length} retorno(s) por enviar</span>
            <button onClick={() => flushOutbox()}
              className="ml-auto rounded-lg bg-amber-600 text-white px-3 py-1 text-xs font-medium hover:bg-amber-700">
              Tentar enviar agora
            </button>
          </div>
          <ul className="space-y-1 max-h-40 overflow-auto">
            {outbox.map((r) => (
              <li key={r.uuid} className="flex items-center gap-2 rounded-lg bg-white border border-amber-200 px-2 py-1.5 text-xs">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-slate-700 truncate">{r.workLabel || `Trabalho ${r.workId}`}</span>
                  <span className="block text-slate-400">
                    {r.files?.length ? `${r.files.length} ficheiro(s) · ` : ''}{r.fields?.new_estado}
                    {r.failed && <span className="text-red-600"> · ⚠ falhou</span>}
                  </span>
                </span>
                {r.failed
                  ? <button onClick={() => retryReturn(r.uuid)}
                      className="shrink-0 rounded border border-amber-400 text-amber-700 px-2 py-1 hover:bg-amber-50">Repetir</button>
                  : <span className="shrink-0 text-amber-500">a aguardar rede…</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Barra de controlo */}
      <div className="flex items-center gap-2 p-2 bg-white border-b border-slate-200">
        <select value={estado} onChange={(e) => setEstado(e.target.value)}
          className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm flex-1">
          <option value="">Todos os meus trabalhos</option>
          {STATES.filter((s) => ['A_FAZER', 'RDV_AGENDADO', 'RETORNO_INCOMPLETO'].includes(s.code)).map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}
        </select>
        <div className="flex rounded-lg border border-slate-300 overflow-hidden text-sm">
          <button onClick={() => setView('mapa')} className={`px-3 py-1.5 ${view === 'mapa' ? 'bg-brand text-white' : 'bg-white'}`}>Mapa</button>
          <button onClick={() => setView('lista')} className={`px-3 py-1.5 ${view === 'lista' ? 'bg-brand text-white' : 'bg-white'}`}>Lista</button>
        </div>
      </div>

      {error && <p className="p-3 text-sm text-red-600">{error}</p>}

      {view === 'mapa' ? (
        <div className="flex-1 min-h-0">
          <MapView points={points} onPointClick={(p) => navigate(`/terreno/${p.id}`)} />
        </div>
      ) : (
        <div className="flex-1 overflow-auto divide-y divide-slate-100 bg-white">
          {loading ? <p className="p-4 text-sm text-slate-500">A carregar…</p>
            : works.length === 0 ? <p className="p-4 text-sm text-slate-500">Sem trabalhos atribuídos.</p>
            : works.map((w) => (
              <div key={w.id} onClick={() => navigate(`/terreno/${w.id}`)} role="button" tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && navigate(`/terreno/${w.id}`)}
                className="w-full text-left p-4 hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer">
                <span className="min-w-0">
                  <span className="block font-medium text-slate-800 break-words">{w.id_ordem}</span>
                  <span className="block text-sm text-slate-500">{w.denominacao}</span>
                  <span className="block text-xs text-slate-400">{w.zona}</span>
                </span>
                <span className="flex flex-col items-end gap-1.5 shrink-0">
                  <StateBadge code={w.estado} motivo={w.pendente_motivo} />
                  <span className="flex items-center gap-1 text-[10px] text-slate-400">{w.zona}<CountryFlag country={w.country} /></span>
                  {w.lat != null && w.lng != null && (
                    <a href={`https://www.google.com/maps/dir/?api=1&destination=${w.lat},${w.lng}`}
                      target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
                      className="rounded-lg bg-emerald-600 text-white px-3 py-1.5 text-xs font-medium hover:bg-emerald-700">
                      📍 Navegar
                    </a>
                  )}
                </span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
