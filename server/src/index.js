// Arranque do servidor: a app (rotas) vem de app.js; aqui ficam só as coisas
// que correm sozinhas — listen, backups, purgas.
import config from './config.js';
import app from './app.js';
import { pool } from './db.js';
import { notifyError } from './lib/notify.js';
import { maybeRunBackup } from './lib/backup.js';
import { verificarAmbiente } from './lib/ambiente.js';

// Antes de tudo: confirma que este servidor está ligado à BD certa. Um servidor
// de staging/teste/demo ligado a uma BD de produção recusa arrancar.
await verificarAmbiente();

// Erros fora do ciclo de pedidos também geram alerta.
process.on('unhandledRejection', (err) => { notifyError('unhandledRejection', err); });
process.on('uncaughtException', (err) => {
  notifyError('uncaughtException', err);
  // Dá 2s para o alerta sair e termina — o Render reinicia o serviço.
  setTimeout(() => process.exit(1), 2000);
});

// Backup semanal automático para o Google Drive (pasta "_backups"):
// verifica no arranque e depois a cada 12 h; corre se o último tiver >7 dias.
// No mesmo ciclo, purga definitivamente os trabalhos apagados há >30 dias.
const backupTick = async () => {
  await maybeRunBackup().catch((e) => notifyError('backup', e));
  await pool.query(`DELETE FROM works WHERE deleted_at < now() - interval '30 days'`)
    .then((r) => { if (r.rowCount) console.log(`[purge] ${r.rowCount} trabalho(s) apagados definitivamente`); })
    .catch((e) => notifyError('purge', e));
  await pool.query(`DELETE FROM login_log WHERE created_at < now() - interval '90 days'`).catch(() => {});
  // Quota do Drive: alerta quando passa dos 80% do limite configurado.
  try {
    const { driveUsage } = await import('./lib/drive.js');
    const u = await driveUsage();
    if (u) {
      const gb = u.bytes / 1024 ** 3;
      const limit = config.driveQuotaGb;
      console.log(`[drive] ${gb.toFixed(2)} GB usados de ${limit} GB (${u.files} ficheiros)`);
      if (gb > limit * 0.8) {
        notifyError('Drive quota', new Error(`Drive Partilhado a ${((gb / limit) * 100).toFixed(0)}% (${gb.toFixed(1)}/${limit} GB) — liberta espaço ou aumenta DRIVE_QUOTA_GB`));
      }
    }
  } catch (e) { console.warn('[drive] verificação de quota falhou:', e.message); }
};
setTimeout(backupTick, 30_000);
setInterval(backupTick, 12 * 3600 * 1000);

app.listen(config.port, () => {
  console.log(`[${config.appName}] a correr em http://localhost:${config.port}`);
});
