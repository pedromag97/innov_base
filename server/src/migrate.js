// Aplica schema.sql + migrações incrementais. Cada migração numerada corre
// UMA só vez (registada em schema_migrations) — evita que migrações de dados
// (ex.: remapeamento de estados) voltem a correr e alterem dados em cada deploy.
//   npm run migrate
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { pool } from './db.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Exportada para os testes automáticos, o modo demo e o staging.
export async function aplicarMigracoes({ silencioso = false } = {}) {
  const log = silencioso ? () => {} : console.log;
  // schema.sql é 100% idempotente (CREATE ... IF NOT EXISTS) — pode correr sempre.
  log('[migrate] a aplicar schema.sql...');
  await pool.query(readFileSync(join(__dirname, 'schema.sql'), 'utf8'));

  // Registo das migrações já aplicadas.
  await pool.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       filename   TEXT PRIMARY KEY,
       applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
     )`
  );
  const applied = new Set(
    (await pool.query('SELECT filename FROM schema_migrations')).rows.map((r) => r.filename)
  );

  const migDir = join(__dirname, 'migrations');
  if (existsSync(migDir)) {
    const files = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
    for (const f of files) {
      if (applied.has(f)) { continue; } // já aplicada — não voltar a correr
      log('[migrate] a aplicar migration', f);
      await pool.query(readFileSync(join(migDir, f), 'utf8'));
      await pool.query('INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING', [f]);
    }
  }
  log('[migrate] concluído ✅');
}

// Corrido diretamente (npm run migrate / Dockerfile): aplica e fecha a ligação.
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  aplicarMigracoes()
    .then(() => pool.end())
    .catch((err) => {
      console.error('[migrate] falhou:', err.message);
      process.exit(1);
    });
}
