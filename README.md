# QA Test Bench & Self-Healing Suite

Phase 1 local-first monorepo for running Playwright tests, reviewing failures, generating AI healing diffs, approving patches, and rerunning validation from a single dashboard.

## Apps

- `apps/api`: Fastify backend for workspace control, runner execution, healing orchestration, and patch application.
- `apps/web`: Next.js dashboard with live run console and AI fix review flow.

## Packages

- `packages/core`: Shared contracts, schemas, and domain types.
- `packages/runners-playwright`: Playwright implementation of `BaseTestRunner`.
- `packages/tool-catalog`: Tool metadata catalog for live and upcoming integrations.

## Getting Started

```bash
npm install
npm run dev
```

The API runs on `http://localhost:4001` and the dashboard runs on `http://localhost:3000`.
