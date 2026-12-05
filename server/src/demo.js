// Modo DEMONSTRAÇÃO: a app completa com uma BD em memória e dados fictícios.
//   npm run demo        -> http://localhost:4000 (com o build do cliente)
//                          ou o Vite em :5173 (cd client && npm run dev)
// Nada é gravado: ao fechar, tudo desaparece. Não lê o server/.env — só o
// server/.env.demo, se existir (útil para mostrar a app com a marca do cliente).
// Login: admin@demo.invalid / demo1234 · equipas: equipa.norte.1@exemplo.invalid (mesma senha)
import { iniciarBdMemoria } from './lib/bd-memoria.js';

const bd = await iniciarBdMemoria();
Object.assign(process.env, {
  APP_ENV_FILE: 'demo',
  APP_AMBIENTE: 'demo',
  DATABASE_URL: bd.url,
  JWT_SECRET: process.env.JWT_SECRET || 'segredo-so-da-demo',
});

const { aplicarMigracoes } = await import('./migrate.js');
const { marcarAmbiente } = await import('./lib/ambiente.js');
const { criarDadosDemo } = await import('./lib/dados-demo.js');

await aplicarMigracoes({ silencioso: true });
await marcarAmbiente('demo');
const adminEmail = 'admin@demo.invalid';
const r = await criarDadosDemo({ adminEmail, adminPassword: 'demo1234', loginsEquipas: true });
console.log('[demo] BD em memória pronta (nada fica gravado).');
console.log(`[demo] login: ${adminEmail} / demo1234 · equipas: ${Object.values(r.logins).map((l) => l.email).join(', ')}`);

await import('./index.js');

process.on('SIGINT', async () => { await bd.parar(); process.exit(0); });
