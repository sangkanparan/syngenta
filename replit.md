# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.
Primary feature: Telegram Bot for field bookkeeping (pembukuan lapangan) for PT Syngenta.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)
- **Telegram bot**: Telegraf v4 (polling mode)
- **PDF generation**: pdfkit + pdfkit-table

## Telegram Bot Features

- **Smart Formatter**: Auto-format money (Rp), area (Ha), and names
- **Professional PDF**: Letterhead, zebra-striped table, auto-total
- **Full button UI**: Step-by-step input (nama → luas → suport → pinjaman → area)
- **Bot username**: @blumlog_bot
- **Secret**: `TELEGRAM_BOT_TOKEN`

## Structure

```text
artifacts-monorepo/
├── artifacts/              # Deployable applications
│   └── api-server/         # Express API server + Telegram bot
│       └── src/
│           ├── bot/
│           │   ├── index.ts      # Bot handlers, conversation flow
│           │   ├── formatter.ts  # Smart formatter (uang, luas, nama)
│           │   ├── pdf.ts        # PDF generation (pdfkit)
│           │   └── session.ts    # In-memory session management
│           └── types/
│               └── pdfkit-table.d.ts  # Type declaration for pdfkit-table
├── lib/                    # Shared libraries
│   ├── api-spec/           # OpenAPI spec + Orval codegen config
│   ├── api-client-react/   # Generated React Query hooks
│   ├── api-zod/            # Generated Zod schemas from OpenAPI
│   └── db/                 # Drizzle ORM schema + DB connection
│       └── src/schema/
│           └── farmers.ts  # Farmer records table schema
├── scripts/                # Utility scripts
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── tsconfig.json
└── package.json
```

## TypeScript & Composite Projects

Every package extends `tsconfig.base.json` which sets `composite: true`. The root `tsconfig.json` lists all packages as project references. This means:

- **Always typecheck from the root** — run `pnpm run typecheck` (which runs `tsc --build --emitDeclarationOnly`). This builds the full dependency graph so that cross-package imports resolve correctly. Running `tsc` inside a single package will fail if its dependencies haven't been built yet.
- **`emitDeclarationOnly`** — we only emit `.d.ts` files during typecheck; actual JS bundling is handled by esbuild/tsx/vite...etc, not `tsc`.
- **Project references** — when package A depends on package B, A's `tsconfig.json` must list B in its `references` array. `tsc --build` uses this to determine build order and skip up-to-date packages.

## Root Scripts

- `pnpm run build` — runs `typecheck` first, then recursively runs `build` in all packages that define it
- `pnpm run typecheck` — runs `tsc --build --emitDeclarationOnly` using project references

## Packages

### `artifacts/api-server` (`@workspace/api-server`)

Express 5 API server + Telegram bot. Bot uses Telegraf in polling mode.

- Entry: `src/index.ts` — starts Express + Telegram bot
- Bot: `src/bot/index.ts` — all Telegraf handlers, conversation flow
- Smart Formatter: `src/bot/formatter.ts`
- PDF: `src/bot/pdf.ts` — generates professional PDF with pdfkit-table
- Sessions: `src/bot/session.ts` — in-memory Map sessions per user

Key packages added:
- `telegraf` — Telegram bot framework
- `pdfkit` — PDF generation
- `pdfkit-table` — table support for PDFs
- `@swc/helpers` — required by pdfkit's fontkit dependency

Note: `@swc/*` was removed from esbuild externals list so fontkit/pdfkit bundles correctly.

### `lib/db` (`@workspace/db`)

- `src/schema/farmers.ts` — farmer record table (nama, luas_lahan, support_type, pinjaman, area, telegram_user_id)

### `lib/api-spec` (`@workspace/api-spec`)

Owns the OpenAPI 3.1 spec and Orval codegen config.

Run codegen: `pnpm --filter @workspace/api-spec run codegen`
