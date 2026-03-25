# Vendure Dashboard OOM Reproduction

Minimal reproduction for: **Vite dashboard build runs out of memory (OOM) when `vendure-config.ts` imports a plugin that has heavy dependencies** (e.g., `openai`, `ai`, `@ai-sdk/openai`, `@ai-sdk/azure`, `zod`). or maybe due to 43 TypeScript files (entities, services, controllers, AI tool definitions)

## The Problem

The `vendureDashboardPlugin` in `vite.config.mts` loads `vendure-config.ts` at build time via the `vendureConfigPath` option to extract plugin metadata. When `vendure-config.ts` imports a plugin that transitively imports large AI SDK packages, the TypeScript compilation during the config-loader phase consumes excessive memory and crashes with an OOM error.

### Root Cause

`vite.config.mts` uses:
```ts
vendureDashboardPlugin({
    vendureConfigPath: pathToFileURL('./src/vendure-config.ts'),
})
```

This causes Vite to load and compile `vendure-config.ts` and **all its transitive imports** — including the heavy AI SDK dependencies that are only needed at runtime by the server, not by the dashboard build.

The `ai-chat-plugin` in this repo is a Vendure plugin (43 TypeScript files) that provides an AI-powered shopping assistant. It imports:
- `openai` (OpenAI Node.js SDK)
- `ai` (Vercel AI SDK)
- `@ai-sdk/openai` (Vercel AI SDK OpenAI provider)
- `@ai-sdk/azure` (Vercel AI SDK Azure provider)
- `zod` (schema validation, used for AI tool definitions)

## How to Reproduce

```bash
# 1. Install dependencies
npm install

# 2. Run vite dev — this will OOM / hang
npx vite

# 3. Or run the full build — this will also OOM
npm run build
```

The `build.sh` script already sets `NODE_OPTIONS="--max-old-space-size=4096"` (4 GB), and it still OOMs.

### Expected Behavior

The dashboard build should succeed without loading server-only plugin dependencies.

### Actual Behavior

The build process runs out of memory during the config-loader phase, even with 4 GB allocated:

```
FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory
```

## Workaround

We currently work around this by **not** importing the AI plugin in `vendure-config.ts` and instead dynamically registering it at runtime in `index.ts` / `index-worker.ts`:

```ts
// register-ai-plugin.ts
import type { VendureConfig } from '@vendure/core';
import { AiAssistantPlugin } from './plugins/ai-chat-plugin/ai-assistant.plugin';

export function registerAiPlugin(config: VendureConfig) {
    config.plugins!.push(
        AiAssistantPlugin.init({
            openaiApiKey: process.env.OPENAI_API_KEY!,
            embeddingModel: 'text-embedding-3-small',
        }),
    );
}

// index.ts
import { config } from './vendure-config';
import { registerAiPlugin } from './register-ai-plugin';
registerAiPlugin(config);
bootstrap(config);
```

This keeps the heavy imports out of the Vite build path, but it's a fragile workaround.

## Project Structure

```
src/
├── index.ts
├── index-worker.ts
├── vendure-config.ts
└── plugins/
    └── ai-chat-plugin/
        ├── ai-assistant.plugin.ts
        ├── constants.ts
        ├── entities/
        ├── handlers/
        ├── api/
        ├── controllers/
        └── services/
            ├── embeddings/               # imports: openai
            ├── chat/                     # imports: ai, @ai-sdk/openai, @ai-sdk/azure, zod
            ├── tools/
            └── admin-tools/
vite.config.mts
tsconfig.json
tsconfig.dashboard.json
```

## Environment

- **Vendure**: 3.5.5
- **Vite**: 6.x
- **Node.js**: 20+
- **TypeScript**: 5.8.x
