import { mkdir, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import type { FallbackPlan } from "./types"

/** Ruta por defecto: estado, nunca configuración. */
export function defaultPlanPath(): string {
	const stateHome = process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state")
	return join(stateHome, "opencode", "fallback-plan.json")
}

/** Escribe el plan derivado. No toca `opencode.json`. */
export async function writePlanFile(plan: FallbackPlan, path = defaultPlanPath()): Promise<string> {
	await mkdir(dirname(path), { recursive: true })
	await writeFile(path, `${JSON.stringify(plan, null, 2)}\n`, "utf8")
	return path
}
