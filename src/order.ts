import type { ExcludedModel, HealthMap, ModelInfo, PlannerOptions, ScoreWeights } from "./types"

/** Glob simple: `*` y `?`, insensible a mayúsculas. */
export function matchGlob(id: string, pattern: string): boolean {
	if (pattern === "*") return true
	const escaped = pattern
		.replace(/[.+^${}()|[\]\\]/g, "\\$&")
		.replace(/\*/g, ".*")
		.replace(/\?/g, ".")
	return new RegExp(`^${escaped}$`, "i").test(id)
}

export function matchesAny(id: string, patterns: string[] | undefined): boolean {
	return (patterns ?? []).some((pattern) => matchGlob(id, pattern))
}

/** Posición en la lista de prioridad; los que no casan van al final. */
export function priorityRank(id: string, priority: string[] | undefined): number {
	const index = (priority ?? []).findIndex((pattern) => matchGlob(id, pattern))
	return index === -1 ? Number.MAX_SAFE_INTEGER : index
}

function hasCapability(model: ModelInfo, capability: string): boolean {
	if (capability === "tools") return model.tools !== false
	if (capability === "image" || capability === "pdf" || capability === "audio") {
		return model.input === undefined || model.input.includes(capability)
	}
	return true
}

/** Aplica exclusión, capacidades y contexto mínimo. */
export function filterModels(
	models: ModelInfo[],
	options: PlannerOptions,
): { kept: ModelInfo[]; excluded: ExcludedModel[] } {
	const kept: ModelInfo[] = []
	const excluded: ExcludedModel[] = []

	for (const model of models) {
		if (matchesAny(model.id, options.exclude)) {
			excluded.push({ id: model.id, reason: "coincide con exclude" })
			continue
		}
		const missing = (options.require_capabilities ?? []).find(
			(capability) => !hasCapability(model, capability),
		)
		if (missing) {
			excluded.push({ id: model.id, reason: `sin capacidad ${missing}` })
			continue
		}
		if ((options.min_context ?? 0) > 0 && model.context !== undefined && model.context < (options.min_context ?? 0)) {
			excluded.push({ id: model.id, reason: `contexto ${model.context} < ${options.min_context}` })
			continue
		}
		kept.push(model)
	}

	return { kept, excluded }
}

export const DEFAULT_SCORE_WEIGHTS: Required<ScoreWeights> = {
	priority: 1,
	context: 1,
	health: 1,
	cost: 1,
}

/** Puntuación explicable. Se usa para ordenar en modo `score` y para mostrar. */
export function scoreModel(model: ModelInfo, options: PlannerOptions, health: HealthMap = {}): number {
	const weights = { ...DEFAULT_SCORE_WEIGHTS, ...(options.score_weights ?? {}) }
	const rank = priorityRank(model.id, options.priority)
	const priorityScore = rank === Number.MAX_SAFE_INTEGER ? 0 : Math.max(0, 100 - rank * 10)
	const contextScore = Math.min(40, Math.round((model.context ?? 0) / 50_000))
	const healthScore = Math.round((health[model.id] ?? 0.5) * 20)
	const costScore = model.cost === undefined ? 0 : Math.max(0, 10 - Math.round(model.cost))

	return Math.round(
		priorityScore * weights.priority +
			contextScore * weights.context +
			healthScore * weights.health +
			costScore * weights.cost,
	)
}

function compareNumber(a: number | undefined, b: number | undefined): number {
	if (a === undefined && b === undefined) return 0
	if (a === undefined) return 1
	if (b === undefined) return -1
	return a - b
}

/** Ordena según el modo. No filtra ni recorta. */
export function orderModels(models: ModelInfo[], options: PlannerOptions, health: HealthMap = {}): ModelInfo[] {
	const order = options.order ?? "priority"
	const sorted = [...models]

	switch (order) {
		case "priority":
			sorted.sort(
				(a, b) =>
					priorityRank(a.id, options.priority) - priorityRank(b.id, options.priority) ||
					compareNumber(b.context, a.context),
			)
			break
		case "cheapest":
			sorted.sort((a, b) => compareNumber(a.cost, b.cost) || compareNumber(b.context, a.context))
			break
		case "context":
			sorted.sort((a, b) => compareNumber(b.context, a.context))
			break
		case "health":
			sorted.sort((a, b) => (health[b.id] ?? 0) - (health[a.id] ?? 0))
			break
		case "score":
			sorted.sort((a, b) => scoreModel(b, options, health) - scoreModel(a, options, health))
			break
		case "provider": {
			const providerRank = (model: ModelInfo) => {
				const index = (options.provider_priority ?? []).findIndex(
					(pattern) => matchGlob(model.providerID, pattern) || matchGlob(model.id, pattern),
				)
				return index === -1 ? Number.MAX_SAFE_INTEGER : index
			}
			const inner = options.within_provider ?? "priority"
			const compareInner = (a: ModelInfo, b: ModelInfo) => {
				switch (inner) {
					case "cheapest":
						return compareNumber(a.cost, b.cost) || compareNumber(b.context, a.context)
					case "context":
						return compareNumber(b.context, a.context)
					case "health":
						return (health[b.id] ?? 0) - (health[a.id] ?? 0)
					case "priority":
					default:
						return (
							priorityRank(a.id, options.priority) - priorityRank(b.id, options.priority) ||
							compareNumber(b.context, a.context)
						)
				}
			}
			sorted.sort((a, b) => providerRank(a) - providerRank(b) || compareInner(a, b))
			break
		}
		case "manual": {
			const manual = options.manual_order ?? []
			if (manual.length > 0) {
				const rank = (id: string) => {
					const index = manual.findIndex((pattern) => matchGlob(id, pattern))
					return index === -1 ? Number.MAX_SAFE_INTEGER : index
				}
				sorted.sort((a, b) => rank(a.id) - rank(b.id))
			}
			break
		}
		default:
			break
	}

	return sorted
}
