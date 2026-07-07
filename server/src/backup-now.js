// Backup manual imediato: npm run backup
import { runBackup } from './lib/backup.js';
import { pool } from './db.js';

try {
  const r = await runBackup();
  console.log(`✅ Backup enviado para o Drive (_backups): ${r.filename}`);
  console.log(`   ${(r.bytes / 1024).toFixed(0)} KB comprimidos · ${r.tables} tabelas · ${r.rows} linhas`);
} catch (e) {
  console.error('❌ Backup falhou:', e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
