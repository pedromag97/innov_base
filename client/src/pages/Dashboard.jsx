import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { STATES, stateColor } from '../states.js';
import MapView from '../components/LazyMapView.jsx';
import StateBadge from '../components/StateBadge.jsx';
import CountryFlag from '../components/CountryFlag.jsx';
import Countdown from '../components/Countdown.jsx';
import TypeBadge, { TYPE_LEGEND } from '../components/TypeBadge.jsx';
import { fmtDate } from '../format.js';

export default function Dashboard() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isManager = user && (user.role === 'ADMIN' || user.role === 'GERENTE');
  const [works, setWorks] = useState([]);
  const [teams, setTeams] = useState([]);
  const [departments, setDepartments] = useState([]);
  // Filtros persistidos: ficam guardados no browser entre visitas.
  const FILTERS_KEY = 'fc_dash_filters';
  const [filters, setFilters] = useState(() => {
    const base = { estado: '', team_id: '', department_id: '', q: '' };
    try { return { ...base, ...JSON.parse(localStorage.getItem(FILTERS_KEY) || '{}') }; }
    catch { return base; }
  });
  useEffect(() => { localStorage.setItem(FILTERS_KEY, JSON.stringify(filters)); }, [filters]);
  const temFiltros = Object.values(filters).some(Boolean);
  const limparFiltros = () => setFilters({ estado: '', team_id: '', department_id: '', q: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState('');
  const [nokCount, setNokCount] = useState(0);
  const [gcCount, setGcCount] = useState(0);
  const [collapsed, setCollapsed] = useState(() => new Set()); // zonas minimizadas (por chave de grupo)
  const toggleGroup = (key) => setCollapsed((prev) => {
    const next = new Set(prev);
    next.has(key) ? next.delete(key) : next.add(key);
    return next;
  });

  useEffect(() => { api.listTeams().then((d) => setTeams(d.teams)).catch(() => {}); }, []);
  useEffect(() => { api.listDepartments().then((d) => setDepartments(d.departments)).catch(() => {}); }, []);
  useEffect(() => { api.listWorks({ estado: 'NOK' }).then((d) => setNokCount(d.works.length)).catch(() => {}); }, []);
  useEffect(() => { api.listWorks({ estado: 'PENDENTE', pendente_motivo: 'GC_CRVT_ENVIADO' }).then((d) => setGcCount(d.works.length)).catch(() => {}); }, []);

  useEffect(() => {
    setLoading(true);
    api.listWorks({ ...filters, active: 1 })
      .then((d) => { setWorks(d.works); setError(''); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [filters]);

  const points = useMemo(
    () => works.filter((w) => w.visivel_terreno !== false).map((w) => ({
      id: w.id, lat: w.lat, lng: w.lng, estado: w.estado, tipo: w.tipo_trabalho,
      title: `${w.id_ordem} — ${w.denominacao}`,
      subtitle: [w.commune || w.zona, w.tipo_trabalho].filter(Boolean).join(' · '),
    })),
    [works]
  );

  // Os mais urgentes: trabalhos ativos com prazo, ordenados pelo fecho mais próximo.
  const urgentes = useMemo(() => works
    .filter((w) => w.data_limite)
    .sort((a, b) => new Date(a.data_limite) - new Date(b.data_limite))
    .slice(0, 5), [works]);

  // Dentro de cada departamento, os trabalhos agrupam-se por tipo (sem misturas).
  const byTipo = (items) => {
    const g = new Map();
    for (const w of items) {
      const k = w.tipo_trabalho || '';
      if (!g.has(k)) g.set(k, []);
      g.get(k).push(w);
    }
    return [...g.entries()].sort((a, b) => (a[0] || 'zzzz').localeCompare(b[0] || 'zzzz'));
  };

  // Agrupa os trabalhos por país + zona/departamento (cada zona/país numa tabela).
  const grouped = useMemo(() => {
    const g = new Map();
    for (const w of works) {
      const zonaLabel = w.department_name ? `${w.department_name}${w.zona ? ` · ${w.zona}` : ''}` : (w.zona || 'Sem zona');
      const key = `${w.country || ''}|${zonaLabel}`;
      if (!g.has(key)) g.set(key, { country: w.country, label: zonaLabel, items: [] });
      g.get(key).items.push(w);
    }
    return [...g.values()].sort((a, b) => (a.country || '').localeCompare(b.country || '') || a.label.localeCompare(b.label));
  }, [works]);

  async function doExport(fmt) {
    setExporting(fmt);
    try {
      await api.downloadExport(fmt, filters);
    } catch (e) {
      setError(e.message);
    } finally {
      setExporting('');
    }
  }

  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));

  // Equipas elegíveis para um trabalho: só as do departamento dele
  // (sem departamento -> só equipas sem departamento).
  const teamsFor = (w) => teams.filter((t) =>
    w.department_id ? String(t.department_id) === String(w.department_id) : !t.department_id);

  // Atribui/retira a equipa diretamente da linha (otimista + persiste).
  async function assignTeam(w, teamId) {
    const team_id = teamId || null;
    const team_name = teams.find((t) => String(t.id) === String(teamId))?.name || null;
    setWorks((ws) => ws.map((x) => (x.id === w.id ? { ...x, team_id, team_name } : x)));
    try { await api.updateWork(w.id, { team_id }); }
    catch (e) { setError(e.message); }
  }

  // minmax(0,…) + min-w-0: sem isto, conteúdo comprido (títulos, tarefas)
  // estica a grid para lá do ecrã no telemóvel — o truncate nunca atuava.
  return (
    <div className="mx-auto max-w-7xl p-4 grid gap-4 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
      {/* Mapa — coluna lateral mais pequena e fixa (secundário). Altura limitada
          ao ecrã com scroll próprio: assim é a lista de trabalhos que define a
          altura da página e não sobra um vazio enorme quando ela é curta. */}
      <section className="order-2 min-w-0">
        <div className="lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto lg:pr-1">
          <div className="rounded-xl overflow-hidden border border-slate-200 shadow-sm h-[38vh] lg:h-[56vh] bg-white">
            <MapView points={points} onPointClick={(p) => navigate(`/trabalhos/${p.id}/editar`)} />
          </div>
          <Legend />
          {/* Prazos mais apertados — abaixo da legenda. */}
          {urgentes.length > 0 && (
            <div className="rounded-xl border border-red-200 bg-white mt-3 overflow-hidden shadow-sm">
              <div className="bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 border-b border-red-200">
                ⏰ Mais urgentes
              </div>
              <div className="divide-y divide-slate-100">
                {urgentes.map((w) => (
                  <button key={w.id} onClick={() => navigate(`/trabalhos/${w.id}/editar`)}
                    className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center gap-2">
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-medium text-slate-700 truncate">{w.id_ordem}</span>
                      <span className="block text-[10px] text-slate-400">
                        {[w.department_name || w.zona, w.team_name || 'sem equipa'].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <Countdown date={w.data_limite} className="shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}


        </div>
      </section>

      {/* Listagem — coluna principal (mais espaço) */}
      <aside className="order-1 min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-y-2">
          <h1 className="text-lg font-bold text-slate-800">Trabalhos ({works.length})</h1>
          <div className="flex items-center gap-2">
            {isManager && (
              <button
                onClick={() => navigate('/estatisticas')}
                className="rounded-lg border border-slate-300 text-slate-700 px-3 py-1.5 text-sm font-medium hover:bg-slate-50"
                title="Estatísticas de produção"
              >
                📊
              </button>
            )}
            <button
              onClick={() => navigate('/gc-crvt')}
              className="rounded-lg border border-sky-300 text-sky-700 px-3 py-1.5 text-sm font-medium hover:bg-sky-50 inline-flex items-center gap-1"
              title="Pendentes com GC - CRVT Enviado"
            >
              GC/CRVT
              {gcCount > 0 && <span className="rounded-full bg-sky-600 text-white text-xs px-1.5 leading-5 min-w-5 text-center">{gcCount}</span>}
            </button>
            <button
              onClick={() => navigate('/nok')}
              className="rounded-lg border border-red-300 text-red-700 px-3 py-1.5 text-sm font-medium hover:bg-red-50 inline-flex items-center gap-1"
            >
              NOK
              {nokCount > 0 && <span className="rounded-full bg-red-600 text-white text-xs px-1.5 leading-5 min-w-5 text-center">{nokCount}</span>}
            </button>
            <button
              onClick={() => navigate('/trabalhos/novo')}
              className="rounded-lg bg-brand text-white px-3 py-1.5 text-sm font-medium hover:bg-brand-dark"
            >
              + Novo
            </button>
          </div>
        </div>

        {/* Filtros — procura livre (ID, denominação, PM, commune, tipo, CDT, zona) + essenciais */}
        <div className="space-y-2">
          <div className="flex gap-2">
            <input placeholder="Procurar (ID, PM, commune, tipo, CDT…)" value={filters.q} onChange={set('q')}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            {temFiltros && (
              <button onClick={limparFiltros} title="Limpar todos os filtros"
                className="shrink-0 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 px-3 py-1.5 text-sm hover:bg-amber-100">
                ✕ limpar
              </button>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <select value={filters.estado} onChange={set('estado')} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
              <option value="">Estado</option>
              {STATES.filter((s) => !['FEITO', 'ENTREGUE', 'NOK'].includes(s.code)).map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}
            </select>
            <select value={filters.team_id} onChange={set('team_id')} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
              <option value="">Equipa</option>
              {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <select value={filters.department_id} onChange={set('department_id')} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
              <option value="">Departamento</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.country})</option>)}
            </select>
          </div>
        </div>

        {/* Export */}
        <div className="flex gap-2">
          <button onClick={() => doExport('kml')} disabled={!!exporting}
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-50">
            {exporting === 'kml' ? 'A exportar…' : 'Exportar KML'}
          </button>
          <button onClick={() => doExport('kmz')} disabled={!!exporting}
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-50">
            {exporting === 'kmz' ? 'A exportar…' : 'Exportar KMZ'}
          </button>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        {/* Lista agrupada por departamento — cada departamento na sua caixa */}
        <div className="max-h-[72vh] overflow-auto space-y-3 pr-0.5">
          {loading ? (
            <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">A carregar…</p>
          ) : works.length === 0 ? (
            <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">Sem trabalhos para estes filtros.</p>
          ) : grouped.map(({ country, label, items }) => {
              const gkey = `${country}|${label}`;
              const isCollapsed = collapsed.has(gkey);
              return (
              <div key={gkey} className="rounded-xl border border-slate-300 bg-white overflow-hidden shadow-sm">
                <button type="button" onClick={() => toggleGroup(gkey)}
                  className="sticky top-0 z-[1] w-full flex items-center gap-2 bg-slate-200/90 px-3 py-2 text-sm font-semibold text-slate-700 border-b border-slate-300 hover:bg-slate-300/80">
                  <span className="text-slate-500 w-3 text-center">{isCollapsed ? '▸' : '▾'}</span>
                  <CountryFlag country={country} />
                  <span>{label}</span>
                  <span className="text-slate-500 font-normal">({items.length})</span>
                </button>
                {!isCollapsed && (
                <div>
                  {byTipo(items).map(([tipo, tItems], ti) => (
                  <div key={tipo || 'sem-tipo'} className={ti > 0 ? 'border-t-4 border-slate-200/80' : ''}>
                    <div className="divide-y divide-slate-100">
                    {tItems.map((w) => (
                    <div key={w.id} onClick={() => navigate(`/trabalhos/${w.id}/editar`)} role="button" tabIndex={0}
                      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && navigate(`/trabalhos/${w.id}/editar`)}
                      className="w-full text-left p-3 hover:bg-slate-50 flex items-start justify-between gap-2 cursor-pointer">
                      <span className="min-w-0">
                        <span className="block font-medium text-slate-800 break-words">{w.id_ordem}</span>
                        <span className="flex items-center gap-2 flex-wrap mt-0.5">
                          <TypeBadge tipo={w.tipo_trabalho} />
                          {w.estado === 'RDV_AGENDADO' && w.rdv_data && (
                            <span className="rounded bg-purple-600 text-white text-[11px] font-bold px-2 py-0.5">
                              📅 Agendado {fmtDate(w.rdv_data)}
                            </span>
                          )}
                          {w.data_limite && <Countdown date={w.data_limite} />}
                          {w.visivel_terreno === false && (
                            <span className="rounded bg-slate-200 text-slate-600 text-[10px] font-semibold px-1.5 py-0.5" title="Não visível no mapa nem para a equipa de terreno">
                              🚫 oculto do terreno
                            </span>
                          )}
                          {/* Atribuição de equipa na própria linha — só equipas do departamento. */}
                          <select value={w.team_id || ''} title="Atribuir equipa (só as deste departamento)"
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => { e.stopPropagation(); assignTeam(w, e.target.value); }}
                            className={`rounded text-[10px] font-semibold px-1 py-0.5 border-0 cursor-pointer appearance-auto ${
                              w.team_id ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800'}`}>
                            <option value="">⚠ Sem equipa</option>
                            {teamsFor(w).map((t) => <option key={t.id} value={t.id}>👷 {t.name}</option>)}
                          </select>
                          <span className="text-xs text-slate-400 min-w-0 break-words">
                            {[w.commune || w.zona, w.cdt && `Resp.: ${w.cdt}`].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        {w.tarefas && (
                          <span className="block text-xs text-slate-500 break-words mt-0.5">
                            🛠️ {w.tarefas}
                          </span>
                        )}
                      </span>
                      <span className="flex flex-col items-end gap-1.5 shrink-0">
                        <StateBadge code={w.estado} motivo={w.pendente_motivo} />
                        <span className="flex items-center gap-1 text-[10px] text-slate-400">
                          {w.zona}<CountryFlag country={w.country} />
                        </span>
                      </span>
                    </div>
                    ))}
                    </div>
                  </div>
                  ))}
                </div>
                )}
              </div>
              );
            })}
        </div>
      </aside>
    </div>
  );
}

function Legend() {
  // Semi-escondida: só o rótulo é visível; expande ao passar o rato
  // (ou ao tocar, no telemóvel).
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2 group relative">
      <button type="button" onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-600">
        <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-slate-300 text-[10px]">?</span>
        Legenda do mapa
      </button>
      <div className={`${open ? 'block' : 'hidden'} group-hover:block mt-1 rounded-lg border border-slate-200 bg-white/95 shadow-sm p-2.5 space-y-1.5`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Fundo = estado</span>
        {STATES.map((s) => (
          <span key={s.code} className="inline-flex items-center gap-1 text-xs text-slate-600">
            <span className="h-3 w-3 rounded-full" style={{ background: stateColor(s.code) }} />
            {s.label}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Rebordo = tipo</span>
        {TYPE_LEGEND.map((t) => (
          <span key={t.label} className="inline-flex items-center gap-1 text-xs text-slate-600">
            <span className="h-3 w-3 rounded-full bg-white" style={{ border: `3px solid ${t.hex}` }} />
            {t.label}
          </span>
        ))}
      </div>
      </div>
    </div>
  );
}
