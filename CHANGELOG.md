# Changelog

## 0.1.2 - 2026-12-23

- Fix: soporte real de OpenCode V2 en `catalog.ts` (`ProviderRecord`, `ctx.model.list({ types: ["chat"] })`, `cost` como array y filtro de `enabled`/`status`/`type`).
- Feat: genera `fallback-plan.json` automáticamente al iniciar y al recibir `provider.updated` / `model.updated` cuando `write_plan_file: true`.
- Fix: `/fallback-plan` usa el contrato V2 (`sessionID`, `ctx.session.get`, `ctx.session.synthetic` con `resume: false`).

## 0.1.1 - 2026-12-22

- Fix: en manifiestos `models` como objeto, usa la clave como id si la definición no lo repite.

## 0.1.0 - 2026-12-22

- Esqueleto inicial del plugin: catálogo de solo lectura, filtros, ordenación y plan.
- Comando `/fallback-plan`.
