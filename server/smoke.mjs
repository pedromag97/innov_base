// Smoke E2E do FieldBase (base genérica) contra localhost:4100.
// Fluxo completo: login → criar trabalho → retorno FEITO → entregar → faturar.
const BASE = 'http://localhost:4100/api';
let fails = 0;
const ok = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) fails++; };

const health = await fetch(BASE + '/health').then((r) => r.json());
ok(health.ok && health.service === 'FieldBase', `health -> service "${health.service}"`);

const login = await fetch(BASE + '/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'admin@empresa.pt', password: 'admin1234' }),
}).then((r) => r.json());
ok(!!login.token, 'login admin');
const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${login.token}` };

let r = await fetch(`${BASE}/works`, { headers: H });
let d = await r.json();
ok(r.status === 200 && d.works.length >= 3, `lista trabalhos do seed (${d.works.length})`);

r = await fetch(`${BASE}/works`, { method: 'POST', headers: H, body: JSON.stringify({
  id_ordem: 'SMOKE-1', denominacao: 'Trabalho de smoke test', estado: 'A_FAZER', country: 'PT',
  department_id: d.works[0].department_id, team_id: d.works[0].team_id, lat: 41.15, lng: -8.61,
}) });
d = await r.json();
ok(r.status === 201, `criar trabalho -> ${r.status}`);
const wid = d.work.id;

const fd = new FormData();
fd.append('new_estado', 'FEITO');
fd.append('observacoes', 'smoke: concluído');
r = await fetch(`${BASE}/works/${wid}/returns`, { method: 'POST', headers: { Authorization: H.Authorization }, body: fd });
ok(r.status === 201, `retorno FEITO -> ${r.status}`);

r = await fetch(`${BASE}/deliveries`, { headers: H });
d = await r.json();
ok(d.deliveries.some((x) => x.id === wid), 'aparece na fila de entregas');

r = await fetch(`${BASE}/deliveries/${wid}/deliver`, { method: 'POST', headers: H });
ok(r.status === 200, `entregar -> ${r.status}`);

r = await fetch(`${BASE}/billing`, { headers: H });
d = await r.json();
ok(d.works.some((x) => x.id === wid), 'aparece na faturação');

r = await fetch(`${BASE}/export/kml`, { headers: H });
ok(r.status === 200 && (r.headers.get('content-disposition') || '').includes('trabalhos.kml'), `export KML -> ${r.status} (${r.headers.get('content-disposition')})`);

// limpeza do smoke
await fetch(`${BASE}/works/${wid}`, { method: 'DELETE', headers: H });
console.log(fails === 0 ? '✅ tudo verde' : `❌ ${fails} falhas`);
process.exit(fails === 0 ? 0 : 1);
