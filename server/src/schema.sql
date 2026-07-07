-- Base de gestão de trabalho de campo — modelo de dados (PostgreSQL)
-- Idempotente: pode correr várias vezes (CREATE TABLE IF NOT EXISTS).
--
-- Plataforma genérica para gestão de trabalhos/intervenções de campo
-- (instalação, manutenção, reparação, etc.), configurável por empresa.
--
-- Papéis (role) e estados são TEXT validado na aplicação (não enum), para evoluir
-- sem migração de DB. Papéis: ADMIN, GERENTE, BACKOFFICE, CDT, TERRENO.
-- Âmbitos de acesso:
--   ADMIN/GERENTE -> tudo. BACKOFFICE -> países atribuídos (users.countries).
--   CDT -> departamentos atribuídos (user_departments). TERRENO -> a sua equipa.

-- ─────────────────────────────────────────────────────────────────────────
-- teams — equipas de terreno
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS teams (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL UNIQUE,
  country       TEXT NOT NULL DEFAULT 'PT',
  department_id INTEGER,                       -- equipa exclusiva de um departamento (FK adicionada após departments)
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────────────────────────────────────
-- countries — países geridos (gerente/admin). Código vive em works/users/etc.
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS countries (
  code       TEXT PRIMARY KEY,            -- 'PT', 'ES', 'FR'...
  name       TEXT NOT NULL,
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────────────────────────────────────
-- departments — departamentos/zonas/projetos por país
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS departments (
  id          SERIAL PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,         -- código curto (ex.: 'NORTE', 'Z1')
  name        TEXT NOT NULL,                -- nome legível (ex.: 'Zona Norte')
  country     TEXT NOT NULL DEFAULT 'PT',
  zona        TEXT,                         -- cidade/zona de referência
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- FK de teams.department_id (departments já existe acima).
DO $$ BEGIN
  ALTER TABLE teams ADD CONSTRAINT teams_department_fk
    FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ─────────────────────────────────────────────────────────────────────────
-- work_types — tipos de trabalho configuráveis POR departamento
-- department_cdts — responsáveis configuráveis POR departamento
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS work_types (
  id             SERIAL PRIMARY KEY,
  department_id  INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  example_return TEXT,                          -- exemplo/instruções de retorno p/ a equipa
  active         BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (department_id, name)
);
CREATE TABLE IF NOT EXISTS department_cdts (
  id            SERIAL PRIMARY KEY,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (department_id, name)
);

-- ─────────────────────────────────────────────────────────────────────────
-- users — provisionados por admin; login email/password (hash bcrypt)
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id           SERIAL PRIMARY KEY,
  email        TEXT NOT NULL UNIQUE,
  name         TEXT,
  role         TEXT NOT NULL DEFAULT 'TERRENO',  -- ADMIN|GERENTE|BACKOFFICE|CDT|TERRENO
  team_id      INTEGER REFERENCES teams(id) ON DELETE SET NULL,  -- p/ TERRENO
  countries    TEXT[] NOT NULL DEFAULT '{}',     -- âmbito do BACKOFFICE
  password_hash TEXT,                            -- bcrypt da palavra-passe
  active       BOOLEAN NOT NULL DEFAULT TRUE,
  last_login   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────────────────────────────────────
-- user_departments — departamentos atribuídos a um CDT (N:N)
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS user_departments (
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, department_id)
);

-- ─────────────────────────────────────────────────────────────────────────
-- works — trabalhos (cada linha é um "ponto" no mapa)
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS works (
  id            SERIAL PRIMARY KEY,
  id_ordem      TEXT NOT NULL,               -- referência de negócio (ordem/ticket). NÃO único.
  denominacao   TEXT NOT NULL,               -- designação / título do trabalho
  descricao     TEXT,                        -- descrição
  commune       TEXT,                         -- localidade (base de geocodificação)
  tipo_trabalho TEXT,                         -- tipo de trabalho (do catálogo do departamento)
  cdt           TEXT,                         -- responsável
  tarefas       TEXT,                         -- descrição de tarefas
  ticket_ref    TEXT,                         -- referência externa (cliente/sistema)
  -- Localização: coordenadas OU morada/localidade. Geocodificadas -> lat/lng.
  lat           DOUBLE PRECISION,
  lng           DOUBLE PRECISION,
  morada        TEXT,
  geocoded      BOOLEAN NOT NULL DEFAULT FALSE,
  -- Classificação
  estado          TEXT NOT NULL DEFAULT 'PENDENTE',  -- código de shared/states.js
  pendente_motivo TEXT,                              -- motivo (só quando estado = PENDENTE)
  rdv_data        DATE,                              -- data agendada (quando estado = AGENDADO)
  data_entrega    DATE,                              -- data de atribuição do trabalho
  data_limite     TIMESTAMPTZ,                       -- prazo limite (com hora) — contagem decrescente
  country       TEXT NOT NULL DEFAULT 'PT',
  zona          TEXT,                                -- zona/projeto (texto livre) — filtro
  department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
  team_id       INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  -- Fluxo de entrega ao cliente
  visivel_terreno BOOLEAN NOT NULL DEFAULT true,  -- visível à equipa de terreno + no mapa
  pending_delivery BOOLEAN NOT NULL DEFAULT false, -- tem retorno por entregar
  delivered_at  TIMESTAMPTZ,                  -- quando foi entregue
  -- Faturação (após entrega)
  valor               NUMERIC(12,2),               -- valor produzido
  avenca              BOOLEAN NOT NULL DEFAULT false, -- "dia à avença": faturado à jornada
  attachement_feito   BOOLEAN NOT NULL DEFAULT false, -- documento de faturação preparado
  attachement_enviado BOOLEAN NOT NULL DEFAULT false, -- documento de faturação enviado
  faturado_mes        TEXT,                        -- 'YYYY-MM' do fecho (NULL = por faturar)
  faturado_em         TIMESTAMPTZ,
  -- Importação idempotente
  source        TEXT,
  import_key    TEXT UNIQUE,                  -- chave natural estável p/ upsert (NULL = criado na app)
  -- Auditoria
  created_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ                   -- soft-delete (NULL = ativo); purga após 30 dias
);

CREATE INDEX IF NOT EXISTS idx_works_estado  ON works (estado);
CREATE INDEX IF NOT EXISTS idx_works_team    ON works (team_id);
CREATE INDEX IF NOT EXISTS idx_works_country ON works (country);
CREATE INDEX IF NOT EXISTS idx_works_zona    ON works (zona);
CREATE INDEX IF NOT EXISTS idx_works_commune ON works (commune);

-- ─────────────────────────────────────────────────────────────────────────
-- geocode_cache — resultados de geocodificação por query (localidade/morada)
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS geocode_cache (
  query       TEXT PRIMARY KEY,
  lat         DOUBLE PRECISION,
  lng         DOUBLE PRECISION,
  display     TEXT,
  provider    TEXT,
  found       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────────────────────────────────────
-- work_returns — retorno submetido pela equipa de terreno
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS work_returns (
  id            SERIAL PRIMARY KEY,
  work_id       INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  user_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  team_id       INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  new_estado    TEXT NOT NULL,
  prev_estado   TEXT,
  observacoes   TEXT,
  gps_lat       DOUBLE PRECISION,
  gps_lng       DOUBLE PRECISION,
  client_uuid   TEXT,                        -- id do cliente p/ idempotência (fila offline)
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_returns_work ON work_returns (work_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_returns_client_uuid
  ON work_returns (client_uuid) WHERE client_uuid IS NOT NULL;

-- ─────────────────────────────────────────────────────────────────────────
-- work_photos — fotos de um retorno (metadados; ficheiro vive no Google Drive)
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS work_photos (
  id            SERIAL PRIMARY KEY,
  return_id     INTEGER NOT NULL REFERENCES work_returns(id) ON DELETE CASCADE,
  work_id       INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  drive_file_id TEXT,
  url           TEXT,
  thumb_url     TEXT,
  filename      TEXT,
  mime_type     TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_photos_return ON work_photos (return_id);

-- ─────────────────────────────────────────────────────────────────────────
-- work_attachments — anexos do trabalho (PDF/imagens/mails)
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS work_attachments (
  id          SERIAL PRIMARY KEY,
  work_id     INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  filename    TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime_type   TEXT,
  size        INTEGER,
  kind        TEXT,                          -- 'image' | 'pdf' | 'email' | 'other'
  origem      TEXT NOT NULL DEFAULT 'BACKOFFICE', -- 'BACKOFFICE' (docs) | 'RETORNO' (equipa)
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_attach_work ON work_attachments (work_id);

-- ─────────────────────────────────────────────────────────────────────────
-- work_history — histórico de alterações por trabalho
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS work_history (
  id          SERIAL PRIMARY KEY,
  work_id     INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,                 -- 'CREATE' | 'UPDATE' | 'DELETE' | 'RETURN'
  field       TEXT,
  old_value   TEXT,
  new_value   TEXT,
  note        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_history_work ON work_history (work_id);

-- ─────────────────────────────────────────────────────────────────────────
-- Trigger: manter works.updated_at
-- ─────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END; $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_works_touch ON works;
CREATE TRIGGER trg_works_touch BEFORE UPDATE ON works
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- ─────────────────────────────────────────────────────────────────────────
-- login_log — auditoria de sessões (sucessos e falhas)
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS login_log (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  email      TEXT NOT NULL,
  success    BOOLEAN NOT NULL,
  note       TEXT,
  ip         TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_login_log_created ON login_log (created_at DESC);
