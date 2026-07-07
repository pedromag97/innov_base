// Estatísticas de produção (gestão): concluídos por semana e por equipa,
// tempo médio até entrega, taxa de NOK, distribuição por estado.
// Fonte: work_returns (o que o terreno submeteu) + works (datas de entrega).
import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth, requireRole('ADMIN', 'GERENTE'));

router.get('/', async (_req, res) => {
  const [weeks, teams, nok, cycle, estados] = await Promise.all([
    // Retornos FEITO por semana (últimas 12 semanas).
    query(`SELECT to_char(date_trunc('week', created_at), 'YYYY-MM-DD') AS week, count(*)::int AS n
             FROM work_returns
            WHERE new_estado = 'FEITO' AND created_at > now() - interval '84 days'
            GROUP BY 1 ORDER BY 1`),
    // FEITO por equipa (últimos 30 dias).
    query(`SELECT COALESCE(t.name, 'Sem equipa') AS team, count(*)::int AS n
             FROM work_returns r LEFT JOIN teams t ON t.id = r.team_id
            WHERE r.new_estado = 'FEITO' AND r.created_at > now() - interval '30 days'
            GROUP BY 1 ORDER BY n DESC`),
    // Taxa de NOK sobre todos os retornos (últimos 90 dias).
    query(`SELECT count(*) FILTER (WHERE new_estado = 'NOK')::int AS nok, count(*)::int AS total
             FROM work_returns WHERE created_at > now() - interval '90 days'`),
    // Tempo médio criação -> entrega (dias), entregues nos últimos 90 dias.
    query(`SELECT round(avg(EXTRACT(EPOCH FROM (delivered_at - created_at)) / 86400)::numeric, 1)::float AS avg_days,
                  count(*)::int AS n
             FROM works
            WHERE delivered_at IS NOT NULL AND delivered_at > now() - interval '90 days'
              AND deleted_at IS NULL`),
    // Distribuição atual por estado (ativos).
    query(`SELECT estado, count(*)::int AS n FROM works WHERE deleted_at IS NULL GROUP BY estado ORDER BY n DESC`),
  ]);

  res.json({
    weeks: weeks.rows,
    teams: teams.rows,
    nok: nok.rows[0],
    cycle: cycle.rows[0],
    estados: estados.rows,
  });
});

export default router;
