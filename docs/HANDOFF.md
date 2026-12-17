# CodeSentinel engineering handoff

Last updated 17 December 2026. Start here in a new chat. The repository is a VS Code extension. The main objective is a full-stack builder that produces a runnable, verified application from approved requirements, with useful local capabilities even without AI credits.

## Paste into a new chat

> Read docs/HANDOFF.md and docs/engineering/repository-context-and-repair.md, then inspect Git status, recent commits and the active builder code. Continue implementing the highest-priority unfinished work below. Preserve unrelated local edits. Use the existing local tests and a complex MERN browser journey with real MongoDB. Keep model use optional, use no paid fallback, and ask me to configure any needed key through VS Code SecretStorage. Report the evidence and limits. Do not publish or push.

## Working state

- The last working branch was `codex/review-workflow-quality`. Check `git status --short --branch` and `git log -5 --oneline` before editing. Earlier local milestones include `fec15c0` for selected registry adapters and persistence and `c827190` for local review and generated-edit safety.
- The working tree includes existing, overlapping work in the extension host, package metadata and lockfile, chat views and controller, CI, logging, configuration, tests and documentation. Some of those changes are intentionally unstaged. Preserve them. A clean checkout of a single commit may have different package scripts and test dependencies. The tested VSIX was built from the working tree.
- No remote publication or deployment is part of this work. No credentials belong in the repository, docs, logs, prompts or screenshots. Discard any old chat credentials. Use **CodeSentinel: Configure API Key (Secure)** only if a user requests a live provider test. Check the selected provider, endpoint and model before any request. Never infer free billing from a model name.
- The host is CommonJS JavaScript with incremental TypeScript checking through `// @ts-check` and `tsconfig.json`. Generated apps are TypeScript. Favor typed boundaries, runtime validation and real builds over a wholesale rewrite.

## Where to make changes

| Concern | Active implementation |
| --- | --- |
| Project command and VS Code approval | `src/commands/projectGenerator.js`, `src/builder/vscodeBuilder.js`, `src/builder/vscodeContext.js` |
| Repo retrieval, planning, constraints | `src/builder/repositoryContext.js`, `projectSpec.js`, `blueprintContext.js` |
| Registry and design | `src/registry/designBlocks.js`, `catalog.js`, `src/builder/designReview.js`, `designPlan.js`, `designPreview.js` |
| Template output and verification | `src/builder/templateFiles.js`, `templates/`, `buildProject.js`, `buildRepair.js`, `buildReport.js`, `runNpm.js`, `checkStartup.js`, `checkPersistence.js` |
| MCP | `src/mcp/toolCatalog.js`, `toolHandlers.js`, `resourceHandlers.js`, `server.js` |
| Review, chat and providers | `src/review/`, `src/chat/`, `src/services/aiClient.js`, `providerConfig.js`, `compatibleChat.js` |

The old `src/agents/projectBuilder.js` is a legacy path. Trace command registration from `src/extension.js` before modifying or deleting old agents. The previous static inventory identified 40 unlinked modules. Dynamic loading, tests and packaging still need checking before removal.

## What works

React + Vite, Next.js and MERN have versioned templates. Full-stack projects share validated field types and include MongoDB CRUD, relations, sorting, search, archive, API docs and a build report. The registry includes both design references and buildable adapters. Only compatible selected adapters are emitted. Users can review or revise the blueprint, palette and components before staging.

Repository-aware planning is opt-in. [Implementation details and reproducible reference contracts](engineering/repository-context-and-repair.md) describe the context preview, indexing limits, model boundaries and repair policy. During verification the builder can correct a unique relative module path and restore a missing named import. It must preserve failed attempts and re-run validation. Installation disabled means prepared only. A standard verified build does not imply persistence passed. Inspect the MongoDB step separately.

Local workspace review checks syntax, import resolution, filename casing and cycles. The chat command `review workspace` is local. File review can send code to the configured provider. New chat history is kept in VS Code workspace storage. Legacy project chat files have not been migrated or deleted.

## Verification on 17 December 2026

- The working tree passed 108 Jest tests in 12 suites and the incremental TypeScript check. ESLint reported 29 warnings and no errors. VSCE reported a large file count and a Node deprecation warning.
- The browser suite passed with React + Vite, Next.js inventory, MERN inventory, MERN check-in and Fieldwork Studio. The studio test removed the Express handler import before compilation. The first typecheck failed, the local repair restored the missing named import and the next typecheck passed. Contract tests, production build, startup and isolated MongoDB persistence passed.
- Chrome created a linked client, project and milestone. The test read the milestone after restarting the API and verified the saved relationship, approval flag and date. Narrow records panels now render labeled rows and sort controls. The mobile test exercised numeric ordering and edit cancellation. Screenshots were inspected at phone, tablet and desktop widths.
- The packaged VS Code test exercised the read-only repository preview, MCP, local chat review, MERN generation, MongoDB persistence, fix preview and stale-edit rejection. The automated blueprint callback counts as one request in the studio report. No live provider was contacted and no paid fallback ran. Run a live model test separately only if requested.

## Repeat the checks

Use Node 22.18+ on the 22.x line or Node 24+, npm, Chrome or Chromium, Playwright and a local `mongod`. Run from the extension root. Inspect the local package scripts first.

```powershell
npm run compile
npm test -- --runInBand --silent
npm run lint
npm run package -- --out "$env:TEMP/CodeSentinel-test.vsix"
```

The local machine previously had Playwright under an ignored tooling cache. The environment variables below can also point to other installations. Keep `BUILDER_TEST_MONGO` unset for the full isolated restart test. A disposable MongoDB service can be used for the browser suite when the binary is unavailable. Never use a database with real records.

```powershell
$env:BUILDER_PLAYWRIGHT = (Resolve-Path 'node_modules/.cache/codesentinel-tools/node_modules/playwright').Path
$env:BUILDER_CHROMIUM = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
npm run test:builder:smoke
```

Set `BUILDER_TEST_EVIDENCE` to a new empty output directory for screenshots and a source copy of the tested studio. The VS Code host test lives in `tests/vscodeExtensionSmoke.cjs`. A machine-local launcher may be available in `node_modules/.cache/codesentinel-tools/run-harness-vsix-smoke.ps1`. Inspect it before use. Set `CODESENTINEL_VERIFY_MONGO=1` for its optional isolated persistence test and verify its result file. The launcher is outside version control.

## Remaining work in priority order

1. **Authentication and authorization.** Current generated apps are local, single-user projects. The planner rejects unsupported authentication and payment requests. Before enabling multi-user mode, define who can access what, choose an identity mechanism and model ownership in the shared database adapter. Enforce authorization on every list, count, read, create, edit, archive and relation lookup for both Express and Next.js. Add two-user isolation tests, including cross-owner relationship attempts, session expiry and restart. Keep the single-user option available.
2. **Context fidelity.** Support more real application schemas through explicit adapters. Show exclusions, conflicting model names and relationship ambiguity. Preserve approval and the context size budget. Extend incremental indexing only after measuring large-workspace latency.
3. **Repair coverage.** Extend only with reproducible failing fixtures, deterministic validation and explicit limits. Any future model-generated patch needs a diff, user approval, a request budget, a fresh source hash and full verification. Keep arbitrary shell commands, test suppression and unapproved dependency changes out of the repair path.
4. **Design quality.** Extend browser layout checks to more generated routes, themes, long text and keyboard flows. They currently run in the development suite. Make visual checks available during individual builds as an optional local step with a clear skipped state. Grow the set of tested registry adapters and validate emitted imports and interactions.
5. **Packaging and maintainability.** Resolve the remaining lint warnings, isolate the local chat and CI work after review, measure activation time and bundle size, and remove obsolete code only with a packaged VS Code smoke test. Keep templates, locks and required runtime assets inside the VSIX.

The original [audit and plan](engineering/project-builder-improvement-plan.md) is historical context. Use the current implementation and tests as the source of truth.
