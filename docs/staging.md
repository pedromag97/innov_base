# Ambientes: produção, staging, demo e testes

Cada instalação (cada empresa cliente) tem a sua BD de **produção**. Tudo o
resto — experimentar, mostrar a clientes, testar — acontece noutras BDs, e a
app protege-se para nunca as confundir.

## Como a app sabe em que BD está

A própria BD guarda a marca, na tabela `app_settings` (chave `ambiente`):

| Marca na BD | O que é | Quem a põe |
|---|---|---|
| *(nenhuma)* | **produção** | ninguém: é o normal de um cliente |
| `staging` | BD de testes manuais | `npm run staging:preparar` |
| `demo` | demonstração em memória | `npm run demo` |
| `teste` | testes automáticos | `npm test` |

A variável `APP_AMBIENTE` diz o que o **servidor** espera:

- `APP_AMBIENTE=staging` (ou `demo`/`teste`) + BD sem marca → **o servidor recusa arrancar.**
  É a proteção contra "pensava que estava no staging".
- Servidor local (sem `NODE_ENV=production`) ligado a uma BD de produção →
  arranca, mas escreve um aviso bem visível.
- Fora da produção, a app mostra uma **faixa amarela** no topo
  ("AMBIENTE DE TESTES", "DEMONSTRAÇÃO").

## Modo demo: sem instalar nada

```bash
cd server
npm run demo
```

Arranca a app completa com um Postgres **em memória** (PGlite) e dados
fictícios. Nada fica gravado. Abre http://localhost:4000, com o build do
cliente feito, ou corre o Vite (`cd client && npm run dev`) em :5173.

- Admin: `admin@demo.invalid` / `demo1234`
- Equipas: `equipa.norte.1@exemplo.invalid`, `equipa.norte.2@…`, `equipa.sul.1@…` (mesma senha)

Para mostrar a app com a marca de um cliente, cria um `server/.env.demo` com
`APP_NAME=…` e faz o build do cliente com as `VITE_APP_*` desse cliente.

## Staging: uma BD de testes persistente

1. Cria uma BD **nova e vazia**. Recomendado: um projeto Neon só para staging,
   que não partilhe recursos com nenhum cliente.
2. `cp server/.env.staging.example server/.env.staging` e preenche
   `DATABASE_URL`, `JWT_SECRET` e `SEED_ADMIN_PASSWORD`.
3. `npm run staging:preparar`: cria as tabelas, marca a BD como staging e
   mete dados fictícios. **Recusa** uma BD que já tenha tabelas sem marca
   (seria uma produção).
4. `npm run dev:staging`: servidor local ligado ao staging. Só lê o
   `.env.staging`; nada do `.env` principal se mistura (Drive, Telegram…).

Para um servidor de staging no Render: serviço próprio, com `APP_AMBIENTE=staging`
e o `DATABASE_URL` do staging.

## Testes automáticos

```bash
cd server
npm test
```

Cada ficheiro de teste cria uma BD em memória do zero, aplica todas as
migrações e os dados de exemplo, e testa:

- **login:** senha certa e errada; sem token a API recusa;
- **fluxo completo:** criar trabalho → retorno FEITO com foto → reenvio não
  duplica → fila de entregas → entregar → faturação → export KML → apagar;
- **âmbito:** uma equipa não vê nem dá retorno nos trabalhos de outra;
- **proteção de ambiente** e **marca**.

Regra dos testes: **nunca** importar módulos de `src/` no topo de um ficheiro
de teste. Isso carregava o `server/.env` antes do tempo e ligava os testes à BD
real. O `test/ajuda.js` verifica-o e pára antes de qualquer consulta.
