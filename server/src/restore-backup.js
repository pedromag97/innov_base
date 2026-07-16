// Restauro de um backup: node src/restore-backup.js <ficheiro.json.gz>
//
// ⚠ SUBSTITUI os dados atuais das tabelas presentes no backup (TRUNCATE + INSERT).
// Usa em caso de desastre, contra a DATABASE_URL do .env. Pede confirmação
// via env CONFIRM=sim para evitar acidentes:
//   CONFIRM=sim node src/restore-backup.js fieldbase-backup-2026-07-02.json.gz
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { pool } from './db.js';

const file = process.argv[2];
if (!file) { console.error('Uso: CONFIRM=sim node src/restore-backup.js <ficheiro.json.gz>'); process.exit(1); }
if (process.env.CONFIRM !== 'sim') { console.error('⚠ Isto substitui os dados atuais. Corre com CONFIRM=sim'); process.exit(1); }

const dump = JSON.parse(gunzipSync(readFileSync(file)).toString());
const tables = Object.entries(dump.tables);
console.log(`Backup de ${dump.created_at} — ${tables.length} tabelas`);

const client = await pool.connect();
try {
  await client.query('BEGIN');

  // Limpa todas as tabelas do backup de uma vez (CASCADE resolve as FKs).
  const names = tables.map(([t]) => `"${t}"`).join(', ');
  await client.query(`TRUNCATE ${names} CASCADE`);

  // Insere em passagens múltiplas: tabelas cujas FKs ainda não têm alvo
  // falham e ficam para a passagem seguinte (resolve a ordem sozinho).
  let pending = tables.filter(([, rows]) => rows.length > 0);
  for (let pass = 1; pending.length && pass <= tables.length; pass++) {
    const failed = [];
    for (const [t, rows] of pending) {
      try {
        await client.query(`SAVEPOINT sp`);
        const cols = Object.keys(rows[0]);
        for (const r of rows) {
          await client.query(
            `INSERT INTO "${t}" (${cols.map((c) => `"${c}"`).join(',')})
             VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')})`,
            cols.map((c) => (r[c] !== null && typeof r[c] === 'object' ? JSON.stringify(r[c]) : r[c]))
          );
        }
        await client.query(`RELEASE SAVEPOINT sp`);
        console.log(`  ✔ ${t} (${rows.length} linhas)`);
      } catch (e) {
        await client.query(`ROLLBACK TO SAVEPOINT sp`);
        failed.push([t, rows]);
      }
    }
    if (failed.length === pending.length) {
      throw new Error(`Sem progresso na passagem ${pass}: ${failed.map(([t]) => t).join(', ')}`);
    }
    pending = failed;
  }

  // Realinha as sequences (ids) com o máximo de cada tabela.
  for (const [t, rows] of tables) {
    if (!rows.length || rows[0].id === undefined) continue;
    await client.query(
      `SELECT setval(pg_get_serial_sequence('"${t}"','id'), (SELECT COALESCE(MAX(id),1) FROM "${t}"))`
    ).catch(() => {});
  }

  await client.query('COMMIT');
  console.log('✅ Restauro concluído.');
} catch (e) {
  await client.query('ROLLBACK');
  console.error('❌ Restauro falhou (nada foi alterado):', e.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
