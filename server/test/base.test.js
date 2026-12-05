// Base: migrações numa BD vazia, login, proteção de ambiente e marca.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { prepararAmbiente, ADMIN, SENHA } from './ajuda.js';
import { readBrand, BRAND_DEFAULT } from '../../shared/brand.js';
// ATENÇÃO: nada de importar módulos de src/ que toquem em db.js/config.js no
// topo do ficheiro — carregavam o .env ANTES do prepararAmbiente e o teste ia
// à BD real. Importa-se dentro dos testes (o ajuda.js também o verifica).

let t;
before(async () => { t = await prepararAmbiente(); });
after(async () => { await t?.fechar(); });

test('todas as migrações ficam registadas numa BD nova', async () => {
  const ficheiros = readdirSync(new URL('../src/migrations/', import.meta.url)).filter((f) => f.endsWith('.sql'));
  const { rows } = await t.pool.query('SELECT filename FROM schema_migrations ORDER BY 1');
  assert.deepEqual(rows.map((r) => r.filename), ficheiros.sort());
});

test('migrações são idempotentes (correr 2.ª vez não falha)', async () => {
  const { aplicarMigracoes } = await import('../src/migrate.js');
  await aplicarMigracoes({ silencioso: true });
});

test('/api/ambiente diz "teste" (público, sem login)', async () => {
  const r = await t.pedido('GET', '/api/ambiente');
  assert.equal(r.status, 200);
  assert.equal(r.dados.ambiente, 'teste');
  assert.equal(r.dados.brand.name, BRAND_DEFAULT.name);
});

test('login: senha certa entra, senha errada não', async () => {
  const ok = await t.pedido('POST', '/api/auth/login', { json: { email: ADMIN, password: SENHA } });
  assert.equal(ok.status, 200);
  assert.ok(ok.dados.token);
  const mau = await t.pedido('POST', '/api/auth/login', { json: { email: ADMIN, password: 'errada' } });
  assert.equal(mau.status, 401);
});

test('sem token, a API recusa', async () => {
  const r = await t.pedido('GET', '/api/works');
  assert.equal(r.status, 401);
});

test('proteção: servidor de staging + BD de produção = recusa arrancar', async () => {
  const { avaliarAmbiente } = await import('../src/lib/ambiente.js');
  assert.equal(avaliarAmbiente({ esperado: 'staging', real: 'producao', nodeEnv: 'production' }), 'recusar');
  assert.equal(avaliarAmbiente({ esperado: 'teste', real: 'producao', nodeEnv: 'test' }), 'recusar');
  assert.equal(avaliarAmbiente({ esperado: 'staging', real: 'staging', nodeEnv: 'production' }), 'ok');
  // produção normal no Render: sem APP_AMBIENTE, BD sem marca
  assert.equal(avaliarAmbiente({ esperado: undefined, real: 'producao', nodeEnv: 'production' }), 'ok');
  // portátil ligado à produção: arranca, mas avisa
  assert.equal(avaliarAmbiente({ esperado: undefined, real: 'producao', nodeEnv: 'development' }), 'avisar-producao');
});

test('marca: variáveis mudam o nome/cores; cor inválida é ignorada', () => {
  const b = readBrand({ APP_NAME: 'Acme Campo', APP_COLOR: '#112233', VITE_APP_TAGLINE: '+ Acme', APP_INK: 'azul' });
  assert.equal(b.name, 'Acme Campo');
  assert.equal(b.color, '#112233');
  assert.equal(b.tagline, '+ Acme');
  assert.equal(b.ink, BRAND_DEFAULT.ink);
  assert.equal(readBrand({ APP_NAME: '' }).name, BRAND_DEFAULT.name);
});
