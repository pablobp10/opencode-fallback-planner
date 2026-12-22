# Rotación de claves, fallback de modelos y resiliencia en OpenCode

**Informe técnico de plugins y motores**

| | |
|---|---|
| **Fecha** | 2026-12-22 |
| **Alcance** | 19 plugins/paquetes del ecosistema OpenCode (y un adyacente) agrupados en 5 categorías: motores de fallback de modelos, rotadores de API keys, routing por coste, auth/suscripción y visibilidad de límites |
| **Entorno de referencia** | OpenCode V2 en Termux/Android; proveedores OpenRouter (`openrouter/free`), Groq, Google AI Studio y Cloudflare Workers AI |
| **Metodología** | Lectura de los README oficiales publicados en npm/GitHub, descargados a `.sources/` y fijados en `VERSIONES.md` |

> **Aviso:** los paquetes de este ecosistema cambian con rapidez. Las versiones, nombres de opciones, hooks y comportamientos citados aquí reflejan lo documentado en los README en la fecha indicada. Antes de instalar, verifica la versión vigente en npm/GitHub y vuelve a leer el README del paquete.

> **Convención:** todo lo que aparece como "verificado" está tomado del README. Lo que está bajo "Recomendación" es análisis propio y no debe confundirse con comportamiento documentado.

---

## 1. TL;DR

Para OpenCode V2 en Termux, un stack sin solapamientos:

1. **Un solo motor de fallback de modelos.** Elige uno:
   - `opencode-runtime-fallback` (V2 nativo, cadenas por agente, subagentes foreground/background, notificaciones toast/escritorio/sonido), o
   - `opencode-model-fallback` de VastFuture (V2, cadenas por agente y global, cooldown, modo `reconnect`), o
   - `@renjfk/opencode-model-fallback` si solo quieres mapeos 1:1 (es el que ya tienes; sin `mappings` no hace nada).
2. **Un rotador de keys, y solo uno por proveedor.** Para Google AI Studio: `opencode-gemini-rotator`. Para rotación nativa de conexiones V2 (más filtrado de modelos gratis y failover entre proveedores): `@calvinti12/opencode-key-rotator`.
3. **Visibilidad:** `@mynameistito/opencode-usage-limits` (TUI, sidebar + footer).
4. **Adyacente que ya tienes:** `opencode-auto-resume` se mantiene; no se configura desde este informe.

**NO instalar juntos:**

- Dos o más motores de fallback que actúen sobre el mismo error (VastFuture + renjfk + runtime-fallback + auto-fallback + azumag…). Cada uno aborta, cambia de modelo y reenvía: se multiplican los reintentos y los reenvíos.
- `@dmmop/opencode-key-rotator` **y** `@calvinti12/opencode-key-rotator`: ambos se registran con el mismo identificador `opencode-key-rotator` y el mismo CLI.
- `superoc` y `opencode-gemini-rotator` si ambos gestionan las mismas claves de Google (los dos rotan claves de Gemini); elige uno.
- Un rotador de keys específico y un rotador genérico del mismo proveedor (p. ej. `opencode-kimi-rotator` + `@calvinti12/...` sobre conexiones de Kimi): la rotación de claves ocurre por debajo y ninguno de los dos sabe del otro.

**Única combinación de motores de fallback que su propio README contempla:** `opencode-auto-fallback` delante de otro plugin de fallback (`"plugin": ["opencode-auto-fallback", "other-fallback-plugin"]`), porque el primero de la lista intercepta el error primero. Aun así es una recomendación del autor, no un diseño de convivencia sin efectos.

---

## 2. Matriz comparativa de motores de fallback

Leyenda: ✅ documentado · ❌ no soportado/no documentado · ⚠️ parcial/condicional · "n/d" = no documentado en el README.

| Paquete | Versión | V1 / V2 | Disparadores | Cadenas por agente | Cooldown | Contexto grande | Desconexión | Subagentes | Comando de estado | Notificaciones |
|---|---|---|---|---|---|---|---|---|---|---|
| `opencode-model-fallback` (VastFuture) | 1.0.6¹ | V2 ≥2.2.5 primario; V1 ≥1.1.0 vía export `./v1` | 429, quota, 5xx/503/529, timeout TTFT, modelo no encontrado, API key ausente | ✅ `agent.fallback_models` + cadena global | ✅ 60 s por defecto (`cooldown_seconds`) | n/d | ⚠️ TTFT timeout y compaction-aware; no "resume" de stream | ⚠️ sincroniza fallback de sesiones hijas (task vacío) | ❌ (log y `opencode api plugin.list`) | ✅ toast (`notify_on_fallback`) |
| `@renjfk/opencode-model-fallback` | 1.0.0 | V2 (`plugins` en opencode.json) | Fallo de proveedor retryable: 429 y `rate.?limit` por defecto | ❌ mapeo 1:1 `original → fallback` | ✅ 3600 s global persistido (`ctx.storage`) | n/d | ⚠️ solo reintenta fallos retryable | n/d | ❌ | ⚠️ log en `opencode.log` (`[model-fallback]`), sin toast |
| `opencode-auto-fallback` | 0.4.61 | V1 ≥1.18.29 y V2 ≥2.0.x (mismo paquete) | 401/402/403 inmediato; 429/5xx backoff; quota inmediato; transitorios; desconocidos (safety net) | ✅ `agents` con herencia + `defaultFallback` | ✅ 60 s (`cooldownMs`) | ⚠️ solo V1 (`largeContextModel`) | ⚠️ patrones transitorios; tabla V2 sin `revert`/`summarize` | ⚠️ recupera hijos sin abortarlos; resultado depende del host | ❌ | ✅ toast |
| `@smart-coders-hq/opencode-model-fallback` | 1.3.4 | n/d (hooks `chat.message`, `session.status`, `session.error`) | rate_limit, quota_exceeded, 5xx, timeout, overloaded | ✅ `agents` con comodín `"*"` | ✅ `cooldownMs` 300 000; `retryOriginalAfterMs` 900 000 | n/d | ✅ vía `session.error`/retry | n/d | ✅ `/fallback-status [verbose:true]` | ✅ toast (requiere TUI) |
| `opencode-fallback` (peva3) | 1.2.0 | n/d | Patrones de rate limit y de desconexión (configurables) | ❌ un solo `fallbackModel` | ✅ `cooldownMs` 300 000 | n/d | ✅ recupera stream cortado y continúa con contenido parcial | n/d | ❌ | ❌ (log opcional) |
| `opencode-runtime-fallback` | 0.3.1 | V2 y V1 ≥1.18.29 (mismo paquete; v1 usa `plugin`) | 429, quota, modelo no encontrado, 5xx, TTFT timeout | ✅ `fallback_models` por agente + global + cadena `compaction` | ✅ `cooldown_seconds` 60 | n/d | ⚠️ TTFT timeout; continuidad de sesión existente | ✅ foreground `task` propio + background con entrega `subagent` | ❌ | ✅ toast/escritorio/sonido |
| `@azumag/opencode-rate-limit-fallback` | 1.70.11 | V1 línea 1.x; V2 en tag `opencode-v2` | 429, 401/403, 5xx, red/timeouts, DNS; ignora avisos de billing benignos | ⚠️ cadena ordenada `fallbackModels`, conserva el agente activo | ✅ 60 s, duplica por pasada agotada, tope 1 h | n/d | ✅ fallos de red/stream | ✅ `maxSubagentDepth` 10, `enableSubagentFallback` | ❌ (métricas/log) | ✅ toast |
| `opencode-fallback-model` | 0.1.0 | V2 obligatorio | Fallo de la petición del modelo (rate limit, caída, auth) | ❌ lista global `models` | n/d | n/d | ✅ si el fallo ocurre tras empezar el stream | n/d | ❌ | ❌ |
| `@esauflores/opencode-fallback` | 0.3.1 | n/d | **No es fallback por error**: es multimodal (imagen/PDF/audio/vídeo no soportados por el modelo activo) | ❌ | ❌ | ❌ | ❌ | n/d | ⚠️ UI `/fallback` | ⚠️ `toast_on_missing_fallback` |

¹ `VERSIONES.md` registra 1.0.6 en npm; el README consultado describe la release 1.0.4. Las versiones cambian: confirma la vigente.

**Lectura rápida de la matriz:**

- Solo `opencode-auto-fallback` documenta explícitamente soporte V1 **y** V2 con una tabla de paridad de funciones, y su contexto grande es V1-only.
- Solo `opencode-fallback` (peva3) se centra en **desconexión con contenido parcial** (retomar exactamente donde se cortó).
- Solo `opencode-runtime-fallback` documenta subagentes foreground **y** background con entrega del resultado al padre.
- Solo `@smart-coders-hq/...` documenta un **comando de estado** (`/fallback-status`).
- `@esauflores/opencode-fallback` no compite con los demás: resuelve otro problema (multimodalidad).

---

## 3. Categorías

### A. Motores de fallback de modelos
`opencode-model-fallback` (VastFuture) · `@renjfk/opencode-model-fallback` · `opencode-auto-fallback` · `@smart-coders-hq/opencode-model-fallback` · `opencode-fallback` (peva3) · `opencode-runtime-fallback` · `@azumag/opencode-rate-limit-fallback` · `opencode-fallback-model` · `@esauflores/opencode-fallback`

### B. Rotación de API keys
`@calvinti12/opencode-key-rotator` · `@dmmop/opencode-key-rotator` · `superoc` · `opencode-kimi-rotator` · `opencode-gemini-rotator`

### C. Routing por coste y gateways
`@metaharness/router`

### D. Auth / suscripción
`opencode-antigravity-plugin` · `opencode-google-antigravity-auth`

### E. Visibilidad de límites y uso
`@mynameistito/opencode-usage-limits` · `dsh-multi-provider-usage`

### F. Complementos de resiliencia
`opencode-auto-resume` (adyacente, ya instalado; su configuración no se documenta en este informe porque no forma parte de las fuentes).

---

## 4. Fichas por plugin

### A. Motores de fallback de modelos

---

#### A1. `opencode-model-fallback` (VastFuture)

| Campo | Valor |
|---|---|
| **Repo/URL** | https://github.com/VastFuture/opencode-model-fallback (distribución por GitHub Releases) |
| **Versión** | 1.0.6 (README describe 1.0.4) |
| **V1/V2** | Plugin nativo V2 con export de compatibilidad `./v1` separado |

**Qué hace.** Cuando falla una llamada al modelo (rate limit, quota, timeout, error de servidor), cambia de forma transparente al siguiente modelo de una cadena y reenvía la petición.

**Cómo funciona (según el README).** Se apoya en la API pública `@opencode/plugin` de V2. Detecta 429, quota, 5xx/503/529, modelo no encontrado y API key ausente. Añade un watchdog TTFT: aborta modelos que no emiten el primer token en una ventana configurable, pero nunca interrumpe un modelo que ya está haciendo streaming. Los modelos fallidos entran en cooldown y se recuperan solos. Es compaction-aware (gestiona fallos de `/compact`) y sincroniza subagentes: detecta resultados `task` vacíos de sesiones hijas y espera a que termine su fallback. El reenvío degrada en tres niveles: todas las partes → texto + imágenes → solo texto.

**Configuración (bloques del README).**

Por agente, en `opencode.json`:

```json
{
  "agent": {
    "coder": {
      "model": "anthropic/claude-opus-4-6",
      "fallback_models": [
        "openai/gpt-5.4",
        "kimi-for-coding/k2p5"
      ]
    }
  }
}
```

Fichero de plugin `.opencode/opencode-fallback.jsonc` (o global en `~/.config/opencode/`):

```jsonc
{
  "enabled": true,
  "retry_on_errors": [429, 500, 502, 503, 504],
  "retryable_error_patterns": [],
  "max_fallback_attempts": 10,
  "cooldown_seconds": 60,
  "timeout_seconds": 30,
  "notify_on_fallback": true,
  "fallback_models": ["openai/gpt-5.4", "google/gemini-2.5-pro"]
}
```

Modo reconexión (V2), agente visible `reconnect` y estrategia:

```jsonc
{
  "reconnect_strategy": "chain",
  "reconnect_interval_seconds": 60,
  "fallback_models": ["openai/gpt-5.4", "google/gemini-2.5-pro"]
}
```

**Opciones documentadas.**

| Opción | Por defecto | Descripción |
|---|---|---|
| `enabled` | `true` | Activa/desactiva |
| `retry_on_errors` | `[429,500,502,503,504]` | Códigos HTTP que disparan fallback |
| `retryable_error_patterns` | `[]` | Regex extra contra el mensaje de error |
| `max_fallback_attempts` | `10` | Intentos máximos |
| `cooldown_seconds` | `60` | Cooldown del modelo fallido |
| `timeout_seconds` | `30` | Ventana TTFT; `0` desactiva |
| `notify_on_fallback` | `true` | Toast al cambiar |
| `fallback_models` | `[]` | Cadena global |
| `reconnect_strategy` | `primary` | `primary` o `chain` |
| `reconnect_interval_seconds` | `60` | Espera entre rondas; `0` desactiva |

**Cuándo usarlo.** Si quieres un motor V2 con cadenas por agente, cooldown y un modo "reconectar y seguir reintentando" explícito. Es de los pocos que documenta sincronización con subagentes y fallback de compactación.

**Solapamientos/conflictos.** Compite directamente con `opencode-runtime-fallback` (es un fork del mismo linaje: el README indica "originally by youngbinkim0"), `@renjfk/...`, `opencode-auto-fallback` y `@azumag/...`. Instala solo uno. Su cooldown de 60 s puede ser corto frente a `retry-after` de proveedores como Groq o Google.

---

#### A2. `@renjfk/opencode-model-fallback`

| Campo | Valor |
|---|---|
| **Repo/URL** | https://github.com/renjfk/opencode-model-fallback |
| **Versión** | 1.0.0 |
| **V1/V2** | OpenCode V2 (`plugins` en `~/.config/opencode/opencode.json`) |

**Qué hace.** Router de fallback con mapeos 1:1. Pensado para consumir primero la cuota de una suscripción y caer a un modelo de pago por uso cuando la suscripción se limita.

**Cómo funciona (según el README).** Se engancha a los flujos de `session prompt` y `retry` de OpenCode. Ante un fallo retryable cambia la sesión al modelo mapeado, fuerza un reintento inmediato, guarda un cooldown global del modelo original en `ctx.storage` (persistente entre sesiones) y vuelve al original cuando expira. **No** hace balanceo, ni carrera de modelos, ni cadenas: cada mapeo es un original → un fallback. Si el fallback también falla, no hay siguiente.

**Configuración (del README).**

```json
{
  "plugins": [
    {
      "package": "@renjfk/opencode-model-fallback",
      "options": {
        "mappings": {
          "openai/gpt-5.4": "azure-ai-foundry/gpt-5.4",
          "openai/gpt-5.5": "azure-ai-foundry/gpt-5.5"
        }
      }
    }
  ]
}
```

**Opciones documentadas.**

| Opción | Por defecto | Descripción |
|---|---|---|
| `mappings` | — | Mapa modelo original → modelo fallback |
| `retry_on_errors` | `[429]` | Códigos HTTP retryables |
| `retryable_error_patterns` | `["rate.?limit"]` | Patrones de mensaje |
| `cooldown_seconds` | `3600` | Tiempo en fallback |
| `notify_on_fallback` | `true` | Avisos de cambio/recuperación en el log |

**Cuándo usarlo.** Ya lo tienes instalado. Úsalo si te basta un mapeo 1:1 (por ejemplo suscripción → API de pago) y quieres un cooldown largo y persistente. Sin `mappings` configurados no hace nada.

**Solapamientos/conflictos.** Es el mismo tipo de hook que el resto de motores de fallback. Su cooldown global de 1 h afecta a todas las sesiones: puede "secuestrar" un modelo durante una hora tras un solo 429. No lo combines con otro motor.

---

#### A3. `opencode-auto-fallback`

| Campo | Valor |
|---|---|
| **Repo/URL** | https://github.com/HyeokjaeLee/opencode-auto-fallback |
| **Versión** | 0.4.61 |
| **V1/V2** | V1 ≥1.18.29 y V2 ≥2.0.x con un único export por defecto |

**Qué hace.** Detección de errores con clasificación en dos niveles (fallback inmediato para auth/quota; backoff exponencial para rate limits y transitorios), cadenas por agente, cooldown por modelo, contexto grande (V1) y auto-continuación tras compactar.

**Cómo funciona (según el README).** Usa tipos de error estructurados del SDK (`statusCode`, `isRetryable`), no solo texto. En V2 mapea `chat.params` → `ctx.session.hook("context")`, `event` → `ctx.event.subscribe()` y el manejo de errores → `ctx.session.hook("retry")` con `switchModel` + `prompt`. Tabla de paridad V2 del README: clasificación+backoff ✅, cadena de fallback ✅, cooldown ✅, parámetros del fallback ✅; contexto grande ❌, recuperación de prefill ❌ y compactación ❌ (necesitan `summarize`/`revert`/historial que V2 no expone).

**Configuración (del README), `~/.config/opencode/fallback.json`.**

```jsonc
{
  "$schema": "https://raw.githubusercontent.com/HyeokjaeLee/opencode-auto-fallback/main/docs/fallback.schema.json",
  "enabled": true,
  "autoUpdate": false,
  "defaultFallback": ["anthropic/claude-opus-4-7"],
  "defaultLargeContextModel": false,
  "defaultMinContextRatio": 0.1,
  "agents": {
    "reviewer": {
      "fallback": ["zai-coding-plan/glm-5.1"],
    },
    "Sisyphus - Ultraworker": {
      "fallback": [
        "opencode-go/deepseek-v4-pro",
        { "model": "openai/gpt-5.5", "temperature": 0.5 },
      ],
      "largeContextModel": "google/gemini-2.5-pro",
      "minContextRatio": 0.15,
    },
    "explore": {
      "fallback": ["anthropic/claude-sonnet-4"],
      "largeContextModel": false,
    },
  },
  "cooldownMs": 60000,
  "maxRetries": 2,
  "logging": false,
}
```

**Opciones documentadas (top-level).**

| Campo | Por defecto | Descripción |
|---|---|---|
| `enabled` | `false` | Maestro; debe ser `true` |
| `autoUpdate` | `false` | Comprobar/instalar actualizaciones al arrancar |
| `defaultFallback` | `[]` | Cadena para agentes sin `fallback` propio |
| `defaultLargeContextModel` | `false` | Modelo de contexto grande por defecto (V1) |
| `defaultMinContextRatio` | `0.1` | Incremento mínimo de ventana para cambiar |
| `agents` | `{}` | Config por agente (nombre normalizado) |
| `cooldownMs` | `60000` | Cooldown tras fallback |
| `maxRetries` | `2` | Reintentos con backoff antes de la cadena |
| `logging` | `false` | Log en `~/.local/share/opencode/log/fallback.log` |

Entradas de cadena: string `provider/model` u objeto con `model`, `variant`, `reasoningEffort`, `temperature`, `topP`, `maxTokens`, `thinking.type`, `thinking.budgetTokens`.

**Cuándo usarlo.** Si valoras la clasificación estructurada de errores, el backoff configurable y una cadena por agente con herencia, y trabajas mayoritariamente en V1 o no necesitas las funciones V1-only en V2.

**Solapamientos/conflictos.** Su propio README advierte del choque con otros plugins de fallback y recomienda ponerlo primero. Aun así, dos motores que abortan y reenvían multiplican el trabajo.

---

#### A4. `@smart-coders-hq/opencode-model-fallback`

| Campo | Valor |
|---|---|
| **Repo/URL** | Paquete npm `@smart-coders-hq/opencode-model-fallback` |
| **Versión** | 1.3.4 |
| **V1/V2** | No declarado explícitamente; usa hooks `chat.message`, `session.status` y `session.error` |

**Qué hace.** Cadenas ordenadas de fallback, redirección preventiva y recuperación automática de rate limits.

**Cómo funciona (según el README).** Mantiene salud global de modelos y profundidad de fallback por sesión. Si un modelo ya es conocido como no sano, el hook `chat.message` redirige el siguiente prompt **antes** de que el proveedor devuelva otro 429. El fallback reactivo parte de eventos `session.status` (retry) y `session.error`. Configuración en `model-fallback.json` (proyecto `.opencode/` o global `~/.config/opencode/`). Si existe `rate-limit-fallback.json`, lo migra automáticamente.

**Configuración (del README).**

```json
{
  "enabled": true,
  "defaults": {
    "fallbackOn": ["rate_limit", "quota_exceeded", "5xx", "timeout", "overloaded"],
    "cooldownMs": 300000,
    "retryOriginalAfterMs": 900000,
    "maxFallbackDepth": 3
  },
  "agents": {
    "*": {
      "fallbackModels": [
        "anthropic/claude-sonnet-4-20250514",
        "google/gemini-flash-2-5"
      ]
    }
  },
  "logging": true,
  "logLevel": "info",
  "logPath": "~/.local/share/opencode/logs/model-fallback.log"
}
```

**Opciones documentadas.**

| Opción | Descripción |
|---|---|
| `defaults.fallbackOn` | Categorías de error que disparan fallback |
| `defaults.cooldownMs` | Tiempo que un modelo limitado queda no disponible |
| `defaults.retryOriginalAfterMs` | Cuándo se considera sano de nuevo |
| `defaults.maxFallbackDepth` | Fallbacks en cascada máximos por mensaje |
| `agents` | Cadenas ordenadas por agente (`"*"` comodín) |
| `logging`, `logLevel`, `logPath` | Log estructurado en fichero |

**Cuándo usarlo.** Si quieres redirección **preventiva** (antes del 429) y un `/fallback-status` para ver profundidad, historial y salud de modelos.

**Solapamientos/conflictos.** Otro motor de fallback más; su comando `/fallback-status` no existe en los demás. No lo combines con otro motor.

---

#### A5. `opencode-fallback` (peva3)

| Campo | Valor |
|---|---|
| **Repo/URL** | Paquete npm `opencode-fallback` (peva3) |
| **Versión** | 1.2.0 |
| **V1/V2** | No declarado explícitamente |

**Qué hace.** Tres funciones: recuperación de **desconexiones** (retomar una respuesta cortada con el contenido parcial), fallback por rate limit a un modelo configurable y un bucle de auto-continuación ("Ralph loop").

**Cómo funciona (según el README).** Escucha eventos `session.status` de tipo retry. Desconexión: aborta el retry, captura el texto parcial del último mensaje del asistente, revierte la sesión al último mensaje de usuario y envía un prompt de continuación con el parcial embebido. El primer intento reutiliza el mismo modelo; los siguientes escalan al fallback, con backoff exponencial (2, 4, 8 s… hasta 30 s) y tope `maxResumeAttempts`. Rate limit: revierte y reenvía el mensaje original con `fallbackModel`, con cooldown. El bucle se activa por sesión con una frase mágica en un mensaje y envía `loopPrompt` cada vez que la sesión queda idle. Ventana de gracia de 5 s para evitar retriggers de eventos obsoletos.

**Configuración (del README), `fallback.json` en el directorio de config.**

```json
{
  "enabled": true,
  "fallbackModel": "anthropic/claude-opus-4-5",
  "cooldownMs": 300000,
  "logging": false,
  "resumeWithSameModel": true,
  "maxResumeAttempts": 3,
  "maxPartialContentLength": 12000,
  "rateLimitPatterns": ["rate limit", "usage limit", "too many requests", "quota exceeded"],
  "disconnectPatterns": ["overloaded", "service unavailable", "bad gateway", "internal server error", "connection reset", "connection closed", "econnreset", "econnaborted", "socket hang up", "network error", "reset by peer", "broken pipe", "upstream connect error", "stream error", "unexpected end", "premature close", "disconnected", "request timed out", "connection timed out", "response timeout", "502", "503", "529"],
  "loopEnabled": true,
  "loopStartPhrase": "Ralph loop mode enabled",
  "loopStopPhrase": "Ralph loop mode disabled",
  "loopPrompt": "Continue working on the task."
}
```

**Opciones documentadas.**

| Opción | Por defecto | Descripción |
|---|---|---|
| `enabled` | `true` | Activa/desactiva |
| `fallbackModel` | `"anthropic/claude-opus-4-5"` | Modelo de fallback (string u objeto `{providerID, modelID}`) |
| `cooldownMs` | `300000` | Cooldown de rate limit |
| `logging` | `false` | Log en `~/.local/share/opencode/logs/fallback.log` |
| `rateLimitPatterns` | ver arriba | Substring, case-insensitive |
| `disconnectPatterns` | ver arriba | Regex con límites de palabra |
| `resumeWithSameModel` | `true` | Primer intento con el mismo modelo |
| `maxResumeAttempts` | `3` | Intentos consecutivos de reanudación |
| `maxPartialContentLength` | `12000` | Caracteres de parcial incluidos |
| `continuationPromptTemplate` | plantilla del README | Usa `{{partial_content}}` |
| `loopEnabled` | `true` | Bucle de auto-continuación |
| `loopStartPhrase` / `loopStopPhrase` | ver arriba | Frases de activación/desactivación |
| `loopPrompt` | `"Continue working on the task."` | Texto enviado en cada iteración |

**Cuándo usarlo.** Si tu problema principal son cortes de stream (móvil, Wi-Fi inestable, Termux en segundo plano) más que los 429. Es el único que documenta continuidad con contenido parcial.

**Solapamientos/conflictos.** Su "Ralph loop" puede chocar con `opencode-auto-resume` (ambos reanudan sesiones idle) y con el modo `reconnect` de VastFuture. El bucle automático, además, puede consumir cuota sin supervisión.

---

#### A6. `opencode-runtime-fallback`

| Campo | Valor |
|---|---|
| **Repo/URL** | https://github.com/youngbinkim0/opencode-fallback (paquete `opencode-runtime-fallback`) |
| **Versión** | 0.3.1 |
| **V1/V2** | V2 y V1 ≥1.18.29 con el mismo paquete (en V1 se usa `"plugin"`) |

**Qué hace.** Fallback automático con cadenas por agente y global, TTFT timeout, cooldown con auto-recuperación, notificaciones y fallback de compactación; en V2 añade integración real con subagentes.

**Cómo funciona (según el README).** En V2 usa hooks de petición, interrupciones, selección de modelo y admisión de prompts para continuar la conversación existente en un modelo de respaldo (no reenvía la tarea completa). Valida cada entrada de la cadena contra el inventario de modelos habilitados. El timeout TTFT empieza antes del dispatch y se cancela con texto, razonamiento o actividad de herramienta. Sustituye la herramienta `task` en foreground (`foreground_task_fallback`, por defecto `true`) manteniendo pendiente la promesa del padre durante el fallback del hijo; los subagentes en background entregan el resultado como notificación `<subagent>` nativa con id `msg_`. La compactación usa un hook de resumen dedicado con sesiones hijas temporales.

**Configuración (del README).**

```json
{
  "plugins": [
    {
      "package": "opencode-runtime-fallback",
      "options": {
        "fallback_models": ["openai/gpt-5.4"],
        "timeout_seconds": 30,
        "agents": {
          "build": {
            "fallback_models": ["anthropic/claude-sonnet-4-6", "openai/gpt-5.4#high"]
          }
        }
      }
    }
  ]
}
```

Opciones de notificación V2:

```json
{
  "plugins": [{
    "package": "opencode-runtime-fallback",
    "options": {
      "notify_on_fallback": true,
      "notify_toast": true,
      "notify_desktop": false,
      "notify_sound": false
    }
  }]
}
```

Fichero alternativo `opencode-fallback.jsonc` (mismas rutas que VastFuture: `.opencode/` o `~/.config/opencode/`).

**Opciones documentadas.**

| Opción | Por defecto | Descripción |
|---|---|---|
| `enabled` | `true` | Maestro |
| `retry_on_errors` | `[429,500,502,503,504]` | Códigos que disparan fallback |
| `retryable_error_patterns` | `[]` | Regex adicionales |
| `max_fallback_attempts` | `10` | Modelos máximos a probar |
| `cooldown_seconds` | `60` | Cooldown por modelo |
| `timeout_seconds` | `30` | TTFT; `0` desactiva |
| `notify_on_fallback` | `true` | Avisos |
| `notify_toast` | `true` | Toast en CLI |
| `notify_desktop` | `false` | Notificación de escritorio |
| `notify_sound` | `false` | Sonido |
| `fallback_models` | `[]` | Cadena global |
| `foreground_task_fallback` | `true` | Sustituye `task` en foreground |

**Cuándo usarlo.** Es la opción más completa documentada para V2 puro: cadenas por agente, subagentes foreground/background, compactación y notificaciones.

**Solapamientos/conflictos.** Mismo linaje y misma configuración (`opencode-fallback.jsonc`) que VastFuture: **nunca** los dos. Tampoco junto a auto-fallback o azumag.

---

#### A7. `@azumag/opencode-rate-limit-fallback`

| Campo | Valor |
|---|---|
| **Repo/URL** | Paquete npm `@azumag/opencode-rate-limit-fallback` |
| **Versión** | 1.70.11 (línea V1; V2 se publica con el tag `opencode-v2`) |
| **V1/V2** | V1 en 1.x; V2 en la línea 2.x |

**Qué hace.** Motor de fallback muy configurable: modos `cycle`/`stop`/`retry-last`/`wait`, política de reintentos con backoff y jitter, circuit breaker, métricas, hot reload de configuración, priorización dinámica de modelos, aprendizaje de patrones de error y fallback de subagentes.

**Cómo funciona (según el README).** Escucha `session.error`, `message.updated` con error y `session.status` con `type: "retry"`. Aborta la sesión, elige el siguiente modelo de `fallbackModels` y reenvía el último mensaje de usuario, conservando el agente activo. Cooldown con duplicación por pasada agotada (tope 1 h). En V2, `fallbackModels` es una cadena ordenada; una sesión cuyo modelo no está en la cadena no se cambia salvo `otherModels: "wait"`.

**Configuración (del README), `rate-limit-fallback.json`.**

```json
{
  "enabled": true,
  "cooldownMs": 60000,
  "fallbackMode": "cycle",
  "maxSubagentDepth": 10,
  "enableSubagentFallback": true,
  "fallbackModels": [
    { "providerID": "anthropic", "modelID": "claude-3-5-sonnet-20250514" },
    { "providerID": "google", "modelID": "gemini-2.5-pro" }
  ],
  "retryPolicy": {
    "maxRetries": 3,
    "strategy": "exponential",
    "baseDelayMs": 1000,
    "maxDelayMs": 30000,
    "jitterEnabled": true,
    "jitterFactor": 0.1,
    "timeoutMs": 60000
  },
  "circuitBreaker": {
    "enabled": true,
    "failureThreshold": 5,
    "recoveryTimeoutMs": 60000,
    "halfOpenMaxCalls": 1,
    "successThreshold": 2
  },
  "configReload": { "enabled": true, "watchFile": true, "debounceMs": 1000, "notifyOnReload": true }
}
```

Rutas buscadas (prioridad): worktree `.opencode/`, worktree raíz, proyecto `.opencode/`, proyecto raíz, `~/.opencode/`, `~/.config/opencode/`.

**Opciones documentadas (principales).**

| Opción | Por defecto | Descripción |
|---|---|---|
| `enabled` | `true` | Maestro |
| `cooldownMs` | `60000` | Cooldown antes de reintentar un modelo limitado |
| `fallbackMode` | `"cycle"` | `cycle`, `stop`, `retry-last`, `wait` |
| `otherModels` | `"ignore"` | V2: `ignore` o `wait` para modelos fuera de la cadena |
| `headlessOnRateLimit` | `undefined` | `ignore` o `abort` en `opencode run` |
| `fallbackModels` | `[]` | Cadena en orden de prioridad |
| `maxSubagentDepth` | `10` | Profundidad de subagentes |
| `enableSubagentFallback` | `true` | Fallback en sesiones hijas |
| `retryPolicy.*` | ver tabla del README | `maxRetries` 3, `strategy` `immediate`, `baseDelayMs` 1000, `maxDelayMs` 30000, `jitterEnabled` false, `jitterFactor` 0.1, `timeoutMs` — |
| `circuitBreaker.*` | desactivado | `failureThreshold` 5, `recoveryTimeoutMs` 60000, `halfOpenMaxCalls` 1, `successThreshold` 2 |
| `configReload.*` | desactivado | Hot reload con debounce 1000 ms |
| `dynamicPrioritization.*` | desactivado | Reordena por éxito, latencia y uso reciente |
| `errorPatterns.*` | ver README | Ignorados, aprendidos y overrides |
| `metrics.*` | desactivado | Salida consola/fichero JSON/CSV |

**Cuándo usarlo.** Si estás en la línea V1/1.x o quieres un motor con circuit breaker, métricas y backoff avanzado. Desde v1.43.0 **exige configuración explícita**: sin `fallbackModels` no hace nada.

**Solapamientos/conflictos.** Otro motor de fallback. Su modo `"wait"` (reintenta indefinidamente el mismo modelo) puede mantener una sesión colgada y choca con cualquier otro sistema de reintento.

---

#### A8. `opencode-fallback-model`

| Campo | Valor |
|---|---|
| **Repo/URL** | `vimtor/opencode-plugins` (monorepo) |
| **Versión** | 0.1.0 |
| **V1/V2** | Requiere OpenCode V2 |

**Qué hace.** Cambia la sesión al primer modelo disponible de una lista cuando la petición falla y reintenta de inmediato en lugar de esperar los reintentos nativos.

**Cómo funciona (según el README).** Cuando falla un modelo, pasa al siguiente de `models` y reintenta; si también falla, continúa. Al agotar la lista, OpenCode gestiona el error como siempre. Salta modelos ausentes, deshabilitados o sin la variante pedida. Si el modelo fallido está en la lista, continúa desde la entrada siguiente (una referencia sin variante coincide con todas las variantes). Los errores anteriores al envío (p. ej. modelo desconocido) no disparan fallback; un fallo tras empezar el stream sí continúa en el fallback.

**Configuración (del README).**

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "opencode-fallback-model",
      "options": {
        "models": ["openai/gpt-5.5#high", "google/gemini-3-pro", "anthropic/claude-sonnet-4-6"]
      }
    }
  ]
}
```

**Opciones documentadas.**

| Opción | Tipo | Descripción |
|---|---|---|
| `models` | `string[]` | Lista ordenada `provider/model[#variant]` |

**Cuándo usarlo.** Si quieres lo mínimo: una lista global y cambio inmediato, sin cooldown ni cadenas por agente.

**Solapamientos/conflictos.** Simple pero incompatible con otro motor. El README advierte que **la sesión se queda** en el modelo de fallback (hay que volver a mano desde el selector) y que el cambio tira la caché de prompt del proveedor (la petición reintentada cuesta más).

---

#### A9. `@esauflores/opencode-fallback`

| Campo | Valor |
|---|---|
| **Repo/URL** | https://github.com/esauflores/opencode-fallback (basado en `zensi-dev/opencode-multimodal`) |
| **Versión** | 0.3.1 |
| **V1/V2** | No declarado explícitamente |

**Qué hace. No es un motor de fallback por errores.** Es un plugin multimodal: cuando el modelo activo no puede leer imágenes, PDFs, audio o vídeo, un modelo de fallback describe el contenido y la descripción se inyecta como texto en el chat.

**Cómo funciona (según el README).** Los hooks `chat.message`/`chat.params` registran el modelo activo por sesión. En `messages.transform` comprueba qué modalidades no soporta el modelo activo. Para cada adjunto no soportado: selecciona el modelo de fallback, resuelve la API key (auth.json → config del proveedor → variables de entorno allowlisted), llama a `describe()` con `ai.generateText`, cachea el resultado y sustituye la parte de fichero por texto sintético.

**Configuración (del README), `~/.local/share/opencode/opencode-fallback.json`.**

```json
{
  "version": 1,
  "enabled": true,
  "modalities": {
    "image": { "enabled": true, "providerID": "openai", "modelID": "gpt-4o", "prompt": null }
  },
  "settings": {
    "cache_ttl_ms": 1800000,
    "concurrency": 3,
    "per_call_timeout_ms": 30000,
    "toast_on_missing_fallback": true
  }
}
```

**Opciones documentadas.** No hay tabla de opciones en el README; los campos del ejemplo son `version`, `enabled`, `modalities.<modalidad>.{enabled, providerID, modelID, prompt}` y `settings.{cache_ttl_ms, concurrency, per_call_timeout_ms, toast_on_missing_fallback}`. Se edita interactivamente con `/fallback`.

**Cuándo usarlo.** Si usas modelos de texto sin visión (p. ej. algunos modelos gratis de OpenRouter) y necesitas procesar capturas, PDFs o audio con un modelo que sí los entienda.

**Solapamientos/conflictos.** No compite con los motores de fallback de errores: se pueden complementar. Pero consume cuota del proveedor que hace la descripción y guarda una cache. No asumas que funciona en V2 sin probarlo: no lo declara.

---

### B. Rotación de API keys

---

#### B1. `@calvinti12/opencode-key-rotator`

| Campo | Valor |
|---|---|
| **Repo/URL** | https://github.com/calvinti12/opencode-key-rotator |
| **Versión** | 2.5.17 |
| **V1/V2** | OpenCode V2 (objetivo declarado: OpenCode 2.4.2 y `@opencode/plugin@2.4.2`) |

**Qué hace.** Rota claves de proveedor ante 429/quota, filtra modelos no gratis o incapaces de responder a un subagente, rota modelos gratis para agentes (`/free-models`) y hace failover entre proveedores para subagentes (`/failover-status`, `/failover-test`).

**Cómo funciona (según el README).** El hook de retry clasifica el fallo por estado, mensaje y nombre del error. Rota la clave activa del proveedor que falló y reintenta de inmediato; agota todas las claves guardadas antes de cambiar de proveedor. Cambia el marcador nativo de conexión `active` de OpenCode (no toca valores de credenciales). Cooldown según el tipo de fallo: 24 h para fallos de autenticación, hasta el siguiente medianoche UTC para cuotas diarias y el `retry-after` anunciado para rate limits. Deduplica incidentes con reservas y LRU acotados; registra cada decisión en `rotation.log.jsonl`. Los avisos de rotación viajan por RPC a cada TUI conectada.

**Configuración (del README), `~/.config/opencode/opencode-key-rotator.json`.**

```json
{
  "rotation": {
    "enabled": true,
    "patterns": ["\\b429\\b", "rate\\s*limit", "quota", "resource exhausted", "usage limit", "insufficient quota"]
  },
  "failover": {
    "preferences": ["cloudflare-workers-ai/@cf/qwen/qwen3.8-27b", "groq/qwen/qwen3.8-27b", "cohere/north-mini-code-1.0"],
    "agentPreferences": {
      "build": ["cohere/north-mini-code-1.0"]
    },
    "avoid": []
  }
}
```

**Opciones documentadas.**

| Opción | Descripción |
|---|---|
| `rotation.enabled` | Activa la rotación |
| `rotation.patterns` | Patrones de error considerados rotables |
| `failover.preferences` | Lista ordenada por calidad `provider/model` |
| `failover.agentPreferences` | Override por agente |
| `failover.avoid` | Democión, no exclusión: solo se prueban tras los demás |

**CLI y comandos.** `init`, `uninstall`, `switch`, `manage`, `status`; `/key-switch`, `/key-status`, `/free-models`, `/failover-status`, `/failover-test`.

**Cuándo usarlo.** Si tienes varias conexiones/claves por proveedor en OpenCode V2 y quieres rotación nativa + enrutado de modelos gratis + failover entre proveedores. Es el más completo de la categoría, pero exige OpenCode 2.4.2 o posterior.

**Solapamientos/conflictos.** Mismo nombre/CLI que `@dmmop/opencode-key-rotator`: no instalar ambos. Si además usas `opencode-gemini-rotator` (que intercepta `fetch` hacia Gemini), la rotación de claves puede ocurrir dos veces.

---

#### B2. `@dmmop/opencode-key-rotator`

| Campo | Valor |
|---|---|
| **Repo/URL** | https://github.com/dmmop/opencode-key-rotator |
| **Versión** | 2.2.1 |
| **V1/V2** | OpenCode v2 (dos entrypoints: servidor y TUI) |

**Qué hace.** Rota claves de proveedor ante rate limits (429), cuota o errores de recurso.

**Cómo funciona (según el README).** Maneja `session.retry.scheduled` y, como respaldo, `session.error`. Si existen al menos dos conexiones nativas del proveedor, activa la siguiente en round-robin, identificándolas por credential ID nativo (etiquetas duplicadas siguen siendo distintas). Una clave rotada que vuelve a fallar entra en cooldown de **2 minutos**. Deduplica incidentes equivalentes durante 10 s en memoria. Registro en `rotation.log.jsonl`.

**Configuración (del README), `~/.config/opencode/opencode-key-rotator.json`.**

```json
{
  "rotation": {
    "enabled": true,
    "patterns": ["\\b429\\b", "rate\\s*limit", "quota", "resource exhausted", "usage limit", "insufficient quota"]
  }
}
```

**Opciones documentadas.** Solo `rotation.enabled` y `rotation.patterns` (el README no documenta más).

**CLI y comandos.** `init`, `uninstall`, `switch`, `manage`, `status`; `/key-switch`, `/key-status`.

**Cuándo usarlo.** Si te basta la rotación pura de claves en V2 con cooldown corto.

**Solapamientos/conflictos.** Idéntico a calvinti12 en nombre y CLI. Su cooldown fijo de 2 min puede ser demasiado corto para cuotas diarias.

---

#### B3. `superoc`

| Campo | Valor |
|---|---|
| **Repo/URL** | Fork de `ChakornK/opencode-nim-rotator` (paquete npm `superoc`) |
| **Versión** | 0.2.1 |
| **V1/V2** | No declarado en el README |

**Qué hace.** Rotador multi-proveedor de API keys y fallback de modelos para NVIDIA NIM y Google Gemini (Google AI Studio), con seguimiento de cuota en vivo (5 h / semanal) sobre las etiquetas de modelo y TUI para gestionar claves, cadenas y benchmarks TTFB/TPS.

**Cómo funciona (según el README).** El installer global añade `superoc` a la configuración de OpenCode. Las claves se añaden desde la TUI (`[1] NVIDIA` / `[2] Google`) o por `NVIDIA_API_KEY` / `GOOGLE_API_KEY`. El resto del mecanismo (hooks, ficheros de estado) no está documentado en el README.

**Configuración.** **Configuración no documentada en el README** (solo claves por TUI o variables de entorno).

**Opciones documentadas.** Ninguna tabla de opciones.

**Cuándo usarlo.** Si usas NVIDIA NIM y/o Gemini con varias claves y quieres una TUI que muestra cuota y latencia.

**Solapamientos/conflictos.** Solapa con `opencode-gemini-rotator` en Google. Su instalación global y su TUI lo hacen difícil de combinar con rotadores basados en plugins.

---

#### B4. `opencode-kimi-rotator`

| Campo | Valor |
|---|---|
| **Repo/URL** | https://github.com/deyndev/opencode-kimi-rotator |
| **Versión** | 1.2.10 |
| **V1/V2** | No declarado explícitamente (se instala como `file://.../kimi-rotator.js` o `opencode-kimi-rotator@latest`) |

**Qué hace.** Rota entre múltiples claves de Kimi, con puntuación de salud, estrategias de rotación, cooldown de 24 h por límite de facturación, CLI de gestión y estadísticas.

**Cómo funciona (según el README).** Fija `ANTHROPIC_BASE_URL` al endpoint de Kimi e intercepta `fetch` hacia `api.kimi.com`. Cada clave tiene salud 0-100: +2 por éxito, −15 por 429, −30 + cooldown 24 h por límite de facturación, −20 por fallo; <30 se salta. Estrategias `round-robin`, `health-based` (por defecto) y `sticky`. Estado en `~/.config/opencode/kimi-accounts.json`; auto-refresh de salud tras cooldown (30 min por defecto).

**Configuración (del README).** Se configura por el modelo bajo el proveedor `anthropic`:

```json
{
  "plugin": ["file:///Users/YOUR_USERNAME/.config/opencode/plugins/kimi-rotator.js"],
  "provider": {
    "anthropic": {
      "name": "Anthropic",
      "models": {
        "kimi-for-coding": {
          "name": "Kimi K2.5 (via Kimi API)",
          "attachment": true,
          "limit": { "context": 262144, "output": 32768 },
          "modalities": { "input": ["text", "image", "video", "pdf"], "output": ["text"] }
        }
      }
    }
  }
}
```

**CLI.** `add-key`, `list-keys`, `remove-key`, `rotate`, `set-strategy`, `stats`, `set-auto-refresh`, `set-cooldown`, `refresh-health`, `export-keys`, `import-keys`.

**Cuándo usarlo.** Solo si usas Kimi Coding como proveedor.

**Solapamientos/conflictos.** Con otro rotador que también toque las claves de Kimi. El README lo declara compatible con `opencode-antigravity-auth` y `oh-my-opencode`.

---

#### B5. `opencode-gemini-rotator`

| Campo | Valor |
|---|---|
| **Repo/URL** | https://github.com/jianlingzhong/opencode-gemini-rotator |
| **Versión** | 1.1.1 |
| **V1/V2** | Requiere OpenCode 1.4.3 o posterior (no distingue V1/V2) |

**Qué hace.** Mantiene un pool de claves de Google Gemini y rota a la siguiente sana cuando hay 429 o cuota agotada (403/503 `RESOURCE_EXHAUSTED`), con cooldown derivado de `Retry-After` y widget de sidebar en la TUI.

**Cómo funciona (según el README).** Mono-parchea `globalThis.fetch` y solo actúa sobre `generativelanguage.googleapis.com`; el resto pasa intacto. Normaliza encabezados: `ya29.*` y `Bearer` van a `Authorization`, el resto a `x-goog-api-key` (y elimina `?key=`). 429 → cooldown 60 s; 403/503 con cuota → cooldown según `Retry-After` o el mensaje; 400 `API_KEY_INVALID` → clave inválida para el resto de la sesión. Si todas están en cooldown, duerme hasta la más temprana. Estado en memoria (se pierde al reiniciar). Toast por cada rotación.

**Configuración (del README).**

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugin": [
    ["opencode-gemini-rotator", { "keys": ["AIza...your-first-key", "AIza...your-second-key"] }]
  ]
}
```

**Opciones documentadas.**

| Opción | Tipo | Por defecto | Descripción |
|---|---|---|---|
| `keys` | `string[] \| string` | `process.env.GEMINI_API_KEYS` | Pool de claves |
| `logFile` | `string` | — | Fichero de telemetría de debug |

**Cuándo usarlo.** Si usas Google AI Studio con varias claves gratuitas y quieres exprimir el pool. Es específico y sencillo.

**Solapamientos/conflictos.** Con `superoc` (Gemini) y con cualquier rotador genérico de Google. Al interceptar `fetch` global convive mal con otros interceptores (Kimi rotator también lo hace, aunque en otro host).

---

### C. Routing por coste y gateways

---

#### C1. `@metaharness/router`

| Campo | Valor |
|---|---|
| **Repo/URL** | https://www.npmjs.com/package/@metaharness/router (proyecto `ruvnet/metaharness`) |
| **Versión** | 0.4.1 |
| **V1/V2** | No es un plugin de OpenCode |

**Qué hace.** Enruta cada consulta al modelo más barato que se predice suficientemente bueno. Para cada candidato predice la calidad con k-NN sobre ejemplos etiquetados (embedding de la consulta + calidad obtenida) y devuelve el más barato que supera el umbral de calidad. Incluye router entrenado por kernel ridge regression y un backend nativo opcional FastGRNN (`@ruvector/tiny-dancer`).

**Cómo funciona (según el README).** Es una librería ESM sin dependencias ni red: tú aportas los embeddings de cualquier modelo de embedding y los ejemplos de tus eval logs. `route()` se llama una vez por consulta contra un conjunto fijo de candidatos; cachea normas por identidad de objeto.

```ts
import { Router } from '@metaharness/router';

const router = new Router({
  qualityBar: 0.8,
  candidates: [
    { id: 'anthropic/claude-haiku-4.5', costPerMTok: 3, examples: [/* { embedding, quality } */] },
    { id: 'anthropic/claude-opus-4', costPerMTok: 45, examples: [/* ... */] },
  ],
});
const pick = router.route(queryEmbedding);
// → { id, predictedQuality, costPerMTok, metBar }
```

**Opciones documentadas.**

| Opción | Por defecto | Descripción |
|---|---|---|
| `k` | `5` | Vecinos para k-NN |
| `qualityBar` | — | Calidad mínima exigida |
| `candidates[].id` | — | Identificador del modelo |
| `candidates[].costPerMTok` | — | Coste por millón de tokens |
| `candidates[].examples` | — | `{ embedding, quality }` etiquetados |

**Cuándo usarlo.** Si vas a construir tu propia capa de routing por coste con datos de evaluación. **No** es un gateway ni se engancha a OpenCode por sí solo: requiere código propio.

**Solapamientos/conflictos.** Ninguno directo con plugins de OpenCode; solapa conceptualmente con la priorización dinámica de `@azumag/...` y con el enrutado de modelos gratis de `@calvinti12/...`, pero a otro nivel (librería frente a plugin).

---

### D. Auth / suscripción

---

#### D1. `opencode-antigravity-plugin`

| Campo | Valor |
|---|---|
| **Repo/URL** | https://github.com/AnotiaWang/opencode-antigravity-acp |
| **Versión** | 0.7.3 |
| **V1/V2** | OpenCode v2 ≥ 2.3.2 (Desktop, TUI, OpenChamber) |

**Qué hace.** Permite usar los modelos de la suscripción Antigravity dentro de OpenCode a través del protocolo local oficial `agy acp` (stdio), sin capturar OAuth. Añade MCP con deduplicación, `steer` a mitad de turno, comandos de gestión, aprobaciones y visualización de cuota en vivo.

**Cómo funciona (según el README, en chino).** Lanza `agy acp --stdio --disable-telemetry` como proceso oficial. Aísla los prompts vaciando `input.system`; en modo Code Mode pasa la lista de herramientas por el canal oficial `_meta.antigravity.systemPrompt.append`. Usa el flujo oficial `authenticate()` (`oauth-personal` por defecto, limpia `GEMINI_API_KEY`/`GOOGLE_API_KEY`/`GOOGLE_APPLICATION_CREDENTIALS` del subproceso; `gemini-api-key` si hay `GEMINI_API_KEY` explícita; `ANTIGRAVITY_ACP_AUTH_METHOD` fuerza el método). Mapea herramientas de `agy` a tarjetas nativas de OpenCode. Ante 429/`RESOURCE_EXHAUSTED`/403 aplica un breaker con 60 s de cooldown por pool de cuota (`claude-gpt`, `gemini`, `other`; global para 403).

**Configuración (del README).** Muchas variables de entorno y equivalentes en `options` (la tabla completa está en el README). Ejemplo de límites de contexto:

```json
{
  "plugin": [
    ["opencode-antigravity-plugin", { "contextLimits": { "claude-*": "200k", "gemini-*": "1m" } }]
  ]
}
```

**Opciones documentadas (selección).**

| Variable / opción | Por defecto | Descripción |
|---|---|---|
| `ANTIGRAVITY_ACP_TURBO` / `turbo` | `false` | Modo Turbo (omite permisos) |
| `ANTIGRAVITY_ACP_SANDBOX` / `sandbox` | `false` | `--sandbox` |
| `ANTIGRAVITY_ACP_STEER` / `steer` | `true` | `steer` a mitad de turno |
| `ANTIGRAVITY_ACP_MCP_MODE` / `mcpPassthroughMode` | `"manual"` | `off`, `manual`, `dedup`, `all` |
| `ANTIGRAVITY_ACP_CONTEXT_LIMIT` / `contextLimit` | `1048576` | Ventana por defecto |
| `ANTIGRAVITY_ACP_OUTPUT_LIMIT` / `outputLimit` | `65536` | Salida máxima |
| `AGY_BIN` | auto | Ruta del ejecutable `agy` |
| `ANTIGRAVITY_ACP_AUTH_METHOD` | auto | `oauth-personal`, `oauth-business`, `gemini-api-key`, `agent-platform` |

**Comandos.** `/agy-mode`, `/agy-codemode`, `/agy-mcp`, `/agy-usage`, `/agy-reload`, `/agy-reset`.

**Cuándo usarlo.** Si tienes suscripción Antigravity y quieres usarla en OpenCode respetando los términos.

**Solapamientos/conflictos.** Con `opencode-google-antigravity-auth` (dos formas distintas de entrar a Antigravity). Con motores de fallback: ya trae su propio breaker de cuota. En Termux, verifica que `agy` exista y sea ejecutable en Android.

---

#### D2. `opencode-google-antigravity-auth`

| Campo | Valor |
|---|---|
| **Repo/URL** | https://github.com/shekohex/opencode-google-antigravity-auth |
| **Versión** | 0.2.15 |
| **V1/V2** | No declarado explícitamente |

**Qué hace.** Autentica el CLI de OpenCode con una cuenta Antigravity (Cloud Code) para usar los modelos Gemini con la cuota existente. Incluye balanceo entre múltiples cuentas Google, fallback de endpoints, herramienta `google_search`, conversaciones cruzadas Gemini/Claude y refresco automático de tokens.

**Cómo funciona (según el README).** `opencode auth login` → proveedor Google → "OAuth with Google (Antigravity)". Levanta un callback local en `http://localhost:36742/oauth-callback` (o copy/paste si está ocupado o headless). Selección de cuenta "sticky" hasta que hay error; rota a la siguiente ante 429 o 5xx; recupera cuentas al expirar el rate limit. Hasta 10 cuentas en `$XDG_DATA_HOME/opencode/antigravity-accounts.json`.

**Configuración (del README).**

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugin": ["opencode-google-antigravity-auth"]
}
```

Los modelos se declaran bajo `provider.google.models` (ejemplo extenso en el README, con `modalities`, `limit`, `cost` y variantes `thinkingConfig`).

**Opciones documentadas.** No hay tabla de opciones del plugin; sí configuración de provider/modelos y variantes (`thinkingLevel`, `thinkingBudget`, `includeThoughts`).

**Cuándo usarlo.** Si prefieres la cuenta Antigravity vía OAuth de OpenCode en lugar del puente ACP.

**Solapamientos/conflictos.** Con `opencode-antigravity-plugin`. El README avisa que es **incompatible con `opencode-skills`** (puede causar `invalid_request_error`, sobre todo con Claude thinking) y sugiere `openskills`. También solapa con rotadores de claves de Google, aunque aquí rota cuentas OAuth, no claves.

---

### E. Visibilidad de límites y uso

---

#### E1. `@mynameistito/opencode-usage-limits`

| Campo | Valor |
|---|---|
| **Repo/URL** | https://github.com/mynameistito/opencode-plugins |
| **Versión** | 1.3.12 |
| **V1/V2** | Plugin TUI de OpenCode (usa `plugins` con entrypoints servidor + TUI) |

**Qué hace.** Muestra en la sidebar (bloque `Usage Limits` bajo `Context`) y en el pie del prompt los límites y saldos de: Codex, DeepSeek, Moonshot/Kimi API, Novita AI, OpenRouter, Command Code, OpenCode GO, ZAI, Synthetic, MiniMax Token Plan, Qwen y Alibaba Token Plan.

**Cómo funciona (según el README).** Consulta las APIs oficiales de cada proveedor (o la CLI local correspondiente en Qwen/Alibaba) usando primero las credenciales conectadas en OpenCode y, si faltan, credenciales explícitas de config/env. Refresco por defecto cada 60 s, mínimo efectivo 15 s. No interviene en el enrutado ni en el fallback.

**Configuración (del README), `~/.config/opencode/usage-limits.jsonc`.**

```jsonc
{
  "$schema": "https://raw.githubusercontent.com/mynameistito/opencode-plugins/main/packages/opencode-usage-limits/usage-limits.schema.json",
  "providers": {
    "codex": { "enabled": true },
    "zai": { "enabled": true, "authorizationScheme": "raw" },
    "commandcode": { "enabled": true }
  }
}
```

**Opciones documentadas (principales).**

| Opción | Descripción |
|---|---|
| `enabled` (top-level) | Interruptor maestro |
| `showErrors` | Mostrar texto de error globalmente |
| `providers.<id>.enabled` | Activa un proveedor |
| `providers.<id>.authorizationScheme` | `raw`/`Bearer` (Synthetic y MiniMax siempre Bearer) |
| `providers.<id>.showSidebarBar` | Barra en sidebar (por defecto `true`) |
| `providers.<id>.showFooterBar` | Barra en footer (por defecto `true`) |
| `providers.<id>.sidebarWindow` | `all`, `rolling`, `daily`, `weekly`, `monthly`, `credits`, `other` |
| `providers.<id>.footerWindow` | `auto` o un tipo de ventana |
| `providers.<id>.authPath` / `apiKey` | Overrides de credenciales |
| `providers.<id>.baseUrl` | Override de endpoint (con matices de seguridad por origen) |

**Cuándo usarlo.** Prácticamente siempre que uses varios proveedores: te dice qué cuota queda antes de que un fallback te sorprenda. Con OpenRouter muestra el límite de gasto de la clave (no el saldo total de la cuenta).

**Solapamientos/conflictos.** Complementario, no compite. Es la única fuente de verdad documentada de cuentas OAuth de Codex / OpenCode GO.

---

#### E2. `dsh-multi-provider-usage`

| Campo | Valor |
|---|---|
| **Repo/URL** | Paquete npm `dsh-multi-provider-usage` (plugin de DSH + panel macOS) |
| **Versión** | 0.39.0 |
| **V1/V2** | **No es un plugin de OpenCode**: es un plugin del harness DSH (DeepSeek Harness) y una app de panel de macOS |

**Qué hace.** Muestra en una sola columna los saldos y ventanas de cuota de DeepSeek (saldo), OpenCode GO (5 h/semana/mes), Command Code, GLM Code Plan (internacional/China), Kimi Code (internacional/China) y MiniMax Coding Plan, con barras de uso y tiempo, reset cards y proyecciones de agotamiento.

**Cómo funciona (según el README, en chino).** Loader de DSH con schema `Config`; todos los campos son volátiles y recargan en caliente. Para OpenCode GO intenta primero el servicio de host `opencodeGoUsage` del plugin `dsh-opencode-go` y, si falla, usa el endpoint oficial `GET /v1/usage` con fallback `builtin`. `GET /provider-usage/usage` expone los datos; `cacheMs` 30 s por proveedor. Detecta `no-subscription` cuando la respuesta es `EntitlementError`.

**Configuración (del README).** Campos documentados, entre otros:

| Campo | Por defecto | Descripción |
|---|---|---|
| `deepseekEnabled` | `true` | Saldo DeepSeek |
| `opencodeGoEnabled` | `true` | OpenCode GO |
| `opencodeGoSource` | `"opencode-go"` | `opencode-go` o `builtin` |
| `opencodeConsoleEnabled` | `true` | Saldo prepago OpenCode Zen |
| `commandCodeEnabled` | `true` | Command Code |
| `glmEnabled` | `true` | GLM Code Plan |
| `glmRegion` | `"auto"` | `auto`, `zai`, `bigmodel`, `custom` |
| `kimiEnabled` | `true` | Kimi Code |
| `kimiRegion` | `"auto"` | `auto`, `intl`, `cn`, `custom` |
| `minimaxEnabled` | `true` | MiniMax Coding Plan |
| `minimaxRegion` | `"auto"` | `auto`, `intl`, `cn`, `custom` |
| `cacheMs` | `30000` | TTL de caché por proveedor |
| `lowBalanceWarn` / `lowBalanceCritical` | `5` / `1` | Umbrales de saldo |
| `providerOrder` | todos | Orden de tarjetas |

**Cuándo usarlo.** Si además de OpenCode usas DSH o quieres el panel de escritorio en macOS. En Termux/Android el panel macOS no aplica.

**Solapamientos/conflictos.** Solapa en información con `@mynameistito/opencode-usage-limits` (OpenCode GO, Command Code, Kimi, MiniMax, GLM/ZAI) pero corre en otro host (DSH). No lo instales esperando que aparezca en OpenCode.

---

### F. Complementos de resiliencia (adyacente)

---

#### F1. `opencode-auto-resume` (adyacente, ya instalado)

No forma parte de las fuentes de este informe. Se menciona porque interactúa con los motores de fallback y con el bucle "Ralph" de `opencode-fallback` (peva3): ambos reaccionan a la sesión idle. Su configuración concreta **no se documenta aquí** para no inventar opciones ni comportamientos. Consúltale su propio README.

---

## 5. Matriz de compatibilidad

| Pareja | ¿Convive? | Motivo |
|---|---|---|
| `opencode-runtime-fallback` + `opencode-model-fallback` (VastFuture) | ❌ | Mismo linaje, misma configuración (`opencode-fallback.jsonc`), mismo hook de petición/retry. Doble aborto y reenvío. |
| `opencode-auto-fallback` + otro motor de fallback | ⚠️ | El README de auto-fallback recomienda ponerlo primero; es una mitigación, no una garantía. |
| `@azumag/...` + cualquier otro motor | ❌ | Todos escuchan `session.error`/`session.status` retry y abortan la sesión. |
| `@renjfk/...` + otro motor | ❌ | Cooldown global persistente de 1 h; el otro motor vería el modelo "caído" sin saber por qué. |
| `opencode-fallback` (peva3) + `opencode-auto-resume` | ⚠️ | Ambos reanudan sesiones idle; el "Ralph loop" puede competir con el auto-resume. |
| `opencode-fallback` (peva3) + `opencode-runtime-fallback` | ❌ | Dos motores que reenvían la misma petición. |
| `opencode-gemini-rotator` + `superoc` | ❌ | Ambos rotan claves de Google Gemini. |
| `@calvinti12/...` + `@dmmop/...` | ❌ | Mismo id `opencode-key-rotator` y mismo CLI. |
| `@calvinti12/...` + `opencode-gemini-rotator` | ⚠️ | Capas distintas (conexión nativa vs parche de `fetch`), pero ambas pueden rotar la misma clave. |
| `@calvinti12/...` + `@mynameistito/...` | ✅ | Rotación frente a visualización; no compiten. |
| `opencode-antigravity-plugin` + `opencode-google-antigravity-auth` | ❌ | Dos puertas a la misma cuenta/suscripción Antigravity. |
| `opencode-google-antigravity-auth` + `opencode-skills` | ❌ | Incompatibilidad documentada por el propio README. |
| `@mynameistito/...` + cualquier motor/rotador | ✅ | Solo lectura de cuotas. |
| `@esauflores/opencode-fallback` + un motor de fallback de errores | ✅ | Problemas distintos (multimodal vs error). |
| `@metaharness/router` + cualquier plugin | ✅ | Es una librería; solo convive si tu código la integra. |
| `dsh-multi-provider-usage` + plugins de OpenCode | ✅ (otro host) | Vive en DSH/macOS, no en OpenCode. |

---

## 6. Reglas anti-bucle y configuración consolidada recomendada

### 6.1 Reglas anti-bucle

1. **Un solo motor de fallback activo.** El bucle típico: motor A aborta → cambia de modelo → motor B ve el error → aborta → cambia otra vez → A reintenta. El resultado es cuota quemada y sesiones que no avanzan.
2. **No incluyas el modelo primario dentro de su propia cadena** (ni variantes del mismo `provider/model`), o el motor puede volver a un modelo que acaba de fallar.
3. **Cooldown ≥ retry-after del proveedor.** Con `@renjfk/...` el cooldown por defecto (3600 s) es prudente; con motores de 60 s (VastFuture, runtime-fallback, azumag, smart-coders) un 429 de Groq o Google puede repetirse en cada vuelta. Sube `cooldown_seconds`/`cooldownMs` si ves reintentos en bucle.
4. **No combines el modo `wait`** (`@azumag/...`, `fallbackMode: "wait"`) **con el modo `reconnect`** (`opencode-model-fallback`): ambos reintentan indefinidamente el mismo modelo.
5. **Desactiva el auto-continue no supervisado** en sesiones headless: el "Ralph loop" de peva3 y el `headlessOnRateLimit` de azumag tienen interacciones no triviales con `opencode run`.
6. **Un rotador por proveedor.** Los rotadores actúan por debajo del motor de fallback; dos rotadores sobre la misma clave pueden rotar dos veces y saltarse claves sanas.
7. **No anides cadenas de subagentes sin límite.** Si usas azumag, mantén `maxSubagentDepth` acotado; si usas runtime-fallback, recuerda que el padre queda pendiente durante el fallback foreground.
8. **Prueba con un proveedor falso/o un 429 provocado** antes de confiar en el stack en producción.

### 6.2 Stack recomendado (OpenCode V2, Termux)

> Recomendación propia a partir de lo documentado. Las opciones concretas deben copiarse de los READMEs al configurar.

```jsonc
// ~/.config/opencode/opencode.jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    // 1) UN solo motor de fallback (elige uno; ejemplo: runtime-fallback)
    {
      "package": "opencode-runtime-fallback",
      "options": {
        "fallback_models": ["openrouter/free", "groq/llama-3.3-70b-versatile"],
        "timeout_seconds": 30,
        "cooldown_seconds": 120,
        "notify_on_fallback": true,
        "agents": {
          "build": { "fallback_models": ["google/gemini-2.5-flash", "cloudflare-workers-ai/@cf/meta/llama-3.1-8b-instruct"] }
        }
      }
    },
    // 2) UN rotador (ejemplo: rotación de claves de Google por pool)
    ["opencode-gemini-rotator", { "keys": ["AIza...", "AIza..."] }],
    // 3) Visibilidad
    "@mynameistito/opencode-usage-limits"
  ]
}
```

Notas sobre el stack:

- Sustituye el motor por `opencode-model-fallback` de VastFuture si prefieres el modo `reconnect` con `/reconnect-stop`.
- `openrouter/free` es un auto-router del proveedor: el fallback de OpenCode actúa cuando el proveedor devuelve error, no cuando el auto-router elige un modelo que no te gusta.
- Para `cloudflare-workers-ai` y Groq, las credenciales deben estar ya dadas de alta en OpenCode; los rotadores de este informe están orientados sobre todo a Google/Kimi/NVIDIA.
- Si decides seguir con `@renjfk/opencode-model-fallback`, configura al menos un `mappings`; sin él no hace nada.

### 6.3 Qué evitar en tu entorno actual

- Tienes `@renjfk/opencode-model-fallback` sin `mappings`: o le pones mapeos, o lo quitas antes de instalar otro motor (dejarlo cargado junto a otro no aporta nada y puede interferir).
- No instales `@dmmop/opencode-key-rotator` junto con `@calvinti12/opencode-key-rotator`.
- No instales `superoc` si ya usas `opencode-gemini-rotator` con las mismas claves.

---

## 7. Descubrimiento automático de modelos y proveedores

Esta sección se añadió después del informe inicial: cubre cómo evitar declarar modelos a mano.

### 7.1 Lo que ya es automático

- **models.dev**: OpenCode usa este catálogo para los proveedores conocidos. Tras `opencode auth login` o `/connect`, los modelos aparecen sin declararlos.
- **Proveedores OpenAI-compatibles arbitrarios**: el catálogo es estático; hay que listar los modelos salvo que se use un plugin de descubrimiento.
- **`openrouter/free`**: es un auto-router del proveedor que elige modelo por petición. Es routing, no descubrimiento de catálogo.
- **`@opencode-ai/models`**: cliente tipado oficial de la API de models.dev. Es una librería para construir herramientas, no un plugin que registre modelos.

### 7.2 Comparativa de descubridores

| Paquete | Versión | Mecanismo | Fuente del catálogo | Escribe config |
|---|---|---|---|---|
| `opencode-models-discovery` | 2.6.1 | Consulta el endpoint del proveedor, filtra e inyecta modelos | `/v1/models` (o `endpoint` configurado) | En memoria, bajo `providers.<id>.settings.modelsDiscovery` |
| `@abyssal-labs/opencode-models-discovery` | 0.8.0 | Fork del anterior con el mismo propósito | Endpoint del proveedor | Igual |
| `@knopkem/opencode-free` (`ocf`) | 0.1.1 | Descubre modelos de coste cero y además enruta con failover y cooldowns | Metadatos de precio del catálogo | Propia configuración de `ocf` |
| `@machine-squared/llama-claw` | 0.3.0 | Registra el proveedor y descubre en vivo con polling | `/v1/models` + `/running` de llama-swap | Registra proveedor en `plugins[]` |
| `opencode-config-discovery` | instalado | Escanea manifiestos locales y registra MCP, skills, agentes, comandos y proveedores/modelos | Ficheros `providers.json` / `manifest.json` | Reescribe solo `mcp.servers`; proveedores vía transforms nativos |
| `opencode-antigravity-plugin` / `opencode-google-antigravity-auth` | 0.7.3 / 0.2.15 | OAuth con la cuenta; los modelos vienen de la suscripción | Cuenta Antigravity | Config del proveedor autenticado |

### 7.3 Fichas

#### D1. `opencode-models-discovery` (yuhp)

- **Qué hace**: descubre modelos de proveedores OpenAI-compatibles y los añade a OpenCode.
- **Cómo funciona**: pide el modelo-list del endpoint, aplica filtros opcionales e inyecta los modelos. V2 es la integración principal; mantiene un adaptador V1.
- **Configuración**: va bajo `providers.<id>.settings.modelsDiscovery` y exige `enabled: true` para ese proveedor.

```jsonc
{
  "plugins": ["opencode-models-discovery@2.6.1"],
  "providers": {
    "gateway": {
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": {
        "baseURL": "https://gateway.example.com/v1",
        "apiKey": "{env:GATEWAY_API_KEY}",
        "modelsDiscovery": {
          "enabled": true,
          "smartModelName": true,
          "models": { "includeBy": [{ "field": "id", "match": "^(gpt|gemini)" }] }
        }
      }
    }
  }
}
```

- **Opciones documentadas**: `enabled`, `smartModelName`, `endpoint` (por defecto `/v1/models`), filtros `models.includeBy` por campo y regex. La credencial puede omitirse si se gestiona con `/connect`.
- **Comandos**: `/models-discovery-refresh`, `/models-discovery-console`.
- **Solapamientos**: no lo uses junto a otro descubridor sobre el mismo proveedor.

#### D2. Forks de `opencode-models-discovery`

`@abyssal-labs/opencode-models-discovery` (0.8.0), `@ybbapp/...`, `@realmagnum/...` y `mimocode-models-discovery` replican el enfoque. Instala **solo uno**.

#### D3. `@knopkem/ocf-opencode-free`

- **Qué hace**: encuentra modelos gratuitos, enruta cada petición al mejor sano y hace failover con cooldowns.
- **Cómo funciona**: descubre por metadatos de precio del catálogo, no por nombre de modelo.
- **CLI**: `ocf init`, `ocf scan`, `ocf status`, `ocf config`.
- **Solapamientos**: es descubrimiento **y** motor de failover; no lo combines con otro motor de fallback ni con otro descubridor para los mismos modelos.

#### D4. `@machine-squared/llama-claw`

- **Qué hace**: proveedor + descubrimiento vivo para llama-swap (o llama.cpp plano).
- **Cómo funciona**: registra el proveedor, descubre `/v1/models` y `/running`, hace polling e inyecta capacidades, límites y variantes. Su paquete de lenguaje además soporta audio (`input_audio`) que el paquete OpenAI-compatible estándar rechaza.
- **Solapamientos**: si lo usas, no declares también llama-swap en `providers.json`.

### 7.4 Análisis de tu `opencode-config-discovery`

**Estado observado** en `~/.config/opencode/`:

- `provider-discovery/providers.json` declara el proveedor `local` ("llama-server (local)"): `baseURL` `http://127.0.0.1:8080/v1`, `apiKey` dummy, timeouts de cabecera/chunk de 300 s, `timeout: false`, y una lista **manual** de modelos con capacidades y límites (contexto 246784, 73728, etc.).
- `mcp-discovery/manifest.json` alimenta la parte MCP.
- El plugin está registrado con `providers.paths`, `mcp.paths`, `skills`, `agents`, `commands` y `configTarget` apuntando a `opencode.json`.

**Cómo funciona**: escanea `providers.json`/`manifest.json` con un objeto `providers` de nivel superior, valida paquetes, settings y capacidades/límites/coste de modelos, exige secretos en formato `{env:NAME}` y aplica `defaultModel` mediante el transform de modelos. Para MCP sí reescribe `mcp.servers`; los proveedores se registran en memoria con transforms nativos.

**Cómo coordinarlo con el descubrimiento dinámico:**

1. **Un solo escritor de catálogo por proveedor.** Si habilitas `modelsDiscovery` para `local`, quita el bloque `models` de `providers.json` (o al revés). Dos fuentes para el mismo proveedor producen duplicados o un modelo sobrescrito por el otro.
2. **Para llama-server local, yo mantendría la lista estática.** `/v1/models` no suele devolver contexto máximo, capacidades de tools ni límites de salida; los metadatos manuales que ya tienes son más precisos. Usa descubrimiento dinámico para gateways remotos cuyo catálogo cambia.
3. **Cuidado con `defaultModel`.** Si vacías `models`, revisa que `defaultModel` (si existe) siga apuntando a un modelo válido.
4. **No pongas `modelsDiscovery` en el manifiesto sin verificar el transform.** El README de config-discovery valida `settings`, así que puede pasar, pero confírmalo con `/models-discovery-console` antes de borrar la lista estática.
5. **Las rutas son independientes por dominio.** Puedes dejar MCP, skills y agentes en config-discovery y `providers: false` si prefieres que el catálogo de proveedores lo gestione otro plugin.
6. **No dupliques con auth plugins.** Antigravity y similares ya traen sus modelos tras el OAuth; no apuntes un descubridor genérico a esos proveedores.
7. **Fallback y descubrimiento son ortogonales.** Un descubridor puede convivir con un motor de fallback (uno llena el catálogo, el otro maneja errores), pero `@knopkem/opencode-free` ya hace failover y no debe llevar otro motor encima.

### 7.5 Matriz de compatibilidad de descubrimiento

| Pareja | ¿Convive? | Motivo |
|---|---|---|
| `opencode-config-discovery` + `opencode-models-discovery` | ✅/⚠️ | Sí si atacan proveedores distintos o solo uno define modelos por proveedor; si ambos definen el mismo catálogo, se pisan |
| `opencode-models-discovery` + fork del mismo | ❌ | Dos inyecciones del mismo catálogo |
| `opencode-models-discovery` + `@knopkem/opencode-free` | ❌ | `ocf` ya descubre y enruta; doble catálogo y doble failover |
| `@machine-squared/llama-claw` + `local` en `providers.json` | ❌ | Registro duplicado del mismo servidor llama |
| Plugin de auth (Antigravity) + descubridor genérico en ese proveedor | ❌ | El auth ya trae los modelos; el descubridor puede sobrescribirlos |
| Descubridor + motor de fallback | ✅ | Capas distintas: catálogo frente a errores |
| `@knopkem/opencode-free` + motor de fallback | ❌ | `ocf` ya hace failover |
| `openrouter/free` + descubridor de otro proveedor | ✅ | El auto-router es un modelo, no un catálogo |

**Regla adicional anti-bucle**: un proveedor, un escritor de catálogo. Si ves modelos duplicados o que reaparecen tras borrarlos, hay dos plugins escribiendo el mismo `provider.models`.

---

## 8. Apéndice: fuentes locales consultadas

Directorio `/data/data/com.termux/files/home/Lab/Repos/opencode-rotator/.sources/` (READMEs oficiales descargados) y `VERSIONES.md`:

| Fichero | Paquete que documenta |
|---|---|
| `_opencode-model-fallback.md` | opencode-model-fallback (VastFuture) |
| `_renjfk_opencode-model-fallback.md` | @renjfk/opencode-model-fallback |
| `opencode-auto-fallback.md` | opencode-auto-fallback |
| `_smart-coders-hq_opencode-model-fallback.md` | @smart-coders-hq/opencode-model-fallback |
| `opencode-fallback.md` | opencode-fallback (peva3) |
| `opencode-runtime-fallback.md` | opencode-runtime-fallback |
| `_azumag_opencode-rate-limit-fallback.md` | @azumag/opencode-rate-limit-fallback |
| `opencode-fallback-model.md` | opencode-fallback-model (vimtor) |
| `_esauflores_opencode-fallback.md` | @esauflores/opencode-fallback |
| `_calvinti12_opencode-key-rotator.md` | @calvinti12/opencode-key-rotator |
| `_dmmop_opencode-key-rotator.md` | @dmmop/opencode-key-rotator |
| `superoc.md` | superoc |
| `opencode-kimi-rotator.md` | opencode-kimi-rotator |
| `opencode-gemini-rotator.md` | opencode-gemini-rotator |
| `_metaharness_router.md` | @metaharness/router |
| `opencode-antigravity-plugin.md` | opencode-antigravity-plugin |
| `opencode-google-antigravity-auth.md` | opencode-google-antigravity-auth |
| `_mynameistito_opencode-usage-limits.md` | @mynameistito/opencode-usage-limits |
| `dsh-multi-provider-usage.md` | dsh-multi-provider-usage |
| `opencode-model-fallback.md` | Placeholder: el README no está incluido (`No README data found!`) |
| `_opencode-models-discovery.md` | opencode-models-discovery (yuhp) |
| `_abyssal-labs_opencode-models-discovery.md` | @abyssal-labs/opencode-models-discovery |
| `_knopkem_opencode-free.md` | @knopkem/opencode-free |
| `_machine-squared_llama-claw.md` | @machine-squared/llama-claw |
| `opencode-config-discovery.md` | opencode-config-discovery (instalado) |
| `VERSIONES.md` | Versiones npm de todos los paquetes |

Los READMEs se descargaron de npm/GitHub el 2026-12-22. La sección 7 se añadió después del informe inicial a partir de estas fuentes.
