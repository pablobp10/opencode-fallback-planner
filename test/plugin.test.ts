import { describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { normalizeModel, normalizeProvider } from "../src/catalog"
import plugin from "../src/index"

function fakeContext(
	options: Record<string, unknown>,
	config: {
		providers?: unknown[]
		models?: unknown[]
		sessionAgent?: string
		events?: Array<{ type: string }>
	},
) {
	const commands: Array<{ name: string; execute: (input: unknown) => Promise<void> }> = []
	const synthetics: Array<Record<string, unknown>> = []
	const ctx: any = {
		options,
		model: config.models
			? {
					list: async () => ({ data: config.models }),
				}
			: undefined,
		provider: {
			transform: async (callback: (editor: unknown) => void) => {
				callback({ list: () => config.providers ?? [] })
			},
		},
		session: {
			get: async () => ({ agent: config.sessionAgent }),
			synthetic: async (input: Record<string, unknown>) => {
				synthetics.push(input)
			},
		},
		command: {
			transform: async (callback: (editor: unknown) => void) => {
				callback({
					add: (command: { name: string; execute: (input: unknown) => Promise<void> }) => {
						commands.push(command)
					},
				})
			},
		},
		event: config.events
			? {
					subscribe: async function* () {
						for (const event of config.events!) yield event
					},
				}
			: undefined,
	}
	return { ctx, commands, synthetics }
}

describe("catalog V2", () => {
	test("acepta ProviderRecord de OpenCode V2", () => {
		const models = normalizeProvider({
			provider: { id: "openrouter" },
			models: new Map([
				[
					"openrouter/free",
					{
						id: "openrouter/free",
						limit: { context: 200_000 },
						cost: [{ input: 0, output: 0 }],
						capabilities: { tools: true, input: ["text"], output: ["text"] },
						enabled: true,
						status: "active",
					},
				],
			]),
		})
		expect(models).toHaveLength(1)
		expect(models[0].id).toBe("openrouter/openrouter/free")
		expect(models[0].cost).toBe(0)
	})

	test("descarta modelos deshabilitados, deprecados o no-chat", () => {
		expect(normalizeModel("a", { id: "off", enabled: false })).toBeUndefined()
		expect(normalizeModel("a", { id: "old", status: "deprecated" })).toBeUndefined()
		expect(normalizeModel("a", { id: "emb", type: "embedding" })).toBeUndefined()
		expect(normalizeModel("a", { id: "chat", type: "chat" })?.id).toBe("a/chat")
	})
})

describe("plugin", () => {
	test("escribe el plan al arrancar y /fallback-plan lo envía con synthetic(resume:false)", async () => {
		const dir = mkdtempSync(join(tmpdir(), "planner-"))
		const planPath = join(dir, "fallback-plan.json")
		const { ctx, commands, synthetics } = fakeContext(
			{
				order: "provider",
				provider_priority: ["opencode", "openrouter", "*"],
				write_plan_file: true,
				plan_path: planPath,
				max_models: 4,
			},
			{
				models: [
					{ id: "m1", providerID: "groq", limit: { context: 131_072 }, cost: [{ input: 0 }], capabilities: { tools: true } },
					{ id: "openrouter/free", providerID: "openrouter", limit: { context: 200_000 }, cost: [{ input: 0 }], capabilities: { tools: true } },
					{ id: "hy4-flash-free", providerID: "opencode", limit: { context: 128_000 }, cost: [], capabilities: { tools: true } },
				],
			},
		)

		const dispose = await (plugin as any).setup(ctx)
		const saved = JSON.parse(readFileSync(planPath, "utf8"))
		expect(saved.entries.map((entry: any) => entry.id)).toEqual([
			"opencode/hy4-flash-free",
			"openrouter/openrouter/free",
			"groq/m1",
		])

		const command = commands.find((entry) => entry.name === "fallback-plan")
		expect(command).toBeDefined()

		await command!.execute({ sessionID: "ses_1" })
		expect(synthetics).toHaveLength(1)
		expect(synthetics[0].resume).toBe(false)
		expect(String(synthetics[0].text)).toContain("opencode/hy4-flash-free")
		expect(String(synthetics[0].text).indexOf("opencode/hy4-flash-free")).toBeLessThan(
			String(synthetics[0].text).indexOf("openrouter/openrouter/free"),
		)
		dispose?.()
	})

	test("respeta per_agent leyendo el agente desde la sesión", async () => {
		const { ctx, commands, synthetics } = fakeContext(
			{ per_agent: { build: { exclude: ["a/*"] } } },
			{
				sessionAgent: "build",
				providers: [
					{ provider: { id: "a" }, models: new Map([["m1", { id: "m1", capabilities: { tools: true } }]]) },
					{ provider: { id: "b" }, models: new Map([["m2", { id: "m2", capabilities: { tools: true } }]]) },
				],
			},
		)

		const dispose = await (plugin as any).setup(ctx)
		const command = commands.find((entry) => entry.name === "fallback-plan")!
		await command.execute({ sessionID: "ses_2" })
		const output = String(synthetics[0].text)
		expect(output).not.toContain("| `a/m1` |")
		expect(output).toContain("| `b/m2` |")
		expect(output).toContain("`a/m1`: coincide con exclude")
		dispose?.()
	})
})
