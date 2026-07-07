import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { STATES, PENDENTE_MOTIVOS } from '../states.js';
import { enqueueReturn, flushOne, outboxSupported } from '../lib/outbox.js';
import StateBadge from '../components/StateBadge.jsx';
import CountryFlag from '../components/CountryFlag.jsx';
import Attachments from '../components/Attachments.jsx';

export default function FieldReturn() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [work, setWork] = useState(null);
  const [estado, setEstado] = useState('');
  const [motivo, setMotivo] = useState('');
  const [rdv, setRdv] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [files, setFiles] = useState([]);
  const [gps, setGps] = useState(null);     // {lat, lng}
  const [gpsStatus, setGpsStatus] = useState('idle'); // idle|locating|ok|error
  const [example, setExample] = useState('');
  const [devolucao, setDevolucao] = useState(''); // motivo da devolucao (retorno incompleto)
  const [error, setError] = useState('');
  const [done, setDone] = useState('');   // '' | 'sent' | 'queued'
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState(null); // % do upload em curso

  useEffect(() => {
    api.getWork(id)
      .then((d) => { setWork(d.work); setEstado(d.work.estado); setMotivo(d.work.pendente_motivo || ''); setRdv(d.work.rdv_data || ''); })
      .catch((e) => setError(e.message));
  }, [id]);

  // Rascunho local: se a submissão falhar (rede fraca no terreno), o texto
  // não se perde — repõe ao reabrir. Limpa quando o retorno é submetido.
  const draftKey = `fc_draft_${id}`;
  useEffect(() => {
    try {
      const d = JSON.parse(localStorage.getItem(draftKey) || 'null');
      if (d?.observacoes) setObservacoes(d.observacoes);
    } catch { /* rascunho corrompido — ignora */ }
  }, [draftKey]);
  useEffect(() => {
    if (observacoes) localStorage.setItem(draftKey, JSON.stringify({ observacoes }));
  }, [observacoes, draftKey]);

  // Se o trabalho foi devolvido (Retorno Incompleto), mostra o motivo à equipa.
  useEffect(() => {
    if (work?.estado !== 'RETORNO_INCOMPLETO') { setDevolucao(''); return; }
    api.getWorkReturns(id).then((d) => {
      const ultimo = (d.returns || []).find((r) => r.observacoes);
      setDevolucao(ultimo?.observacoes || '');
    }).catch(() => {});
  }, [id, work?.estado]);

  // Exemplo de retorno do tipo de trabalho (para a equipa ver o que enviar).
  useEffect(() => {
    if (!work?.department_id || !work?.tipo_trabalho) return;
    api.listWorkTypes(work.department_id).then((d) => {
      const wt = (d.items || []).find((x) => x.name === work.tipo_trabalho);
      setExample(wt?.example_return || '');
    }).catch(() => {});
  }, [work?.department_id, work?.tipo_trabalho]);

  // Captura GPS automaticamente ao abrir o retorno.
  useEffect(() => {
    if (!navigator.geolocation) { setGpsStatus('error'); return; }
    setGpsStatus('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => { setGps({ lat: pos.coords.latitude, lng: pos.coords.longitude }); setGpsStatus('ok'); },
      () => setGpsStatus('error'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, []);

  function onPickFiles(e) {
    try {
      const escolhidos = Array.from(e.target.files || []);
      if (!escolhidos.length) return;
      setFiles((prev) => [...prev, ...escolhidos]);
      setError('');
    } catch (err) {
      setError(`Não consegui ler o ficheiro escolhido: ${err.message}`);
    } finally {
      try { e.target.value = ''; } catch { /* alguns browsers móveis não deixam */ }
    }
  }
  const removeFile = (i) => setFiles((prev) => prev.filter((_, idx) => idx !== i));

  // Miniaturas das fotos geridas com limpeza — criar object URLs no render
  // sem revogar acumula memória (mau em sessões longas no telemóvel).
  const [previews, setPreviews] = useState([]);
  useEffect(() => {
    const urls = files.map((f) => ((f.type || '').startsWith('image/') ? URL.createObjectURL(f) : null));
    setPreviews(urls);
    return () => urls.forEach((u) => u && URL.revokeObjectURL(u));
  }, [files]);

  const avisaFalhas = (resp) => {
    const fails = resp?.return?.upload_errors || [];
    if (fails.length) {
      alert(`⚠ O retorno foi registado, mas ${fails.length} ficheiro(s) NÃO subiram:\n` +
        fails.map((f) => `• ${f.filename} — ${f.error}`).join('\n') +
        '\n\nVolta a anexá-los quando tiveres rede.');
    }
  };

  async function onSubmit(e) {
    e.preventDefault();
    setError('');
    if (estado === 'RDV_AGENDADO' && !rdv) { setError('Indique a data do RDV.'); return; }
    setSubmitting(true);

    const fields = {
      new_estado: estado,
      pendente_motivo: estado === 'PENDENTE' ? (motivo || '') : '',
      rdv_data: estado === 'RDV_AGENDADO' ? (rdv || '') : '',
      observacoes,
      ...(gps ? { gps_lat: gps.lat, gps_lng: gps.lng } : {}),
    };

    // Sem IndexedDB (browser antigo): envio direto de sempre, sem fila.
    if (!outboxSupported()) {
      const fd = new FormData();
      Object.entries(fields).forEach(([k, v]) => v != null && v !== '' && fd.append(k, v));
      files.forEach((f) => fd.append('files', f));
      try {
        const resp = await api.submitReturn(id, fd, setProgress);
        localStorage.removeItem(draftKey); avisaFalhas(resp); setDone('sent');
        setTimeout(() => navigate('/terreno'), 1400);
      } catch (err) {
        setError(`${err.message} — as observações ficaram guardadas neste telemóvel; tenta de novo com rede.`);
      } finally { setSubmitting(false); setProgress(null); }
      return;
    }

    const uuid = (crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`);
    try {
      // 1) Guarda JÁ no telemóvel — a partir daqui o retorno não se perde,
      //    mesmo sem rede ou se a app fechar.
      await enqueueReturn({ uuid, workId: id, workLabel: work.id_ordem, fields, files, createdAt: Date.now(), attempts: 0 });
      localStorage.removeItem(draftKey);
      // 2) Tenta enviar já, com barra de progresso.
      const res = await flushOne(uuid, setProgress);
      if (res.ok) { avisaFalhas(res.response); setDone('sent'); }
      else { setDone('queued'); }   // sem rede / falhou — sobe sozinho depois
      setTimeout(() => navigate('/terreno'), 1700);
    } catch (err) {
      setError(`Não consegui guardar o retorno: ${err.message}`);
      setSubmitting(false);
    } finally {
      setProgress(null);
    }
  }

  if (error && !work) return <p className="p-4 text-red-600">{error}</p>;
  if (!work) return <p className="p-4 text-slate-500">A carregar…</p>;

  if (done === 'sent') return (
    <div className="p-8 text-center">
      <div className="mx-auto mb-3 h-14 w-14 rounded-full bg-green-100 flex items-center justify-center text-3xl">✓</div>
      <p className="font-semibold text-slate-800">Retorno submetido!</p>
      <p className="text-sm text-slate-500">O backoffice foi notificado.</p>
    </div>
  );
  if (done === 'queued') return (
    <div className="p-8 text-center">
      <div className="mx-auto mb-3 h-14 w-14 rounded-full bg-amber-100 flex items-center justify-center text-3xl">⏳</div>
      <p className="font-semibold text-slate-800">Retorno guardado no telemóvel</p>
      <p className="text-sm text-slate-500">Sem rede agora — vai ser enviado automaticamente assim que o sinal voltar. Podes fechar a app à vontade.</p>
    </div>
  );

  return (
    <div className="mx-auto max-w-lg p-4 space-y-4">
      {/* Detalhes do trabalho */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => navigate(-1)} title="Voltar"
            className="shrink-0 rounded-lg border border-slate-300 px-2.5 py-1 text-sm hover:bg-slate-50">←</button>
          <h1 className="font-bold text-slate-800 break-words min-w-0">{work.id_ordem}</h1>
          <span className="ml-auto shrink-0 flex items-center gap-2"><CountryFlag country={work.country} /><StateBadge code={work.estado} motivo={work.pendente_motivo} /></span>
        </div>
        <p className="text-slate-700">{work.denominacao}</p>
        {work.descricao && <p className="mt-1 text-sm text-slate-500">{work.descricao}</p>}
        {work.tarefas && <p className="mt-1 text-sm text-slate-600"><span className="font-medium">Tarefas:</span> {work.tarefas}</p>}
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-slate-500">
          {work.commune && <><dt className="font-medium">Localidade</dt><dd>{work.commune}</dd></>}
          {work.tipo_trabalho && <><dt className="font-medium">Tipo</dt><dd>{work.tipo_trabalho}</dd></>}
          {work.cdt && <><dt className="font-medium">Responsável</dt><dd>{work.cdt}</dd></>}
          {work.zona && <><dt className="font-medium">Zona</dt><dd>{work.zona}</dd></>}
          {work.morada && <><dt className="font-medium">Morada</dt><dd>{work.morada}</dd></>}
          {work.lat != null && <><dt className="font-medium">Coords</dt><dd>{work.lat?.toFixed?.(5)}, {work.lng?.toFixed?.(5)}</dd></>}
        </dl>
        {/* Navegação até ao local — abre a app de mapas do telemóvel com a rota. */}
        {work.lat != null && work.lng != null && (
          <div className="mt-3 flex gap-2">
            <a href={`https://www.google.com/maps/dir/?api=1&destination=${work.lat},${work.lng}`}
              target="_blank" rel="noreferrer"
              className="flex-1 rounded-lg bg-emerald-600 text-white text-center py-2.5 text-sm font-medium hover:bg-emerald-700">
              📍 Navegar (Maps)
            </a>
            <a href={`https://waze.com/ul?ll=${work.lat},${work.lng}&navigate=yes`}
              target="_blank" rel="noreferrer"
              className="flex-1 rounded-lg border border-slate-300 text-slate-700 text-center py-2.5 text-sm font-medium hover:bg-slate-50">
              🚗 Waze
            </a>
          </div>
        )}
      </div>

      {/* Trabalho devolvido: motivo bem visível para a equipa corrigir. */}
      {work.estado === 'RETORNO_INCOMPLETO' && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4">
          <div className="text-xs font-semibold text-red-800 mb-1">↩ Trabalho devolvido pelo backoffice</div>
          <p className="text-sm text-red-900 whitespace-pre-wrap">
            {devolucao ? devolucao.replace('[Devolvido ao dashboard] ', '') : 'Corrige o retorno e volta a submeter.'}
          </p>
        </div>
      )}

      {/* Exemplo de retorno do tipo de trabalho */}
      {example && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <div className="text-xs font-semibold text-amber-800 mb-1">📋 Exemplo de retorno ({work.tipo_trabalho})</div>
          <p className="text-sm text-amber-900 whitespace-pre-wrap">{example}</p>
        </div>
      )}

      {/* Anexos do trabalho (instruções, PDFs, mails) — só leitura para o terreno */}
      <Attachments workId={work.id} canEdit={false} />

      {/* Formulário de retorno */}
      <form onSubmit={onSubmit} className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
        <h2 className="font-semibold text-slate-700">Retorno do trabalho</h2>

        <label className="block">
          <span className="block text-xs font-medium text-slate-500 mb-1">Novo estado</span>
          <select value={estado} onChange={(e) => setEstado(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
            {STATES.filter((s) => ['A_FAZER', 'PENDENTE', 'NOK', 'FEITO'].includes(s.code)).map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}
          </select>
        </label>

        {estado === 'PENDENTE' && (
          <label className="block">
            <span className="block text-xs font-medium text-slate-500 mb-1">Motivo</span>
            <select value={motivo} onChange={(e) => setMotivo(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option value="">— sem motivo —</option>
              {PENDENTE_MOTIVOS.map((m) => <option key={m.code} value={m.code}>{m.label}</option>)}
            </select>
          </label>
        )}
        {estado === 'RDV_AGENDADO' && (
          <label className="block">
            <span className="block text-xs font-medium text-slate-500 mb-1">Data do RDV *</span>
            <input type="date" required value={rdv} onChange={(e) => setRdv(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </label>
        )}

        <label className="block">
          <span className="block text-xs font-medium text-slate-500 mb-1">Observações</span>
          <textarea value={observacoes} onChange={(e) => setObservacoes(e.target.value)} rows={3}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            placeholder="Notas do terreno…" />
        </label>

        {/* Ficheiros do retorno: fotos (câmara/galeria) + .zip/.rar/PDF */}
        <div>
          <span className="block text-xs font-medium text-slate-500 mb-1">
            Ficheiros (fotos, .zip, .rar, PDF)
            {files.length > 0 && <span className="ml-1 rounded-full bg-brand text-white px-1.5 text-[10px] font-bold">{files.length}</span>}
          </span>
          <div className="flex gap-2">
            <label className="flex-1 cursor-pointer rounded-lg border border-slate-300 px-2 py-2 text-sm text-center hover:bg-slate-50">
              📷 Câmara
              <input key={`cam-${files.length}`} type="file" accept="image/*" capture="environment" multiple onChange={onPickFiles} className="hidden" />
            </label>
            <label className="flex-1 cursor-pointer rounded-lg border border-slate-300 px-2 py-2 text-sm text-center hover:bg-slate-50">
              🖼️ Galeria
              <input key={`gal-${files.length}`} type="file" accept="image/*" multiple onChange={onPickFiles} className="hidden" />
            </label>
            <label className="flex-1 cursor-pointer rounded-lg border border-slate-300 px-2 py-2 text-sm text-center hover:bg-slate-50">
              📎 Ficheiro
              <input key={`fic-${files.length}`} type="file" accept=".zip,.rar,application/zip,application/x-rar-compressed,application/pdf,.doc,.docx,.xls,.xlsx" multiple onChange={onPickFiles} className="hidden" />
            </label>
          </div>
          {files.length > 0 && (
            <ul className="mt-2 space-y-1">
              {files.map((f, i) => {
                const isImg = (f.type || '').startsWith('image/');
                const mb = f.size >= 1048576 ? `${(f.size / 1048576).toFixed(1)} MB` : `${Math.round(f.size / 1024)} KB`;
                return (
                  <li key={i} className="flex items-center gap-2 rounded-lg border border-slate-200 p-1.5 text-sm">
                    {isImg && previews[i]
                      ? <img src={previews[i]} alt="" className="h-10 w-10 object-cover rounded" />
                      : <span className="h-10 w-10 flex items-center justify-center text-xl bg-slate-50 rounded">{/\.(zip|rar)$/i.test(f.name) ? '🗜️' : '📄'}</span>}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-slate-700">{f.name}</span>
                      <span className="block text-xs text-slate-400">{mb}</span>
                    </span>
                    <button type="button" onClick={() => removeFile(i)}
                      className="shrink-0 h-6 w-6 rounded-full bg-red-600 text-white text-xs leading-6">×</button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-1 text-xs text-slate-400">
            Até 750 MB por ficheiro. Podes escolher vários de uma vez (mantém o dedo num ficheiro para selecionar mais)
            ou tocar outra vez em Câmara/Galeria/Ficheiro para <span className="font-medium">adicionar</span> — os anteriores não se perdem.
          </p>
        </div>

        {/* GPS automático */}
        <div className="text-xs">
          <span className="font-medium text-slate-500">GPS: </span>
          {gpsStatus === 'locating' && <span className="text-slate-400">a localizar…</span>}
          {gpsStatus === 'ok' && <span className="text-green-600">{gps.lat.toFixed(5)}, {gps.lng.toFixed(5)}</span>}
          {gpsStatus === 'error' && <span className="text-amber-600">indisponível (continua a submeter sem GPS)</span>}
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        {submitting && progress != null && (
          <div>
            <div className="h-2 rounded bg-slate-200 overflow-hidden">
              <div className="h-full bg-brand transition-all" style={{ width: `${progress}%` }} />
            </div>
            <p className="mt-1 text-center text-xs text-slate-500">
              {progress < 100 ? `A enviar ficheiros… ${progress}%` : 'A processar no servidor…'}
            </p>
          </div>
        )}
        <button type="submit" disabled={submitting}
          className="w-full rounded-lg bg-brand text-white py-2.5 font-medium hover:bg-brand-dark disabled:opacity-50">
          {submitting ? (progress != null ? `A enviar… ${progress}%` : 'A submeter…') : 'Submeter retorno'}
        </button>
      </form>
    </div>
  );
}
