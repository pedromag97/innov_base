-- Definições da instalação (chave-valor). A primeira é "ambiente": marca a BD
-- como staging / teste / demo. Uma BD sem esta chave é tratada como PRODUÇÃO
-- (ver server/src/lib/ambiente.js).
CREATE TABLE IF NOT EXISTS app_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
