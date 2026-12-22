/** Modo de ordenación de la cadena de fallback. */
export type OrderMode =
	| "priority"
	| "cheapest"
	| "context"
	| "health"
	| "score"
	| "provider"
	| "manual"

/** Orden dentro de cada proveedor cuando `order: "provider"`. */
export type WithinProviderOrder = "priority" | "cheapest" | "context" | "health"

/** Pesos del modo `score`. */
export interface ScoreWeights {
	priority?: number
	context?: number
	health?: number
	cost?: number
}

/** Origen del catálogo de modelos. */
export type CatalogSource = "runtime" | "manifest"

/** Opciones públicas del plugin. Se validan en tiempo de ejecución. */
export interface PlannerOptions {
	enabled?: boolean
	order?: OrderMode
	/** Patrones glob en orden de preferencia (`groq/*`, `google/gemini-*`). */
	priority?: string[]
	/** Patrones glob que se descartan. */
	exclude?: string[]
	/** Orden explícito para `order: "manual"`: patrones glob o ids exactos. */
	manual_order?: string[]
	/** Orden de proveedores para `order: "provider"` (`["opencode/*", "*"]`). */
	provider_priority?: string[]
	/** Criterio dentro de cada proveedor en `order: "provider"`. */
	within_provider?: WithinProviderOrder
	/** Pesos del modo `score`. */
	score_weights?: ScoreWeights
	/** Capacidades exigidas: `tools`, `image`, `pdf`, `audio`... */
	require_capabilities?: string[]
	/** Contexto mínimo en tokens. */
	min_context?: number
	/** Número máximo de modelos en la cadena. */
	max_models?: number
	/** Orígenes a consultar. */
	sources?: CatalogSource[]
	/** Rutas de manifiestos `providers.json` (formato de opencode-config-discovery). */
	manifest_paths?: string[]
	/** Escribe el plan derivado en disco al ejecutar el comando. */
	write_plan_file?: boolean
	/** Ruta del plan. Por defecto, XDG state de OpenCode. */
	plan_path?: string
	/** Sobrescrituras por agente. */
	per_agent?: Record<string, Partial<PlannerOptions>>
}

/** Modelo normalizado, independiente del formato del proveedor. */
export interface ModelInfo {
	providerID: string
	modelID: string
	/** `providerID/modelID`. */
	id: string
	name?: string
	context?: number
	output?: number
	/** Coste de entrada por millón de tokens, si se conoce. */
	cost?: number
	tools?: boolean
	input?: string[]
}

/** Entrada del plan ya ordenada. */
export interface PlanEntry extends ModelInfo {
	rank: number
	score: number
	reason: string
}

/** Modelo descartado y por qué. */
export interface ExcludedModel {
	id: string
	reason: string
}

/** Resultado del planner. Es estado derivado, no configuración. */
export interface FallbackPlan {
	generatedAt: string
	order: OrderMode
	entries: PlanEntry[]
	excluded: ExcludedModel[]
}

/** Salud por modelo, en [0, 1]. La aporta el motor; el planner solo la consume. */
export type HealthMap = Record<string, number>
