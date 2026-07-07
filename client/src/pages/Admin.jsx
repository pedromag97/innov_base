import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { ROLES, ROLE_LABELS } from '../roles.js';
import CountryFlag from '../components/CountryFlag.jsx';

// Ecrã de administração. ADMIN: utilizadores, equipas, departamentos, tipos/CDTs e
// países. GERENTE: só países (definições da app). Âmbito: países p/ BACKOFFICE,
// departamentos p/ CDT, equipa p/ TERRENO.
export default function Admin() {
  const { isAdmin } = useAuth();
  const [teams, setTeams] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [users, setUsers] = useState([]);
  const [countries, setCountries] = useState([]);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(isAdmin ? 'users' : 'countries');

  async function reload() {
    try {
      const c = await api.listCountries(1);
      setCountries(c.countries);
      if (isAdmin) {
        const [t, d, u] = await Promise.all([api.listTeams(), api.listDepartments(), api.listUsers()]);
        setTeams(t.teams); setDepartments(d.departments); setUsers(u.users);
      }
      setError('');
    } catch (e) { setError(e.message); }
  }
  useEffect(() => { reload(); }, []);

  const Tab = ({ id, label }) => (
    <button onClick={() => setTab(id)} className={`px-3 py-1.5 ${tab === id ? 'bg-brand text-white' : 'bg-white'}`}>{label}</button>
  );
  const activeCountries = countries.filter((c) => c.active);

  return (
    <div className="mx-auto max-w-4xl p-4 space-y-4">
      <div className="flex items-center gap-2 flex-wrap">
        <h1 className="text-lg font-bold text-slate-800">Administração</h1>
        <div className="ml-auto flex max-w-full overflow-x-auto rounded-lg border border-slate-300 text-sm">
          {isAdmin && <Tab id="users" label="Utilizadores" />}
          {isAdmin && <Tab id="teams" label="Equipas" />}
          {isAdmin && <Tab id="departments" label="Departamentos" />}
          {isAdmin && <Tab id="catalogs" label="Tipos/CDTs" />}
          {isAdmin && <Tab id="sessions" label="Sessões" />}
          <Tab id="countries" label="Países" />
        </div>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}

      {tab === 'users' && isAdmin && <UsersPanel users={users} teams={teams} departments={departments} countries={activeCountries} onChange={reload} setError={setError} />}
      {tab === 'teams' && isAdmin && <TeamsPanel teams={teams} departments={departments} onChange={reload} setError={setError} />}
      {tab === 'departments' && isAdmin && <DepartmentsPanel departments={departments} countries={activeCountries} onChange={reload} setError={setError} />}
      {tab === 'catalogs' && isAdmin && <CatalogsPanel departments={departments} setError={setError} />}
      {tab === 'countries' && <CountriesPanel countries={countries} onChange={reload} setError={setError} />}
      {tab === 'sessions' && isAdmin && <SessionsPanel setError={setError} />}
      <Styles />
    </div>
  );
}

// Gestão de países (definições da app) — gerente/admin.
function CountriesPanel({ countries, onChange, setError }) {
  const [form, setForm] = useState({ code: '', name: '' });
  const [saving, setSaving] = useState(false);
  async function save(e) {
    e.preventDefault(); setSaving(true);
    try { await api.createCountry({ code: form.code, name: form.name }); setForm({ code: '', name: '' }); onChange(); }
    catch (err) { setError(err.message); } finally { setSaving(false); }
  }
  async function patch(code, b) { try { await api.updateCountry(code, b); onChange(); } catch (e) { setError(e.message); } }
  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">Países usados nos trabalhos, filtros e âmbitos. Acrescenta novos conforme a operação cresce.</p>
      <form onSubmit={save} className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap gap-2 items-end">
        <label className="block"><span className="lbl">Código *</span>
          <input required value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} maxLength={3} className="adm-inp w-24 uppercase" placeholder="ES" /></label>
        <label className="block flex-1 min-w-[140px]"><span className="lbl">Nome *</span>
          <input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className="adm-inp" placeholder="Espanha" /></label>
        <button disabled={saving} className="rounded-lg bg-brand text-white px-4 py-2 text-sm font-medium hover:bg-brand-dark disabled:opacity-50">{saving ? 'A guardar…' : '+ Adicionar país'}</button>
      </form>
      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
        {countries.map((c) => (
          <div key={c.code} className={`flex items-center gap-3 p-3 ${c.active ? '' : 'opacity-50'}`}>
            <CountryFlag country={c.code} />
            <span className="font-medium text-slate-700">{c.name}</span>
            <span className="text-xs rounded bg-slate-100 px-2 py-0.5 text-slate-500">{c.code}</span>
            <button onClick={() => patch(c.code, { active: !c.active })} className={`ml-auto rounded px-2 py-1 text-xs ${c.active ? 'bg-green-100 text-green-700' : 'bg-slate-200 text-slate-600'}`}>{c.active ? 'Ativo' : 'Inativo'}</button>
          </div>
        ))}
        {countries.length === 0 && <p className="p-3 text-sm text-slate-400">Sem países.</p>}
      </div>
    </div>
  );
}

const EMPTY_USER = { id: null, email: '', name: '', role: 'TERRENO', team_id: '', countries: [], department_ids: [], password: '' };

function UsersPanel({ users, teams, departments, countries, onChange, setError }) {
  const [form, setForm] = useState(EMPTY_USER);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggle = (k, val) => setForm((f) => ({
    ...f, [k]: f[k].includes(val) ? f[k].filter((x) => x !== val) : [...f[k], val],
  }));
  const reset = () => setForm(EMPTY_USER);

  function edit(u) {
    setForm({
      id: u.id, email: u.email, name: u.name || '', role: u.role,
      team_id: u.team_id || '', countries: u.countries || [], department_ids: u.department_ids || [],
      password: '',
    });
  }

  async function save(e) {
    e.preventDefault();
    const body = {
      email: form.email, name: form.name, role: form.role,
      team_id: form.role === 'TERRENO' ? (form.team_id || null) : null,
      countries: form.role === 'BACKOFFICE' ? form.countries : [],
      department_ids: form.role === 'CDT' ? form.department_ids : [],
      // Só envia a palavra-passe se foi preenchida (em edição, em branco = manter).
      ...(form.password ? { password: form.password } : {}),
    };
    try {
      if (form.id) await api.updateUser(form.id, body);
      else await api.createUser(body);
      reset(); onChange();
    } catch (err) { setError(err.message); }
  }
  async function patch(id, b) { try { await api.updateUser(id, b); onChange(); } catch (e) { setError(e.message); } }

  const deptName = (id) => departments.find((d) => d.id === id)?.name || id;
  const scopeText = (u) => {
    if (u.role === 'BACKOFFICE') return (u.countries || []).join(', ') || '— sem país —';
    if (u.role === 'CDT') return (u.department_ids || []).map(deptName).join(', ') || '— sem dept —';
    if (u.role === 'TERRENO') return u.team_name || '— sem equipa —';
    return 'Todos os países';
  };

  return (
    <div className="space-y-4">
      {/* Form de criar/editar */}
      <form onSubmit={save} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-slate-700 text-sm">{form.id ? 'Editar utilizador' : 'Autorizar novo utilizador'}</h2>
          {form.id && <button type="button" onClick={reset} className="text-xs text-slate-500 underline">cancelar edição</button>}
        </div>
        <div className="grid sm:grid-cols-3 gap-2">
          <label className="block sm:col-span-2">
            <span className="lbl">Email *</span>
            <input required type="email" value={form.email} onChange={set('email')} className="adm-inp" placeholder="pessoa@empresa.pt" />
          </label>
          <label className="block">
            <span className="lbl">Nome</span>
            <input value={form.name} onChange={set('name')} className="adm-inp" />
          </label>
          <label className="block">
            <span className="lbl">Papel</span>
            <select value={form.role} onChange={set('role')} className="adm-inp">
              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
          </label>
          <label className="block sm:col-span-2">
            <span className="lbl">{form.id ? 'Nova palavra-passe (em branco = manter)' : 'Palavra-passe *'}</span>
            <input type="password" value={form.password} onChange={set('password')} required={!form.id}
              autoComplete="new-password" minLength={6} className="adm-inp" placeholder="mínimo 6 caracteres" />
          </label>

          {/* Âmbito conforme o papel */}
          {form.role === 'BACKOFFICE' && (
            <div className="sm:col-span-2">
              <span className="lbl">Países (âmbito)</span>
              <div className="flex gap-3 mt-1">
                {countries.map((c) => (
                  <label key={c.code} className="flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={form.countries.includes(c.code)} onChange={() => toggle('countries', c.code)} />
                    {c.name}
                  </label>
                ))}
              </div>
            </div>
          )}
          {form.role === 'CDT' && (
            <div className="sm:col-span-2">
              <span className="lbl">Departamentos (âmbito)</span>
              <div className="flex flex-wrap gap-3 mt-1">
                {departments.map((d) => (
                  <label key={d.id} className="flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={form.department_ids.includes(d.id)} onChange={() => toggle('department_ids', d.id)} />
                    {d.name} <span className="text-slate-400">({d.country})</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          {form.role === 'TERRENO' && (
            <label className="block sm:col-span-2">
              <span className="lbl">Equipa</span>
              <select value={form.team_id} onChange={set('team_id')} className="adm-inp">
                <option value="">— escolher equipa —</option>
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
          )}
        </div>
        <button className="rounded-lg bg-brand text-white px-4 py-2 text-sm font-medium hover:bg-brand-dark">
          {form.id ? 'Guardar alterações' : 'Autorizar utilizador'}
        </button>
      </form>

      {/* Lista */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-sm min-w-[560px]">
          <thead className="bg-slate-50 text-slate-500 text-xs">
            <tr><th className="text-left p-2">Email</th><th className="text-left p-2">Papel</th><th className="text-left p-2">Âmbito</th><th className="text-left p-2">Estado</th><th></th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.map((u) => (
              <tr key={u.id} className={u.active ? '' : 'opacity-50'}>
                <td className="p-2"><div className="font-medium text-slate-700">{u.email}</div>{u.name && <div className="text-xs text-slate-400">{u.name}</div>}</td>
                <td className="p-2">{ROLE_LABELS[u.role] || u.role}</td>
                <td className="p-2 text-xs text-slate-500">{scopeText(u)}</td>
                <td className="p-2">
                  <button onClick={() => patch(u.id, { active: !u.active })}
                    className={`rounded px-2 py-1 text-xs ${u.active ? 'bg-green-100 text-green-700' : 'bg-slate-200 text-slate-600'}`}>
                    {u.active ? 'Ativo' : 'Inativo'}
                  </button>
                </td>
                <td className="p-2 text-right"><button onClick={() => edit(u)} className="text-xs text-brand underline">editar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TeamsPanel({ teams, departments, onChange, setError }) {
  const EMPTY = { id: null, name: '', country: 'PT', department_id: '' };
  const [form, setForm] = useState(EMPTY);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const reset = () => setForm(EMPTY);
  const deptName = (id) => departments.find((d) => String(d.id) === String(id))?.name;
  async function save(e) {
    e.preventDefault();
    const body = { name: form.name, country: form.country, department_id: form.department_id || null };
    try {
      if (form.id) await api.updateTeam(form.id, body);
      else await api.createTeam(body);
      reset(); onChange();
    } catch (err) { setError(err.message); }
  }
  async function patch(id, b) { try { await api.updateTeam(id, b); onChange(); } catch (e) { setError(e.message); } }
  return (
    <div className="space-y-4">
      <form onSubmit={save} className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap gap-2 items-end">
        <label className="block flex-1 min-w-[160px]"><span className="lbl">Nome da equipa *</span><input required value={form.name} onChange={set('name')} className="adm-inp" placeholder="Valter RIBEIRO" /></label>
        <label className="block"><span className="lbl">Departamento</span>
          <select value={form.department_id} onChange={set('department_id')} className="adm-inp">
            <option value="">— sem dept (PT) —</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.country})</option>)}
          </select>
        </label>
        <label className="block"><span className="lbl">País</span><select value={form.country} onChange={set('country')} className="adm-inp"><option value="PT">Portugal</option><option value="FR">França</option></select></label>
        <button className="rounded-lg bg-brand text-white px-4 py-2 text-sm font-medium hover:bg-brand-dark">{form.id ? 'Guardar' : 'Criar equipa'}</button>
        {form.id && <button type="button" onClick={reset} className="text-xs text-slate-500 underline">cancelar</button>}
      </form>
      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
        {teams.map((t) => (
          <div key={t.id} className={`flex items-center gap-3 p-3 ${t.active ? '' : 'opacity-50'}`}>
            <span className="font-medium text-slate-700">{t.name}</span>
            <span className="text-xs rounded bg-slate-100 px-2 py-0.5 text-slate-500">{deptName(t.department_id) || t.country}</span>
            <button onClick={() => setForm({ id: t.id, name: t.name, country: t.country, department_id: t.department_id || '' })} className="ml-auto text-xs text-brand underline">editar</button>
            <button onClick={() => patch(t.id, { active: !t.active })} className={`rounded px-2 py-1 text-xs ${t.active ? 'bg-green-100 text-green-700' : 'bg-slate-200 text-slate-600'}`}>{t.active ? 'Ativa' : 'Inativa'}</button>
          </div>
        ))}
        {teams.length === 0 && <p className="p-3 text-sm text-slate-400">Sem equipas.</p>}
      </div>
    </div>
  );
}

function DepartmentsPanel({ departments, countries, onChange, setError }) {
  const EMPTY = { id: null, code: '', name: '', country: 'FR', zona: '' };
  const [form, setForm] = useState(EMPTY);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const reset = () => setForm(EMPTY);
  async function save(e) {
    e.preventDefault();
    try {
      const body = { code: form.code, name: form.name, country: form.country, zona: form.zona || null };
      if (form.id) await api.updateDepartment(form.id, body);
      else await api.createDepartment(body);
      reset(); onChange();
    } catch (err) { setError(err.message); }
  }
  async function patch(id, b) { try { await api.updateDepartment(id, b); onChange(); } catch (e) { setError(e.message); } }
  async function clearWorks(d) {
    // Confirmação forte: obriga a escrever o nome do departamento.
    const typed = prompt(`⚠ Vais apagar TODOS os trabalhos de "${d.name}" (recuperáveis durante 30 dias).
Para confirmar, escreve o nome do departamento:`);
    if (typed === null) return;
    if (typed.trim().toLowerCase() !== d.name.trim().toLowerCase()) { alert('Nome não coincide — nada foi apagado.'); return; }
    try { const r = await api.clearDepartmentWorks(d.id); alert(`${r.deleted} trabalho(s) apagado(s) de ${d.name}. Recuperáveis durante 30 dias.`); onChange(); }
    catch (e) { setError(e.message); }
  }
  return (
    <div className="space-y-4">
      <form onSubmit={save} className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap gap-2 items-end">
        <label className="block"><span className="lbl">Código *</span><input required value={form.code} onChange={set('code')} className="adm-inp" placeholder="NORTE" /></label>
        <label className="block flex-1 min-w-[120px]"><span className="lbl">Nome *</span><input required value={form.name} onChange={set('name')} className="adm-inp" placeholder="Zona Norte" /></label>
        <label className="block"><span className="lbl">Zona/Cidade</span><input value={form.zona} onChange={set('zona')} className="adm-inp" placeholder="Orleans" /></label>
        <label className="block"><span className="lbl">País</span><select value={form.country} onChange={set('country')} className="adm-inp">{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
        <button className="rounded-lg bg-brand text-white px-4 py-2 text-sm font-medium hover:bg-brand-dark">{form.id ? 'Guardar' : 'Criar departamento'}</button>
        {form.id && <button type="button" onClick={reset} className="text-xs text-slate-500 underline">cancelar</button>}
      </form>
      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
        {departments.map((d) => (
          <div key={d.id} className={`flex items-center gap-3 p-3 ${d.active ? '' : 'opacity-50'}`}>
            <span className="font-medium text-slate-700">{d.name}</span>
            <span className="text-xs rounded bg-slate-100 px-2 py-0.5 text-slate-500">{d.code} · {d.zona || d.country}</span>
            <button onClick={() => setForm({ id: d.id, code: d.code, name: d.name, country: d.country, zona: d.zona || '' })} className="ml-auto text-xs text-brand underline">editar</button>
            <button onClick={() => clearWorks(d)} className="text-xs text-red-600 underline">apagar trabalhos</button>
            <button onClick={() => patch(d.id, { active: !d.active })} className={`rounded px-2 py-1 text-xs ${d.active ? 'bg-green-100 text-green-700' : 'bg-slate-200 text-slate-600'}`}>{d.active ? 'Ativo' : 'Inativo'}</button>
          </div>
        ))}
        {departments.length === 0 && <p className="p-3 text-sm text-slate-400">Sem departamentos.</p>}
      </div>
    </div>
  );
}

// Gestão de tipos de trabalho + CDTs por departamento.
function CatalogsPanel({ departments, setError }) {
  const [deptId, setDeptId] = useState('');
  const [types, setTypes] = useState([]);
  const [cdts, setCdts] = useState([]);

  async function reload(id = deptId) {
    if (!id) { setTypes([]); setCdts([]); return; }
    try {
      const [t, c] = await Promise.all([api.listWorkTypes(id, true), api.listCdts(id, true)]);
      setTypes(t.items); setCdts(c.items);
    } catch (e) { setError(e.message); }
  }
  useEffect(() => { reload(); /* eslint-disable-next-line */ }, [deptId]);

  return (
    <div className="space-y-4">
      <label className="block max-w-xs">
        <span className="lbl">Departamento</span>
        <select value={deptId} onChange={(e) => setDeptId(e.target.value)} className="adm-inp">
          <option value="">— escolher departamento —</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.country})</option>)}
        </select>
      </label>

      {!deptId ? (
        <p className="text-sm text-slate-400">Escolhe um departamento para gerir os tipos de trabalho e os condutores (CDT).</p>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          <CatalogList title="Tipos de trabalho" items={types} withExample
            onAdd={(name) => api.createWorkType({ department_id: deptId, name }).then(() => reload()).catch((e) => setError(e.message))}
            onPatch={(id, body) => api.updateWorkType(id, body).then(() => reload()).catch((e) => setError(e.message))} />
          <CatalogList title="Condutores (CDT)" items={cdts}
            onAdd={(name) => api.createCdt({ department_id: deptId, name }).then(() => reload()).catch((e) => setError(e.message))}
            onPatch={(id, body) => api.updateCdt(id, body).then(() => reload()).catch((e) => setError(e.message))} />
        </div>
      )}
    </div>
  );
}

function CatalogList({ title, items, onAdd, onPatch, withExample }) {
  const [name, setName] = useState('');
  const [edit, setEdit] = useState(null); // { id, text }
  function add(e) { e.preventDefault(); if (name.trim()) { onAdd(name.trim()); setName(''); } }
  function saveExample() { onPatch(edit.id, { example_return: edit.text || null }); setEdit(null); }
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="font-semibold text-slate-700 text-sm mb-2">{title}</h3>
      <form onSubmit={add} className="flex gap-2 mb-3">
        <input value={name} onChange={(e) => setName(e.target.value)} className="adm-inp flex-1" placeholder="Adicionar…" />
        <button className="rounded-lg bg-brand text-white px-3 py-2 text-sm hover:bg-brand-dark">+</button>
      </form>
      <ul className="divide-y divide-slate-100">
        {items.map((it) => (
          <li key={it.id} className={`py-2 text-sm ${it.active ? '' : 'opacity-50'}`}>
            <div className="flex items-center gap-2">
              <span className="text-slate-700">{it.name}</span>
              {withExample && it.example_return && <span title="Tem exemplo de retorno" className="text-emerald-600 text-xs">✓ ex.</span>}
              {withExample && (
                <button onClick={() => setEdit(edit?.id === it.id ? null : { id: it.id, text: it.example_return || '' })}
                  className="text-xs text-brand underline">exemplo</button>
              )}
              <button onClick={() => onPatch(it.id, { active: !it.active })}
                className={`ml-auto rounded px-2 py-0.5 text-xs ${it.active ? 'bg-green-100 text-green-700' : 'bg-slate-200 text-slate-600'}`}>
                {it.active ? 'Ativo' : 'Inativo'}
              </button>
            </div>
            {withExample && edit?.id === it.id && (
              <div className="mt-2 space-y-2">
                <textarea value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} rows={3}
                  className="adm-inp w-full" placeholder="Exemplo/instruções de retorno para a equipa (o que enviar, fotos, etc.)" />
                <div className="flex gap-2">
                  <button onClick={saveExample} className="rounded-lg bg-brand text-white px-3 py-1 text-xs hover:bg-brand-dark">Guardar exemplo</button>
                  <button onClick={() => setEdit(null)} className="text-xs text-slate-500 underline">cancelar</button>
                </div>
              </div>
            )}
          </li>
        ))}
        {items.length === 0 && <li className="py-2 text-xs text-slate-400">Vazio.</li>}
      </ul>
    </div>
  );
}

function Styles() {
  return <style>{`.adm-inp{width:100%;border:1px solid #cbd5e1;border-radius:.5rem;padding:.4rem .6rem;font-size:.875rem;background:#fff}
    .adm-inp:focus{outline:2px solid #1d4ed8;outline-offset:-1px}
    .lbl{display:block;font-size:.7rem;font-weight:500;color:#64748b;margin-bottom:.25rem}`}</style>;
}


// Registo de logins (auditoria) — só ADMIN. Sucessos e falhas, com IP e dispositivo.
function SessionsPanel({ setError }) {
  const [logins, setLogins] = useState([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api.listLogins(300)
      .then((d) => setLogins(d.logins || []))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [setError]);

  // Resumo do dispositivo a partir do user-agent.
  const device = (ua) => {
    const u = String(ua || '');
    if (/iPhone|iPad/.test(u)) return 'iPhone/iPad';
    if (/Android/.test(u)) return 'Android';
    if (/Windows/.test(u)) return 'Windows';
    if (/Macintosh/.test(u)) return 'Mac';
    if (/curl|python|node/i.test(u)) return 'script';
    return u.slice(0, 24) || '?';
  };
  const NOTAS = { ok: 'entrou', credenciais: 'password errada', bloqueado: 'bloqueado (força bruta)', inativo: 'conta inativa' };

  if (loading) return <p className="text-sm text-slate-500">A carregar…</p>;
  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
        Últimos {logins.length} registos (guardados 90 dias). Falhas repetidas do mesmo IP podem indicar tentativa de intrusão.
      </div>
      <div className="max-h-[65vh] overflow-auto">
        <table className="w-full text-sm min-w-[560px]">
          <thead className="text-slate-500 text-xs bg-slate-50 sticky top-0">
            <tr>
              <th className="text-left p-2">Quando</th>
              <th className="text-left p-2">Quem</th>
              <th className="text-left p-2">Resultado</th>
              <th className="text-left p-2 hidden sm:table-cell">IP</th>
              <th className="text-left p-2 hidden sm:table-cell">Dispositivo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {logins.length === 0 && (
              <tr><td colSpan={5} className="p-4 text-center text-slate-400">Ainda sem registos.</td></tr>
            )}
            {logins.map((l) => (
              <tr key={l.id} className={l.success ? '' : 'bg-red-50/60'}>
                <td className="p-2 whitespace-nowrap text-xs text-slate-500">{new Date(l.created_at).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' })}</td>
                <td className="p-2">
                  <div className="text-slate-700 break-words">{l.user_name || '—'}</div>
                  <div className="text-xs text-slate-400 break-words">{l.email}</div>
                </td>
                <td className="p-2">
                  <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${l.success ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'}`}>
                    {l.success ? '✓' : '✗'} {NOTAS[l.note] || l.note || ''}
                  </span>
                </td>
                <td className="p-2 hidden sm:table-cell text-xs text-slate-500">{l.ip || '—'}</td>
                <td className="p-2 hidden sm:table-cell text-xs text-slate-500" title={l.user_agent}>{device(l.user_agent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
