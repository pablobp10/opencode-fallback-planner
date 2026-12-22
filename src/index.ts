import { Plugin } from "@opencode/plugin"
import { captureCatalog, dedupeModels, readProviderManifest } from "./catalog"
import { formatPlan } from "./format"
import { isEnabled, normalizeOptions, optionsForAgent } from "./options"
import { buildPlan } from "./plan"
import { writePlanFile } from "./state"
import type { ModelInfo, PlannerOptions } from "./types"

async function setup(ctx: any) {
	const options = normalizeOptions(ctx?.options as PlannerOptions)
	if (!isEnabled(options)) return

	// Catálogo: runtime (ya registrado por descubridores/auth) + manifiestos locales opcionales.
	const runtime = (options.sources ?? []).includes("runtime") ? await captureCatalog(ctx) : []
	const manifests = (options.manifest_paths ?? []).flatMap(readProviderManifest)
	const catalog: ModelInfo[] = dedupeModels([...runtime, ...manifests])

	await ctx?.command?.transform?.((editor: any) => {
		editor.add({
			name: "fallback-plan",
			description: "Show the ordered fallback plan derived from the current model catalog",
			execute: async (input: any) => {
				const effective = optionsForAgent(options, input?.agent)
				const plan = buildPlan(catalog, effective)
				if (effective.write_plan_file) await writePlanFile(plan, effective.plan_path)
				return formatPlan(plan)
			},
		})
	})
}

export default Plugin.define({
	id: "opencode-fallback-planner",
	setup,
})
