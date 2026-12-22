# opencode-fallback-planner

Read-only catalog planner for [OpenCode](https://opencode.ai). It reads the models that are already registered (by `opencode-models-discovery`, `opencode-config-discovery`, auth plugins or OpenCode itself), filters them and produces an ordered fallback chain that a fallback engine can consume.

It never writes provider configuration, never retries requests and never keeps its own cooldowns.

## Status

`0.1.0` - skeleton. The pure planner (catalog normalization, filters, ordering, plan) is implemented and tested. Runtime integration with the OpenCode V2 plugin API is intentionally minimal.

## Install

```jsonc
{
  "plugins": [
    {
      "package": "@pablobp10/opencode-fallback-planner",
      "options": {
        "order": "priority",
        "priority": ["groq/*", "google/*", "openrouter/*", "local/*"],
        "max_models": 6
      }
    }
  ]
}
```

## Command

`/fallback-plan` prints the ordered chain and the discarded models with a reason.

## Options

| Option | Type | Default | Description |
|---|---|---|---|
| `enabled` | boolean | `true` | Disable the whole plugin |
| `order` | `priority \| cheapest \| context \| health \| score \| provider \| manual` | `priority` | Ordering policy |
| `priority` | string[] | `[]` | Glob patterns, first match wins |
| `exclude` | string[] | `[]` | Glob patterns to discard |
| `manual_order` | string[] | `[]` | Explicit order for `order: "manual"` (ids or globs) |
| `score_weights` | object | `{}` | Weights for `order: "score"`: `priority`, `context`, `health`, `cost` |
| `provider_priority` | string[] | `[]` | Provider order for `order: "provider"` (e.g. `["opencode", "groq", "*"]`) |
| `within_provider` | `priority \| cheapest \| context \| health` | `priority` | Order inside each provider |
| `require_capabilities` | string[] | `["tools"]` | Required capabilities (`tools`, `image`, `pdf`, `audio`) |
| `min_context` | number | `0` | Minimum context window |
| `max_models` | number | `6` | Chain length |
| `sources` | (`runtime` \| `manifest`)[] | `["runtime"]` | Catalog sources |
| `manifest_paths` | string[] | `[]` | `providers.json` files to read |
| `write_plan_file` | boolean | `false` | Write the derived plan to disk |
| `plan_path` | string | XDG state | Plan location |
| `per_agent` | object | `{}` | Per-agent overrides |

## Output

The plan is derived state, not configuration:

- `fallback.plan` is returned by the command.
- With `write_plan_file: true`, it is written to `$XDG_STATE_HOME/opencode/fallback-plan.json`.

`opencode.json` stays human-owned. The planner can print an `agent.fallback_models` fragment, but it does not rewrite config on every attempt.

## Development

```bash
bun install
bun run typecheck
bun test
bun run build
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [PLAN.md](PLAN.md).

## License

MIT
