// Anexos do trabalho (PDF/imagens/mails). Ficheiros no servidor, metadados na DB.
// Listar/descarregar: qualquer autenticado com acesso (inclui equipa de terreno).
// Carregar/apagar: papéis de gestão, dentro do seu âmbito.
import { Router } from 'express';
import multer from 'multer';
import archiver from 'archiver';
import jwt from 'jsonwebtoken';
import config from '../config.js';
import { query } from '../db.js';
import { requireAuth, requireManageWorks } from '../middleware/auth.js';
import { canAccessWork, canMutateWork } from '../lib/scope.js';
import { saveWorkFile, getWorkFileStream, removeWorkFile, sniffFileAt } from '../lib/storage.js';
import { tmpdir } from 'node:os';
import { unlink } from 'node:fs/promises';

// Em disco temporário + streaming (ver returns.js) — até 100 MB por ficheiro.
const upload = multer({
  storage: multer.diskStorage({ destination: tmpdir() }),
  limits: { fileSize: 100 * 1024 * 1024, files: 10 },
});

const router = Router();

// Serve o ficheiro em streaming (nunca carrega para a memória).
async function serveDownload(req, res) {
  const { rows } = await query('SELECT * FROM work_attachments WHERE id = $1 AND work_id = $2', [req.params.attId, req.params.id]);
  const a = rows[0];
  if (!a) return res.status(404).json({ error: 'Anexo não encontrado' });
  const stream = await getWorkFileStream(req.params.id, a.stored_name);
  if (!stream) return res.status(404).json({ error: 'Ficheiro em falta' });
  res.setHeader('Content-Type', a.mime_type || 'application/octet-stream');
  // ?dl=1 força download (usado no modo app do telemóvel, sem abas novas)
  const disp = req.query.dl ? 'attachment' : 'inline';
  res.setHeader('Content-Disposition', `${disp}; filename*=UTF-8''${encodeURIComponent(a.filename)}`);
  if (a.size) res.setHeader('Content-Length', a.size);
  stream.on('error', () => { if (!res.headersSent) res.status(502).json({ error: 'Falha ao ler o ficheiro' }); });
  stream.pipe(res);
}

// Zip com TODOS os ficheiros do retorno, em streaming (sem passar pela RAM).
async function serveReturnZip(req, res) {
  const { rows: wrows } = await query('SELECT id_ordem FROM works WHERE id = $1', [req.params.id]);
  if (!wrows[0]) return res.status(404).json({ error: 'Trabalho não encontrado' });
  const { rows: files } = await query(
    "SELECT filename, stored_name FROM work_attachments WHERE work_id = $1 AND origem = 'RETORNO' ORDER BY created_at",
    [req.params.id]
  );
  if (!files.length) return res.status(404).json({ error: 'Este trabalho não tem ficheiros de retorno' });

  const zipName = `retorno-${String(wrows[0].id_ordem).replace(/[^\w.-]+/g, '_')}.zip`;
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(zipName)}`);
  // store: fotos e .zip do terreno já vêm comprimidos — voltar a comprimir só atrasa.
  const zip = archiver('zip', { store: true });
  zip.on('error', (err) => {
    if (!res.headersSent) res.status(502).json({ error: 'Falha a criar o zip' });
    else res.destroy(err);
  });
  zip.pipe(res);
  const vistos = new Map(); // nomes repetidos → "foto (2).jpg"
  for (const f of files) {
    const c = (vistos.get(f.filename) || 0) + 1;
    vistos.set(f.filename, c);
    let nome = f.filename;
    if (c > 1) {
      const i = f.filename.lastIndexOf('.');
      nome = i > 0 ? `${f.filename.slice(0, i)} (${c})${f.filename.slice(i)}` : `${f.filename} (${c})`;
    }
    const stream = await getWorkFileStream(req.params.id, f.stored_name);
    if (stream) zip.append(stream, { name: nome });
  }
  await zip.finalize();
}

// Zip do retorno com link tokenizado (?t=) — mesmo racional do download unitário.
router.get('/:id/attachments/download-retorno.zip', (req, res, next) => {
  if (!req.query.t) return next(); // sem token → autenticação normal
  try {
    const payload = jwt.verify(String(req.query.t), config.jwtSecret);
    if (payload.zip !== Number(req.params.id)) throw new Error('scope');
  } catch {
    return res.status(401).json({ error: 'Link expirado — toca no botão outra vez' });
  }
  return serveReturnZip(req, res).catch(next);
});

// Download com link tokenizado (?t=): o acesso foi verificado ao emitir o link
// em /link. Permite abrir numa aba nova / gestor de downloads do telemóvel,
// onde não é possível mandar o header Authorization. Fica ANTES do requireAuth.
router.get('/:id/attachments/:attId/download', (req, res, next) => {
  if (!req.query.t) return next(); // sem token → autenticação normal (miniaturas)
  try {
    const payload = jwt.verify(String(req.query.t), config.jwtSecret);
    if (payload.dl !== Number(req.params.attId) || payload.wk !== Number(req.params.id)) throw new Error('scope');
  } catch {
    return res.status(401).json({ error: 'Link expirado — toca no ficheiro outra vez' });
  }
  return serveDownload(req, res).catch(next);
});

router.use(requireAuth);

async function workScopeRow(id) {
  const { rows } = await query(
    `SELECT w.id, w.id_ordem, w.country, w.department_id, w.team_id, d.name AS department_name
       FROM works w LEFT JOIN departments d ON d.id = w.department_id WHERE w.id = $1`,
    [id]
  );
  return rows[0] || null;
}

// GET /api/works/:id/attachments — lista (acesso de leitura ao trabalho).
router.get('/:id/attachments', async (req, res) => {
  const w = await workScopeRow(req.params.id);
  if (!w) return res.status(404).json({ error: 'Trabalho não encontrado' });
  if (!canAccessWork(req.user, w)) return res.status(403).json({ error: 'Sem acesso' });
  const { rows } = await query(
    `SELECT a.id, a.filename, a.mime_type, a.size, a.kind, a.origem, a.created_at, u.name AS uploaded_by_name
       FROM work_attachments a LEFT JOIN users u ON u.id = a.uploaded_by
      WHERE a.work_id = $1 ORDER BY a.created_at DESC`,
    [req.params.id]
  );
  res.json({ attachments: rows });
});

// POST /api/works/:id/attachments — carregar ficheiros (gestão).
router.post('/:id/attachments', requireManageWorks, upload.array('files', 10), async (req, res) => {
  const w = await workScopeRow(req.params.id);
  if (!w) return res.status(404).json({ error: 'Trabalho não encontrado' });
  if (!canMutateWork(req.user, w)) return res.status(403).json({ error: 'Fora do seu âmbito' });
  if (!req.files || !req.files.length) return res.status(400).json({ error: 'Nenhum ficheiro enviado' });

  // Valida os ficheiros pelos magic bytes (o mime do cliente não é de confiança).
  const limpar = () => Promise.all((req.files || []).map((f) => unlink(f.path).catch(() => {})));
  const sniffed = [];
  for (const f of req.files) sniffed.push({ f, ...(await sniffFileAt(f.path, f.originalname, f.mimetype)) });
  const blocked = sniffed.filter((x) => x.blocked);
  if (blocked.length) {
    await limpar();
    return res.status(400).json({ error: `Tipo de ficheiro não permitido: ${blocked.map((x) => x.f.originalname).join(', ')}` });
  }

  try {
    const saved = [];
    for (const { f, kind } of sniffed) {
      const stored = await saveWorkFile({ workId: req.params.id, idOrdem: w.id_ordem, departamento: w.department_name, filePath: f.path, originalName: f.originalname, mimeType: f.mimetype, subfolder: 'Documentos' });
      const { rows } = await query(
        `INSERT INTO work_attachments (work_id, filename, stored_name, mime_type, size, kind, origem, uploaded_by)
         VALUES ($1,$2,$3,$4,$5,$6,'BACKOFFICE',$7) RETURNING id, filename, mime_type, size, kind, origem, created_at`,
        [req.params.id, f.originalname, stored, f.mimetype, f.size, kind, req.user.uid]
      );
      saved.push(rows[0]);
    }
    res.status(201).json({ attachments: saved });
  } finally { await limpar(); }
});

// GET .../download — serve o ficheiro (autenticação normal; usado nas miniaturas).
router.get('/:id/attachments/:attId/download', async (req, res, next) => {
  const w = await workScopeRow(req.params.id);
  if (!w) return res.status(404).json({ error: 'Trabalho não encontrado' });
  if (!canAccessWork(req.user, w)) return res.status(403).json({ error: 'Sem acesso' });
  serveDownload(req, res).catch(next);
});

// GET .../download-retorno.zip — zip do retorno (autenticação normal).
router.get('/:id/attachments/download-retorno.zip', async (req, res, next) => {
  const w = await workScopeRow(req.params.id);
  if (!w) return res.status(404).json({ error: 'Trabalho não encontrado' });
  if (!canAccessWork(req.user, w)) return res.status(403).json({ error: 'Sem acesso' });
  serveReturnZip(req, res).catch(next);
});

// GET .../link-retorno — link tokenizado (15 min) para o zip do retorno.
router.get('/:id/attachments/link-retorno', async (req, res) => {
  const w = await workScopeRow(req.params.id);
  if (!w) return res.status(404).json({ error: 'Trabalho não encontrado' });
  if (!canAccessWork(req.user, w)) return res.status(403).json({ error: 'Sem acesso' });
  const t = jwt.sign({ zip: Number(req.params.id), u: req.user.uid }, config.jwtSecret, { expiresIn: '15m' });
  res.json({ url: `/api/works/${req.params.id}/attachments/download-retorno.zip?t=${t}` });
});

// GET .../link — emite um link de download tokenizado (15 min), para abrir o
// ficheiro numa aba nova sem descarregar tudo para a memória do telemóvel.
router.get('/:id/attachments/:attId/link', async (req, res) => {
  const w = await workScopeRow(req.params.id);
  if (!w) return res.status(404).json({ error: 'Trabalho não encontrado' });
  if (!canAccessWork(req.user, w)) return res.status(403).json({ error: 'Sem acesso' });
  const { rows } = await query('SELECT id FROM work_attachments WHERE id = $1 AND work_id = $2', [req.params.attId, req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Anexo não encontrado' });
  const t = jwt.sign({ dl: Number(req.params.attId), wk: Number(req.params.id), u: req.user.uid }, config.jwtSecret, { expiresIn: '15m' });
  res.json({ url: `/api/works/${req.params.id}/attachments/${req.params.attId}/download?t=${t}` });
});

// DELETE /api/works/:id/attachments/:attId — apagar (gestão).
router.delete('/:id/attachments/:attId', requireManageWorks, async (req, res) => {
  const w = await workScopeRow(req.params.id);
  if (!w) return res.status(404).json({ error: 'Trabalho não encontrado' });
  if (!canMutateWork(req.user, w)) return res.status(403).json({ error: 'Fora do seu âmbito' });
  const { rows } = await query('SELECT stored_name FROM work_attachments WHERE id = $1 AND work_id = $2', [req.params.attId, req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Anexo não encontrado' });
  await removeWorkFile(req.params.id, rows[0].stored_name);
  await query('DELETE FROM work_attachments WHERE id = $1', [req.params.attId]);
  res.json({ ok: true });
});

export default router;
