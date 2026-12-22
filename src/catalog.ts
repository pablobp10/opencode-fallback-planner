import { readFileSync } from "node:fs"
import type { ModelInfo } from "./types"

type AnyRecord = Record<string, any>

function asNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function asRecord(value: unknown): AnyRecord {
	return value && typeof value === "object" ? (value as AnyRecord) : {}
}

/** Normaliza un modelo del runtime o de un manifiesto. Devuelve `undefined` si no tiene id. */
export function normalizeModel(
	providerID: string,
	raw: unknown,
	fallbackID?: string,
): ModelInfo | undefined {
	const model = asRecord(raw)
	const modelID = String(model.id ?? model.modelID ?? model.modelId ?? fallbackID ?? "")
	if (!providerID || !modelID) return undefined

	const limit = asRecord(model.limit)
	const cost = asRecord(model.cost)
	const caps = asRecord(model.capabilities)

	return {
		providerID,
		modelID,
		id: `${providerID}/${modelID}`,
		name: typeof model.name === "string" ? model.name : undefined,
		context: asNumber(limit.context ?? model.context),
		output: asNumber(limit.output ?? model.maxOutputTokens),
		cost: asNumber(cost.input ?? model.costInput),
		tools: typeof caps.tools === "boolean" ? caps.tools : undefined,
		input: Array.isArray(caps.input) ? caps.input.map(String) : undefined,
	}
}

/** Normaliza un proveedor: `models` puede ser Map, array u objeto. */
export function normalizeProvider(raw: unknown): ModelInfo[] {
	const provider = asRecord(raw)
	const providerID = String(provider.id ?? provider.providerID ?? provider.providerId ?? "")
	if (!providerID) return []

	const models = provider.models
	// En los manifiestos `models` suele ser un objeto { id: definicion } y la
	// definición no repite el id: se usa la clave como fallback.
	const list: Array<{ raw: unknown; id?: string }> =
		models instanceof Map
			? [...models.entries()].map(([key, value]) => ({
					raw: value,
					id: typeof key === "string" ? key : undefined,
				}))
			: Array.isArray(models)
				? models.map((raw) => ({ raw }))
				: models && typeof models === "object"
					? Object.entries(models).map(([id, raw]) => ({ raw, id }))
					: []

	return list
		.map(({ raw, id }) => normalizeModel(providerID, raw, id))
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
 * Captura el catálogo registrado en OpenCode.
 *
 * La API V2 expone `ctx.provider.transform(editor)`; dentro del callback,
 * `editor.list()` devuelve los proveedores con sus modelos. El callback puede
 * ejecutarse más de una vez, así que se conserva la última lectura.
 */
export async function captureCatalog(ctx: any): Promise<ModelInfo[]> {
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
