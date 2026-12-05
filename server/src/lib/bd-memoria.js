// Postgres EM MEMÓRIA (PGlite, Postgres compilado para WebAssembly), servido
// numa porta local para o driver `pg` se ligar como a um Postgres normal.
// Sem instalar nada, sem Docker, sem Neon: cada arranque começa vazio e tudo
// desaparece ao fechar. Usado pelo modo demo (npm run demo) e pelos testes.
// Só para desenvolvimento — as dependências são devDependencies.
export async function iniciarBdMemoria({ porta = 0 } = {}) {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  const db = await PGlite.create();
  // maxConnections: o pool do `pg` abre várias ligações; o PGlite multiplexa-as.
  const servidor = new PGLiteSocketServer({ db, port: porta, host: '127.0.0.1', maxConnections: 20 });
  await servidor.start();
  const p = servidor.server?.address()?.port ?? servidor.port ?? porta;
  return {
    url: `postgres://postgres:postgres@127.0.0.1:${p}/postgres`,
    async parar() {
      await servidor.stop().catch(() => {});
      await db.close().catch(() => {});
    },
  };
}
