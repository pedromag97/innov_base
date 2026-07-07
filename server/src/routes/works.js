// Rotas de trabalhos (works). Âmbito por papel (ver lib/scope.js).
import { Router } from 'express';
import { query, withTransaction } from '../db.js';
import { requireAuth, requireManageWorks } from '../middleware/auth.js';
import { isValidState, isValidMotivo } from '../lib/states.js';
import { logHistory, logDiff } from '../lib/history.js';
import { worksScope, canAccessWork, canMutateWork } from '../lib/scope.js';
import { geocodeWork } from '../lib/geocode.js';

const MANAGE_ROLES = ['ADMIN', 'GERENTE', 'BACKOFFICE', 'CDT'];

const router = Router();
router.use(requireAuth);

// Campos editáveis.
const EDITABLE = ['id_ordem', 'denominacao', 'descricao', 'lat', 'lng', 'morada', 'geocoded', 'estado', 'pendente_motivo', 'rdv_data',
  'data_entrega', 'data_limite', 'country', 'zona', 'department_id', 'team_id', 'commune', 'tipo_trabalho', 'cdt', 'tarefas', 'ticket_ref',
  'valor', 'attachement_feito', 'attachement_enviado', 'visivel_terreno'];

// Coordenadas em falta? Geocodifica a partir da morada -> commune (degrada suave).
function hasCoords(lat, lng) { return lat != null && lat !== '' && lng != null && lng !== ''; }

// Carrega os campos de âmbito de um trabalho (p/ verificações de acesso).
async function getWorkScopeRow(id) {
  const { rows } = await query('SELECT id, country, department_id, team_id FROM works WHERE id = $1', [id]);
  return rows[0] || null;
}

// Zona de um departamento (a zona do trabalho é a do departamento).
async function deptZona(id) {
  if (!id) return null;
  const { rows } = await query('SELECT zona FROM departments WHERE id = $1', [id]);
  return rows[0]?.zona || null;
}

// ─── GET /api/works ─────────────────────────────────────────────────────
// Filtros: ?estado=&team_id=&country=&zona=&department_id=&cdt=&tipo_trabalho=&q=
// Âmbito aplicado conforme o papel do utilizador.
router.get('/', async (req, res) => {
  const { estado, pendente_motivo, team_id, country, zona, department_id, cdt, tipo_trabalho, q } = req.query;
  const where = [];
  const params = [];
  const add = (clause, val) => { params.push(val); where.push(clause.replace('?', `$${params.length}`)); };

  if (estado) add('w.estado = ?', estado);
  if (pendente_motivo) add('w.pendente_motivo = ?', pendente_motivo);
  if (team_id) add('w.team_id = ?', team_id);
  if (country) add('w.country = ?', country);
  if (zona) add('w.zona = ?', zona);
  if (department_id) add('w.department_id = ?', department_id);
  if (cdt) add('w.cdt = ?', cdt);
  if (tipo_trabalho) add('w.tipo_trabalho = ?', tipo_trabalho);
  // Dashboard: só trabalhos ativos. FEITO->Entregas, ENTREGUE->Faturação, NOK->página NOK,
  // e Pendente com 'GC - CRVT Enviado' -> página própria (aguarda resposta).
  // Nota: IS DISTINCT FROM é NULL-safe — um PENDENTE sem motivo (NULL) tem de aparecer.
  if (req.query.active) where.push("w.estado NOT IN ('FEITO','ENTREGUE','NOK')");
  // Equipa de terreno: só vê trabalhos visíveis e acionáveis (A Fazer / RDV Agendado).
  if (req.user.role === 'TERRENO') {
    where.push('w.visivel_terreno = true');
    where.push("w.estado IN ('A_FAZER','RDV_AGENDADO','RETORNO_INCOMPLETO')");
  }
  if (q) {
    params.push(`%${q}%`);
    const p = `$${params.length}`;
    where.push(`(w.id_ordem ILIKE ${p} OR w.denominacao ILIKE ${p} OR w.commune ILIKE ${p} OR w.tipo_trabalho ILIKE ${p} OR w.cdt ILIKE ${p} OR w.zona ILIKE ${p})`);
  }

  // Soft-delete: apagados ficam fora de todas as listas (?deleted=1 mostra-os, só gestão).
  if (req.query.deleted && MANAGE_ROLES.includes(req.user.role)) where.push('w.deleted_at IS NOT NULL');
  else where.push('w.deleted_at IS NULL');

  // Âmbito por papel (placeholders continuam a partir de params.length).
  const scope = worksScope(req.user, params.length);
  if (scope.clause) { where.push(scope.clause); params.push(...scope.params); }

  // Paginação: por omissão devolve até 500 (chega de sobra hoje); total no campo `total`.
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 500, 1), 2000);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  params.push(limit, offset);

  const { rows } = await query(
    `SELECT w.*, t.name AS team_name, d.code AS department_code, d.name AS department_name,
            count(*) OVER() AS _total
       FROM works w
       LEFT JOIN teams t ON t.id = w.team_id
       LEFT JOIN departments d ON d.id = w.department_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY w.updated_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  const total = rows[0] ? Number(rows[0]._total) : 0;
  res.json({ works: rows.map(({ _total, ...w }) => w), total, limit, offset });
});

// ─── GET /api/works/:id ─────────────────────────────────────────────────
router.get('/:id', async (req, res) => {
  const { rows } = await query(
    `SELECT w.*, t.name AS team_name, d.code AS department_code, d.name AS department_name
       FROM works w
       LEFT JOIN teams t ON t.id = w.team_id
       LEFT JOIN departments d ON d.id = w.department_id
       WHERE w.id = $1`,
    [req.params.id]
  );
  const work = rows[0];
  if (!work) return res.status(404).json({ error: 'Trabalho não encontrado' });
  if (!canAccessWork(req.user, work)) return res.status(403).json({ error: 'Sem acesso a este trabalho' });
  res.json({ work });
});

// ─── GET /api/works/:id/history ─────────────────────────────────────────
router.get('/:id/history', async (req, res) => {
  const w = await getWorkScopeRow(req.params.id);
  if (!w) return res.status(404).json({ error: 'Trabalho não encontrado' });
  if (!canAccessWork(req.user, w)) return res.status(403).json({ error: 'Sem acesso' });
  const { rows } = await query(
    `SELECT h.*, u.name AS user_name, u.email AS user_email
       FROM work_history h LEFT JOIN users u ON u.id = h.user_id
       WHERE h.work_id = $1 ORDER BY h.created_at DESC`,
    [req.params.id]
  );
  res.json({ history: rows });
});

// ─── GET /api/works/:id/returns ─────────────────────────────────────────
router.get('/:id/returns', async (req, res) => {
  const w = await getWorkScopeRow(req.params.id);
  if (!w) return res.status(404).json({ error: 'Trabalho não encontrado' });
  if (!canAccessWork(req.user, w)) return res.status(403).json({ error: 'Sem acesso' });
  const { rows } = await query(
    `SELECT r.*, u.name AS user_name,
            COALESCE(json_agg(json_build_object('id', p.id, 'url', p.url, 'thumb_url', p.thumb_url))
                     FILTER (WHERE p.id IS NOT NULL), '[]') AS photos
       FROM work_returns r
       LEFT JOIN users u ON u.id = r.user_id
       LEFT JOIN work_photos p ON p.return_id = r.id
       WHERE r.work_id = $1
       GROUP BY r.id, u.name
       ORDER BY r.created_at DESC`,
    [req.params.id]
  );
  res.json({ returns: rows });
});

// ─── POST /api/works ────────────────────────────────────────────────────
router.post('/', requireManageWorks, async (req, res) => {
  const b = req.body || {};
  if (!b.id_ordem || !b.denominacao) {
    return res.status(400).json({ error: 'id_ordem e denominacao são obrigatórios' });
  }
  if (b.estado && !isValidState(b.estado)) {
    return res.status(400).json({ error: `Estado inválido: ${b.estado}` });
  }
  if (b.pendente_motivo && !isValidMotivo(b.pendente_motivo)) {
    return res.status(400).json({ error: `Motivo inválido: ${b.pendente_motivo}` });
  }
  if (!hasCoords(b.lat, b.lng) && !b.morada && !b.commune) {
    return res.status(400).json({ error: 'Indique coordenadas, morada ou commune' });
  }
  // Âmbito: só pode criar dentro do seu país/departamento.
  if (!canMutateWork(req.user, { country: b.country || 'PT', department_id: b.department_id || null })) {
    return res.status(403).json({ error: 'Fora do seu âmbito (país/departamento)' });
  }
  // Geocodificação automática: sem coordenadas, obtém-as da morada -> commune.
  let lat = hasCoords(b.lat, b.lng) ? b.lat : null;
  let lng = hasCoords(b.lat, b.lng) ? b.lng : null;
  let geocoded = false;
  if (lat == null) {
    const g = await geocodeWork({ morada: b.morada, commune: b.commune, country: b.country || 'PT' });
    if (g.found) { lat = g.lat; lng = g.lng; geocoded = true; }
  }
  // Motivo só faz sentido em PENDENTE.
  const motivo = (b.estado || 'PENDENTE') === 'PENDENTE' ? (b.pendente_motivo || null) : null;
  // RDV: data obrigatória quando RDV_AGENDADO; ignorada nos outros estados.
  const rdv = b.estado === 'RDV_AGENDADO' ? (b.rdv_data || null) : null;
  if (b.estado === 'RDV_AGENDADO' && !rdv) {
    return res.status(400).json({ error: 'Indique a data do RDV (obrigatória quando RDV Agendado).' });
  }
  // Zona = zona do departamento (se houver departamento).
  if (b.department_id) b.zona = await deptZona(b.department_id);
  try {
    const work = await withTransaction(async (client) => {
      const valor = b.valor === '' || b.valor == null ? null : b.valor;
      const { rows } = await client.query(
        `INSERT INTO works (id_ordem, denominacao, descricao, commune, tipo_trabalho, cdt, tarefas, ticket_ref, valor,
                            lat, lng, geocoded, morada, estado, pendente_motivo, rdv_data, data_entrega, data_limite, visivel_terreno, country, zona, department_id, team_id, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,COALESCE($14,'PENDENTE'),$15,$16,$17,$18,$19,COALESCE($20,'PT'),$21,$22,$23,$24)
         RETURNING *`,
        [b.id_ordem, b.denominacao, b.descricao || null, b.commune || null,
         b.tipo_trabalho || null, b.cdt || null, b.tarefas || null, b.ticket_ref || null, valor,
         lat, lng, geocoded, b.morada || null, b.estado || null, motivo, rdv, b.data_entrega || null, b.data_limite || null,
         b.visivel_terreno !== false, b.country || null, b.zona || null, b.department_id || null, b.team_id || null, req.user.uid]
      );
      await logHistory(client, { workId: rows[0].id, userId: req.user.uid, action: 'CREATE', note: b.id_ordem });
      return rows[0];
    });
    res.status(201).json({ work });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Já existe um trabalho com esta chave' });
    throw err;
  }
});

// ─── POST /api/works/avenca ─────────────────────────────────────────────
// "Dia à avença": trabalho faturado à jornada. Só departamento, equipa, preço
// do dia, data e comentário. Entra direto na faturação (ENTREGUE) — não passa
// pelo dashboard nem pelo terreno.
router.post('/avenca', requireManageWorks, async (req, res) => {
  const b = req.body || {};
  const valor = b.valor === '' || b.valor == null ? null : Number(b.valor);
  const comentario = String(b.comentario || '').trim();
  if (!b.department_id) return res.status(400).json({ error: 'Escolhe o departamento.' });
  if (!b.team_id) return res.status(400).json({ error: 'Escolhe a equipa.' });
  if (valor == null || !(valor > 0)) return res.status(400).json({ error: 'Indica o preço do dia (maior que 0).' });
  if (!comentario) return res.status(400).json({ error: 'Escreve um comentário sobre o trabalho do dia.' });

  const { rows: deps } = await query('SELECT country, zona, name FROM departments WHERE id = $1', [b.department_id]);
  const dep = deps[0];
  if (!dep) return res.status(400).json({ error: 'Departamento inválido.' });
  if (!canMutateWork(req.user, { country: dep.country, department_id: Number(b.department_id) })) {
    return res.status(403).json({ error: 'Fora do seu âmbito (país/departamento)' });
  }
  const { rows: teams } = await query('SELECT name FROM teams WHERE id = $1 AND department_id = $2', [b.team_id, b.department_id]);
  if (!teams[0]) return res.status(400).json({ error: 'A equipa não pertence a esse departamento.' });

  const data = /^\d{4}-\d{2}-\d{2}$/.test(String(b.data || '')) ? b.data : null;
  const titulo = `Avença · ${teams[0].name}${data ? ` · ${data}` : ''}`;

  const work = await withTransaction(async (client) => {
    // avença já nasce ENTREGUE (vai direto para faturação); sem attachement a
    // produzir, marca-se como feito — falta só o envio da fatura.
    const { rows } = await client.query(
      `INSERT INTO works (id_ordem, denominacao, tipo_trabalho, tarefas, valor, estado, avenca,
                          delivered_at, data_entrega, attachement_feito, visivel_terreno,
                          country, zona, department_id, team_id, created_by)
       VALUES ($1,$2,'Avença',$3,$4,'ENTREGUE',true,
               COALESCE($5::date, now()), $5, true, false,
               $6,$7,$8,$9,$10)
       RETURNING *`,
      [titulo, comentario, comentario, valor, data, dep.country, dep.zona, b.department_id, b.team_id, req.user.uid]
    );
    await logHistory(client, { workId: rows[0].id, userId: req.user.uid, action: 'CREATE', note: `Avença ${valor}€` });
    return rows[0];
  });
  res.status(201).json({ work });
});

// ─── PUT /api/works/:id ─────────────────────────────────────────────────
router.put('/:id', requireManageWorks, async (req, res) => {
  const b = req.body || {};
  if (b.estado && !isValidState(b.estado)) {
    return res.status(400).json({ error: `Estado inválido: ${b.estado}` });
  }
  if (b.pendente_motivo && !isValidMotivo(b.pendente_motivo)) {
    return res.status(400).json({ error: `Motivo inválido: ${b.pendente_motivo}` });
  }
  // Se o estado deixa de ser PENDENTE, limpa o motivo automaticamente.
  if ('estado' in b && b.estado !== 'PENDENTE') b.pendente_motivo = null;
  // Se o estado deixa de ser RDV_AGENDADO, limpa a data de RDV.
  if ('estado' in b && b.estado !== 'RDV_AGENDADO') b.rdv_data = null;
  // Se muda de departamento, a zona acompanha a do departamento.
  if ('department_id' in b && b.department_id) b.zona = await deptZona(b.department_id);
  // Geocodificação automática: ao editar morada/commune sem coordenadas, obtém-as.
  if (('morada' in b || 'commune' in b) && !hasCoords(b.lat, b.lng)) {
    const g = await geocodeWork({ morada: b.morada, commune: b.commune, country: b.country });
    if (g.found) { b.lat = g.lat; b.lng = g.lng; b.geocoded = true; }
  }
  const updates = EDITABLE.filter((f) => f in b);
  if (updates.length === 0) return res.status(400).json({ error: 'Nada para atualizar' });

  const result = await withTransaction(async (client) => {
    const { rows: existing } = await client.query('SELECT * FROM works WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!existing[0]) return { notFound: true };
    if (existing[0].deleted_at) return { deleted: true };
    // Âmbito: tem de poder mexer no trabalho atual E no resultado (país/dept finais).
    if (!canMutateWork(req.user, existing[0])) return { forbidden: true };
    const finalCountry = 'country' in b ? b.country : existing[0].country;
    const finalDept = 'department_id' in b ? b.department_id : existing[0].department_id;
    if (!canMutateWork(req.user, { country: finalCountry, department_id: finalDept })) return { forbidden: true };
    // RDV: se o estado final é RDV_AGENDADO, a data é obrigatória.
    const finalEstado = 'estado' in b ? b.estado : existing[0].estado;
    const finalRdv = 'rdv_data' in b ? b.rdv_data : existing[0].rdv_data;
    if (finalEstado === 'RDV_AGENDADO' && !finalRdv) return { needRdv: true };

    const setParts = updates.map((f, i) => `${f} = $${i + 1}`);
    const values = updates.map((f) => b[f]);
    values.push(req.params.id);
    const { rows } = await client.query(
      `UPDATE works SET ${setParts.join(', ')} WHERE id = $${values.length} RETURNING *`,
      values
    );
    await logDiff(client, { workId: rows[0].id, userId: req.user.uid, before: existing[0], after: rows[0], fields: updates });
    return { work: rows[0] };
  });
  if (result.notFound) return res.status(404).json({ error: 'Trabalho não encontrado' });
  if (result.deleted) return res.status(409).json({ error: 'Este trabalho está apagado — recupera-o primeiro.' });
  if (result.forbidden) return res.status(403).json({ error: 'Fora do seu âmbito' });
  if (result.needRdv) return res.status(400).json({ error: 'Indique a data do RDV (obrigatória quando RDV Agendado).' });
  res.json({ work: result.work });
});

// ─── DELETE /api/works/:id ──────────────────────────────────────────────
// Soft-delete: marca deleted_at (sai de todas as listas); purga automática aos 30 dias.
router.delete('/:id', requireManageWorks, async (req, res) => {
  const w = await getWorkScopeRow(req.params.id);
  if (!w) return res.status(404).json({ error: 'Trabalho não encontrado' });
  if (!canMutateWork(req.user, w)) return res.status(403).json({ error: 'Fora do seu âmbito' });
  await query('UPDATE works SET deleted_at = now(), updated_at = now() WHERE id = $1', [req.params.id]);
  await query(
    `INSERT INTO work_history (work_id, user_id, action) VALUES ($1, $2, 'DELETE')`,
    [req.params.id, req.user.uid]
  ).catch(() => {});
  res.json({ ok: true, recoverable_days: 30 });
});

// POST /api/works/:id/restore — recupera um trabalho apagado (dentro dos 30 dias).
router.post('/:id/restore', requireManageWorks, async (req, res) => {
  const w = await getWorkScopeRow(req.params.id);
  if (!w) return res.status(404).json({ error: 'Trabalho não encontrado' });
  if (!canMutateWork(req.user, w)) return res.status(403).json({ error: 'Fora do seu âmbito' });
  const { rows } = await query(
    `UPDATE works SET deleted_at = NULL, updated_at = now() WHERE id = $1 AND deleted_at IS NOT NULL RETURNING id`,
    [req.params.id]
  );
  if (!rows[0]) return res.status(409).json({ error: 'O trabalho não está apagado' });
  await query(
    `INSERT INTO work_history (work_id, user_id, action) VALUES ($1, $2, 'RESTORE')`,
    [req.params.id, req.user.uid]
  ).catch(() => {});
  res.json({ ok: true });
});

export default router;
