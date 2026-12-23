import { readFileSync } from "node:fs"
import type { ModelInfo } from "./types"

type AnyRecord = Record<string, any>

function asNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function asRecord(value: unknown): AnyRecord {
	return value && typeof value === "object" ? (value as AnyRecord) : {}
}

/** Normaliza un modelo del runtime V2 o de un manifiesto. Devuelve `undefined` si no es usable. */
export function normalizeModel(
	providerID: string,
	raw: unknown,
	fallbackID?: string,
): ModelInfo | undefined {
	const model = asRecord(raw)
	const resolvedProviderID = String(providerID || model.providerID || model.providerId || "")
	const modelID = String(model.id ?? model.modelID ?? model.modelId ?? fallbackID ?? "")
	if (!resolvedProviderID || !modelID) return undefined

	if (model.enabled === false) return undefined
	if (model.status === "deprecated") return undefined
	if (typeof model.type === "string" && model.type.length > 0 && model.type !== "chat") {
		return undefined
	}

	const limit = asRecord(model.limit)
	// En OpenCode V2 `Model.Info.cost` es un array de tramos; en manifiestos suele ser un objeto.
	const costEntry = Array.isArray(model.cost) ? model.cost[0] : model.cost
	const cost = asRecord(costEntry)
	const caps = asRecord(model.capabilities)

	return {
		providerID: resolvedProviderID,
		modelID,
		id: `${resolvedProviderID}/${modelID}`,
		name: typeof model.name === "string" ? model.name : undefined,
		context: asNumber(limit.context ?? model.context),
		output: asNumber(limit.output ?? model.maxOutputTokens),
		cost: asNumber(cost.input ?? model.costInput),
		tools: typeof caps.tools === "boolean" ? caps.tools : undefined,
		input: Array.isArray(caps.input) ? caps.input.map(String) : undefined,
	}
}

/**
 * Normaliza un proveedor.
 * Soporta tanto el `ProviderRecord` de OpenCode V2 (`{ provider: { id }, models: Map }`)
 * como el formato plano de manifiestos (`{ id, models: object | array | Map }`).
 */
export function normalizeProvider(raw: unknown): ModelInfo[] {
	const record = asRecord(raw)
	const info = asRecord(record.provider)
	const providerID = String(
		info.id ?? record.id ?? record.providerID ?? record.providerId ?? "",
	)
	if (!providerID) return []

	const models = record.models
	const list: Array<{ raw: unknown; id?: string }> =
		models instanceof Map
			? [...models.entries()].map(([key, value]) => ({
					raw: value,
					id: typeof key === "string" ? key : undefined,
				}))
			: Array.isArray(models)
				? models.map((item) => ({ raw: item }))
				: models && typeof models === "object"
					? Object.entries(models).map(([id, item]) => ({ raw: item, id }))
					: []

	return list
		.map(({ raw: item, id }) => normalizeModel(providerID, item, id))
		.filter((model): model is ModelInfo => Boolean(model))
}

/** Une catálogos y elimina duplicados por id, conservando el primero. */
export function dedupeModels(models: ModelInfo[]): ModelInfo[] {
	const seen = new Set<string>()
	return models.filter((model) => {
		if (seen.has(model.id)) return false
		seen.add(model.id)
		return true
	})
}

export function normalizeCatalog(providers: unknown[]): ModelInfo[] {
	return dedupeModels(providers.flatMap(normalizeProvider))
}

/** Lee un `providers.json` con objeto `providers` de nivel superior (formato de config-discovery). */
export function readProviderManifest(file: string): ModelInfo[] {
	try {
		const parsed = JSON.parse(readFileSync(file, "utf8")) as AnyRecord
		const providers = parsed.providers ?? parsed
		if (!providers || typeof providers !== "object") return []
		return normalizeCatalog(
			Object.entries(providers).map(([id, value]) => ({ id, ...asRecord(value) })),
		)
	} catch {
		return []
	}
}

/**
 * Captura el catálogo activo registrado en OpenCode.
 *
 * En OpenCode V2 se prefiere `ctx.model.list({ types: ["chat"] })` porque devuelve
 * los modelos activos y resueltos (equivalente a `opencode models`). Si no está
 * disponible, cae a `ctx.provider.transform(editor => editor.list())`.
 */
export async function captureCatalog(ctx: any): Promise<ModelInfo[]> {
	if (typeof ctx?.model?.list === "function") {
		try {
			const response = await ctx.model.list({ types: ["chat"] })
			const list = Array.isArray(response)
				? response
				: Array.isArray(response?.data)
					? response.data
					: []
			if (list.length > 0) {
				return dedupeModels(
					list
						.map((raw: unknown) => normalizeModel("", raw))
						.filter((model: ModelInfo | undefined): model is ModelInfo => Boolean(model)),
				)
			}
		} catch {
			// Fall back to provider.transform below.
		}
	}

	let providers: unknown[] = []
	try {
		await ctx?.provider?.transform?.((editor: any) => {
			const listed = editor?.list?.()
			if (Array.isArray(listed)) providers = listed
		})
	} catch {
		providers = []
	}
	return normalizeCatalog(providers)
}
