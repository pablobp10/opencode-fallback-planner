export {}

await Bun.$`rm -rf dist`

const result = await Bun.build({
	entrypoints: ["./src/index.ts"],
	outdir: "./dist",
	target: "bun",
	format: "esm",
	splitting: true,
	external: ["@opencode/plugin"],
})

if (!result.success) {
	console.error(result.logs)
	process.exit(1)
}

const proc = Bun.spawn(["tsc", "--emitDeclarationOnly", "--project", "tsconfig.json"])
const status = await proc.exited
if (status !== 0) process.exit(status)
