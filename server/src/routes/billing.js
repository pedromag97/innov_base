// Faturação: tickets já entregues, com valor produzido + estado do attachement
// e fecho mensal — faturado_mes NULL = por faturar; 'YYYY-MM' = faturado nesse mês.
// Acesso: ADMIN e GERENTE (veem tudo).
import { Router } from 'express';
import ExcelJS from 'exceljs';
import { query, withTransaction } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { logHistory } from '../lib/history.js';

const router = Router();
router.use(requireAuth, requireRole('ADMIN', 'GERENTE'));

const MES_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const SELECT_WORKS = `
  SELECT w.id, w.id_ordem, w.denominacao, w.commune, w.tipo_trabalho, w.cdt,
         w.country, w.zona, w.department_id, w.team_id, w.delivered_at, w.avenca,
         w.valor, w.attachement_feito, w.attachement_enviado,
         w.faturado_mes, w.faturado_em,
         t.name AS team_name, d.code AS department_code, d.name AS department_name
    FROM works w
    LEFT JOIN teams t ON t.id = w.team_id
    LEFT JOIN departments d ON d.id = w.department_id`;

function buildWhere(req) {
  const where = ["w.estado = 'ENTREGUE'", 'w.deleted_at IS NULL'];
  const params = [];
  if (req.query.department_id) { params.push(req.query.department_id); where.push(`w.department_id = $${params.length}`); }
  if (req.query.country) { params.push(req.query.country); where.push(`w.country = $${params.length}`); }
  return { where, params };
}

// GET /api/billing — entregues (por faturar + faturados) + totais/estatísticas.
router.get('/', async (req, res) => {
  const { where, params } = buildWhere(req);
  const { rows: works } = await query(
    `${SELECT_WORKS} WHERE ${where.join(' AND ')}
      ORDER BY w.faturado_mes DESC NULLS FIRST, d.name NULLS LAST, w.delivered_at DESC NULLS LAST`,
    params
  );

  // Estatísticas: por faturar, por mês fechado, por departamento e por equipa.
  const val = (w) => Number(w.valor) || 0;
  const open = works.filter((w) => !w.faturado_mes);
  const byMonth = new Map();
  const byDept = new Map();
  const byTeam = new Map();
  for (const w of works) {
    if (w.faturado_mes) {
      if (!byMonth.has(w.faturado_mes)) byMonth.set(w.faturado_mes, { mes: w.faturado_mes, count: 0, valor: 0 });
      const m = byMonth.get(w.faturado_mes); m.count += 1; m.valor += val(w);

      const dk = w.department_name || (w.country === 'PT' ? 'Portugal' : 'Sem departamento');
      if (!byDept.has(dk)) byDept.set(dk, { department: dk, count: 0, valor: 0 });
      const g = byDept.get(dk); g.count += 1; g.valor += val(w);

      const tk = w.team_name || 'Sem equipa';
      if (!byTeam.has(tk)) byTeam.set(tk, { team: tk, count: 0, valor: 0 });
      const t = byTeam.get(tk); t.count += 1; t.valor += val(w);
    }
  }

  res.json({
    works,
    stats: {
      open: { count: open.length, valor: open.reduce((s, w) => s + val(w), 0) },
      billed: {
        count: works.length - open.length,
        valor: works.reduce((s, w) => s + (w.faturado_mes ? val(w) : 0), 0),
      },
      months: [...byMonth.values()].sort((a, b) => b.mes.localeCompare(a.mes)),
      departments: [...byDept.values()].sort((a, b) => a.department.localeCompare(b.department)),
      teams: [...byTeam.values()].sort((a, b) => b.valor - a.valor),
    },
  });
});

// POST /api/billing/close — fecha os trabalhos escolhidos num mês.
// body: { work_ids: [..], mes: 'YYYY-MM' }
router.post('/close', async (req, res) => {
  const { work_ids, mes } = req.body || {};
  if (!Array.isArray(work_ids) || !work_ids.length) return res.status(400).json({ error: 'Escolhe pelo menos um trabalho.' });
  if (!MES_RE.test(String(mes || ''))) return res.status(400).json({ error: 'Mês inválido (formato AAAA-MM).' });

  const updated = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE works SET faturado_mes = $1, faturado_em = now(), updated_at = now()
        WHERE id = ANY($2::int[]) AND estado = 'ENTREGUE' AND faturado_mes IS NULL
        RETURNING id`,
      [mes, work_ids]
    );
    for (const r of rows) {
      await logHistory(client, {
        workId: r.id, userId: req.user.uid, action: 'BILLING',
        field: 'faturado_mes', oldValue: null, newValue: mes,
      });
    }
    return rows;
  });
  res.json({ closed: updated.length, mes });
});

// POST /api/billing/reopen — devolve trabalhos ao "por faturar".
// body: { work_ids: [..] }
router.post('/reopen', async (req, res) => {
  const { work_ids } = req.body || {};
  if (!Array.isArray(work_ids) || !work_ids.length) return res.status(400).json({ error: 'Escolhe pelo menos um trabalho.' });

  const updated = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE works SET faturado_mes = NULL, faturado_em = NULL, updated_at = now()
        WHERE id = ANY($1::int[]) AND estado = 'ENTREGUE' AND faturado_mes IS NOT NULL
        RETURNING id, faturado_mes`,
      [work_ids]
    );
    for (const r of rows) {
      await logHistory(client, {
        workId: r.id, userId: req.user.uid, action: 'BILLING',
        field: 'faturado_mes', oldValue: r.faturado_mes, newValue: null,
      });
    }
    return rows;
  });
  res.json({ reopened: updated.length });
});

// GET /api/billing/export — Excel dos trabalhos FATURADOS (?mes=YYYY-MM opcional).
router.get('/export', async (req, res) => {
  const { where, params } = buildWhere(req);
  where.push('w.faturado_mes IS NOT NULL');
  if (req.query.mes) {
    if (!MES_RE.test(String(req.query.mes))) return res.status(400).json({ error: 'Mês inválido' });
    params.push(req.query.mes);
    where.push(`w.faturado_mes = $${params.length}`);
  }
  const { rows: works } = await query(
    `${SELECT_WORKS} WHERE ${where.join(' AND ')}
      ORDER BY w.faturado_mes DESC, d.name NULLS LAST, w.delivered_at`,
    params
  );

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Faturação');
  ws.columns = [
    { header: 'Mês', key: 'mes', width: 10 },
    { header: 'Departamento', key: 'dep', width: 14 },
    { header: 'Zona', key: 'zona', width: 14 },
    { header: 'ID Ordem / Dossier', key: 'ordem', width: 42 },
    { header: 'Denominação', key: 'den', width: 34 },
    { header: 'Commune', key: 'com', width: 18 },
    { header: 'Tipo de trabalho', key: 'tipo', width: 22 },
    { header: 'Equipa', key: 'eq', width: 18 },
    { header: 'CDT', key: 'cdt', width: 16 },
    { header: 'Entregue em', key: 'ent', width: 13 },
    { header: 'Att. feito', key: 'af', width: 9 },
    { header: 'Att. enviado', key: 'ae', width: 11 },
    { header: 'Valor (€)', key: 'valor', width: 12 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.autoFilter = { from: 'A1', to: 'N1' };

  // Linhas + subtotal por mês.
  let curMes = null, mesTotal = 0, grand = 0;
  const flushSubtotal = () => {
    if (curMes == null) return;
    const r = ws.addRow({ ordem: `Total ${curMes}`, valor: mesTotal });
    r.font = { bold: true };
    r.getCell('valor').numFmt = '#,##0.00 "€"';
    mesTotal = 0;
  };
  for (const w of works) {
    if (w.faturado_mes !== curMes) { flushSubtotal(); curMes = w.faturado_mes; }
    const v = Number(w.valor) || 0;
    mesTotal += v; grand += v;
    const row = ws.addRow({
      mes: w.faturado_mes,
      dep: w.department_name || (w.country === 'PT' ? 'Portugal' : ''),
      zona: w.zona || '', ordem: w.id_ordem, den: w.denominacao || '',
      com: w.commune || '', tipo: w.tipo_trabalho || '', eq: w.team_name || '', cdt: w.cdt || '',
      ent: w.delivered_at ? new Date(w.delivered_at).toISOString().slice(0, 10) : '',
      af: w.attachement_feito ? 'Sim' : 'Não', ae: w.attachement_enviado ? 'Sim' : 'Não',
      valor: v,
    });
    row.getCell('valor').numFmt = '#,##0.00 "€"';
  }
  flushSubtotal();
  const totalRow = ws.addRow({ ordem: 'TOTAL GERAL', valor: grand });
  totalRow.font = { bold: true };
  totalRow.getCell('valor').numFmt = '#,##0.00 "€"';

  const name = req.query.mes ? `faturacao-${req.query.mes}.xlsx` : 'faturacao.xlsx';
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  await wb.xlsx.write(res);
  res.end();
});

export default router;
