// Rotas de autenticação — login por email + palavra-passe.
import { Router } from 'express';
import {
  issueSessionToken,
  findUserByEmail,
  loadUserScope,
  markLogin,
  verifyPassword,
  hashPassword,
  requireAuth,
} from '../middleware/auth.js';
import { query } from '../db.js';

const router = Router();

// Trava de força-bruta no login: máx. 5 tentativas falhadas por IP+email
// em 15 minutos (em memória — reinicia com o processo, suficiente aqui).
const loginFails = new Map(); // chave -> [timestamps]
const FAIL_WINDOW = 15 * 60 * 1000;
const FAIL_MAX = 5;
function failKey(req, email) { return `${req.ip}|${String(email).toLowerCase()}`; }
function tooManyFails(key) {
  const now = Date.now();
  const arr = (loginFails.get(key) || []).filter((t) => now - t < FAIL_WINDOW);
  if (arr.length) loginFails.set(key, arr); else loginFails.delete(key);
  if (loginFails.size > 5000) loginFails.clear();
  return arr.length >= FAIL_MAX;
}
function registerFail(key) {
  loginFails.set(key, [...(loginFails.get(key) || []), Date.now()]);
}

// Auditoria: cada tentativa de login fica registada (sucesso ou falha).
function logLogin(req, { userId = null, email, success, note }) {
  query(
    `INSERT INTO login_log (user_id, email, success, note, ip, user_agent) VALUES ($1,$2,$3,$4,$5,$6)`,
    [userId, String(email || '').slice(0, 200), success, note,
     req.ip || null, String(req.headers['user-agent'] || '').slice(0, 300)]
  ).catch(() => {});
}

// POST /api/auth/login  { email, password } -> JWT de sessão.
// Allow-list: só entra quem foi provisionado pelo admin e está ativo.
router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email e palavra-passe obrigatórios' });

  const key = failKey(req, email);
  if (tooManyFails(key)) {
    logLogin(req, { email, success: false, note: 'bloqueado' });
    return res.status(429).json({ error: 'Demasiadas tentativas falhadas. Tenta novamente daqui a 15 minutos.' });
  }

  const user = await findUserByEmail(email);
  // Mensagem genérica (não revela se o email existe).
  const invalid = (note) => {
    registerFail(key);
    logLogin(req, { userId: user?.id || null, email, success: false, note });
    return res.status(401).json({ error: 'Email ou palavra-passe incorretos' });
  };
  if (!user) return invalid('credenciais');
  if (!user.active) return invalid('inativo');
  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) return invalid('credenciais');

  loginFails.delete(key);
  logLogin(req, { userId: user.id, email, success: true, note: 'ok' });
  await markLogin(user.id);
  const scope = await loadUserScope(user.id);
  const token = issueSessionToken(user, scope);
  res.json({
    token,
    user: {
      id: user.id, email: user.email, name: user.name, role: user.role,
      team_id: user.team_id, countries: user.countries || [], departmentIds: scope.departmentIds,
    },
  });
});

// POST /api/auth/password  { current, next } — mudar a própria palavra-passe.
router.post('/password', requireAuth, async (req, res) => {
  const { current, next } = req.body || {};
  if (!next || String(next).length < 6) return res.status(400).json({ error: 'A nova palavra-passe tem de ter pelo menos 6 caracteres' });
  const user = await findUserByEmail(req.user.email);
  if (!user) return res.status(404).json({ error: 'Utilizador não encontrado' });
  // Se já tem password definida, exige a atual.
  if (user.password_hash) {
    const ok = await verifyPassword(current || '', user.password_hash);
    if (!ok) return res.status(401).json({ error: 'Palavra-passe atual incorreta' });
  }
  await query('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashPassword(next), user.id]);
  res.json({ ok: true });
});

// GET /api/auth/logins — registo de sessões (só ADMIN). ?limit=200
router.get('/logins', requireAuth, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Só administradores' });
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 200, 1), 1000);
  const { rows } = await query(
    `SELECT l.id, l.email, l.success, l.note, l.ip, l.user_agent, l.created_at, u.name AS user_name
       FROM login_log l LEFT JOIN users u ON u.id = l.user_id
      ORDER BY l.created_at DESC LIMIT $1`,
    [limit]
  );
  res.json({ logins: rows });
});

// GET /api/auth/me — devolve o utilizador da sessão atual.
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

export default router;
