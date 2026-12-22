# Arquitectura

## Flujo

```
OpenCode runtime ─┐
                  ├─▶ catalog.ts ──▶ order.ts ──▶ plan.ts ──▶ format.ts / state.ts
providers.json  ──┘   (normaliza)     (filtra+ordena) (puntúa)   (Markdown / JSON)
```

## Módulos

| Módulo | Responsabilidad |
|---|---|
| `src/types.ts` | Contratos públicos: opciones, modelo normalizado, plan |
| `src/options.ts` | Defaults, normalización y opciones por agente |
| `src/catalog.ts` | Normaliza proveedores/modelos y lee manifiestos; captura el runtime |
| `src/order.ts` | Glob matching, filtros (exclude/capacidades/contexto) y modos de orden |
| `src/plan.ts` | Construye el plan con score y motivo explicable |
| `src/format.ts` | Render Markdown |
| `src/state.ts` | Escribe el plan derivado en XDG state |
| `src/index.ts` | Registra el plugin y el comando `/fallback-plan` |

## Fronteras

- **Solo lectura**: el planner no escribe proveedores, modelos ni `opencode.json`.
- **Sin reintentos**: no escucha errores de sesión ni cambia de modelo.
- **Sin estado propio de salud**: si el motor expone salud, se consume; no se recalcula.
- **Un escritor de catálogo por proveedor**: la coordinación con los plugins de descubrimiento es por convención, no por escritura compartida.

## API V2 usada

- `Plugin.define({ id, setup })` de `@opencode/plugin`.
- `ctx.provider.transform(editor)` para leer `editor.list()` y capturar el catálogo.
- `ctx.command.transform(editor)` + `editor.add({ name, description, execute })` para el comando.

## Pendiente

- Confirmar la forma exacta del objeto modelo (límites, coste, capacidades) en la API V2.
- Exponer `fallback.plan` como herramienta cuando la API de tools lo permita.
- Integrar la salud del motor en modo lectura.
