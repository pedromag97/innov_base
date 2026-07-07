// Submissão de retorno de trabalho pela equipa de terreno.
// multipart/form-data: campos + fotos (múltiplas).
import { Router } from 'express';
import multer from 'multer';
import { query, withTransaction } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { isValidState } from '../lib/states.js';
import { logHistory } from '../lib/history.js';
import { canAccessWork } from '../lib/scope.js';
import { saveWorkFile, sniffFileAt } from '../lib/storage.js';
import { tmpdir } from 'node:os';
import { unlink } from 'node:fs/promises';
import { notifyBackofficeReturn } from '../lib/notify.js';

// Em DISCO temporário (não em RAM): ficheiros até 100 MB sem rebentar a
// memória do servidor; seguem por stream para o Drive e o temp é apagado.
const upload = multer({
  storage: multer.diskStorage({ destination: tmpdir() }),
  limits: { fileSize: 750 * 1024 * 1024, files: 15 }, // 750MB/ficheiro, até 15
});

const router = Router();
router.use(requireAuth);

// POST /api/works/:id/returns
// form-data: new_estado, observacoes, gps_lat, gps_lng, files[] (fotos, zip, rar, pdf…)
router.post('/:id/returns', upload.array('files', 15), async (req, res) => {
  const workId = req.params.id;
  const { new_estado, pendente_motivo, rdv_data, observacoes, gps_lat, gps_lng, client_uuid } = req.body || {};

  // Idempotência: se este client_uuid já foi processado (reenvio da fila offline
  // após uma resposta perdida), devolve o retorno existente sem duplicar nada.
  if (client_uuid) {
    const { rows } = await query('SELECT * FROM work_returns WHERE client_uuid = $1', [client_uuid]);
    if (rows[0]) {
      // Apaga os temporários deste reenvio (os ficheiros já cá estão da 1ª vez).
      for (const f of req.files || []) unlink(f.path).catch(() => {});
      const atts = await query(
        `SELECT id, filename, mime_type, size, kind, origem FROM work_attachments
          WHERE work_id = $1 AND origem = 'RETORNO' ORDER BY created_at`,
        [rows[0].work_id]
      );
      return res.status(200).json({ return: { ...rows[0], attachments: atts.rows, upload_errors: [], replayed: true } });
    }
  }

  if (!new_estado || !isValidState(new_estado)) {
    return res.status(400).json({ error: 'Estado inválido' });
  }
  const motivo = new_estado === 'PENDENTE' ? (pendente_motivo || null) : null;
  const rdv = new_estado === 'RDV_AGENDADO' ? (rdv_data || null) : null;
  if (new_estado === 'RDV_AGENDADO' && !rdv) {
    return res.status(400).json({ error: 'Indique a data do RDV.' });
  }

  // Resultado da transação: cria retorno, atualiza estado do trabalho, histórico.
  let outcome;
  try {
    outcome = await withTransaction(async (client) => {
      const { rows: works } = await client.query('SELECT * FROM works WHERE id = $1 FOR UPDATE', [workId]);
      const work = works[0];
      const departamento = work?.department_id
        ? (await client.query('SELECT name FROM departments WHERE id = $1', [work.department_id])).rows[0]?.name
        : null;
      if (!work) return { notFound: true };

      // Só pode submeter retorno em trabalhos do seu âmbito.
      if (!canAccessWork(req.user, work)) {
        return { forbidden: true };
      }

      const prevEstado = work.estado;
      const { rows: retRows } = await client.query(
        `INSERT INTO work_returns (work_id, user_id, team_id, new_estado, prev_estado, observacoes, gps_lat, gps_lng, client_uuid)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [workId, req.user.uid, req.user.team_id || work.team_id, new_estado, prevEstado,
         observacoes || null,
         gps_lat ? parseFloat(gps_lat) : null,
         gps_lng ? parseFloat(gps_lng) : null,
         client_uuid || null]
      );
      const ret = retRows[0];

      // Atualiza o estado (+ motivo + RDV) e coloca o trabalho na fila "a entregar".
      await client.query('UPDATE works SET estado = $1, pendente_motivo = $2, rdv_data = $3, pending_delivery = true WHERE id = $4', [new_estado, motivo, rdv, workId]);

      // Histórico: estado + retorno.
      await logHistory(client, {
        workId, userId: req.user.uid, action: 'RETURN',
        field: 'estado', oldValue: prevEstado, newValue: new_estado,
        note: observacoes || null,
      });

      return { work, ret, departamento };
    });
  } catch (err) {
    return res.status(500).json({ error: 'Falha ao registar retorno' });
  }

  if (outcome.notFound) return res.status(404).json({ error: 'Trabalho não encontrado' });
  if (outcome.forbidden) return res.status(403).json({ error: 'Sem acesso a este trabalho' });

  const { work, ret, departamento } = outcome;

  // Ficheiros do retorno (fotos, .zip, .rar, PDF…) guardados no servidor como
  // anexos do trabalho. Fora da transação; falhas não revertem o retorno mas
  // são reportadas ao cliente em upload_errors (nada de falhas silenciosas).
  const attachments = [];
  const uploadErrors = [];
  for (const file of req.files || []) {
    try {
      const { kind, blocked } = await sniffFileAt(file.path, file.originalname, file.mimetype);
      if (blocked) { uploadErrors.push({ filename: file.originalname, error: 'Tipo de ficheiro não permitido' }); continue; }
      const stored = await saveWorkFile({ workId: work.id, idOrdem: work.id_ordem, departamento, filePath: file.path, originalName: file.originalname, mimeType: file.mimetype, subfolder: 'Retorno' });
      const { rows } = await query(
        `INSERT INTO work_attachments (work_id, filename, stored_name, mime_type, size, kind, origem, uploaded_by)
         VALUES ($1,$2,$3,$4,$5,$6,'RETORNO',$7) RETURNING id, filename, mime_type, size, kind, origem`,
        [work.id, file.originalname, stored, file.mimetype, file.size, kind, req.user.uid]
      );
      attachments.push(rows[0]);
    } catch (err) {
      console.warn('[returns] upload de ficheiro falhou:', err.message);
      uploadErrors.push({ filename: file.originalname, error: 'Falha no envio' });
    } finally {
      unlink(file.path).catch(() => {}); // apaga o temporário
    }
  }

  // Notifica o backoffice (não bloqueia a resposta em caso de falha).
  notifyBackofficeReturn({
    work, ret, teamName: null, userName: req.user.email,
  }).catch(() => {});

  res.status(201).json({ return: { ...ret, attachments, upload_errors: uploadErrors } });
});

export default router;
