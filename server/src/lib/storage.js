// Armazenamento de anexos — plugável: Google Drive (se configurado) ou disco.
//   - stored_name = 'drive:<fileId>'  -> ficheiro no Google Drive
//   - stored_name = '<nome>.<ext>'    -> ficheiro em <uploadsDir>/works/<workId>/
import { mkdir, writeFile, unlink, copyFile, open as fsOpen } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { join, resolve, extname, basename } from 'node:path';
import { randomBytes } from 'node:crypto';
import config from '../config.js';
import { driveEnabled, driveUpload, driveStream, driveDelete } from './drive.js';

const ROOT = resolve(config.uploadsDir || 'uploads');

// Classifica o anexo a partir do mime/extensão.
export function attachmentKind(mime, filename) {
  const m = String(mime || '').toLowerCase();
  const ext = String(filename ? extname(filename) : '').toLowerCase();
  if (m.startsWith('image/')) return 'image';
  if (m === 'application/pdf' || ext === '.pdf') return 'pdf';
  if (m === 'message/rfc822' || ext === '.eml' || ext === '.msg') return 'email';
  if (['.zip', '.rar', '.7z'].includes(ext) || /zip|rar|compressed/.test(m)) return 'archive';
  return 'other';
}

// Inspeciona os primeiros bytes (magic bytes) — o mime declarado pelo cliente
// não é de confiança. Bloqueia executáveis; classifica os formatos conhecidos.
const startsWith = (buf, hex) => buf.length >= hex.length / 2
  && buf.subarray(0, hex.length / 2).toString('hex') === hex;
export function sniffFile(buffer, filename, mime) {
  const b = buffer || Buffer.alloc(0);
  // Executáveis: Windows PE ('MZ'), ELF, Mach-O — nunca aceites.
  if (startsWith(b, '4d5a') || startsWith(b, '7f454c46')
    || startsWith(b, 'feedface') || startsWith(b, 'feedfacf') || startsWith(b, 'cafebabe')) {
    return { kind: 'other', blocked: true };
  }
  if (startsWith(b, 'ffd8ff') || startsWith(b, '89504e47') || startsWith(b, '47494638')
    || (startsWith(b, '52494646') && b.subarray(8, 12).toString() === 'WEBP')) {
    return { kind: 'image', blocked: false };
  }
  if (startsWith(b, '25504446')) return { kind: 'pdf', blocked: false };
  if (startsWith(b, '526172211a07') || startsWith(b, '377abcaf271c')) return { kind: 'archive', blocked: false };
  if (startsWith(b, '504b')) {
    // Contentor ZIP: .docx/.xlsx são Office; o resto é arquivo.
    const ext = String(filename ? extname(filename) : '').toLowerCase();
    return { kind: ['.docx', '.xlsx'].includes(ext) ? 'other' : 'archive', blocked: false };
  }
  // Formato desconhecido (texto, .eml, .msg…): classifica pelo mime/extensão.
  return { kind: attachmentKind(mime, filename), blocked: false };
}

const isDrive = (storedName) => String(storedName).startsWith('drive:');
const driveId = (storedName) => String(storedName).slice('drive:'.length);

// Lê os primeiros bytes de um ficheiro em disco (para o sniff sem carregar tudo).
export async function sniffFileAt(filePath, filename, mime) {
  const fh = await fsOpen(filePath, 'r');
  try {
    const buf = Buffer.alloc(16);
    const { bytesRead } = await fh.read(buf, 0, 16, 0);
    return sniffFile(buf.subarray(0, bytesRead), filename, mime);
  } finally { await fh.close(); }
}

// Guarda o ficheiro e devolve o stored_name (Drive ou disco).
// Aceita `buffer` (pequenos) OU `filePath` (grandes — streaming, sem ocupar RAM).
export async function saveWorkFile({ workId, idOrdem, departamento, buffer, filePath, originalName, mimeType, subfolder }) {
  if (driveEnabled()) {
    const fileId = await driveUpload({ buffer, filePath, filename: originalName, mimeType, departamento, idOrdem, subfolder });
    return `drive:${fileId}`;
  }
  const dir = join(ROOT, 'works', String(workId));
  await mkdir(dir, { recursive: true });
  const stored = `${randomBytes(8).toString('hex')}${extname(originalName || '') || ''}`;
  if (filePath) await copyFile(filePath, join(dir, stored));
  else await writeFile(join(dir, stored), buffer);
  return stored;
}

// Stream de leitura para o download (Drive ou disco). null se não existir.
export async function getWorkFileStream(workId, storedName) {
  if (isDrive(storedName)) {
    try { return await driveStream(driveId(storedName)); } catch { return null; }
  }
  const p = join(ROOT, 'works', String(workId), basename(String(storedName)));
  const { existsSync } = await import('node:fs');
  if (!existsSync(p)) return null;
  return createReadStream(p);
}

export async function removeWorkFile(workId, storedName) {
  if (isDrive(storedName)) { try { await driveDelete(driveId(storedName)); } catch { /* já não existe */ } return; }
  try { await unlink(join(ROOT, 'works', String(workId), basename(String(storedName)))); } catch { /* já não existe */ }
}
