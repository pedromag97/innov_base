// Dados de EXEMPLO: países, departamentos/zonas, equipas, tipos de trabalho,
// 1º admin e alguns trabalhos. Usado por:
//   npm run seed              (instalação nova — sem logins de equipa)
//   npm run staging:preparar  (BD de staging — com logins de equipa)
//   npm run demo              (BD em memória — com logins de equipa)
//   testes automáticos
// Idempotente: pode correr várias vezes.
import { pool } from '../db.js';
import { hashPassword } from '../middleware/auth.js';

export async function criarDadosDemo({ adminEmail, adminPassword, loginsEquipas = false }) {
  const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);

  // País por defeito (acrescenta os que a empresa precisar).
  await q(`INSERT INTO countries (code, name) VALUES ('PT','Portugal') ON CONFLICT (code) DO NOTHING`);

  // Departamentos / zonas (code único, zona = cidade de referência).
  const departments = [
    { code: 'NORTE', name: 'Zona Norte', country: 'PT', zona: 'Porto' },
    { code: 'SUL',   name: 'Zona Sul',   country: 'PT', zona: 'Lisboa' },
  ];
  const deptIds = {};
  for (const d of departments) {
    const [row] = await q(
      `INSERT INTO departments (code, name, country, zona) VALUES ($1,$2,$3,$4)
       ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name, country=EXCLUDED.country, zona=EXCLUDED.zona
       RETURNING id`,
      [d.code, d.name, d.country, d.zona]
    );
    deptIds[d.code] = row.id;
  }

  // Tipos de trabalho por departamento (o catálogo é editável na app > Admin).
  const workTypes = ['Instalação', 'Manutenção', 'Reparação', 'Vistoria'];
  for (const dep of Object.values(deptIds)) {
    for (const name of workTypes) {
      await q(`INSERT INTO work_types (department_id, name) VALUES ($1,$2) ON CONFLICT (department_id, name) DO NOTHING`, [dep, name]);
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
    const [row] = await q(
      `INSERT INTO teams (name, country, department_id) VALUES ($1, $2, $3)
       ON CONFLICT (name) DO UPDATE SET country = EXCLUDED.country, department_id = EXCLUDED.department_id
       RETURNING id`,
      [t.name, t.country, t.dept ? deptIds[t.dept] : null]
    );
    teamIds[t.name] = row.id;
  }

  // 1º administrador — login por email + palavra-passe.
  // Só define a password no primeiro seed (não a sobrepõe se já existir).
  const adminHash = await hashPassword(adminPassword);
  const [admin] = await q(
    `INSERT INTO users (email, name, role, countries, password_hash) VALUES ($1, $2, 'ADMIN', '{PT}', $3)
     ON CONFLICT (email) DO UPDATE SET role = 'ADMIN',
       password_hash = COALESCE(users.password_hash, EXCLUDED.password_hash)
     RETURNING id`,
    [adminEmail, 'Administrador', adminHash]
  );

  // Um login por equipa (papel TERRENO) — só em staging/demo/testes; numa
  // instalação real as equipas criam-se no Admin, cada uma com a sua senha.
  const logins = {};
  if (loginsEquipas) {
    for (const [name, teamId] of Object.entries(teamIds)) {
      const email = `${name.toLowerCase().replace(/\s+/g, '.')}@exemplo.invalid`;
      const [u] = await q(
        `INSERT INTO users (email, name, role, team_id, countries, password_hash) VALUES ($1, $2, 'TERRENO', $3, '{PT}', $4)
         ON CONFLICT (email) DO UPDATE SET team_id = EXCLUDED.team_id RETURNING id`,
        [email, name, teamId, adminHash]
      );
      logins[name] = { id: u.id, email, teamId };
    }
  }

  // Trabalhos de exemplo.
  const works = [
    { id_ordem: 'ORD-1001', denominacao: 'Instalação — Rua das Flores 12', tipo: 'Instalação', lat: 41.1496, lng: -8.6109, estado: 'A_FAZER',  motivo: null, zona: 'Porto',  dept: 'NORTE', team: 'Equipa Norte 1' },
    { id_ordem: 'ORD-1002', denominacao: 'Manutenção — Av. da Boavista',   tipo: 'Manutenção', lat: 41.1579, lng: -8.6291, estado: 'PENDENTE', motivo: 'AGUARDA_ACESSO', zona: 'Porto', dept: 'NORTE', team: 'Equipa Norte 2' },
    { id_ordem: 'ORD-2001', denominacao: 'Reparação — Av. da Liberdade',   tipo: 'Reparação',  lat: 38.7223, lng: -9.1393, estado: 'FEITO',    motivo: null, zona: 'Lisboa', dept: 'SUL', team: 'Equipa Sul 1' },
  ];
  for (const w of works) {
    await q(
      `INSERT INTO works (id_ordem, denominacao, tipo_trabalho, lat, lng, estado, pendente_motivo, country, zona, department_id, team_id, import_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'PT',$8,$9,$10,$11)
       ON CONFLICT (import_key) DO NOTHING`,
      [w.id_ordem, w.denominacao, w.tipo, w.lat, w.lng, w.estado, w.motivo, w.zona,
       deptIds[w.dept], teamIds[w.team], `seed:${w.id_ordem}`]
    );
  }

  return { deptIds, teamIds, adminId: admin.id, logins, total: { departments: departments.length, teams: teams.length, works: works.length } };
}
