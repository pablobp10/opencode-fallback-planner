import { describe, expect, test } from "bun:test"
import { normalizeProvider } from "../src/catalog"
import { matchGlob, orderModels, priorityRank } from "../src/order"
import { buildPlan } from "../src/plan"
import { normalizeOptions } from "../src/options"
import type { ModelInfo } from "../src/types"

const models: ModelInfo[] = [
	{ providerID: "groq", modelID: "qwen", id: "groq/qwen", context: 131_072, cost: 1, tools: true },
	{ providerID: "google", modelID: "gemini", id: "google/gemini", context: 1_048_576, cost: 3, tools: true },
	{ providerID: "local", modelID: "small", id: "local/small", context: 32_768, cost: 0, tools: true },
	{ providerID: "local", modelID: "vision", id: "local/vision", context: 8_192, tools: false, input: ["text", "image"] },
]

describe("glob", () => {
	test("casa por prefijo y comodín", () => {
		expect(matchGlob("groq/qwen", "groq/*")).toBe(true)
		expect(matchGlob("google/gemini", "groq/*")).toBe(false)
		expect(matchGlob("cualquiera", "*")).toBe(true)
	})

	test("respeta la posición en la lista de prioridad", () => {
		expect(priorityRank("google/gemini", ["groq/*", "google/*"])).toBe(1)
		expect(priorityRank("local/small", ["groq/*"])).toBe(Number.MAX_SAFE_INTEGER)
	})
})

describe("order", () => {
	test("prioridad y luego contexto", () => {
		const options = normalizeOptions({ order: "priority", priority: ["local/*", "groq/*"] })
		const ordered = orderModels(models, options)
		expect(ordered[0].id).toBe("local/small")
		expect(ordered[1].id).toBe("local/vision")
	})

	test("más barato primero", () => {
		const options = normalizeOptions({ order: "cheapest" })
		expect(orderModels(models, options)[0].id).toBe("local/small")
	})

	test("agrupa por proveedor según provider_priority", () => {
		const options = normalizeOptions({
			order: "provider",
			provider_priority: ["local", "groq"],
		})
		expect(orderModels(models, options).map((m) => m.providerID)).toEqual([
			"local",
			"local",
			"groq",
			"google",
		])
	})

	test("orden manual explícito", () => {
		const options = normalizeOptions({
			order: "manual",
			manual_order: ["google/*", "local/small"],
		})
		expect(orderModels(models, options).map((m) => m.id).slice(0, 2)).toEqual([
			"google/gemini",
			"local/small",
		])
	})

	test("modo score con pesos", () => {
		const byContext = normalizeOptions({
			order: "score",
			score_weights: { priority: 0, context: 10, health: 0, cost: 0 },
		})
		expect(orderModels(models, byContext)[0].id).toBe("google/gemini")

		const byCost = normalizeOptions({
			order: "score",
			score_weights: { priority: 0, context: 0, health: 0, cost: 10 },
		})
		expect(orderModels(models, byCost)[0].id).toBe("local/small")
	})
})

describe("catalog", () => {
	test("usa la clave como id si el modelo no lo repite", () => {
		const models = normalizeProvider({
			id: "local",
			models: { "modelo-a": { name: "A", limit: { context: 8000 } } },
		})
		expect(models).toHaveLength(1)
		expect(models[0].id).toBe("local/modelo-a")
		expect(models[0].context).toBe(8000)
	})
})

describe("plan", () => {
	test("excluye sin tools y limita", () => {
		const options = normalizeOptions({ max_models: 2, require_capabilities: ["tools"] })
		const plan = buildPlan(models, options)
		expect(plan.entries).toHaveLength(2)
		expect(plan.excluded.map((item) => item.id)).toContain("local/vision")
	})

	test("filtra por contexto mínimo", () => {
		const options = normalizeOptions({ min_context: 100_000 })
		const plan = buildPlan(models, options)
		expect(plan.entries.every((entry) => (entry.context ?? 0) >= 100_000)).toBe(true)
	})

	test("aplica exclude", () => {
		const options = normalizeOptions({ exclude: ["groq/*"] })
		const plan = buildPlan(models, options)
		expect(plan.entries.some((entry) => entry.id.startsWith("groq/"))).toBe(false)
	})
})
