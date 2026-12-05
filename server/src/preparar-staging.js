// Prepara uma BD de STAGING (testes manuais, demonstrações a clientes):
//   npm run staging:preparar      (usa server/.env.staging)
//
// Só aceita uma BD VAZIA (nova) ou uma que já seja de staging/demo. Uma BD com
// tabelas e sem marca de ambiente é tratada como produção e recusada.
// Passos: migrações -> marca "staging" -> dados fictícios (idempotente).
import config from './config.js';
import { pool } from './db.js';
import { aplicarMigracoes } from './migrate.js';
import { getAmbiente, marcarAmbiente, PRODUCAO } from './lib/ambiente.js';
import { criarDadosDemo } from './lib/dados-demo.js';

async function main() {
  if (!process.argv.some((a) => a.startsWith('--env='))) {
    throw new Error('Corre com --env=<nome> (ex.: npm run staging:preparar) — nunca com o .env principal.');
  }
  const { rows } = await pool.query("SELECT to_regclass('public.works') IS NOT NULL AS tem");
  if (rows[0].tem) {
    const atual = await getAmbiente();
    if (atual === PRODUCAO) {
      throw new Error('Esta BD já tem tabelas e NÃO está marcada como staging — é (ou parece) uma produção. Nada feito.');
    }
    console.log(`[staging] BD já é de ${atual} — a atualizar migrações e dados de exemplo.`);
  } else {
    console.log('[staging] BD vazia — a criar tudo de raiz.');
  }

  await aplicarMigracoes();
  await marcarAmbiente('staging');
  const r = await criarDadosDemo({
    adminEmail: config.seedAdminEmail,
    adminPassword: config.seedAdminPassword,
    loginsEquipas: true,
  });
  console.log(`[staging] pronto ✅  admin: ${config.seedAdminEmail} · equipas: ${Object.values(r.logins).map((l) => l.email).join(', ')}`);
  console.log('[staging] (palavra-passe de todos: a do SEED_ADMIN_PASSWORD do .env.staging)');
}

main()
  .then(() => pool.end())
  .catch((err) => {
    console.error('[staging] ⛔', err.message);
    pool.end().finally(() => process.exit(1));
  });
