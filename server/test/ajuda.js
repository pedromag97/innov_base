// Ambiente dos testes automáticos: BD Postgres EM MEMÓRIA (PGlite), criada do
// zero em cada ficheiro de teste, com todas as migrações e os dados de exemplo.
// Não lê o server/.env, não toca em nenhuma BD real nem em serviços externos.
//
//   const t = await prepararAmbiente();
//   const r = await t.pedido('GET', '/api/works', { token: t.tokenAdmin });
//   await t.fechar();
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { iniciarBdMemoria } from '../src/lib/bd-memoria.js';

export const SENHA = 'senha-dos-testes';
export const ADMIN = 'admin@teste.invalid';

export async function prepararAmbiente() {
  const bd = await iniciarBdMemoria();

  // Variáveis ANTES de carregar a app (config.js lê-as ao importar).
  // APP_ENV_FILE=teste -> lê .env.teste (não existe) em vez do .env.
  Object.assign(process.env, {
    APP_ENV_FILE: 'teste',
    APP_AMBIENTE: 'teste',
    NODE_ENV: 'test',
    DATABASE_URL: bd.url,
    JWT_SECRET: 'segredo-dos-testes',
    UPLOADS_DIR: mkdtempSync(join(tmpdir(), 'fieldbase-testes-')),
  });
  for (const k of ['GOOGLE_SERVICE_ACCOUNT_FILE', 'DRIVE_ROOT_FOLDER_ID', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_BACKOFFICE_CHAT_ID']) {
    delete process.env[k];
  }

  // TRAVÃO: se algum módulo carregou o config.js ANTES desta função (import no
  // topo de um teste), a ligação aponta para a BD do .env — a real. Pára aqui,
  // antes de qualquer consulta.
  const { default: config } = await import('../src/config.js');
  if (config.databaseUrl !== bd.url || !/@127\.0\.0\.1:\d+\//.test(config.databaseUrl || '')) {
    await bd.parar();
    throw new Error('[testes] ⛔ A ligação não é a BD em memória (o config.js foi carregado antes do tempo). '
      + 'Não importes módulos de src/ no topo dos ficheiros de teste.');
  }

  const { pool } = await import('../src/db.js');
  const { aplicarMigracoes } = await import('../src/migrate.js');
  const { marcarAmbiente } = await import('../src/lib/ambiente.js');
  const { criarDadosDemo } = await import('../src/lib/dados-demo.js');
  const { default: app } = await import('../src/app.js');

  await aplicarMigracoes({ silencioso: true });
  await marcarAmbiente('teste');
  const demo = await criarDadosDemo({ adminEmail: ADMIN, adminPassword: SENHA, loginsEquipas: true });

  const servidor = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const base = `http://127.0.0.1:${servidor.address().port}`;

  async function pedido(metodo, caminho, { token, json, form } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    let body;
    if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
    if (form) body = form;
    const r = await fetch(base + caminho, { method: metodo, headers, body });
    const texto = await r.text();
    let dados;
    try { dados = JSON.parse(texto); } catch { dados = texto; }
    return { status: r.status, dados, headers: r.headers };
  }

  // Login a sério (passa pela rota /api/auth/login) — devolve o token.
  async function entrar(email, senha = SENHA) {
    const r = await pedido('POST', '/api/auth/login', { json: { email, password: senha } });
    if (r.status !== 200) throw new Error(`login ${email} falhou: ${r.status} ${JSON.stringify(r.dados)}`);
    return r.dados.token;
  }

  async function fechar() {
    await new Promise((res) => servidor.close(res));
    await pool.end().catch(() => {});
    await bd.parar();
  }

  return { pedido, entrar, fechar, pool, demo };
}
