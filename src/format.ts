import type { FallbackPlan } from "./types"

/** Representación legible del plan, en Markdown. */
export function formatPlan(plan: FallbackPlan): string {
	const lines = [
		`# Fallback plan (${plan.order})`,
		"",
		`Generado: ${plan.generatedAt}`,
		"",
	]

	if (plan.entries.length === 0) {
		lines.push("No hay modelos que cumplan los filtros.")
	} else {
		lines.push("| # | Modelo | Score | Motivo |", "|---|---|---|---|")
		for (const entry of plan.entries) {
			lines.push(`| ${entry.rank} | \`${entry.id}\` | ${entry.score} | ${entry.reason} |`)
		}
	}

	if (plan.excluded.length > 0) {
		lines.push("", "## Descartados", "")
		for (const item of plan.excluded) {
			lines.push(`- \`${item.id}\`: ${item.reason}`)
		}
	}

	return lines.join("\n")
}
