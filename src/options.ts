import type { PlannerOptions } from "./types"

export const DEFAULT_OPTIONS: PlannerOptions = {
	enabled: true,
	order: "priority",
	priority: [],
	exclude: [],
	manual_order: [],
	score_weights: {},
	provider_priority: [],
	within_provider: "priority",
	require_capabilities: ["tools"],
	min_context: 0,
	max_models: 6,
	sources: ["runtime"],
	manifest_paths: [],
	write_plan_file: false,
	per_agent: {},
}

/** Mezcla las opciones recibidas con los valores por defecto, sin mutar la entrada. */
export function normalizeOptions(input: PlannerOptions = {}): PlannerOptions {
	return {
		...DEFAULT_OPTIONS,
		...input,
		priority: input.priority ?? DEFAULT_OPTIONS.priority,
		exclude: input.exclude ?? DEFAULT_OPTIONS.exclude,
		manual_order: input.manual_order ?? DEFAULT_OPTIONS.manual_order,
		score_weights: input.score_weights ?? DEFAULT_OPTIONS.score_weights,
		provider_priority: input.provider_priority ?? DEFAULT_OPTIONS.provider_priority,
		within_provider: input.within_provider ?? DEFAULT_OPTIONS.within_provider,
		require_capabilities: input.require_capabilities ?? DEFAULT_OPTIONS.require_capabilities,
		sources: input.sources ?? DEFAULT_OPTIONS.sources,
		manifest_paths: input.manifest_paths ?? DEFAULT_OPTIONS.manifest_paths,
		per_agent: input.per_agent ?? {},
	}
}

/** Opciones efectivas de un agente: las globales con sus sobrescrituras. */
export function optionsForAgent(base: PlannerOptions, agent?: string): PlannerOptions {
	if (!agent) return base
	const override = base.per_agent?.[agent]
	if (!override) return base
	return normalizeOptions({ ...base, ...override, per_agent: base.per_agent })
}

/** `false` desactiva todo el plugin. */
export function isEnabled(options: PlannerOptions): boolean {
	return options.enabled !== false
}
