import { describe, expect, test } from "bun:test"
import plugin from "../src/index"

function fakeContext(options: Record<string, unknown>, providers: unknown[]) {
	const commands: Array<{ name: string; execute: (input: unknown) => Promise<unknown> }> = []
	const ctx = {
		options,
		provider: {
			transform: async (callback: (editor: unknown) => void) => {
				callback({ list: () => providers })
			},
		},
		command: {
			transform: async (callback: (editor: unknown) => void) => {
				callback({
					add: (command: { name: string; execute: (input: unknown) => Promise<unknown> }) => {
						commands.push(command)
					},
				})
			},
		},
	}
	return { ctx, commands }
}

describe("plugin", () => {
	test("registra /fallback-plan y devuelve el plan ordenado", async () => {
		const { ctx, commands } = fakeContext(
			{ order: "priority", priority: ["b/*"], max_models: 2 },
			[
				{ id: "a", models: { m1: { limit: { context: 1_000 }, capabilities: { tools: true } } } },
				{ id: "b", models: { m2: { limit: { context: 2_000 }, capabilities: { tools: true } } } },
			],
		)

		await (plugin as any).setup(ctx)

		const command = commands.find((entry) => entry.name === "fallback-plan")
		expect(command).toBeDefined()

		const output = String(await command!.execute({}))
		expect(output).toContain("b/m2")
		expect(output.indexOf("b/m2")).toBeLessThan(output.indexOf("a/m1"))
	})

	test("respeta las opciones por agente", async () => {
		const { ctx, commands } = fakeContext(
			{ per_agent: { build: { exclude: ["a/*"] } } },
			[
				{ id: "a", models: { m1: { capabilities: { tools: true } } } },
				{ id: "b", models: { m2: { capabilities: { tools: true } } } },
			],
		)

		await (plugin as any).setup(ctx)
		const command = commands.find((entry) => entry.name === "fallback-plan")!
		const output = String(await command.execute({ agent: "build" }))
		expect(output).not.toContain("| `a/m1` |")
		expect(output).toContain("| `b/m2` |")
		expect(output).toContain("`a/m1`: coincide con exclude")
	})
})
