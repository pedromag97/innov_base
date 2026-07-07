import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useCountries } from '../hooks/useCountries.js';

const eur = (n) => new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR' }).format(Number(n) || 0);

// Valor aceita número ("120,50") ou fórmula estilo Excel ("=100+2*50-10").
// Só dígitos e operadores + - * / ( ) — sem letras, sem acesso a nada.
// Devolve o número arredondado a cêntimos, null se vazio, undefined se inválido.
function parseValor(raw) {
  const s = String(raw ?? '').trim();
  if (s === '') return null;
  const expr = (s.startsWith('=') ? s.slice(1) : s).replace(/,/g, '.').replace(/\s+/g, '');
  if (!/^[0-9+\-*/().]+$/.test(expr)) return undefined;
  try {
    const v = Function(`"use strict"; return (${expr})`)();
    return Number.isFinite(v) ? Math.round(v * 100) / 100 : undefined;
  } catch { return undefined; }
}
const mesLabel = (m) => {
  if (!m) return '';
  const [y, mo] = m.split('-');
  const nomes = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  return `${nomes[Number(mo) - 1]} ${y}`;
};
const thisMonth = () => new Date().toISOString().slice(0, 7);

// Faturação com fecho mensal: entregues "por faturar" (com checkbox para fechar
// no mês) separados dos já faturados (agrupados por mês, com export Excel).
export default function Billing() {
  const navigate = useNavigate();
  const [works, setWorks] = useState([]);
  const [stats, setStats] = useState(null);
  const [departments, setDepartments] = useState([]);
  const countries = useCountries();
  const [filters, setFilters] = useState({ department_id: '', country: '' });
  const [selected, setSelected] = useState(() => new Set());
  const [mes, setMes] = useState(thisMonth());
  const [openMonths, setOpenMonths] = useState(() => new Set()); // meses expandidos
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => { api.listDepartments().then((d) => setDepartments(d.departments)).catch(() => {}); }, []);

  function reload() {
    setLoading(true);
    api.getBilling(filters)
      .then((d) => { setWorks(d.works); setStats(d.stats || null); setError(''); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }
  useEffect(() => { reload(); setSelected(new Set()); }, [filters]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Dia à avença": formulário simples embutido (equipa + preço do dia + comentário).
  const hoje = new Date().toISOString().slice(0, 10);
  const [avOpen, setAvOpen] = useState(false);
  const [avForm, setAvForm] = useState({ department_id: '', team_id: '', data: hoje, valor: '', comentario: '' });
  const [avTeams, setAvTeams] = useState([]);
  const [avBusy, setAvBusy] = useState(false);
  useEffect(() => {
    if (!avForm.department_id) { setAvTeams([]); return; }
    api.listTeams(avForm.department_id).then((d) => setAvTeams(d.teams)).catch(() => setAvTeams([]));
  }, [avForm.department_id]);

  async function criarAvenca() {
    const valor = parseValor(avForm.valor);
    if (!avForm.department_id) { setError('Escolhe o departamento da avença.'); return; }
    if (!avForm.team_id) { setError('Escolhe a equipa.'); return; }
    if (valor == null || valor === undefined || valor <= 0) { setError('Indica o preço do dia (maior que 0).'); return; }
    if (!avForm.comentario.trim()) { setError('Escreve um comentário sobre o trabalho do dia.'); return; }
    setAvBusy(true); setError('');
    try {
      await api.createAvenca({ ...avForm, valor });
      setAvOpen(false);
      setAvForm({ department_id: '', team_id: '', data: hoje, valor: '', comentario: '' });
      reload();
    } catch (e) { setError(e.message); } finally { setAvBusy(false); }
  }

  // Atualiza um campo localmente + persiste (valor / attachement).
  function patch(id, body) {
    setWorks((ws) => ws.map((w) => (w.id === id ? { ...w, ...body } : w)));
    api.updateWork(id, body).catch((e) => setError(e.message));
  }

  const open = useMemo(() => works.filter((w) => !w.faturado_mes), [works]);
  const billedByMonth = useMemo(() => {
    const g = new Map();
    for (const w of works) {
      if (!w.faturado_mes) continue;
      if (!g.has(w.faturado_mes)) g.set(w.faturado_mes, []);
      g.get(w.faturado_mes).push(w);
    }
    return [...g.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [works]);

  // Nome do departamento de um trabalho (para agrupar as listas).
  const deptName = (w) => w.department_name
    || departments.find((d) => String(d.id) === String(w.department_id))?.name
    || (w.country === 'PT' ? 'Portugal' : 'Sem departamento');
  const groupByDept = (list) => {
    const g = new Map();
    for (const w of list) {
      const k = deptName(w);
      if (!g.has(k)) g.set(k, []);
      g.get(k).push(w);
    }
    // Dentro de cada departamento: ordem de entrega (mais antigo primeiro).
    for (const arr of g.values()) {
      arr.sort((x, y) => new Date(x.delivered_at || '2100-01-01') - new Date(y.delivered_at || '2100-01-01'));
    }
    return [...g.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  };
  const openByDept = useMemo(() => groupByDept(open), [open, departments]); // eslint-disable-line react-hooks/exhaustive-deps

  const selTotal = useMemo(() => open.filter((w) => selected.has(w.id)).reduce((s, w) => s + (Number(w.valor) || 0), 0), [open, selected]);

  function toggle(id) {
    setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }
  function toggleAll() {
    setSelected((s) => (s.size === open.length ? new Set() : new Set(open.map((w) => w.id))));
  }
  // Seleciona/desseleciona todos os trabalhos de um departamento.
  function toggleDept(list) {
    setSelected((s) => {
      const n = new Set(s);
      const all = list.every((w) => n.has(w.id));
      list.forEach((w) => (all ? n.delete(w.id) : n.add(w.id)));
      return n;
    });
  }

  async function fecharMes() {
    const ids = [...selected];
    if (!ids.length) return;
    if (!confirm(`Fechar ${ids.length} trabalho${ids.length !== 1 ? 's' : ''} (${eur(selTotal)}) no mês ${mesLabel(mes)}?`)) return;
    setBusy(true);
    try { await api.closeBillingMonth(ids, mes); setSelected(new Set()); reload(); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  async function reabrir(w) {
    if (!confirm(`Reabrir "${w.id_ordem}"? Sai de ${mesLabel(w.faturado_mes)} e volta a "Por faturar".`)) return;
    setBusy(true);
    try { await api.reopenBilling([w.id]); reload(); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  async function exportar(mesFiltro) {
    setBusy(true);
    try {
      const blob = await api.exportBilling({ ...filters, ...(mesFiltro ? { mes: mesFiltro } : {}) });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = mesFiltro ? `faturacao-${mesFiltro}.xlsx` : 'faturacao.xlsx';
      a.click();
      // 2 min: dá folga a downloads lentos antes de libertar o blob.
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  function toggleMonth(m) {
    setOpenMonths((s) => { const n = new Set(s); n.has(m) ? n.delete(m) : n.add(m); return n; });
  }

  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));
  const maxMesValor = Math.max(1, ...(stats?.months || []).map((m) => m.valor));

  return (
    <div className="mx-auto max-w-5xl p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-bold text-slate-800">Faturação</h1>
        <button onClick={() => { setAvOpen((v) => !v); setError(''); }}
          className="rounded-lg bg-brand text-white px-3 py-1.5 text-sm font-medium hover:bg-brand-dark">
          {avOpen ? 'Fechar' : '+ Dia à avença'}
        </button>
        <div className="ml-auto flex gap-2">
          <select value={filters.department_id} onChange={set('department_id')} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
            <option value="">Todos os departamentos</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <select value={filters.country} onChange={set('country')} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
            <option value="">Todos os países</option>
            {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select>
        </div>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {/* Novo dia à avença: só equipa + preço do dia + comentário. Entra direto
          em "por faturar" (não passa pelo dashboard nem pelo terreno). */}
      {avOpen && (
        <div className="rounded-xl border border-brand/40 bg-sky-50 p-4 space-y-3">
          <div className="text-sm font-semibold text-slate-700">Novo dia à avença</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="block text-xs font-medium text-slate-500 mb-1">Departamento *</span>
              <select value={avForm.department_id} onChange={(e) => setAvForm((f) => ({ ...f, department_id: e.target.value, team_id: '' }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                <option value="">— escolher —</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-slate-500 mb-1">Equipa *</span>
              <select value={avForm.team_id} onChange={(e) => setAvForm((f) => ({ ...f, team_id: e.target.value }))}
                disabled={!avForm.department_id}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100">
                <option value="">{avForm.department_id ? '— escolher —' : 'escolhe o departamento primeiro'}</option>
                {avTeams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-slate-500 mb-1">Data</span>
              <input type="date" value={avForm.data} onChange={(e) => setAvForm((f) => ({ ...f, data: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-slate-500 mb-1">Preço do dia (€) *</span>
              <input type="text" inputMode="decimal" value={avForm.valor} onChange={(e) => setAvForm((f) => ({ ...f, valor: e.target.value }))}
                placeholder="ex.: 350" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </label>
          </div>
          <label className="block">
            <span className="block text-xs font-medium text-slate-500 mb-1">Comentário — trabalho feito no dia *</span>
            <textarea value={avForm.comentario} onChange={(e) => setAvForm((f) => ({ ...f, comentario: e.target.value }))} rows={2}
              placeholder="Ex.: apoio à equipa em tiragem no PM045, 2 PBO montados"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <div className="flex gap-2">
            <button onClick={criarAvenca} disabled={avBusy}
              className="rounded-lg bg-emerald-600 text-white px-4 py-2 text-sm font-medium hover:bg-emerald-700 disabled:opacity-40">
              {avBusy ? 'A criar…' : 'Criar (vai para “por faturar”)'}
            </button>
            <button onClick={() => setAvOpen(false)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-white">Cancelar</button>
          </div>
        </div>
      )}

      {/* Estatísticas */}
      {stats && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
            <div className="text-xs font-medium text-amber-700">Por faturar</div>
            <div className="text-xl font-bold text-amber-900">{eur(stats.open.valor)}</div>
            <div className="text-xs text-amber-700">{stats.open.count} trabalho{stats.open.count !== 1 ? 's' : ''}</div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <div className="text-xs font-medium text-emerald-700">Faturado (total)</div>
            <div className="text-xl font-bold text-emerald-900">{eur(stats.billed.valor)}</div>
            <div className="text-xs text-emerald-700">{stats.billed.count} trabalho{stats.billed.count !== 1 ? 's' : ''} · {stats.months.length} m{stats.months.length !== 1 ? 'eses' : 'ês'}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="text-xs font-medium text-slate-500 mb-1">Faturação por mês</div>
            {stats.months.length === 0 ? (
              <div className="text-xs text-slate-400">Ainda sem meses fechados.</div>
            ) : stats.months.slice(0, 4).map((m) => (
              <div key={m.mes} className="flex items-center gap-2 text-xs mb-1">
                <span className="w-14 text-slate-600">{mesLabel(m.mes)}</span>
                <div className="flex-1 h-2 rounded bg-slate-100 overflow-hidden">
                  <div className="h-full bg-emerald-500" style={{ width: `${(m.valor / maxMesValor) * 100}%` }} />
                </div>
                <span className="w-20 text-right font-medium text-slate-700">{eur(m.valor)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Estatísticas por departamento / equipa */}
      {stats && (stats.departments.length > 0 || stats.teams.length > 0) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {stats.departments.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-xs font-medium text-slate-500 mb-1">Faturado por departamento</div>
              {stats.departments.map((d) => (
                <div key={d.department} className="flex justify-between text-xs py-0.5">
                  <span className="text-slate-600">{d.department} <span className="text-slate-400">({d.count})</span></span>
                  <span className="font-medium text-slate-700">{eur(d.valor)}</span>
                </div>
              ))}
            </div>
          )}
          {stats.teams.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-xs font-medium text-slate-500 mb-1">Faturado por equipa</div>
              {stats.teams.slice(0, 6).map((t) => (
                <div key={t.team} className="flex justify-between text-xs py-0.5">
                  <span className="text-slate-600">{t.team} <span className="text-slate-400">({t.count})</span></span>
                  <span className="font-medium text-slate-700">{eur(t.valor)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">A carregar…</p>
      ) : (
        <>
          {/* ------ POR FATURAR (barra de fecho + uma caixa por departamento) ------ */}
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 flex flex-wrap items-center gap-2">
            <span className="font-semibold text-amber-900 text-sm">Por faturar</span>
            <span className="rounded-full bg-amber-200/70 text-amber-900 text-xs px-2 py-0.5">{open.length}</span>
            {open.length > 0 && (
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <button onClick={toggleAll} className="text-xs text-amber-800 underline">
                  {selected.size === open.length ? 'desmarcar tudo' : 'selecionar tudo'}
                </button>
                <span className="text-xs text-amber-800">{selected.size} selecionado{selected.size !== 1 ? 's' : ''} · {eur(selTotal)}</span>
                <input type="month" value={mes} onChange={(e) => setMes(e.target.value)}
                  className="rounded-lg border border-amber-300 px-2 py-1 text-sm bg-white" />
                <button onClick={fecharMes} disabled={busy || selected.size === 0}
                  className="rounded-lg bg-emerald-600 text-white px-3 py-1.5 text-sm font-medium hover:bg-emerald-700 disabled:opacity-40">
                  Fechar mês ({selected.size})
                </button>
              </div>
            )}
          </div>
          {open.length === 0 ? (
            <p className="rounded-xl border border-slate-200 bg-white p-5 text-center text-sm text-slate-400">Nada por faturar. 🎉</p>
          ) : openByDept.map(([dept, list]) => (
            <div key={dept} className="rounded-xl border border-amber-200 bg-white overflow-hidden">
              <div className="flex flex-wrap items-center gap-2 bg-amber-50 px-3 py-2 border-b border-amber-200">
                <input type="checkbox" checked={list.every((w) => selected.has(w.id))} onChange={() => toggleDept(list)}
                  className="h-4 w-4 accent-emerald-600" title={`Selecionar todos (${dept})`} />
                <span className="font-semibold text-amber-900 text-sm">{dept}</span>
                <span className="text-xs text-amber-700">{list.length} trabalho{list.length !== 1 ? 's' : ''}</span>
                <span className="ml-auto flex items-center gap-2">
                  {/* Soma dos trabalhos cujo attachement ainda não foi enviado. */}
                  {(() => {
                    const falta = list.filter((w) => !w.attachement_enviado).reduce((s, w) => s + (Number(w.valor) || 0), 0);
                    return falta > 0 && (
                      <span className="rounded bg-amber-200/80 text-amber-900 text-xs font-semibold px-2 py-0.5"
                        title="Valor dos trabalhos cujo attachement ainda não foi enviado">
                        ✉ falta enviar {eur(falta)}
                      </span>
                    );
                  })()}
                  <span className="font-semibold text-amber-800">{eur(list.reduce((s, w) => s + (Number(w.valor) || 0), 0))}</span>
                </span>
              </div>
              <div className="overflow-x-auto">
              {/* table-fixed + larguras nos th: todas as caixas de departamento
                  ficam com as colunas alinhadas, independentemente do conteúdo. */}
              <table className="w-full text-sm table-fixed">
                <thead className="text-slate-500 text-xs bg-slate-50">
                  <tr>
                    <th className="p-2 w-8"></th>
                    <th className="text-left p-2">Trabalho</th>
                    <th className="text-left p-2 hidden sm:table-cell w-36">Equipa</th>
                    <th className="text-right p-1 sm:p-2 w-24 sm:w-32">Valor (€)</th>
                    <th className="text-center p-1 sm:p-2 w-11 sm:w-20" title="Attachement feito">
                      <span className="sm:hidden">Att.</span><span className="hidden sm:inline">Att. feito</span>
                    </th>
                    <th className="text-center p-1 sm:p-2 w-11 sm:w-20" title="Fatura enviada">
                      <span className="sm:hidden">Env.</span><span className="hidden sm:inline">Enviada</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {list.map((w) => (
                    <tr key={w.id} className={selected.has(w.id) ? 'bg-emerald-50/60' : 'hover:bg-slate-50'}>
                      <td className="p-1 sm:p-2 text-center">
                        <input type="checkbox" checked={selected.has(w.id)} onChange={() => toggle(w.id)} className="h-4 w-4 accent-emerald-600" />
                      </td>
                      <td className="p-2">
                        <button type="button" onClick={() => navigate(`/trabalhos/${w.id}/editar`)} className="block text-left hover:underline">
                          <div className="font-medium text-slate-700 break-words [overflow-wrap:anywhere]">
                            {w.avenca && <span className="mr-1 inline-block rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold px-1.5 py-0.5 align-middle">AVENÇA</span>}
                            {w.id_ordem}
                          </div>
                          <div className="text-xs text-slate-400 truncate max-w-[16ch] sm:max-w-[48ch]">{[w.tipo_trabalho, w.denominacao].filter(Boolean).join(' · ')}</div>
                          <div className="text-xs text-slate-400 sm:hidden">{w.team_name}</div>
                        </button>
                      </td>
                      <td className="p-2 hidden sm:table-cell text-slate-500">{w.team_name || '—'}</td>
                      <td className="p-2 text-right">
                        <input type="text" inputMode="decimal" defaultValue={w.valor ?? ''}
                          title="Aceita fórmulas: =100+2*50-10"
                          onBlur={(e) => {
                            const v = parseValor(e.target.value);
                            if (v === undefined) { setError(`Valor/fórmula inválida: "${e.target.value}"`); return; }
                            e.target.value = v ?? '';
                            setError('');
                            if (v !== (w.valor ?? null)) patch(w.id, { valor: v });
                          }}
                          className="w-20 sm:w-24 text-right rounded border border-slate-300 px-2 py-1 text-sm" placeholder="0.00 ou =A+B" />
                      </td>
                      <td className="p-1 sm:p-2 text-center">
                        <input type="checkbox" checked={!!w.attachement_feito}
                          onChange={(e) => patch(w.id, { attachement_feito: e.target.checked, ...(e.target.checked ? {} : { attachement_enviado: false }) })}
                          className="h-4 w-4 accent-emerald-600" />
                      </td>
                      <td className="p-1 sm:p-2 text-center">
                        <input type="checkbox" checked={!!w.attachement_enviado} disabled={!w.attachement_feito}
                          onChange={(e) => patch(w.id, { attachement_enviado: e.target.checked })}
                          className="h-4 w-4 accent-emerald-600 disabled:opacity-40" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          ))}

          {/* ------ FATURADO (por mês) ------ */}
          <div className="flex items-center gap-2">
            <h2 className="font-semibold text-slate-700 text-sm">Faturado</h2>
            {billedByMonth.length > 0 && (
              <button onClick={() => exportar(null)} disabled={busy}
                className="ml-auto rounded-lg border border-emerald-300 text-emerald-700 px-3 py-1.5 text-xs font-medium hover:bg-emerald-50 disabled:opacity-40">
                ⬇ Exportar Excel (tudo)
              </button>
            )}
          </div>
          {billedByMonth.length === 0 ? (
            <p className="rounded-xl border border-slate-200 bg-white p-5 text-center text-sm text-slate-400">Ainda sem meses fechados.</p>
          ) : billedByMonth.map(([m, list]) => {
            const sub = list.reduce((s, w) => s + (Number(w.valor) || 0), 0);
            const isOpen = openMonths.has(m);
            return (
              <div key={m} className="rounded-xl border border-emerald-200 bg-white overflow-hidden">
                <button onClick={() => toggleMonth(m)} className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 bg-emerald-50 px-3 py-2 text-sm hover:bg-emerald-100/70">
                  <span className="text-emerald-700">{isOpen ? '▾' : '▸'}</span>
                  <span className="font-semibold text-emerald-900">{mesLabel(m)}</span>
                  <span className="text-emerald-700 text-xs">{list.length} trabalho{list.length !== 1 ? 's' : ''}</span>
                  <span className="ml-auto font-semibold text-emerald-800">{eur(sub)}</span>
                  <span onClick={(e) => { e.stopPropagation(); exportar(m); }} role="button"
                    className="rounded border border-emerald-300 text-emerald-700 px-2 py-0.5 text-xs hover:bg-white">⬇ Excel</span>
                </button>
                {isOpen && (
                  <div className="overflow-x-auto">
                  <table className="w-full text-sm border-t border-emerald-100">
                    <tbody className="divide-y divide-slate-100">
                      {groupByDept(list).map(([dept, dlist]) => [
                        <tr key={`h-${m}-${dept}`} className="bg-slate-100">
                          <td colSpan={4} className="p-2 text-xs">
                            <span className="font-semibold text-slate-600">{dept}</span>
                            <span className="text-slate-400"> · {dlist.length} trabalho{dlist.length !== 1 ? 's' : ''} · </span>
                            <span className="font-semibold text-emerald-700">{eur(dlist.reduce((s, w) => s + (Number(w.valor) || 0), 0))}</span>
                          </td>
                        </tr>,
                        ...dlist.map((w) => (
                        <tr key={w.id} className="hover:bg-slate-50">
                          <td className="p-2">
                            <button type="button" onClick={() => navigate(`/trabalhos/${w.id}/editar`)} className="block text-left hover:underline">
                              <div className="font-medium text-slate-700 break-words [overflow-wrap:anywhere]">
                            {w.avenca && <span className="mr-1 inline-block rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold px-1.5 py-0.5 align-middle">AVENÇA</span>}
                            {w.id_ordem}
                          </div>
                              <div className="text-xs text-slate-400 truncate max-w-[16ch] sm:max-w-[48ch]">{[w.tipo_trabalho, w.denominacao].filter(Boolean).join(' · ')}</div>
                            </button>
                          </td>
                          <td className="p-2 hidden sm:table-cell text-slate-500 text-xs">{w.team_name || '—'}</td>
                          <td className="p-2 text-right font-medium text-slate-700">{eur(w.valor)}</td>
                          <td className="p-2 text-right">
                            <button onClick={() => reabrir(w)} disabled={busy}
                              className="rounded border border-slate-300 text-slate-600 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-40">↩ Reabrir</button>
                          </td>
                        </tr>
                        )),
                      ])}
                    </tbody>
                  </table>
                  </div>
                )}
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
