import { filterModels, orderModels, priorityRank, scoreModel } from "./order"
import type { FallbackPlan, HealthMap, ModelInfo, PlanEntry, PlannerOptions } from "./types"

function reasonFor(model: ModelInfo, options: PlannerOptions, health: HealthMap): string {
	const reasons: string[] = []
	const rank = priorityRank(model.id, options.priority)
	if (rank !== Number.MAX_SAFE_INTEGER) reasons.push(`prioridad #${rank + 1}`)
	if (model.context) reasons.push(`contexto ${model.context}`)
	if (model.cost !== undefined) reasons.push(`coste ${model.cost}`)
	if (health[model.id] !== undefined) reasons.push(`salud ${health[model.id]}`)
	if (reasons.length === 0) reasons.push(`orden ${options.order ?? "priority"}`)
	return reasons.join(" · ")
}

/** Construye el plan: filtra, ordena, puntúa y recorta. */
export function buildPlan(
	models: ModelInfo[],
	options: PlannerOptions,
	health: HealthMap = {},
	now: Date = new Date(),
): FallbackPlan {
	const { kept, excluded } = filterModels(models, options)
	const ordered = orderModels(kept, options, health).slice(0, Math.max(0, options.max_models ?? 6))

	const entries: PlanEntry[] = ordered.map((model, index) => ({
		...model,
		rank: index + 1,
		score: scoreModel(model, options, health),
		reason: reasonFor(model, options, health),
	}))

	return {
		generatedAt: now.toISOString(),
		order: options.order ?? "priority",
		entries,
		excluded,
	}
}
