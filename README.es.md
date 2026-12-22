# opencode-fallback-planner

Planificador de catálogo de **solo lectura** para [OpenCode](https://opencode.ai). Lee los modelos que ya están registrados (por `opencode-models-discovery`, `opencode-config-discovery`, plugins de auth o el propio OpenCode), los filtra y produce una cadena de fallback ordenada que puede consumir un motor de fallback.

Nunca escribe configuración de proveedores, nunca reintenta peticiones y nunca guarda cooldowns propios.

## Estado

`0.1.0` - esqueleto. El planner puro (normalización de catálogo, filtros, orden y plan) está implementado y probado. La integración con la API de plugins V2 de OpenCode es mínima a propósito.

## Instalación

```jsonc
{
  "plugins": [
    {
      "package": "@pablobp10/opencode-fallback-planner",
      "options": {
        "order": "priority",
        "priority": ["groq/*", "google/*", "openrouter/*", "local/*"],
        "max_models": 6
      }
    }
  ]
}
```

## Comando

`/fallback-plan` muestra la cadena ordenada y los modelos descartados con su motivo.

## Opciones

| Opción | Tipo | Defecto | Descripción |
|---|---|---|---|
| `enabled` | boolean | `true` | Desactiva todo el plugin |
| `order` | `priority \| cheapest \| context \| health \| score \| provider \| manual` | `priority` | Política de orden |
| `priority` | string[] | `[]` | Patrones glob, gana el primero |
| `exclude` | string[] | `[]` | Patrones glob a descartar |
| `manual_order` | string[] | `[]` | Orden explícito para `order: "manual"` (ids o globs) |
| `score_weights` | object | `{}` | Pesos para `order: "score"`: `priority`, `context`, `health`, `cost` |
| `provider_priority` | string[] | `[]` | Orden de proveedores para `order: "provider"` (ej. `["opencode", "groq", "*"]`) |
| `within_provider` | `priority \| cheapest \| context \| health` | `priority` | Orden dentro de cada proveedor |
| `require_capabilities` | string[] | `["tools"]` | Capacidades exigidas (`tools`, `image`, `pdf`, `audio`) |
| `min_context` | number | `0` | Contexto mínimo |
| `max_models` | number | `6` | Longitud de la cadena |
| `sources` | (`runtime` \| `manifest`)[] | `["runtime"]` | Orígenes del catálogo |
| `manifest_paths` | string[] | `[]` | Ficheros `providers.json` a leer |
| `write_plan_file` | boolean | `false` | Escribe el plan derivado en disco |
| `plan_path` | string | XDG state | Ruta del plan |
| `per_agent` | object | `{}` | Sobrescrituras por agente |

## Salida

El plan es estado derivado, no configuración:

- La herramienta `fallback.plan` la devuelve el comando.
- Con `write_plan_file: true`, se escribe en `$XDG_STATE_HOME/opencode/fallback-plan.json`.

`opencode.json` sigue siendo tuyo. El planner puede imprimir un fragmento `agent.fallback_models`, pero no reescribe la configuración en cada intento.

## Desarrollo

```bash
bun install
bun run typecheck
bun test
bun run build
```

Ver [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) y [PLAN.md](PLAN.md).

## Licencia

MIT
