// Seed inicial de EXEMPLO: países, departamentos/zonas, equipas, tipos de
// trabalho, 1º admin e alguns trabalhos. Substitui por dados reais da empresa.
//   npm run seed
// (os dados vivem em lib/dados-demo.js, partilhados com o staging, o modo demo e os testes)
import { pool } from './db.js';
import config from './config.js';
import { criarDadosDemo } from './lib/dados-demo.js';

async function main() {
  console.log('[seed] a inserir dados de exemplo...');
  const r = await criarDadosDemo({ adminEmail: config.seedAdminEmail, adminPassword: config.seedAdminPassword });
  console.log(`[seed] admin: ${config.seedAdminEmail} (palavra-passe: a definida em SEED_ADMIN_PASSWORD)`);
  console.log(`[seed] ${r.total.departments} departamentos, ${r.total.teams} equipas, ${r.total.works} trabalhos ✅`);
  await pool.end();
}

main().catch((err) => {
  console.error('[seed] falhou:', err.message);
  process.exit(1);
});
