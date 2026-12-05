// Em que BD estamos? Produção, staging, teste ou demo.
//
// A marca vive DENTRO da própria BD (app_settings.ambiente), não no .env: é a
// BD que sabe o que é. Uma BD sem marca é tratada como PRODUÇÃO — assim a BD
// de um cliente (que nunca é marcada) fica protegida por omissão.
//   - staging:  marcada por `npm run staging:preparar` (BD nova e vazia)
//   - demo:     `npm run demo` (BD em memória, para mostrar a clientes)
//   - teste:    testes automáticos (BD em memória)
//
// A variável APP_AMBIENTE diz o que o SERVIDOR espera. Se um servidor de
// staging/teste/demo se ligar a uma BD de produção, recusa arrancar — é a
// proteção contra "pensei que estava no staging".
import { pool } from '../db.js';

export const PRODUCAO = 'producao';
const VALIDOS = new Set([PRODUCAO, 'staging', 'teste', 'demo']);

let cache = null;

export async function getAmbiente() {
  if (cache) return cache;
  // BD antiga, antes da migração 001: ainda sem app_settings -> produção.
  const { rows: t } = await pool.query("SELECT to_regclass('public.app_settings') IS NOT NULL AS tem");
  if (!t[0].tem) return PRODUCAO;
  const { rows } = await pool.query("SELECT value FROM app_settings WHERE key = 'ambiente'");
  const v = String(rows[0]?.value || '').trim().toLowerCase();
  cache = VALIDOS.has(v) ? v : PRODUCAO;
  return cache;
}

// Marca a BD (só scripts de preparação, demo e testes — nunca a produção).
export async function marcarAmbiente(valor) {
  if (!VALIDOS.has(valor) || valor === PRODUCAO) throw new Error(`Ambiente inválido para marcar: ${valor}`);
  await pool.query(
    `INSERT INTO app_settings (key, value) VALUES ('ambiente', $1)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [valor]
  );
  cache = valor;
}

// Decide sem tocar na BD (testável): o que fazer com esta combinação?
//   'recusar' | 'avisar-producao' | 'ok'
export function avaliarAmbiente({ esperado, real, nodeEnv }) {
  const e = String(esperado || '').trim().toLowerCase();
  if (e && e !== PRODUCAO && real === PRODUCAO) return 'recusar';
  if (real === PRODUCAO && nodeEnv !== 'production') return 'avisar-producao';
  return 'ok';
}

// No arranque. Nunca bloqueia por a BD estar lenta/em baixo (Neon a acordar):
// só recusa quando SABE que a combinação é perigosa.
export async function verificarAmbiente() {
  let real;
  try {
    real = await getAmbiente();
  } catch (err) {
    console.warn('[ambiente] não deu para ler a marca da BD (segue):', err.message);
    return;
  }
  const esperado = process.env.APP_AMBIENTE;
  const decisao = avaliarAmbiente({ esperado, real, nodeEnv: process.env.NODE_ENV });
  if (decisao === 'recusar') {
    console.error(`\n[ambiente] ⛔ Este servidor é de "${esperado}" mas a BD é de PRODUÇÃO (não tem marca de ambiente).`
      + '\n[ambiente] ⛔ Recuso arrancar. Verifica o DATABASE_URL do ficheiro .env que estás a usar.\n');
    process.exit(1);
  }
  if (decisao === 'avisar-producao') {
    console.warn('\n[ambiente] ⚠️  Servidor LOCAL ligado a uma BD de PRODUÇÃO — tudo o que fizeres mexe em dados reais.'
      + '\n[ambiente] ⚠️  Para trabalhar sem risco: npm run demo  ou  npm run dev:staging (ver docs/staging.md).\n');
  } else if (real !== PRODUCAO) {
    console.log(`[ambiente] BD de ${real.toUpperCase()}`);
  }
}
