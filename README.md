# FieldBase — Base para Gestão de Trabalho de Campo

Base **genérica** (white-label) para gestão de trabalhos/intervenções de campo —
instalação, manutenção, reparação, vistoria, etc. — com equipas de terreno,
mapa, faturação e app móvel (PWA) que funciona offline. Serve de ponto de partida
para implementar a plataforma em diferentes empresas: rebranda-se, configuram-se
os departamentos/equipas/tipos de trabalho e está pronta.

Derivada de uma aplicação real em produção; removidos os detalhes específicos de
um cliente para ficar reutilizável.

## O que traz

- **Trabalhos no mapa** — cada trabalho é um ponto (geocodificado pela morada/
  localidade); dashboard com filtros, agrupamento por país/departamento/tipo,
  prazos com contagem decrescente.
- **Papéis e âmbitos** — ADMIN, GERENTE, BACKOFFICE (por país), CDT (por
  departamento), TERRENO (a sua equipa).
- **App de terreno (PWA)** — a equipa vê os trabalhos atribuídos, navega até ao
  local (Google Maps/Waze), submete o retorno com estado, observações, GPS e
  ficheiros. **Retorno offline**: sem rede, fica guardado no telemóvel e sobe
  sozinho quando a ligação volta (com idempotência — nunca duplica).
- **Fluxo de entrega** — trabalhos concluídos entram numa fila "a entregar";
  ao entregar passam a faturação.
- **Faturação** — valor por trabalho (aceita fórmulas), fecho mensal, export
  Excel, e "dias à avença" (faturados à jornada).
- **Anexos** — documentos e fotos por trabalho, no Google Drive (ou disco);
  download individual ou tudo num zip.
- **Extras** — catálogos por departamento (tipos de trabalho, responsáveis),
  estatísticas, auditoria de logins, soft-delete com recuperação, backups
  automáticos, notificações opcionais por Telegram, export KML/KMZ.

## Stack

- **Servidor**: Node.js + Express (ESM), PostgreSQL (`pg`), Google Drive API.
- **Cliente**: React + Vite + Tailwind, PWA (vite-plugin-pwa/Workbox), Leaflet.
- **Deploy**: serviço único (o Express serve o build do React) — Docker,
  `render.yaml` incluído. Base de dados: qualquer Postgres (ex.: Neon).

## Arranque local

```bash
# 1. Base de dados Postgres a correr + criar a BD (ex.: "fieldbase").

# 2. Servidor
cd server
cp .env.example .env          # editar DATABASE_URL, JWT_SECRET, admin…
npm install
npm run migrate               # cria o schema
npm run seed                  # dados de exemplo + 1º admin
npm run dev                   # API em :4000

# 3. Cliente (noutro terminal)
cd client
cp .env.example .env          # (opcional) marca/URL da API
npm install
npm run dev                   # web em :5173
```

Entra com o email/palavra-passe definidos em `SEED_ADMIN_EMAIL` /
`SEED_ADMIN_PASSWORD`.

## Rebranding para uma empresa

1. **Nome / subtítulo / tagline** — `client/.env.example` (`VITE_APP_NAME`,
   `VITE_APP_SUBTITLE`, `VITE_APP_TAGLINE`) e `APP_NAME` no servidor. Ou edita
   diretamente `client/src/brand.js`.
2. **Cores** — `client/tailwind.config.js` (`brand` e `ink`).
3. **Logótipo** — o SVG em `client/src/components/Layout.jsx` e
   `client/src/pages/Login.jsx`, e os ícones em `client/public/`.
4. **Estados e motivos** — `shared/states.js` (fonte única).
5. **Dados** — cria países, departamentos/zonas, equipas, tipos de trabalho e
   utilizadores na área de **Admin** da app (ou adapta `server/src/seed.js`).

## Estrutura

```
server/            API Express
  src/schema.sql   modelo de dados (completo e idempotente)
  src/routes/      works, returns, billing, deliveries, teams, departments…
  src/lib/         drive, storage, geocode, kml, notify, scope…
  src/seed.js      dados de exemplo
client/            React + Vite (PWA)
  src/pages/       Dashboard, WorkForm, FieldList/FieldReturn, Billing, Admin…
  src/brand.js     marca (nome/tagline)
shared/states.js   estados canónicos (cliente + servidor)
```

## Deploy

Ver `DEPLOY.md` / `render.yaml` / `Dockerfile`. Resumo: build do cliente →
`server` serve `client/dist` e a API no mesmo serviço; define as variáveis de
ambiente (BD, JWT, admin, Drive) e corre `npm run migrate` no arranque.

## Notas

- Sem importador de folhas de cálculo (era específico do cliente original) —
  os trabalhos criam-se na app ou via seed. Fácil de acrescentar depois.
- Google Drive é opcional: sem as credenciais, os anexos ficam no disco do
  servidor (`UPLOADS_DIR`).
