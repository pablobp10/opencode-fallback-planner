import type { ExcludedModel, HealthMap, ModelInfo, PlannerOptions } from "./types"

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
		case "manual":
		default:
			break
	}

	return sorted
}
