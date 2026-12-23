import { Plugin } from "@opencode/plugin"
import { captureCatalog, dedupeModels, readProviderManifest } from "./catalog"
import { formatPlan } from "./format"
import { isEnabled, normalizeOptions, optionsForAgent } from "./options"
import { buildPlan } from "./plan"
import { writePlanFile } from "./state"
import type { FallbackPlan, ModelInfo, PlannerOptions } from "./types"

const REFRESH_EVENTS = new Set(["provider.updated", "model.updated"])

async function loadCatalog(ctx: any, options: PlannerOptions): Promise<ModelInfo[]> {
	const runtime = (options.sources ?? []).includes("runtime") ? await captureCatalog(ctx) : []
	const manifests = (options.manifest_paths ?? []).flatMap(readProviderManifest)
	return dedupeModels([...runtime, ...manifests])
}

async function setup(ctx: any) {
	const options = normalizeOptions(ctx?.options as PlannerOptions)
	if (!isEnabled(options)) return

	let catalog: ModelInfo[] = []

	const refreshPlan = async (agent?: string): Promise<FallbackPlan> => {
		catalog = await loadCatalog(ctx, options)
		const effective = optionsForAgent(options, agent)
		const plan = buildPlan(catalog, effective)
		if (effective.write_plan_file && !agent) {
			await writePlanFile(plan, effective.plan_path).catch(() => {})
		}
		return plan
	}

	// Genera y persiste el plan inicial al arrancar (si write_plan_file: true).
	await refreshPlan()

	await ctx?.command?.transform?.((editor: any) => {
		editor.add({
			name: "fallback-plan",
			description: "Show the ordered fallback plan derived from the current model catalog",
			execute: async (input: any) => {
				const sessionID = input?.sessionID
				let agent: string | undefined = typeof input?.agent === "string" ? input.agent : undefined
				if (!agent && sessionID && typeof ctx?.session?.get === "function") {
					const session = await ctx.session.get({ sessionID }).catch(() => undefined)
					if (typeof session?.agent === "string") agent = session.agent
				}

				const effective = optionsForAgent(options, agent)
				const plan = await refreshPlan(agent)
				if (effective.write_plan_file && agent) {
					await writePlanFile(plan, effective.plan_path).catch(() => {})
				}

				const output = formatPlan(plan)
				if (sessionID && typeof ctx?.session?.synthetic === "function") {
					await ctx.session
						.synthetic({
							sessionID,
							text: output,
							description: "Fallback plan",
							delivery: "queue",
							resume: false,
						})
						.catch(() => {})
				}
			},
		})
	})

	// Mantiene fallback-plan.json al día cuando cambian proveedores o modelos.
	const controller = new AbortController()
	if (typeof ctx?.event?.subscribe === "function") {
		void (async () => {
			try {
				for await (const event of ctx.event.subscribe({ signal: controller.signal })) {
					if (controller.signal.aborted) break
					if (REFRESH_EVENTS.has(String(event?.type ?? ""))) {
						await refreshPlan()
					}
				}
			} catch {
				// La suscripción termina al abortar o recargar el plugin.
			}
		})()
	}

	return () => {
		controller.abort()
	}
}

export default Plugin.define({
	id: "opencode-fallback-planner",
	setup,
})
