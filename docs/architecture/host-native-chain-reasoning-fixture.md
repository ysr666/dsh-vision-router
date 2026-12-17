# #1000: Chain reasoning intent is not a portable backend option

This is evidence, not a production policy change. The fixture uses DVR's public
entry and the pinned DSH 0.2.2-rc.5 source (`9c2670d3bce5275e0d1610272958121af87787bb`).
Only its two synthetic native adapters generate output. The optional startup
update lookup is intercepted; the test does not reach an external endpoint or
require credentials. This is not an end-to-end Web/Agent UI qualification.

## Reproduce

Install the pinned Host source workspace and build DVR (Node 24.9.0 tested).
From the DVR checkout, with the absolute pinned Host checkout in `host`:

```sh
node scripts/build-source-artifacts.mjs
DSH_SOURCE_ROOT="$host" TSX_TSCONFIG_PATH="$host/tsconfig.json" \
  "$host/node_modules/.bin/tsx" scripts/issue-1000-chain-reasoning-host.mjs
```

The fixture checks the Host LLM package's release version. Use the immutable
commit above, not an arbitrary source tree with the same version string.

## Findings

1. A native model whose adapter default is `primary-default` receives the same
   `GenerateOptions.reasoningEffort` when the caller omits the field and when
   the caller supplies that exact value. The prepared handle distinguishes
   them through `adapterDefaults`; the adapter-facing request does not.
   [Pinned LlmRuntime](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm/src/index.ts#L926-L1029)
   and the [Agent request builder](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/core/agent-loop/src/agent.ts#L661-L748)
   put the marker into the Session request header, not adapter dispatch.
   The floor and rc.2 source use the same separation; the legacy floor
   `agent/request` can still propose a route before preparation, unlike the
   already selected route in rc.2.
2. Chain lists composite model IDs and resolves them without `reasoning`.
   The real Host rejects an explicit Chain effort at `resolveCallConfig`
   (used by Session model selection), `prepareCall`, and ordinary
   `llm.stream` admission before a candidate executes. The matching native
   effort ID does not make it valid on Chain. An omitted Chain effort leaves
   each native candidate to resolve its own exact default. The fixture
   observes primary then fallback with their two different defaults.
3. The fixture selects the *fallback* catalog composite but the configured
   primary still runs first. An unlisted model ID also resolves. A catalog
   pair ID is **not** an execution guarantee or a prepared candidate binding:
   Chain currently builds its candidate order from live settings at dispatch.
   Do not infer a target contract from the displayed pair, model-name parsing,
   or an effort label.
4. A supplied value at the Host boundary is not proof of a deliberate effort
   choice: the [pinned model picker](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/client/ui-model-selection/src/client/ModelSelect.tsx#L102-L113)
   can include a model's declared default just while switching models.
   The [exact-model effort definition](https://github.com/deepseek-ai/deepseek-harness/blob/9c2670d3bce5275e0d1610272958121af87787bb/packages/llm/llm/src/types.ts#L413-L432)
   also makes matching IDs/labels across different adapters insufficient proof
   of portable semantics.

## Gate for any future migration

Keep omitted-effort fallback backend-owned. First decide whether the persisted
composite is a policy/compatibility identity or a real candidate binding,
including unlisted historical values and reconfigured provider IDs. Do not
expose native defaults or a union/intersection of raw effort labels as Chain
capabilities. An opt-in Chain-specific capability would need a precisely
defined request intent and a verified exact-model mapping (or a single bound
candidate, with incompatible fallbacks excluded). Resolve and dispatch each
candidate against the same Host prepare generation, not a preliminary catalog
lookup followed by a different live adapter. Retain Host selection and replay
authority rather than guessing via Session ID or the latest header.

Extend the pinned fixture before changing production: intentional vs omitted
vs picker-echoed-default; exact candidate mapping; no compatible candidate
fails before I/O; native/HTTP/corrected candidates with different contracts;
settings or adapter replacement between preparation and dispatch; preserved
historical composite selections and ordinary native fallback. No claim of
new selectable reasoning support until those controls and actual Host UI
paths are proven.
