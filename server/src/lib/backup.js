// Backup lógico semanal da base de dados para o Google Drive.
//
// Exporta todas as tabelas públicas para JSON (comprimido gzip) e guarda na
// pasta "_backups" do Drive Partilhado. Sem binários externos (não depende do
// pg_dump), pelo que corre em qualquer ambiente onde a app corra.
// Retenção: mantém os 8 backups mais recentes (~2 meses).
// Restauro: server/src/restore-backup.js <ficheiro.json.gz>
import { gzipSync } from 'node:zlib';
import config from '../config.js';
import { pool } from '../db.js';
import { driveEnabled, driveUpload, driveListFolder, driveDelete } from './drive.js';

const FOLDER = '_backups';
const WEEK = 7 * 24 * 3600 * 1000;
const KEEP = 8;

// Exporta tudo e envia para o Drive. Devolve {filename, bytes, tables, rows}.
export async function runBackup() {
  if (!driveEnabled()) throw new Error('Google Drive não configurado — backup impossível');

  const { rows: tabs } = await pool.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
  );
  const dump = { app: config.appName, created_at: new Date().toISOString(), tables: {} };
  let totalRows = 0;
  for (const { tablename } of tabs) {
    const { rows } = await pool.query(`SELECT * FROM "${tablename}"`);
    dump.tables[tablename] = rows;
    totalRows += rows.length;
  }

  const buf = gzipSync(Buffer.from(JSON.stringify(dump)));
  const filename = `fieldbase-backup-${dump.created_at.replace(/[:T]/g, '-').slice(0, 16)}.json.gz`;
  await driveUpload({ buffer: buf, filename, mimeType: 'application/gzip', idOrdem: FOLDER });

  // Retenção: apaga (lixo) os backups além dos KEEP mais recentes.
  const files = await driveListFolder(FOLDER);
  for (const f of files.slice(KEEP)) {
    try { await driveDelete(f.id); } catch { /* fica para a próxima */ }
  }

  return { filename, bytes: buf.length, tables: tabs.length, rows: totalRows };
}

// Corre o backup se o mais recente no Drive tiver mais de 7 dias (ou não existir).
export async function maybeRunBackup() {
  if (!driveEnabled()) return null;
  const files = await driveListFolder(FOLDER);
  const newest = files[0] ? +new Date(files[0].createdTime) : 0;
  if (Date.now() - newest < WEEK) return null;
  const r = await runBackup();
  console.log(`[backup] semanal ok: ${r.filename} (${(r.bytes / 1024).toFixed(0)} KB, ${r.tables} tabelas, ${r.rows} linhas)`);
  return r;
}
