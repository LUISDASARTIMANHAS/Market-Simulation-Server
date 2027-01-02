---
name: market-simulation-server
description: Orienta sessões futuras sobre arquitetura, comandos e convenções deste servidor de market simulation.
---

# Market Simulation Server

Use esta skill para alterações neste repositório.

## Before changes

- Read `AGENTS.md` and `.github/copilot-instructions.md`.
- Read `README.md` and the relevant file under `docs/` before changing public behavior, persistence, synchronization, or configuration.
- Check `git status --short` before editing and preserve unrelated data-file changes.
- This project is Node.js 20+ with ES modules and Express.

## Architecture

- `server.js`: application core; configures Express, applies the utility library's automatic middleware, serves the app homepage and static files, mounts `/api`, restores state, and starts synchronization and the ticker.
- `pages.js`: serves the application homepage and static files from `public/`, and redirects legacy `.html` page URLs.
- `rotas-manager.js`: composes feature routes with their `/api` prefixes and the library's `notfound` fallback. It is mounted at the Express root so `/api` is not duplicated.
- `src/routes/*.routes.js`: feature handlers mounted below `/api`.
- `src/routes/routeMiddleware.js`: Bearer authentication, administrator checks, and rate limits.
- `src/services/marketSimulator.js`: authoritative in-memory market, account, balance, order, event, and trade logic.
- `src/services/*Service.js`: focused domain services used by the simulator.
- `src/data/marketRepository.js`: central modular JSON data access.
- `src/services/stateStore.js`: aggregated state adapter and legacy migration.
- `src/data/atomicJsonStore.js`: validated, atomic, serialized JSON writes.
- `src/services/marketSyncService.js`: standalone/master/node synchronization.
- Register `pages.js` before `applyAutoMiddlewares(app)` so the library's dashboard does not replace the application homepage.
- Mount `rotas-manager.js` at the Express root. Its route definitions already include `/api`, and its final middleware serves the library's HTML 404 page.

## Commands

- Install: `npm install`
- Development: `npm run dev`
- Standard startup: `npm start`
- Full tests: `npm test`
- One test: `node --test --test-force-exit test/<file>.test.js`
- HTTP integration tests mount `src/routes/marketRoutes.js` at the Express root because it re-exports routes already prefixed with `/api`.
- Migration: `npm run migrate`
- Docker standalone: `docker compose up -d --build`
- Docker cluster: `docker compose -f compose.cluster.yaml up -d --build`

There is no configured lint script.

## Repository conventions

- Keep feature routes thin; place domain behavior in `src/services/` and persistence in `src/data/`.
- Domain classes in `domain/*.js` must use explicit constructors that receive all parameters used to initialize the class. Initialize every field directly inside the constructor and do not use `Object.assign()` to construct or update domain instances.
- Preserve `/api` response shapes, status codes, and public/administrative authentication boundaries.
- Preserve API-key security: store only SHA-256 hashes and never log or expose plaintext keys.
- Use `roundMoney()` and `roundAsset()` for monetary and asset calculations.
- Keep mutations serialized through the market simulator's operation queue.
- Treat JSON persistence as per-file atomic writes, not a cross-file transaction.
- Preserve legacy monolithic state migration and modular `data/` compatibility.
- Preserve `syncRevision` and conflict behavior for master/node synchronization.
- Do not expose `keyHash` in account responses.
- Do not add secrets or Authorization headers to logs.
- Before changing price or order behavior, inspect `src/services/marketSimulator.js` and `docs/mecanica-do-mercado.md`.

## Verification

- Run the smallest relevant test file during iteration.
- Run `npm test` after cross-cutting route, service, persistence, or synchronization changes.
- Run `npm run migrate` when changing migration or persistence compatibility.
- Smoke-check `GET http://localhost:3001/api/market/status`.
