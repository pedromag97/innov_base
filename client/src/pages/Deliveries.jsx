import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import StateBadge from '../components/StateBadge.jsx';
import CountryFlag from '../components/CountryFlag.jsx';
import Attachments from '../components/Attachments.jsx';
import TypeBadge from '../components/TypeBadge.jsx';
import Countdown from '../components/Countdown.jsx';
import { fmtDate } from '../format.js';

// Fila "A entregar": trabalhos com retorno do terreno, à espera de serem
// entregues ao cliente/operador. O backoffice revê e marca como Entregue.
export default function Deliveries() {
  const { user } = useAuth();
  // Devolver ao dashboard: poder de backoffice/gerente/admin (não CDT).
  const canReturn = ['ADMIN', 'GERENTE', 'BACKOFFICE'].includes(user?.role);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  const [zipBusy, setZipBusy] = useState(null); // download do zip do retorno em curso
  const [devolverId, setDevolverId] = useState(null); // cartão com a caixa de devolução aberta
  const [comentario, setComentario] = useState('');

  async function reload() {
    setLoading(true);
    try { const d = await api.listDeliveries(); setItems(d.deliveries); setError(''); }
    catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { reload(); }, []);

  const notifyChanged = () => window.dispatchEvent(new Event('fc-deliveries-changed'));
  async function deliver(id) {
    setBusy(id);
    try { await api.deliverWork(id); setItems((xs) => xs.filter((x) => x.id !== id)); notifyChanged(); }
    catch (e) { setError(e.message); } finally { setBusy(null); }
  }
  // Download único: zip com todos os ficheiros do retorno (streaming no servidor).
  // Content-Disposition attachment → navegar na própria janela só descarrega,
  // a página não sai (funciona também no modo app do telemóvel).
  async function downloadRetorno(w) {
    setZipBusy(w.id); setError('');
    try {
      const { url } = await api.getReturnZipLink(w.id);
      window.location.assign(url);
    } catch (e) { setError(e.message); }
    finally { setZipBusy(null); }
  }

  // Devolução com comentário obrigatório — caixa embutida no cartão
  // (o prompt() do browser não funciona no modo app do telemóvel).
  async function confirmarDevolucao(id) {
    if (!comentario.trim()) { setError('A devolução precisa de um comentário.'); return; }
    setBusy(id); setError('');
    try {
      await api.dismissDelivery(id, comentario.trim());
      setItems((xs) => xs.filter((x) => x.id !== id));
      setDevolverId(null); setComentario('');
      notifyChanged();
    } catch (e) { setError(e.message); } finally { setBusy(null); }
  }

  return (
    <div className="mx-auto max-w-3xl p-4 space-y-4">
      <div className="flex items-center gap-2">
        <h1 className="text-lg font-bold text-slate-800">A entregar</h1>
        <span className="rounded-full bg-amber-100 text-amber-700 text-sm px-2 py-0.5">{items.length}</span>
        <button onClick={reload} className="ml-auto text-sm text-brand underline">atualizar</button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}

      {loading ? (
        <p className="text-sm text-slate-500">A carregar…</p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          Sem retornos por entregar. 🎉
        </p>
      ) : items.map((w) => (
        <div key={w.id} className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-start justify-between gap-2">
            {/* Mesma informação que a linha do dashboard. */}
            <div className="min-w-0">
              <div className="font-medium text-slate-800 break-words">{w.id_ordem}</div>
              <div className="flex items-center gap-2 flex-wrap mt-0.5">
                <TypeBadge tipo={w.tipo_trabalho} />
                {w.data_limite && <Countdown date={w.data_limite} />}
                <span className={`rounded text-[10px] font-semibold px-1.5 py-0.5 ${
                  w.team_name ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800'}`}>
                  {w.team_name ? `👷 ${w.team_name}` : '⚠ Sem equipa'}
                </span>
                <span className="text-xs text-slate-400 min-w-0 break-words">
                  {[w.commune || w.zona, w.cdt && `Resp.: ${w.cdt}`].filter(Boolean).join(' · ')}
                </span>
              </div>
              {w.tarefas && (
                <div className="text-xs text-slate-500 break-words mt-0.5">🛠️ {w.tarefas}</div>
              )}
            </div>
            <span className="flex flex-col items-end gap-1.5 shrink-0">
              <StateBadge code={w.return_estado || w.estado} motivo={w.pendente_motivo} />
              <span className="flex items-center gap-1 text-[10px] text-slate-400">{w.zona}<CountryFlag country={w.country} /></span>
            </span>
          </div>

          {/* Retorno submetido pelo terreno */}
          <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-medium">Retorno</span>
              {w.return_user && <span>· {w.return_user}</span>}
              {w.return_at && <span>· {new Date(w.return_at).toLocaleString('pt-PT')}</span>}
              {w.gps_lat != null && <span>· GPS {Number(w.gps_lat).toFixed(4)}, {Number(w.gps_lng).toFixed(4)}</span>}
            </div>
            {w.return_obs && <p className="mt-1 text-slate-700">{w.return_obs}</p>}
          </div>

          {/* Ficheiros do retorno (fotos, .zip, .rar, PDF) */}
          <div className="mt-3">
            <Attachments workId={w.id} canEdit={false} />
          </div>

          <div className="mt-3 flex gap-2 flex-wrap">
            {w.return_files > 0 && (
              <button onClick={() => downloadRetorno(w)} disabled={zipBusy === w.id}
                className="rounded-lg border-2 border-brand text-brand px-3 py-2 text-sm font-semibold hover:bg-sky-50 disabled:opacity-50">
                {zipBusy === w.id ? 'A preparar…' : `⬇ Download retorno (${w.return_files})`}
              </button>
            )}
            <button onClick={() => deliver(w.id)} disabled={busy === w.id}
              className="rounded-lg bg-emerald-600 text-white px-4 py-2 text-sm font-medium hover:bg-emerald-700 disabled:opacity-50">
              {busy === w.id ? '…' : 'Marcar como entregue'}
            </button>
            {canReturn && (
              <button onClick={() => { setDevolverId(devolverId === w.id ? null : w.id); setComentario(''); setError(''); }}
                disabled={busy === w.id}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50 disabled:opacity-50">
                Devolver ao dashboard
              </button>
            )}
          </div>

          {/* Caixa de devolução: motivo obrigatório, registado nos retornos do trabalho. */}
          {devolverId === w.id && (
            <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2">
              <label className="block text-xs font-semibold text-amber-900">
                Motivo da devolução * <span className="font-normal text-amber-700">(fica registado no trabalho, visível à equipa)</span>
              </label>
              <textarea value={comentario} onChange={(e) => setComentario(e.target.value)} rows={2} autoFocus
                placeholder="Ex.: falta a foto do trabalho concluído"
                className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm" />
              <div className="flex gap-2">
                <button onClick={() => confirmarDevolucao(w.id)} disabled={busy === w.id || !comentario.trim()}
                  className="rounded-lg bg-amber-600 text-white px-4 py-2 text-sm font-medium hover:bg-amber-700 disabled:opacity-40">
                  {busy === w.id ? '…' : '↩ Confirmar devolução'}
                </button>
                <button onClick={() => { setDevolverId(null); setComentario(''); }}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-white">Cancelar</button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
