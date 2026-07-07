// Armazenamento de anexos no Google Drive via Service Account (Drive Partilhado).
//
// Setup:
//   1. Google Cloud Console → criar projeto → ativar a Google Drive API.
//   2. Criar uma Service Account → gerar chave JSON → guardar em
//      GOOGLE_SERVICE_ACCOUNT_FILE (ex.: server/service-account.json, gitignored).
//   3. Criar um Drive Partilhado (Shared Drive) e adicionar o email da service
//      account (xxx@projeto.iam.gserviceaccount.com) como Gestor de Conteúdo.
//   4. DRIVE_ROOT_FOLDER_ID = ID do Drive Partilhado (ou de uma pasta lá dentro).
//
// Ficheiros ficam PRIVADOS (sem partilha pública) — o download é servido pela
// própria app (proxy autenticado). Se não estiver configurado, driveEnabled()=false
// e o armazenamento cai no disco do servidor.
import { readFileSync, createReadStream } from 'node:fs';
import { google } from 'googleapis';
import { Readable } from 'node:stream';
import config from '../config.js';

let driveClient = null;
let initTried = false;

function getDrive() {
  if (initTried) return driveClient;
  initTried = true;
  try {
    if (!config.driveServiceAccountFile || !config.driveRootFolderId) return null;
    const creds = JSON.parse(readFileSync(config.driveServiceAccountFile, 'utf8'));
    const auth = new google.auth.GoogleAuth({
      credentials: creds,
      scopes: ['https://www.googleapis.com/auth/drive'],
    });
    driveClient = google.drive({ version: 'v3', auth });
  } catch (err) {
    console.warn('[drive] não configurado:', err.message);
    driveClient = null;
  }
  return driveClient;
}

export function driveEnabled() {
  return !!getDrive();
}

// Garante uma pasta com `name` dentro de `parentId`. Devolve o folderId.
async function ensureFolder(drive, parentId, name) {
  const safe = String(name || 'sem-id').replace(/'/g, "\\'");
  const q = [
    `name = '${safe}'`,
    "mimeType = 'application/vnd.google-apps.folder'",
    `'${parentId}' in parents`,
    'trashed = false',
  ].join(' and ');

  const found = await drive.files.list({
    q, fields: 'files(id)', spaces: 'drive',
    supportsAllDrives: true, includeItemsFromAllDrives: true,
  });
  if (found.data.files?.length) return found.data.files[0].id;

  const created = await drive.files.create({
    requestBody: {
      name: String(name || 'sem-id'),
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId],
    },
    fields: 'id', supportsAllDrives: true,
  });
  return created.data.id;
}

// Estrutura: raiz / <departamento> / <id_ordem> / [Documentos|Retorno].
// Sem departamento, a pasta do trabalho fica na raiz (compatibilidade).
async function resolveUploadFolder(drive, departamento, idOrdem, subfolder) {
  let parent = config.driveRootFolderId;
  if (departamento) parent = await ensureFolder(drive, parent, departamento);
  const workFolder = await ensureFolder(drive, parent, idOrdem);
  if (!subfolder) return workFolder;
  return ensureFolder(drive, workFolder, subfolder);
}

// Upload por buffer OU por caminho de ficheiro (stream — ficheiros grandes
// não passam pela RAM). Devolve o fileId do Drive.
export async function driveUpload({ buffer, filePath, filename, mimeType, departamento, idOrdem, subfolder }) {
  const drive = getDrive();
  const folderId = await resolveUploadFolder(drive, departamento, idOrdem, subfolder);
  const body = filePath ? createReadStream(filePath) : Readable.from(buffer);
  const created = await drive.files.create({
    requestBody: { name: filename, parents: [folderId] },
    media: { mimeType: mimeType || 'application/octet-stream', body },
    fields: 'id', supportsAllDrives: true,
  });
  return created.data.id;
}

// Stream de leitura de um ficheiro (para o proxy de download).
export async function driveStream(fileId) {
  const drive = getDrive();
  const resp = await drive.files.get(
    { fileId, alt: 'media', supportsAllDrives: true },
    { responseType: 'stream' }
  );
  return resp.data;
}

// Lista os ficheiros de uma subpasta (por nome) da raiz. [] se não existir.
export async function driveListFolder(folderName) {
  const drive = getDrive();
  if (!drive) return [];
  const safe = String(folderName).replace(/'/g, "\\'");
  const found = await drive.files.list({
    q: `name = '${safe}' and mimeType = 'application/vnd.google-apps.folder' and '${config.driveRootFolderId}' in parents and trashed = false`,
    fields: 'files(id)', supportsAllDrives: true, includeItemsFromAllDrives: true,
  });
  const folder = found.data.files?.[0];
  if (!folder) return [];
  const { data } = await drive.files.list({
    q: `'${folder.id}' in parents and trashed = false`,
    fields: 'files(id,name,createdTime,size)', pageSize: 100,
    supportsAllDrives: true, includeItemsFromAllDrives: true,
    orderBy: 'createdTime desc',
  });
  return data.files || [];
}

// Espaço ocupado no Drive Partilhado (soma dos tamanhos; percorre até 10k ficheiros).
export async function driveUsage() {
  const drive = getDrive();
  if (!drive) return null;
  let total = 0, count = 0, pageToken;
  for (let page = 0; page < 100; page++) {
    const { data } = await drive.files.list({
      corpora: 'drive', driveId: config.driveRootFolderId,
      includeItemsFromAllDrives: true, supportsAllDrives: true,
      q: 'trashed = false', fields: 'nextPageToken, files(size)', pageSize: 100, pageToken,
    });
    for (const f of data.files || []) { total += Number(f.size) || 0; count += 1; }
    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }
  return { bytes: total, files: count };
}

// Move um ficheiro para a subpasta certa dentro da pasta do trabalho.
export async function driveMoveToSubfolder(fileId, departamento, idOrdem, subfolder) {
  const drive = getDrive();
  if (!drive) return false;
  const dest = await resolveUploadFolder(drive, departamento, idOrdem, subfolder);
  const { data: meta } = await drive.files.get({ fileId, fields: 'parents', supportsAllDrives: true });
  const parents = meta.parents || [];
  if (parents.includes(dest)) return false; // já lá está
  await drive.files.update({
    fileId, addParents: dest, removeParents: parents.join(','),
    fields: 'id', supportsAllDrives: true,
  });
  return true;
}

export async function driveDelete(fileId) {
  const drive = getDrive();
  try {
    await drive.files.delete({ fileId, supportsAllDrives: true });
  } catch {
    // Sem permissão para apagar definitivamente (a service account é
    // "Gestor de Conteúdo" no Drive Partilhado) — move para o lixo.
    await drive.files.update({ fileId, requestBody: { trashed: true }, supportsAllDrives: true });
  }
}
