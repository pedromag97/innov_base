import dotenv from 'dotenv';
import { readBrand } from '../../shared/brand.js';

// Que ficheiro de variáveis carregar:
//   node src/index.js                 -> .env          (o de sempre)
//   node src/index.js --env=staging   -> .env.staging  (SÓ esse: nada do .env
//                                        principal se mistura — Drive, Telegram…)
//   APP_ENV_FILE=teste                -> .env.teste    (testes; o ficheiro pode nem existir)
const argEnv = process.argv.find((a) => a.startsWith('--env='))?.slice(6);
const envName = (argEnv || process.env.APP_ENV_FILE || '').trim();
const envFile = envName ? `.env.${envName}` : '.env';
dotenv.config({ path: envFile });
if (envName) console.log(`[config] variáveis de ${envFile}`);

const brand = readBrand(process.env);

const config = {
  // Marca (shared/brand.js): nome, cores, logótipo. appName = nome curto usado
  // em notificações, backups e exports.
  brand,
  appName: brand.name,

  port: parseInt(process.env.PORT || '4000', 10),
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  databaseUrl: process.env.DATABASE_URL,

  jwtSecret: process.env.JWT_SECRET || 'dev-insecure-secret',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  seedAdminEmail: process.env.SEED_ADMIN_EMAIL || 'admin@empresa.pt',
  seedAdminPassword: process.env.SEED_ADMIN_PASSWORD || 'admin1234',

  driveServiceAccountFile: process.env.GOOGLE_SERVICE_ACCOUNT_FILE,
  driveRootFolderId: process.env.DRIVE_ROOT_FOLDER_ID,
  driveQuotaGb: parseFloat(process.env.DRIVE_QUOTA_GB || '15'), // limite p/ alerta de quota (80%)

  // Armazenamento de anexos no servidor (relativo à cwd, normalmente server/).
  uploadsDir: process.env.UPLOADS_DIR || 'uploads',

  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN,
  telegramBackofficeChatId: process.env.TELEGRAM_BACKOFFICE_CHAT_ID,
};

if (!config.databaseUrl) {
  console.warn('[config] DATABASE_URL não definido — usa .env (ver .env.example)');
}
if (config.jwtSecret === 'dev-insecure-secret') {
  console.warn('[config] JWT_SECRET não definido — a usar segredo inseguro de dev. Define um em produção.');
}

export default config;
