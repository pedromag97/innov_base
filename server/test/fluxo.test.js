// Fluxo principal de ponta a ponta (substitui o antigo smoke.mjs):
// criar trabalho -> equipa vê-o e dá retorno FEITO -> fila de entregas ->
// entregar -> faturação -> export KML. E o âmbito: uma equipa não vê nem mexe
// nos trabalhos de outra.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { prepararAmbiente, ADMIN } from './ajuda.js';

let t, admin, norte1, sul1, deptNorte, wid;
before(async () => {
  t = await prepararAmbiente();
  admin = await t.entrar(ADMIN);
  norte1 = await t.entrar(t.demo.logins['Equipa Norte 1'].email);
  sul1 = await t.entrar(t.demo.logins['Equipa Sul 1'].email);
  deptNorte = t.demo.deptIds.NORTE;
});
after(async () => { await t?.fechar(); });

test('admin vê os trabalhos de exemplo', async () => {
  const r = await t.pedido('GET', '/api/works', { token: admin });
  assert.equal(r.status, 200);
  assert.ok(r.dados.works.length >= 3);
});

test('admin cria um trabalho para a Equipa Norte 1', async () => {
  const r = await t.pedido('POST', '/api/works', { token: admin, json: {
    id_ordem: 'TESTE-1', denominacao: 'Trabalho de teste', estado: 'A_FAZER', country: 'PT',
    department_id: deptNorte, team_id: t.demo.teamIds['Equipa Norte 1'], lat: 41.15, lng: -8.61,
  } });
  assert.equal(r.status, 201, JSON.stringify(r.dados));
  wid = r.dados.work.id;
});

test('a Equipa Norte 1 vê o trabalho; a Equipa Sul 1 não', async () => {
  const n = await t.pedido('GET', '/api/works', { token: norte1 });
  assert.ok(n.dados.works.some((w) => w.id === wid));
  const s = await t.pedido('GET', '/api/works', { token: sul1 });
  assert.ok(!s.dados.works.some((w) => w.id === wid));
  const direto = await t.pedido('GET', `/api/works/${wid}`, { token: sul1 });
  assert.equal(direto.status, 403);
});

test('a Equipa Sul 1 não consegue dar retorno num trabalho que não é dela', async () => {
  const fd = new FormData();
  fd.append('new_estado', 'FEITO');
  const r = await t.pedido('POST', `/api/works/${wid}/returns`, { token: sul1, form: fd });
  assert.equal(r.status, 403);
});

test('a Equipa Norte 1 dá retorno FEITO com uma foto', async () => {
  const fd = new FormData();
  fd.append('new_estado', 'FEITO');
  fd.append('observacoes', 'teste: concluído');
  fd.append('client_uuid', '11111111-2222-3333-4444-555555555555');
  // JPEG mínimo (assinatura FF D8 FF) — o servidor verifica o tipo pelo conteúdo.
  fd.append('files', new Blob([Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0])], { type: 'image/jpeg' }), 'foto.jpg');
  const r = await t.pedido('POST', `/api/works/${wid}/returns`, { token: norte1, form: fd });
  assert.equal(r.status, 201, JSON.stringify(r.dados));
  const w = await t.pedido('GET', `/api/works/${wid}`, { token: admin });
  assert.equal(w.dados.work.estado, 'FEITO');
});

test('reenvio do mesmo retorno (fila offline) não duplica', async () => {
  const fd = new FormData();
  fd.append('new_estado', 'FEITO');
  fd.append('client_uuid', '11111111-2222-3333-4444-555555555555');
  const r = await t.pedido('POST', `/api/works/${wid}/returns`, { token: norte1, form: fd });
  assert.ok([200, 201].includes(r.status), `status ${r.status}`);
  const { rows } = await t.pool.query('SELECT count(*)::int AS n FROM work_returns WHERE work_id = $1', [wid]);
  assert.equal(rows[0].n, 1);
});

test('o trabalho FEITO aparece na fila de entregas e é entregue', async () => {
  const f = await t.pedido('GET', '/api/deliveries', { token: admin });
  assert.ok(f.dados.deliveries.some((x) => x.id === wid));
  const e = await t.pedido('POST', `/api/deliveries/${wid}/deliver`, { token: admin });
  assert.equal(e.status, 200, JSON.stringify(e.dados));
});

test('depois de entregue aparece na faturação', async () => {
  const r = await t.pedido('GET', '/api/billing', { token: admin });
  assert.equal(r.status, 200);
  assert.ok(r.dados.works.some((x) => x.id === wid));
});

test('export KML', async () => {
  const r = await t.pedido('GET', '/api/export/kml', { token: admin });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition') || '', /trabalhos\.kml/);
  assert.match(String(r.dados), /<kml/);
});

test('apagar (soft-delete) tira o trabalho da lista', async () => {
  const d = await t.pedido('DELETE', `/api/works/${wid}`, { token: admin });
  assert.ok([200, 204].includes(d.status), `status ${d.status}`);
  const r = await t.pedido('GET', '/api/works', { token: admin });
  assert.ok(!r.dados.works.some((w) => w.id === wid));
});
