# CodeSentinel engineering handoff

Last updated 21 December 2026. Start here in a new chat. The repository is a VS Code extension. The main objective is a full-stack builder that produces a runnable, verified application from approved requirements, with useful local capabilities even without AI credits.

Start with [the current builder workflow](engineering/dynamic-builder-strategy.md#implementation-checkpoint) for the scope gate, stack-independent source proposals, existing-file diffs, local registry resolution, CLI verification and read-only stdio MCP. The rest of that document preserves the research and target architecture. Built-in runnable starters and reviewed custom source have different verification guarantees.

## Paste into a new chat

> Read docs/HANDOFF.md, docs/engineering/dynamic-builder-strategy.md and docs/engineering/repository-context-and-repair.md, then inspect Git status, recent commits and the active builder code. Extend MERN verification to workspace packages and TypeScript. Test new roles and multi-route workflows using a fresh prompt with no fixture-specific API instructions. Preserve unrelated edits. Keep models optional with no paid fallback. Use masked local input for credentials. Report evidence and limits. Do not publish or push.

## Current checks on 21 December 2026

- The [MERN verification guide](engineering/dynamic-builder-strategy.md#mern-journeys) covers the custom source path. Use `node tests/smokeMern.cjs` with the prepared image. Pass `--repair` to seed a missing dependency and exercise rejection and recovery with scripted patch responses. Keep this separate from live model results.
- The disposable VS Code trial used `SENTINEL_AUTO_TRIAL=atlas` with `tests/vscodeFreeIsolation.cjs`, the explicit contract in `tests/isolation/atlas.cjs` and all three React registry items required. One generation and two repairs ran on `qwen/qwen3-coder-plus:free`. The model fixed ObjectId handling but added an undeclared cookie parser. The automatic run stopped. Codex added the dependency to the reviewed image and lock, improved repair validation and diagnostics, corrected the trial app's validation, duplicate logout controls, terminal stage handling and responsive layout, and revised the registry landscape crop. The final build was supervised.
- Recheck a revised export with `node tests/checkRelay.cjs proposal.json NEW_OUTPUT_DIR --atlas`. The audit covers two accounts, competing writes, stale revisions, note and stage persistence, sign-out revocation, registry rendering and six screenshots. A saved-source search change passed comparison. Replacing StageProgress with a placeholder failed bundle verification. Neither edit was applied to the saved project.

## Earlier checks on 20 December 2026

- Read [the automatic workflow](engineering/dynamic-builder-strategy.md#independent-checks-and-repair). The custom builder now selects trusted checks for annotated HTML journeys, exact Python and Node dependency pins, native registry components and comparisons of saved source edits.
- The Impress print studio trial used one live `qwen/qwen3-coder-plus:free` generation and one rejected repair, with no paid fallback. The trial supplied the explicit HTTP and UI contract in `tests/isolation/impress.cjs`. The first browser run failed on cached script evidence. After fixing that verifier bug the generated app retained private detail on logout. Codex corrected the sample, including invalid orders, concurrent stage changes, an incorrect model-written test, form controls and responsive proof layout. This was a supervised result.
- The revised Flask/SQLite sample passed the automatic suite and independent checks in `tests/isolation/impress.py`. Recheck an exported revised proposal with `node tests/checkRelay.cjs proposal.json NEW_OUTPUT_DIR --impress`. This tests keyboard filtering, live print/track bindings, owner separation, logout, concurrent writes, history, restart and three viewport sizes. A follow-up edit passed comparison. A broken search failed with the saved files unchanged. Also exercised Node with a prepared semver 7.7.4 image. To generate a fresh trial use `SENTINEL_AUTO_TRIAL=impress` with the disposable launcher described below. Never commit trial credentials, generated code or local images.

## Earlier checks on 19 December 2026

- The [automatic toolchains](engineering/dynamic-builder-strategy.md#independent-checks-and-repair) in `src/delivery/toolchains.js` cover Python, Python web, static HTML, Node, standalone Rust and Go modules. Use `node tests/smokeToolchains.cjs` with prepared images. Detected checks have no requirement-level credit. Manual profiles still require complete ID mapping. Reuse explicitly selects the previous successful custom file and verifies its hash. A missing image never triggers a pull.
- Harbor was generated in one live xKiro request on `qwen/qwen3-coder-plus:free`. Set `SENTINEL_AUTO_TRIAL=harbor` in the disposable VS Code test launcher to use the masked prompt in `tests/vscodeFreeIsolation.cjs`. It needs an empty trial directory in `SENTINEL_TRIAL_DIR` and no hand-authored profile. The model's eight tests, compilation and initial browser checks passed. Independent checks found history left visible across account switches. Codex corrected the sample including cancellation concurrency, input validation and mobile layout. The final application passed concurrent booking and cancellation, cross-account denials, session revocation, SQLite restart and signed-in checks at three widths. The packaged extension exercised automatic selection and publication via `tests/vscodeDeliverySmoke.cjs` with `SENTINEL_AUTO_PROPOSAL` pointing to the revised proposal. Interactive picker decisions have mocked tests.
- The 12-prompt local regression set has two supported plans, seven requiring review and three blocked by access or integration requirements. The generic fallback can still yield similar layouts. A plan is a hypothesis, not a passing end-to-end check.
- The starter suite exercised React + Vite, Next.js, MERN inventory and check-in, and the linked studio app. Browser checks covered a real database outage, data across restart, keyboard sorting and a repaired compiler failure. Separate account tests checked two users per server stack. The composition run repaired an injected layout failure and passed 24 route/width checks.
- A developer-authored Python/SQLite source bundle used two local registry items. The test exercised unauthorized requests and simultaneous decisions at 390, 768 and 1440 px, restarted the process and checked the one saved actor. The Go trial exercised a scheduler module with a test supplied separately, then confirmed that a broken change failed and invalidated earlier evidence. These are local fixtures, without provider inference or production authentication.
- The packaged extension ran the existing smoke test and the delivery smoke test in separate profiles. The latter checked MCP planning, a blocked scope, custom preparation and source inventory. Existing-file edit decisions and the new final Docker approval dialog have mocked editor tests. The human walkthrough of those dialogs remains open.
- [Independent checks and repair](engineering/dynamic-builder-strategy.md#independent-checks-and-repair) describes the new Docker profile, CLI and VS Code flow. Python and Rust ran in local Linux containers. Tests exercised blocked writes, no external network interfaces, no host environment inheritance, a timeout, fresh storage on retry and a full rerun. The toolchain must already contain dependencies. This covers complete custom bundles. Existing-repository diffs and the built-in starters keep their prior execution paths.
- The live Relay comparison used Python, SQLite and browser JavaScript. Local Qwen 2.5 7B generated two source files but returned 404 at the root. A VS Code extension-host trial with one zero-price catalog-checked xKiro request to `qwen/qwen3-coder-plus:free` produced a bundle that passed the original API checks. Chromium caught stale previous-user details after signing out. Review also caught an incomplete PATCH result and tests deleting the live database. Codex corrected the sample and tightened the checks. The revised app passed separate owners, logout replay, contention, database restart, generated tests preserving the database and account switches at 390, 768 and 1440 px. This demo is for local use only.
- A separate fault trial deliberately allowed an open ticket to skip directly to closed. Local Ollama repaired an allowlisted workflow module, then fresh compilation, API and browser checks passed. A previous attempt to edit the check itself was rejected. Small-model output varied across attempts. Preserve the final review even after passing checks. The test setup in `tests/vscodeFreeIsolation.cjs` uses a disposable masked prompt and requires a prebuilt API profile from `tests/liveIsolation.cjs`. Never put provider keys in test fixtures.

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
| Registry and design | `src/registry/designBlocks.js`, `catalog.js`, `src/builder/componentContext.js`, `designReview.js`, `designPlan.js`, `designPreview.js` |
| Template output and verification | `src/builder/templateFiles.js`, `templates/`, `buildProject.js`, `buildRepair.js`, `buildReport.js`, `runNpm.js`, `checkStartup.js`, `checkPersistence.js`, `checkVisual.js` |
| MCP | `src/mcp/toolCatalog.js`, `toolHandlers.js`, `resourceHandlers.js`, `server.js` |
| Review, chat and providers | `src/review/`, `src/chat/`, `src/services/aiClient.js`, `providerConfig.js`, `compatibleChat.js` |

The old `src/agents/projectBuilder.js` is a legacy path. Trace command registration from `src/extension.js` before modifying or deleting old agents. The previous static inventory identified 40 unlinked modules. Dynamic loading, tests and packaging still need checking before removal.

## What works

React + Vite, Next.js and MERN have versioned templates. Full-stack projects share validated field types and include MongoDB CRUD, relations, sorting, search, archive, API docs and a build report. The registry includes both design references and buildable adapters. Only compatible selected adapters are emitted. Users can review or revise the blueprint, palette and components before staging.

Repository-aware planning is opt-in. [Implementation details and reproducible reference contracts](engineering/repository-context-and-repair.md) describe the context preview, indexing limits, model boundaries and repair policy. During verification the builder can correct a unique relative module path and restore a missing named import. It must preserve failed attempts and re-run validation. Installation disabled means prepared only. A standard verified build does not imply persistence passed. Inspect the MongoDB step separately.

Local workspace review checks syntax, import resolution, filename casing and cycles. The chat command `review workspace` is local. File review can send code to the configured provider. New chat history is kept in VS Code workspace storage. Legacy project chat files have not been migrated or deleted.

## Private accounts

Choose **Private user accounts** on MERN or Next.js in Project Builder, or use `access: "private"` with MCP planning. This enables MongoDB. Choose **Build and Test MongoDB** for an isolated two-account API check. The standalone Vite template only supports local use. Local builds and older saved plans default to ownerless records. Keep each app on its own database. No existing records are assigned to new accounts.

Generated `docs/blueprint.md` lists access by actor and `docs/openapi.json` documents the session cookie and write headers. Registration is open at `/register`. Sign-in at `/login` issues a revocable 12-hour session. The server applies the authenticated owner to reads, lists, counts, writes, archival and relation lookups. Session credentials are opaque and MongoDB stores their digests. Passwords use salted scrypt. See [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) and [session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html). These local starters have no team roles, account recovery, OAuth or email verification. They require deployment-specific HTTPS, registration controls and abuse monitoring before public use.

## Registry context and SDK decision

Use MCP `search_components` with `builder_only: true`, then `get_component_context` for the exact name, placement contract and example. The four selectable section adapters are daisyUI Cards and Steps, Base UI Tabs and a shadcn-style accordion built with Radix. Private accounts automatically use [Base UI Field](https://base-ui.com/react/components/field). Upstream references, bundled source files and selectable blueprint components have different installation paths. Verify the scaffold evidence in `docs/build-report.json` for actual generated files, routes and pinned packages.

Compositions can also combine four nested registry adapters. Search with `slot: "node"`. The placement field is `node.component` within a composition's nodes or group children. A titled group supports [Base UI Accordion](https://base-ui.com/react/components/accordion), a disclosure supports [Base UI Popover](https://base-ui.com/react/components/popover), copy supports [daisyUI Alert](https://daisyui.com/components/alert/) and counts support [daisyUI Stat](https://daisyui.com/components/stat/). Counts use the same scoped records API. The host validates kind, collection, route, depth and an 18-node limit before writing any React modules. Design Review can switch a nested block between built-in and library rendering. Try “MERN studio for clients and projects with private user accounts, live counts, an expandable checklist, a callout and contextual help” in local mode.

Planning and design revisions rank by request, route vocabulary, layout and approved repository libraries. Send two options per eligible slot plus retained or explicitly requested IDs. Provider schema enums follow the shortlist. Exact server validation, user approval and locked package checks remain authoritative even for providers without structured output. This is keyword ranking and checked-in metadata. It cannot synthesize arbitrary components or use every catalog item.

The [shadcn registry format](https://ui.shadcn.com/docs/registry/registry-item-json) separates files and dependencies. Its [MCP server](https://ui.shadcn.com/docs/mcp) supports discovery. [json-render catalogs](https://json-render.dev/docs/catalog) constrain the vocabulary for generated UI. Those patterns fit the existing source generator. [AI SDK UI](https://ai-sdk.dev/docs/ai-sdk-ui/generative-user-interfaces) targets interactive model-driven surfaces. Revisit it for streamed chat tools if needed. The generated app runs without a model SDK, external registry download during planning, or model credentials.

## Browser checks and repair

Choose **Build and Check UI + MongoDB** for database apps or **Build and Check UI** for static websites. Browser checks require dependency installation and a local Chrome, Edge or Playwright Chromium binary. The extension uses pinned `playwright-core` and never installs a browser. Full-stack checks require local `mongod`. Only temporary records and the throwaway owner's session reach the browser. UI checks are opt-in at approval, including for MCP requests.

The builder visits each approved route at 390, 768 and 1440 pixels, expands visible registry groups and checks runtime errors, overflow and collapsed text. It saves captures up to 3200 pixels tall in `docs/visual`. Only known sizing targets qualify for one local CSS correction. The stylesheet must still match its SHA-256 digest. A repair rebuilds production output, restarts the app and repeats the selected checks. The report retains the first failure, before images, repair targets and final results. Other failures block publication of the staged folder. A skipped browser check is explicit. This check does not score aesthetics or exercise every hidden state. The separate composition smoke test operates tabs, overlays, linked forms and keyboard navigation.

## Verification on 17 December 2026

- The working tree passed 129 Jest tests in 15 suites and the incremental TypeScript check. ESLint reported 29 warnings and no errors. VSCE reported a large file count and a Node deprecation warning.
- Folio Studio used a local plan, four repository-derived contracts and an automated design approval. Chrome saved a client, project, milestone and proof and re-read the linked proof after restart. The fault fixture reproduced an oversized mobile control and a notice heading wrapping one character per line. One CSS repair and a rebuild passed all 24 route/width checks. A separate clean run passed without fault injection. Vite and Next.js visual checks also passed. No model requests were made.
- Two independent Chrome contexts per generated MERN and Next.js app registered users, created separate linked records and checked owner isolation in both directions. Tests covered direct IDs, list and count isolation, invalid foreign relations, forged owner fields, restart, logout, expired sessions, the five library adapters and keyboard use. No provider was called.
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
npm run test:builder:smoke -- --accounts
npm run test:builder:smoke -- --composition
npm run test:builder:smoke -- --composition --clean-layout
node tests/smokeAnyStack.cjs
node tests/smokeGo.cjs
```

Set `BUILDER_TEST_EVIDENCE` to a new empty output directory for screenshots and a source copy of the tested studio. The VS Code host test lives in `tests/vscodeExtensionSmoke.cjs`. A machine-local launcher may be available in `node_modules/.cache/codesentinel-tools/run-harness-vsix-smoke.ps1`. Inspect it before use. Set `CODESENTINEL_VERIFY_MONGO=1` for its optional isolated persistence test and verify its result file. The launcher is outside version control.

## Existing implementation backlog

1. **Account lifecycle.** Keep private workspaces isolated by default. Define invitation and recovery policies before adding email or team identity. Add multi-tab session-switch tests and per-deployment limits before exposing a generated app publicly.
2. **Context fidelity.** Support more real application schemas through explicit adapters. Show exclusions, conflicting model names and relationship ambiguity. Preserve approval and the context size budget. Extend incremental indexing only after measuring large-workspace latency.
3. **Repair coverage.** Extend only with reproducible failing fixtures, deterministic validation and explicit limits. Any future model-generated patch needs a diff, user approval, a request budget, a fresh source hash and full verification. Keep arbitrary shell commands, test suppression and unapproved dependency changes out of the repair path.
4. **Design quality.** Add coverage for inactive tab panels, opened overlays, contrast, zoom and long translated content in individual builds. Expand supported node types through tested registry contracts. Keep the isolated browser checks optional and report skipped checks explicitly.
5. **Packaging and maintainability.** Resolve the remaining lint warnings, isolate the local chat and CI work after review, measure activation time and bundle size, and remove obsolete code only with a packaged VS Code smoke test. Keep templates, locks and required runtime assets inside the VSIX.

The custom tests also need Python 3 and Go on PATH. The original [audit and plan](engineering/project-builder-improvement-plan.md) is historical context. Use the current implementation and tests as the source of truth.
