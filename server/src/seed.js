// Seed inicial de EXEMPLO: países, departamentos/zonas, equipas, tipos de
// trabalho, 1º admin e alguns trabalhos. Substitui por dados reais da empresa.
//   npm run seed
import { pool } from './db.js';
import config from './config.js';
import { hashPassword } from './middleware/auth.js';

async function main() {
  console.log('[seed] a inserir dados de exemplo...');

  // País por defeito (acrescenta os que a empresa precisar).
  await pool.query(
    `INSERT INTO countries (code, name) VALUES ('PT','Portugal')
     ON CONFLICT (code) DO NOTHING`
  );

  // Departamentos / zonas (code único, zona = cidade de referência).
  const departments = [
    { code: 'NORTE', name: 'Zona Norte', country: 'PT', zona: 'Porto' },
    { code: 'SUL',   name: 'Zona Sul',   country: 'PT', zona: 'Lisboa' },
  ];
  const deptIds = {};
  for (const d of departments) {
    const { rows } = await pool.query(
      `INSERT INTO departments (code, name, country, zona) VALUES ($1,$2,$3,$4)
       ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name, country=EXCLUDED.country, zona=EXCLUDED.zona
       RETURNING id`,
      [d.code, d.name, d.country, d.zona]
    );
    deptIds[d.code] = rows[0].id;
  }

  // Tipos de trabalho por departamento (o catálogo é editável na app > Admin).
  const workTypes = ['Instalação', 'Manutenção', 'Reparação', 'Vistoria'];
  for (const dep of Object.values(deptIds)) {
    for (const name of workTypes) {
      await pool.query(
        `INSERT INTO work_types (department_id, name) VALUES ($1,$2)
         ON CONFLICT (department_id, name) DO NOTHING`,
        [dep, name]
      );
    }
  }

  // Equipas — exclusivas de cada departamento.
  const teams = [
    { name: 'Equipa Norte 1', country: 'PT', dept: 'NORTE' },
    { name: 'Equipa Norte 2', country: 'PT', dept: 'NORTE' },
    { name: 'Equipa Sul 1',   country: 'PT', dept: 'SUL' },
  ];
  const teamIds = {};
  for (const t of teams) {
    const { rows } = await pool.query(
      `INSERT INTO teams (name, country, department_id) VALUES ($1, $2, $3)
       ON CONFLICT (name) DO UPDATE SET country = EXCLUDED.country, department_id = EXCLUDED.department_id
       RETURNING id`,
      [t.name, t.country, t.dept ? deptIds[t.dept] : null]
    );
    teamIds[t.name] = rows[0].id;
  }

  // 1º administrador — login por email + palavra-passe (SEED_ADMIN_EMAIL/PASSWORD).
  // Só define a password no primeiro seed (não a sobrepõe se já existir).
  const adminHash = await hashPassword(config.seedAdminPassword);
  await pool.query(
    `INSERT INTO users (email, name, role, countries, password_hash) VALUES ($1, $2, 'ADMIN', '{PT}', $3)
     ON CONFLICT (email) DO UPDATE SET role = 'ADMIN',
       password_hash = COALESCE(users.password_hash, EXCLUDED.password_hash)`,
    [config.seedAdminEmail, 'Administrador', adminHash]
  );
  console.log(`[seed] admin: ${config.seedAdminEmail} (palavra-passe: a definida em SEED_ADMIN_PASSWORD)`);

  // Trabalhos de exemplo.
  const works = [
    { id_ordem: 'ORD-1001', denominacao: 'Instalação — Rua das Flores 12', tipo: 'Instalação', lat: 41.1496, lng: -8.6109, estado: 'A_FAZER',  motivo: null, country: 'PT', zona: 'Porto',  dept: 'NORTE', team: 'Equipa Norte 1' },
    { id_ordem: 'ORD-1002', denominacao: 'Manutenção — Av. da Boavista',   tipo: 'Manutenção', lat: 41.1579, lng: -8.6291, estado: 'PENDENTE', motivo: 'AGUARDA_ACESSO', country: 'PT', zona: 'Porto', dept: 'NORTE', team: 'Equipa Norte 2' },
    { id_ordem: 'ORD-2001', denominacao: 'Reparação — Av. da Liberdade',   tipo: 'Reparação',  lat: 38.7223, lng: -9.1393, estado: 'FEITO',    motivo: null, country: 'PT', zona: 'Lisboa', dept: 'SUL', team: 'Equipa Sul 1' },
  ];
  for (const w of works) {
    await pool.query(
      `INSERT INTO works (id_ordem, denominacao, tipo_trabalho, lat, lng, estado, pendente_motivo, country, zona, department_id, team_id, import_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (import_key) DO NOTHING`,
      [w.id_ordem, w.denominacao, w.tipo, w.lat, w.lng, w.estado, w.motivo, w.country, w.zona,
       w.dept ? deptIds[w.dept] : null, teamIds[w.team], `seed:${w.id_ordem}`]
    );
  }

  console.log(`[seed] ${departments.length} departamentos, ${teams.length} equipas, ${works.length} trabalhos ✅`);
  await pool.end();
}

main().catch((err) => {
  console.error('[seed] falhou:', err.message);
  process.exit(1);
});
