# opencode-fallback-planner

Plugin nuevo, propio y **solo lectura** del catálogo. Su trabajo: convertir los modelos ya registrados en OpenCode en una cadena de fallback ordenada y explicable.

## Stack que se instalará

| Capa | Plugin | Ocupa |
|---|---|---|
| Catálogo remoto | `opencode-models-discovery` | Proveedores OpenAI-compatibles (Groq, Google AI Studio, OpenRouter...) |
| Catálogo local + MCP | `opencode-config-discovery` (ya instalado) | `local` (llama-server) y MCP/skills/agentes |
| Motor de fallback | fork del motor de VastFuture | Errores, cadena, cooldown |
| Planificador | **este plugin** | Orden y selección de la cadena |
| Opcional multimodal | `@esauflores/opencode-fallback` | Imagen/PDF/audio no soportados |
| Opcional visibilidad | `@mynameistito/opencode-usage-limits` | Cuotas y balances |

No instalar: `@knopkem/opencode-free`, un segundo motor de fallback, un segundo descubridor sobre el mismo proveedor, ni dos rotadores de keys.

## Responsabilidades

- Leer los modelos/proveedores registrados (API de plugins V2: a confirmar en la documentación del server plugin).
- Leer el catálogo local declarado por `opencode-config-discovery` (sin escribirlo).
- Filtrar por proveedor, capacidades, contexto, coste y salud (esta última, del estado del motor, solo lectura).
- Ordenar según una política.
- Producir el plan.

## Salidas

- Herramienta `fallback.plan` (consultar sin escribir nada).
- Comando `/fallback-plan` (mostrar y explicar el orden).
- Fichero derivado `~/.local/state/opencode/fallback-plan.json` (estado/caché, **no** configuración).
- Opción `--write-config` explícita que imprime el fragmento `agent.fallback_models` listo para pegar en `opencode.json`; nunca lo escribe por intento.

## Esquema de configuración propuesto

```jsonc
{
  "enabled": true,
  "sources": ["runtime", "config-discovery"],
  "order": "priority",            // priority | cheapest | context | health | score | manual
  "priority": ["groq/*", "google/*", "openrouter/*", "local/*"],
  "exclude": ["*/embedding-*"],
  "manual_order": [],             // solo para order: "manual"
  "score_weights": { "priority": 1, "context": 1, "health": 1, "cost": 1 },
  "require_capabilities": ["tools"],
  "min_context": 32000,
  "max_models": 6,
  "per_agent": {
    "build": { "order": "cheapest", "max_models": 4 }
  },
  "write_plan_file": true
}
```

## No-goals

- No escribe proveedores ni modelos.
- No intercepta errores ni reintenta.
- No mantiene cooldowns propios: consume los del motor.
- No reescribe `opencode.json` en cada intento.
- No sustituye al motor.

## Hitos

1. **M0**: leer el catálogo registrado y listarlo (sin ordenar).
2. **M1**: filtros y orden por prioridad/contexto/coste.
3. **M2**: escribir `fallback-plan.json` + comando `/fallback-plan`.
4. **M3**: integrar salud del motor (solo lectura) y `--write-config`.
5. **M4**: pruebas con el catálogo real de Termux.

## Pendiente de verificar antes de codificar

- Qué expone la API de plugins V2 para listar modelos y proveedores.
- Formato exacto del estado que persiste el motor.
- Compatibilidad de `opencode-models-discovery` con cada proveedor configurado (`cloudflare-workers-ai` no usa el paquete OpenAI-compatible).
