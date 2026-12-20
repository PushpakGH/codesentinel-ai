# CodeSentinel product strategy and architecture research

19 December 2026 · Implementation checkpoint followed by the original research baseline at `1249461`

[Findings](#what-i-measured) · [Competitors](#competitive-research-and-where-to-compete) · [Architecture](#proposed-workflow-and-system-boundaries) · [Design and registry](#discovering-components-themes-and-skills) · [Agents and policy](#agent-execution-cost-and-trust) · [Trial](#first-end-to-end-trial) · [Roadmap](#roadmap-and-decision-gates)

## Implementation checkpoint

**Project Builder now has two paths.** The built-in starters keep their locked install, compiler, startup and optional browser/database checks. **Any stack · custom source** accepts reviewed UTF-8 source files in a user-specified stack. Choose **Prepare Files** for an unverified proposal or **Verify in Docker** to check a new app and optionally repair failures before saving it.

### How to use it

1. Run **CodeSentinel: Build Project** and describe the change. For a supported starter, inspect the scope table in Review Blueprint. Unknown clauses need an explicit deferral. Access and integration conflicts block the starter. The original prompt travels with the active review only. A saved blueprint without a brief has unknown coverage. Pass both the original prompt and the blueprint to MCP when resuming.
2. For custom source choose **Any stack · custom source**. Export a request for another agent, review a local JSON proposal or explicitly select one configured provider request. The custom writer rejects automatic provider selection and disables fallback. Model output is limited to a single response. A provider may charge for that request. Use the local proposal path for zero internal inference.
3. Review the complete files and acceptance scenarios. The host validates paths, requirement links, source size, collisions and known credential patterns. A digest binds approval to the proposed content. A new project goes into a new folder with `docs/source-plan.json`. It never runs installs or project scripts automatically. Review the source before trusting the folder.
4. For a change to an existing repository, supply a local bundle with `baseSha256` on **every** file. Use the digest of the original saved UTF-8 text from `inspect`. Review each VS Code diff and confirm the entire edit. Only existing files may be replaced in this mode. The host checks links, saved content and document versions before applying a text-only WorkspaceEdit. Git staging and commits remain separate. VS Code auto-save settings still apply.

Example for a deliberately small developer-provided proposal

```json
{
  "prompt": "Create a Python greeting",
  "bundle": {
    "stack": "Python",
    "files": [{"path":"hello.py","content":"print('Hello')\n","requirements":["R1"]}],
    "acceptance": [{"id":"R1","scenario":"Run hello.py and expect Hello on stdout"}]
  }
}
```

Use `scope` for actual ID assignments. The host accepts up to 100 brief clauses, 120 files and 1 MiB of JSON. Hidden files, special filesystem targets, dependencies under node_modules, binary output and large generated assets are out of scope. The text matcher is conservative. Review false positives and missed semantics. An ID-to-file mapping alone proves no behavior.

### Independent checks and repair

For a complete new app choose **Verify in Docker → Use detected checks → Run checks only**. Review the suggested commands, image and editable paths first. Selection uses the proposed files and bundled checks. It ignores the model's stack label, README commands and package scripts. A passing automatic suite records `suite-passed` on save and leaves business requirements unverified. An app can pass startup checks and still expose stale private data after login.

| Detected source | Preinstalled Linux image | Automatic checks |
| --- | --- | --- |
| Python standard library and unittest files | `python:3.12-slim` | Compile and discover tests, reject empty or fully skipped suites |
| Python HTTP server plus index.html | `codesentinel-python-web:1` | Compile, optional project tests, find the local listener, load the page in Chromium at 390, 768 and 1440 px |
| Static HTML, CSS and browser JavaScript | `codesentinel-python-web:1` | Serve the site and inspect the root page at the same three widths |
| Dependency-free Node with node:test files | `node:22-bookworm-slim` | Check JavaScript syntax and run each detected suite |
| Single-package MERN with React JSX and Vite | `codesentinel-mern:1` | Check dependencies and Express syntax, build React, verify registry modules, run optional Node tests, exercise browser routes and restart services |
| Single Go module without external dependencies | `golang:1.25-alpine` | Offline build and uncached package tests |
| Standalone main.rs or lib.rs with Rust tests | `rust:1-bookworm` | Compile the program or library, build a test binary and require a passing test |

On a new machine install only the trusted images needed. To prepare Chromium once from the repository root on Windows, run `Get-Content -Raw src/delivery/checks/Dockerfile | docker build -t codesentinel-python-web:1 -`. For Flask 3.1.3 then run `Get-Content -Raw src/delivery/checks/flask.Dockerfile | docker build -t codesentinel-flask-web:3.1.3 -` on Linux amd64. Setup needs package access. Verification never pulls images. A plain standard-library Python web app can fall back to HTTP startup with a visible browser skip. Static pages, annotated journeys and dependency-backed Python web apps require their browser image.

**Automatic journeys.** On static and supported Python web projects, the extension reads literal `data-cs` controls from `index.html` and generates a list of actions. Use shared `username` and `password` inputs and `register`, `login`, `logout` buttons for separate registration and sign-in. Mark `title`, `create`, `list` and optional live `search` for record creation with sensible defaults. The host generates disposable users and records, filters, reloads and checks for stale private text on logout and account switch. The detected profile lists the actual actions. Partial account or creation groups require correction. Without recognized controls, only initial layout and applicable component checks run. Use independent API tests for server authorization and restart persistence.

**Component selection.** Configured-provider generation offers matching native components for plain HTML, Flask and Web Components. Select required items or clear the choices. The host supplies the chosen files from the registry. Automatic browser checks verify loaded script bytes and rendered custom elements, including filter keyboard interaction and the active stage. VS Code shows available bounded viewport screenshots for a passing automatic journey alongside the source before save. Screens stay local. A custom JSON kit also supports mandatory selections. Third-party component behavior still needs specific assertions.

**Prepared dependencies.** Use `environment` to inspect exact Python requirements or Node dependencies and devDependencies. The image tag depends on normalized direct versions and recognized root lockfile hashes. A trusted image must already contain those packages, under `/opt/deps/node_modules` for Node. The version check precedes application code. Lock hashes distinguish environments but do not verify every transitive package. No package scripts or installers are used by the selector.

**Existing repositories.** Choose **Verify in Docker → Run Both Versions** after reviewing the diffs. The host verifies the saved baseline first, then a proposed copy in a fresh container pinned to the same image ID. Compare the listed text files and exclusions before approving execution. This mode supports replacements of editable application files only. Tests, dependency manifests and the detected suite must stay fixed. Save pending changes first. The snapshot omits hidden paths, credentials, databases, generated directories and unsupported extensions. The CLI returns `baseline-failed`, `change-failed` or `change-passed` without writing to the project. VS Code requires separate confirmation for unsaved edits after success.

Use `profile` to inspect or export the selected JSON. Use `auto` to resolve it again for the next bundle. An exported file fixes paths and commands to the original selection.

```powershell
node src/delivery/cli.js environment proposal.json
node src/delivery/cli.js profile proposal.json detected.json
node src/delivery/cli.js isolate proposal.json auto result.json
node src/delivery/cli.js verify-change ./saved-project change.json
node tests/smokeToolchains.cjs
```

For a mixed stack, dependencies, ambiguous entry points or domain-specific assertions, choose a trusted custom JSON file. VS Code remembers the path and content hash of the last successfully saved custom profile locally. You must explicitly select it for reuse. A changed file requires fresh selection, and all profiles are revalidated against the current bundle. The local Linux image needs the full offline toolchain, /bin/sh, cp and sleep. For the Python greeting above, save this as `profile.json`.

```json
{
  "version": 1,
  "image": "python:3.12-slim",
  "editable": ["hello.py"],
  "checks": [{"path":"expect.py","content":"import subprocess\nassert subprocess.check_output(['python','hello.py']).strip() == b'Hello'\n"}],
  "steps": [
    {"name":"Compile","argv":["python","-m","py_compile","hello.py"],"seconds":15,"requirements":[]},
    {"name":"Greeting","argv":["python","-I","/input/checks/expect.py"],"seconds":10,"requirements":["R1"]}
  ]
}
```

Run checks only by default. The CLI writes a new JSON candidate and report. A failed check returns exit code 1. Infrastructure failures stop the run. Use a new output path for each trial. CLI `create` accepts reviewed source and always marks it unverified. In VS Code, **Save Checked Files** binds the passing profile and final source digest to the new project's report after another review.

```powershell
node src/delivery/cli.js isolate proposal.json profile.json checked.json
node src/delivery/cli.js isolate proposal.json profile.json repaired.json --repair qwen2.5:7b
node tests/smokeIsolation.cjs --rust
```

- A profile declares up to 12 ordered commands with a combined 420-second budget. Map every ID to a step referencing a separate check file. Verify the assertions yourself. Code and tests share a container, so a malicious app could interfere with checks. Receipts record hashes and exit outcomes. They establish only what the checks exercised.
- The runner resolves a local image ID once. Each attempt gets a fresh non-root [Docker container](https://docs.docker.com/reference/cli/docker/container/run/) with [loopback only](https://docs.docker.com/engine/network/drivers/none/), read-only inputs, [temporary storage](https://docs.docker.com/engine/storage/tmpfs/), CPU, memory, process and output limits. It never pulls dependencies or retries on the host. Use a trusted dedicated engine without sensitive image contents. Review [Docker security considerations](https://docs.docker.com/engine/security/) before running unknown code. This shares a Linux kernel and does not provide VM isolation.
- Repairs are opt-in. The UI and CLI allow up to two requests, including rejected patches. The writer receives selected numbered source, related scenarios and a bounded diagnostic. Treat profile data as potentially visible through errors. Keep real secrets and production data out. An invalid patch can be corrected within the original budget. The host protects tests, manifests, registry assets and unseen source ranges. MERN patches also undergo syntax, duplicate import and declared dependency checks. Each accepted edit runs the original suite from scratch. Repeated identical failures, unchanged candidates, failed dependency checks and provider errors stop repair.
- CLI repair uses an installed local Ollama tag with [structured outputs](https://docs.ollama.com/capabilities/structured-outputs). VS Code also offers explicitly selected xKiro `:free` models. Custom source generation and repair on that route check the catalog for free access and zero input/output prices before sending, require the requested model in the response and never fall back. Other configured providers may charge.
- The Relay trial uses the same browser image tagged `codesentinel-relay-check:1` and `node tests/checkRelay.cjs proposal.json new-output-folder`. For Harbor use the regular web image and append `--harbor` to the command. The latter extends automatic checks with separate booking, concurrent write, restart and account-switch assertions. Each trial has a specific HTTP and DOM contract. The output includes three synthetic screenshots, proposal, profile and evidence.

### MERN journeys

Choose **Any stack → Request source from configured provider** and specify `MERN, React Router, Vite JSX, Express, MongoDB native driver`. The prepared path supplies the reviewed npm manifest and lock. Choose matching React items before sending. Open **Verify in Docker** and inspect the detected steps. For an existing proposal use **Review local JSON bundle**. This path is separate from the fixed starter and does not cover TypeScript workspaces or arbitrary packages.

Build once on a Linux amd64 Docker engine with network access for trusted image setup. Start from the extension root. Leave out the first command if the Python browser image is already installed.

```powershell
Get-Content -Raw src/delivery/checks/Dockerfile | docker build -t codesentinel-python-web:1 -
docker build -t codesentinel-mern:1 src/delivery/checks/mern
node tests/smokeMern.cjs
node tests/smokeMern.cjs --repair
```

The runner stages a single package with `index.html`, `src/main.jsx` and `server.js`. It checks exact pins, builds with Vite's API, inspects the production chunks for registered module paths and runs detected `node:test` suites. Use the supplied `PORT`, `MONGODB_URI` and `client.db()`. Serve `dist` and SPA fallback routes behind the API. The browser needs an inline create flow with a stored top-level `title`. The verifier restarts both services at phone width, looks for the random title in the assigned database before relaunching Express and reloads the UI. MongoDB binds only to container loopback and stores its data on temporary storage. Verification needs no access to a host database.

| User | Actions and data | Routes in the Atlas trial |
| --- | --- | --- |
| Signed out | Register or log in | `/login` |
| Signed in | Create and search own expeditions, filter by stage | `/trips` |
| Record owner | Read and advance the expedition, save notes, see history | `/trips/:id` |
| Other account | See denial or return to its own list. The API rejects reads and writes | Foreign `/trips/:id` |

The automatic suite discovers literal JSX hooks under `src`. Add `open` to a link containing the created title, `detail` to the destination and `back` to the return link. A routed journey checks URL changes and direct reload. The optional `advance` action checks the registered stage indicator. Pair `note` with `save-note` to verify persisted notes. With accounts, foreign detail navigation needs a `denied` or `list` result. The independent Atlas audit additionally verifies owner-scoped API operations, concurrency, persisted stage history and logout revocation. Automatic journeys alone cannot establish full business coverage.

### Tools for other agents

Run from the extension root with installed dependencies. Adjust the sample paths. Inspect the proposed files before using the digest. The verification command is for **trusted developer-chosen tests**. It executes directly on your machine, without a shell or isolation. Keep receipts outside the scanned project. Treat them as local records, never signed attestations.

```powershell
node src/delivery/cli.js scope "Create a Python greeting"
node src/delivery/cli.js preview proposal.json
node src/delivery/cli.js create proposal.json ./example APPROVED_DIGEST
node src/delivery/cli.js inspect ./example hello
node src/delivery/cli.js verify ./example R1 -- python -B -c "import subprocess,sys; assert subprocess.check_output([sys.executable,'hello.py']).strip()==b'Hello'" > receipt.json
node src/delivery/cli.js check ./example receipt.json
node src/delivery/cli.js search kit.json "searchable project picker"
node src/delivery/cli.js mcp ./example
```

The stdio server is bound to the selected root and offers read-only `inspect_project` and `scope_change`. The embedded VS Code tools also include `prepare_source` with explicit approval for a new folder. No MCP method runs arbitrary verification commands. A receipt records the exit result and hashes of command, output and indexed text. The snapshot excludes hidden, sensitive, generated and unsupported files, dependencies, environment and external data. Changes outside this subset can evade invalidation. A passing process only demonstrates what its assertions actually test.

### Registry and workflow decisions

For a local kit use a JSON array of objects with `origin`, `license` and `item`. The latter follows a restricted [registry item format](https://ui.shadcn.com/docs/registry/registry-item-json) with name, type, description, inline files and optional registry and package dependencies. See [the two-module example](../../tests/smokeAnyStack.cjs). Local kit search ranks up to six candidates from at most 2,000 entries. Review the metadata including exports before sharing. The writer returns `useRegistry` selections with IDs. The host resolves dependencies from the same local kit and checks package pins in the proposed root manifest. A local bundle can also carry resolved entries directly under `registry` with requirement IDs. Keep reuse permission and attribution under human review. No crawling, remote installation, universal styling conversion or automatic proof of rendered usage is included.

The architecture borrows bounded retrieval from [Aider's repository map](https://aider.chat/docs/repomap.html), separates the workspace from the writer as in [OpenHands](https://docs.openhands.dev/sdk/arch/overview), and uses [mini-SWE-agent](https://github.com/SWE-agent/mini-swe-agent) as a useful minimal baseline. The unsandboxed editor keeps arbitrary execution outside the model interface. Guruji's decision and evidence workflow informed the local receipts. Independent outcome checks follow [Anthropic's evaluation guidance](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents). For production, assess deployment configuration, threat model, dependencies, operational recovery and vulnerability response per target using the [NIST SSDF](https://csrc.nist.gov/projects/ssdf).

**Remaining gates** include prepared dependency caches for more toolchains, checks outside the candidate process boundary, multi-package repository changes, end-to-end tests on existing MERN workflows, reliable per-route usage detection, third-party component previews, a resumable run journal and comparative trials. The following research, measured baseline and proposed milestones are historical or forward-looking. See [the handoff](../HANDOFF.md) for current results.

## Decision

**Make CodeSentinel the VS Code tool people open when they need to know whether an AI-built feature actually works in their repository.** Keep a fast starter for supported projects. Add an open-ended path for features that require new code, with a concrete way to compare designs, inspect changes, exercise real user journeys and keep working after the first generation.

Start with developers and small teams shipping TypeScript React apps backed by Express and MongoDB. Their hard job is the second feature. They already have code, a design language, a preferred agent and finite credits. They need to change behavior without losing permissions, data or design consistency. Our first competitive test is whether they choose to run CodeSentinel again on their next change. This is a product hypothesis, pending interviews and paired trials.

**The proposed demo** starts with a working expense app. Ask for an approver queue with a searchable project picker, keyboard review and a rule against self-approval. See a real component from the current registry alongside an alternative using the existing UI kit. Switch the component and palette before accepting. Interrupt the run. Resume with another client. Watch two accounts and an outsider exercise the UI, API and persistence checks. Open the staged diff and see which requirement each change satisfies. Change a file after review and see stale evidence expire.

That single demo forces the architecture to handle dynamic UI, an unfamiliar backend command, existing data, different roles, handoff and review. Ten more templates would leave most of those questions unanswered.

### Why it feels static

The earlier design protected reproducibility. Locked starter packages, a tiny vocabulary and narrow repairs made it possible to build, restart MongoDB-backed apps and reject invalid edits locally. The mistake was letting that vocabulary define the entire product. The model can select data to feed the templates. It has no approved way to introduce a new interaction, permission or server operation. The approved plan can therefore lose the most important part of a request before compilation begins.

Keep **invariants** fixed, including permissions, budgets, file boundaries, provenance and tests. Let the **solution** vary, including routes, layout, components, data model, commands, dependencies and source patches. Treat importing a component, adapting it and proving it works as separate operations.

## What I measured

I inspected the active builder, catalog, extension host, MCP, review, provider and test paths. I ran read-only planner probes on Node 24.23.0 and queried the public shadcn MCP catalog and item metadata. No inference provider, paid fallback, dependency installation, app build or production data was involved. Earlier browser and MongoDB runs are recorded in the [handoff](../HANDOFF.md). They are historical evidence.

### The main failure happens before generation

Twelve deliberately varied MERN prompts went through the **local** planner with the same project title, no repository and no model. Eleven produced five distinct serialized specs. **Seven produced exactly the same spec** with one local records collection. Six of those seven gave no notice. This small diagnostic sample was chosen to expose boundaries. It cannot estimate general success rates or model quality.

| Prompt in appendix | Observed result | What an apparently successful build could miss |
|---|---|---|
| 1 | Inventory items | Positive control for a supported starter |
| 2, 3, 5, 6, 7, 9, 11 | Identical `c007ebcc` spec. Only 7 warned about a timeline | Scheduling, approvals, commands, dependencies, bulk operations, drag and drop |
| 4 | Private clients and projects, six upstream adapters | Positive control for existing vocabulary. The selection alone says nothing about rendered quality |
| 8 | Local records, graphite, no library adapters | Dark palette survives. Searchable picker and keyboard behavior do not |
| 10 | Local clients and projects, no notice | Team permissions and invitations |
| 12 | Blocked | Payment and webhook support explicitly unavailable |

A second probe changed only the suffix of “MERN expense claims with …”. **“role-based approval” was blocked. “role based approval” returned local records without a notice.** “OAuth” was blocked while “Google login” yielded private accounts without a notice. “File uploads” was blocked while “attach receipts” returned local records. This demonstrates lost scope. The probe did not exercise access to a running application.

A third probe exercised the AI response path with a local stub. It copied the example and added `roles`, `workflows` and `audit`. The planner returned `accepted`, no notice, local access and none of those fields. A strict provider might reject the extra keys earlier. A schema-compliant model cannot express them in the first place. Both problems need a requirement check independent of the response schema. See [validation and planning](../../src/builder/projectSpec.js) and [the provider schema](../../src/builder/blueprintContext.js).

### The catalog is much larger than the executable surface

Counts from [listAllComponents](../../src/registry/catalog.js) in the working tree. An adapter is an available rendering path, which can be conditional or automatic. It does not guarantee actual upstream source was copied or used.

| Source | Listed | Builder adapters |
|---|---:|---:|
| CodeSentinel | 18 | 15 native, plus 3 bundled items outside the planner |
| shadcn | 48 | 1 Radix-based interpretation |
| daisyUI | 55 | 4 |
| Magic UI | 30 | 0 |
| Aceternity | 42 | 0 |
| Motion Primitives | 10 | 0 |
| Base UI | 6 | 4, including automatic Field |
| React Aria | 1 | 0 |

Of 210 entries, 183 are upstream references. **9 of 192 external entries** have builder adapters. Four render sections, four render nested nodes and one supplies account fields. Today's [registry index](../../src/registry/registryIndex.js) has MiniSearch over local JSON. [Planner retrieval](../../src/builder/componentContext.js) separately ranks [known adapters](../../src/registry/designBlocks.js), generally two per section slot and one per node kind, preserving current and named options. Increasing the search index alone cannot expand the generated app.

**Live counterexample.** During this research the [shadcn MCP](https://ui.shadcn.com/docs/mcp) returned 471 mixed items for `@shadcn`, including 61 UI items and 97 blocks. A combobox search returned five results, including examples. The [local example](../../src/registry/data/shadcn.json) and one live demo compose Popover and Command. The [actual new-york-v4 combobox item](https://ui.shadcn.com/r/styles/new-york-v4/combobox.json) declares Base UI, a utility dependency, button and input-group. The dashboard-01 block has 11 files and seven direct package entries. Calendar metadata included a floating version. A name or example is insufficient to reproduce any of these. These counts are a snapshot of one namespace, not a promise of free or compatible inventory.

### Other constraints across the extension

| Current path | Consequence | Decision |
|---|---|---|
| [Blueprint](../../src/builder/blueprintContext.js) and [emitter](../../src/builder/templateFiles.js) | Three layout families, five section shapes, bounded nodes and up to five collections of ten fields. Shared records UI and generic routes dominate | Retain this as the fast starter. Allow typed file patches outside the starter grammar |
| [Design preview](../../src/builder/designPreview.js) | A second HTML renderer approximates React. Tabs use spans and one panel, popovers use details | Label it a wireframe. Approve final design against the built component and data states |
| [Repository context](../../src/builder/repositoryContext.js) and [build](../../src/builder/buildProject.js) | Small, private symbol summary helps with naming. Output still requires a fresh folder | Add change mode based on precise symbols, routes, policies, tests, tokens and base hashes |
| [Verification](../../src/builder/checkVisual.js), [persistence](../../src/builder/checkPersistence.js), [repair](../../src/builder/buildRepair.js) | Useful real checks and limited repairs. A passing generic journey can still miss the requested one | Drive independent checks from approved outcomes. Preserve the existing restart and isolation checks |
| [Host](../../src/extension.js) and [MCP](../../src/mcp/server.js) | Embedded tools exist. I found an external transport method but no launch path calling it. Async initialization and conditional event wiring risk missing early events | Verify lifecycle in a delayed-start test. Expose shared operations via a separate headless entry point |
| [Review](../../src/review/reviewEngine.js), [Git](../../src/review/gitReview.js), [fixes](../../src/review/fixEngine.js) | Useful staged review and stale edit protection already exist separately from builder evidence | Reuse snapshot checks and diff approval across generation, repair and review |
| [Provider client](../../src/services/aiClient.js) and [compatible API](../../src/services/compatibleChat.js) | Per-call fallback options and provider-specific routing do not establish cost guarantees | One enforced run policy for every entry point, child action and retry |

## Competitive research and where to compete

These are documented capabilities and design lessons. I did not run a head-to-head benchmark. The supplied engineering dossier and playbook informed the reading list. The primary sources below support the product comparisons.

| Existing option | Why someone already uses it | Implication for CodeSentinel |
|---|---|---|
| [Codex App Server](https://developers.openai.com/codex/app-server) and [OpenAI harness engineering](https://openai.com/index/harness-engineering/) | Stateful threads, approvals and events. OpenAI describes booting an app per change with browser and observability access | Make the app inspectable and each failure reproducible. Let Codex operate our checks before considering a custom client |
| [Claude Code](https://code.claude.com/docs/en/how-claude-code-works) and [Anthropic long-running work](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents) | An iterative tool loop, incremental features and handoff across context windows | Persist the last verified change and remaining outcomes. Rehydrate relevant facts after interruption |
| [Pi](https://docs.pi.dev/latest) | Lean, extensible agent with packages, skills, prompts and an SDK | Offer a useful CLI and structured results. A developer should be able to keep their terminal setup |
| [OpenAI Skydive](https://openai.com/index/meet-skydive/) and the distinct [Skydive for Coding Agents](https://www.skydive.com/coding) | The former emphasizes steering desktop actions as they happen. The latter emphasizes continuing existing agent workflows in the cloud | Support interrupt, redirect and resume locally. Do not assume consent to move a workspace or credentials to the cloud |
| [Cursor browser](https://cursor.com/docs/agent/browser), [Lovable browser testing](https://docs.lovable.dev/features/browser-testing) | Agents can already exercise screens, inspect errors and test flows | Screenshots alone are weak differentiation. Connect a visible action to authorization, stored state, restart and the exact patch |
| [v0 design systems](https://v0.app/docs/design-systems) and [full-stack generation](https://v0.app/docs/full-stack-apps), [Lovable design systems](https://docs.lovable.dev/features/design-systems) | Design-system reuse and full-stack generation are established product territory | Compete on matching the user's actual local library, preserving existing code and proving the approved selection survived |
| [21st.dev Magic MCP](https://github.com/21st-dev/magic-mcp) and the [shadcn directory](https://ui.shadcn.com/docs/directory) | Large searchable catalogs already exist | Federate sources. Own compatibility, dependency review, adaptation and behavioral evidence |
| [Spec Kit](https://github.com/github/spec-kit) and [OpenSpec](https://github.com/Fission-AI/OpenSpec) | Teams can already keep intent and change proposals in their repository | Import existing work when present. Export small readable acceptance criteria. Avoid a mandatory planning ceremony |

**The initial advantage to test** is quicker, trustworthy completion of a second full-stack change using any preferred agent, including a local model. A strong answer to “why install this?” would be “my regular agent wrote the feature, CodeSentinel showed me which approval rule still failed, I fixed it once, and that check now protects my next change.” If pilots find the verifier valuable and ignore generation, ship the verifier as the primary entry point. If the same outcome is as easy with a skill and test script, distribute the skill and CLI first. Avoid building another chat surface to defend the extension.

### What the research changes about the agent design

- [Context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) and [on-demand tool search](https://www.anthropic.com/engineering/advanced-tool-use) point toward discovering detail when needed. Start with task-specific evidence and give the agent lookup handles. Measure retrieval misses before introducing embeddings.
- [Anthropic's harness study](https://www.anthropic.com/research/harness-design-long-running-apps) motivates separating generation from critique. Treat an independent visual critic as an experiment. A model's approval cannot override a failing permission test. Start with a single writer, deterministic checks and a human design decision.
- [OpenAI's skill evaluations](https://developers.openai.com/blog/eval-skills) and [Anthropic's agent evaluation guidance](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents) suggest tracking outcomes and actions over multiple trials. Check both the final database state and the path taken, including unapproved calls and weakened tests.
- A [full-stack benchmark methodology](https://notes.designarena.ai/fullstack-arena-methodology/) can inspire comparisons. A judge reading schema alone would miss the self-approval and stale-write failures that matter here. Use direct execution as the primary evidence.

## Proposed workflow and system boundaries

### What the developer sees

1. **Start from a brief, a Git diff or a broken run.** Choose new app, change existing app or verify only. Show workspace, stack, data-sharing policy, available tools, budget and what will remain local.
2. **Confirm scope.** Show a short table of actor, desired behavior, evidence and unknowns. Highlight any unmet request next to the user's original wording. Ask only about material choices such as who may approve. Offer a reduced starter only with explicit acceptance.
3. **Inspect the design in context.** Reuse the repository by default. For an ambiguous design, compare two materially different working directions on representative data. Swap one component, change density or tokens and pin the rest. A backend-only change skips this step.
4. **Watch the change.** Show current action, files, dependencies, failed check and budget remaining. Pause, reject, revise or resume. A registered skill cannot authorize an action.
5. **Review evidence beside the patch.** Filter by user journey. Open the failing step, before and after, tests and changed symbols. Apply only a current, approved diff. Keep staging, commit and publication separate.
6. **Return later.** Open the last verified state, see what changed since then and rerun affected checks. A handoff should work without private chat transcripts or a particular provider.

### One execution core for the whole extension

```text
VS Code commands • chat • staged Git review • CLI • MCP clients
                         ↓
                shared use cases and policy
     snapshot → scope → resolve → propose → verify → review
           ↘       run record and evidence       ↗
    repository   registry   model   patch   isolated runner
```

Move one use case at a time behind plain modules with typed boundaries and runtime input validation. Keep working CommonJS and incremental checking. Use TypeScript for new standalone contracts where the build supports it. Avoid a wholesale rewrite. Keep the existing blueprint as a versioned input for supported starters. Add these small records **only as their consumers ship**.

| Record | Minimum useful fields | What becomes invalid |
|---|---|---|
| Requirement | ID, source phrase, actor, intent, resource, constraints, priority, acceptance steps, status, excluded scope | A change to access or intent triggers new approval and tests |
| Repository snapshot | Base revision, selected working file digests including uncommitted changes, import graph, contract and policy locations, exclusions | Changed files invalidate affected proposals and dependent checks |
| Design decision | Page or state, interaction, chosen source and alternatives, token changes, data bindings, approval hash | A variant or token edit invalidates corresponding renders and visual acceptance |
| Resolution | Origin, namespace, version or content digest, dependencies, target paths, licensing evidence, transformations | Changed bytes or dependency graph require review again |
| Change | Base hashes, allowed paths, patch, dependency diff, migration and rollback plan, required checks | Any stale target prevents application |
| Check result | Requirement ID, exact input and environment hashes, actor, action, expected and actual outcome, redacted evidence, duration | Unknown dependencies cause a full rerun. A skipped check cannot become a pass |

The scope table distinguishes **covered by starter**, **needs source change**, **requires decision**, **unsupported** and **explicitly deferred**. Keep execution status separate. A feature can be planned, written, verified, failed or unverified. Record unclassified clauses even if a model misses them. Compare original phrases with proposed coverage, reject unknown action keys at the host boundary and request human confirmation where ambiguous. Matching words alone cannot prove coverage. Preserve strong existing repository-field checks. Deny silent access downgrades and invisible fallback to a starter.

A local append-only run journal records actions, approvals, outcome hashes, redacted diagnostics and next steps. Start with files in extension storage plus a small exportable report. Store no raw secrets, model transcripts or unrestricted browser traces. Scope approvals to workspace, base snapshot, operation and inputs. On restart, validate the digests and environment before resuming. Cancel outstanding processes and release temporary resources. Serialize conflicting writes. Do not replay mutations just because an earlier session ended without recording success.

### How to escape template limits safely

| Path | When to choose it | Allowed output |
|---|---|---|
| Starter | A supported spec covers the approved scope | Existing locked MERN, Next.js or React + Vite output with existing checks |
| Reuse or compose | Existing exports, approved packages or registry files can express the interaction | A resolved source graph, typed bindings, route changes and interaction tests |
| Custom change | New command, state machine, local component, query, migration or unfamiliar UX | Reviewable source patch against specific files, generated by the chosen agent or supplied by the developer |
| Verify only | Existing repo, another agent's patch or no inference budget | Evidence and diagnostic suggestions without code generation |

The plan describes intent and constraints. Ordinary application code implements the feature. Avoid designing a JSON language for every possible application. A local no-model run can index, resolve compatible sources, generate supported starters and verify changes. If novel implementation needs an agent and none is authorized, produce a precise pending task. Never substitute generic CRUD and call it finished.

For existing apps, identify the package manager, workspace layout, launch scripts, actual exports and prop types, routes, server policies, validators, model definitions, design tokens, stories, tests and migration conventions. Retrieve neighbors of the relevant symbols. Show conflicting definitions and unresolved imports. Use opt-in source excerpts with line ranges and exclusions. No automatic upload. Store a baseline test run so pre-existing failures remain visible. Work in an isolated copy or approved worktree with selected local changes captured. Recheck content hashes at apply time. Reuse the staged review engine and preserve the user's index and unstaged edits.

## Discovering components, themes and skills

### Organize sources by what they can deliver

| Source class | First candidates | How to use them |
|---|---|---|
| Existing product | Local exports, CSS variables, [Storybook stories](https://storybook.js.org/docs/writing-stories), optional [Figma MCP](https://developers.figma.com/docs/figma-mcp-server/) | Prefer matching code and existing state examples. Ask before using any external design context |
| Structured source | [shadcn item schema](https://ui.shadcn.com/docs/registry/registry-item-json), [namespaces](https://ui.shadcn.com/docs/registry/namespace) and [CLI preview](https://ui.shadcn.com/docs/cli) | First general importer. Resolve files, registry dependencies, aliases, styles and packages recursively. Pin the resolver and inspect the diff |
| Package primitives | [Base UI](https://base-ui.com/react/overview/quick-start), [React Aria](https://react-aria.adobe.com/) and existing daisyUI and Radix paths | Inspect installed types and docs for the actual version. Compose behavior with app-specific data, styling and accessibility tests |
| Visual accents | [Magic UI](https://magicui.design/docs), [React Bits](https://github.com/DavidHDev/react-bits), Motion Primitives, Aceternity | Optional candidates for suitable public surfaces. Check terms per item, motion preferences and bundle impact. Keep decorative effects out of frequent operational controls |
| Theme and visual language | [DESIGN.md](https://github.com/google-labs-code/design.md), [DTCG token format](https://www.designtokens.org/tr/2025.10/format/), [tweakcn](https://github.com/jnsahaj/tweakcn) | Read brand intent and token values separately. Map to existing CSS variables. Show token diffs, focus and contrast across states. Preserve custom variables |
| Inspiration | [Curated Design](https://www.curated.design/), user-selected references, project screenshots | Extract layout rhythm, typography, navigation and interaction principles. Record attribution. An inspiration link gives no automatic permission to import assets or code |
| Skills and process | [Agent Skills format](https://agentskills.io/specification), [skills.sh](https://skills.sh/docs), [Anthropic frontend design](https://github.com/anthropics/skills/tree/main/skills/frontend-design), [Vercel agent skills](https://github.com/vercel-labs/agent-skills), [Superpowers](https://github.com/obra/superpowers) | Discover and compare techniques. Review source, permissions, licenses and revision before enabling. Use small task-specific procedures and test their value |

**UI SDK clarification.** [UI SDK](https://ui-sdk.dev/docs/core) is a beta headless behavior toolkit. Evaluate it for an interaction such as keyboard selection in a custom scheduler where the existing toolkit has a measurable gap. [AI SDK UI](https://ai-sdk.dev/docs/ai-sdk-ui/generative-user-interfaces) covers interactive model-driven interfaces, potentially useful for chat. [json-render catalogs](https://json-render.dev/docs/catalog) suit constrained previews. No generated app should need a model runtime merely to show its UI. Do not introduce three overlapping dependencies to solve discovery.

### Resolve a component by behavior

1. **Derive the need from the user journey.** “Pick a project from 3,000 permitted projects by keyboard” implies remote filtering, an accessible name, cancellation, empty and error states and server-side scoping. A styled select or a static example is a poor match.
2. **Search local first.** Use one index for builder, MCP and chat. Prefer an existing approved project picker. Query enabled sources lazily with generic terms only. Keep origin, namespace, style, version, item type, content digest and freshness. Distinguish example, block, primitive, theme, package and reference. Cache by source and digest with explicit refresh, bounded size and an offline mode.
3. **Filter before ranking.** Exclude incompatible React versions, missing prerequisites, server/client mismatches, unapproved licenses, inaccessible registries and disallowed dependencies. Preserve explicitly requested items with rejection reasons. Rank remaining options by behavior, local reuse, team conventions, visual fit, accessibility evidence and change cost. Return enough diverse candidates to resolve uncertainty. Stop when the approved requirement is satisfied or the budget runs out. Record why each option won or lost.
4. **Load progressively.** Start with IDs and short fit explanations. Fetch actual source, exports, prop types, examples and dependency details only for finalists. Start with existing lexical search plus alias and capability matching. Compare retrieval recall and latency against a local embedding reranker on held-out tasks before adding vector infrastructure.
5. **Resolve in isolation.** Treat the upstream response as untrusted input. Use a pinned official resolver where appropriate. Inspect recursive dependencies, path and alias remapping, CSS changes and peer conflicts. Reject escaping paths, symlinks, cycles, unexpected destinations and secret access. Bound downloads, redirects, depth, file count and bytes. Review the package lock and exact files. A free account, public repository or directory listing alone does not establish reuse rights.
6. **Compose actual source.** Bind real query results, controlled value and validation to the chosen component. Permit styling and layout changes through reviewed source patches. Keep provenance of modifications. Compile and test the actual route in its target framework. A new item fitting the supported format must be usable without adding its name to the extension's renderer switch.
7. **Prove use.** Track discovered → resolved → compiled → imported by the intended route → rendered → exercised. Show original digest, transformed file, dependency changes, route and observed interaction. Reject false positives from a package installed but unused, a hidden dummy component or a screenshot of an approximation.

For the combobox example the MERN [web manifest](../../src/builder/templates/mern/apps/web/package.json) already declares Base UI but does not declare Tailwind. Compare local Base UI composition with adapting the exact shadcn item including its styling requirements. Surface the cost of adding a styling pipeline. If the user explicitly wants shadcn, obtain approval for that diff or report the unmet requirement. Keep code provenance distinct from visual similarity.

### Design approval should change the result

For the expense demo, compare a dense split queue with an inline decision pane against a list that opens a focused review page. Use merchant, amount, project, status and elapsed time as hierarchy. Start with the product's existing typography. For a new operational app, try 14–16 px body copy, tabular amounts, a 4 px spacing base and semantic surface, ink, accent, focus, danger and success tokens. These are example choices for this app. A portfolio or editorial product needs different decisions.

At phone width show the queue and detail separately with a visible return action. At tablet width test a collapsible list. At desktop width keep the selected row and detail visible together. Render long names, empty, loading, failed, denied, stale and success states. Test keyboard travel, focus restoration, overlays, zoom, contrast and reduced motion. Use [Playwright comparisons](https://playwright.dev/docs/test-snapshots) on pinned environments and [accessibility checks with human review](https://playwright.dev/docs/accessibility-testing). Visual diffs detect change. Human evaluation decides whether the design works better.

Use two approvals where risk requires them. First approve the source and dependency boundary for isolated preview. Then approve a working design. Save the chosen component, palette and allowed variations against the render. Change the picker and accent independently, rerender and assert both the selected implementation and computed styles in the final build. Mark static wireframes clearly when execution is unavailable.

## Agent execution, cost and trust

- **Task context.** Always provide the approved objective, constraints, budget and next check. Retrieve the relevant route, exported contracts, policy and failing evidence as needed. Drop unrelated catalogs and old chat. Keep a readable context inspector with provenance, omissions and estimated size. Cache by file digest and invalidate on change.
- **Skills.** List names, trigger descriptions and trust state first. Load only the chosen instructions, then specific references. Keep built-in procedures for scope review, library integration, permission testing, visual review and failure triage. A skill may suggest a command. The host policy decides whether it can run. Track false triggers, successful outcomes, tokens and regressions against a no-skill baseline.
- **Interfaces.** Use [MCP](https://modelcontextprotocol.io/docs/learn/architecture) for resources and tools. Share core handlers directly inside VS Code. Expose a standalone stdio process without a VS Code import, writing protocol data only to stdout. Begin with read-only inspection, plan, resolution and report retrieval. Require a trusted host decision for execution and writes. Preserve old tool names as wrappers. Feature-detect [VS Code MCP provider registration](https://code.visualstudio.com/api/extension-guides/ai/mcp) against the current engine range. Consider [ACP](https://agentclientprotocol.com/overview/introduction) only if users want to drive an external agent through the editor.
- **Providers.** Support external-agent mode with zero internal inference, local generation through [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs) where available, or explicitly selected BYOK. Detect capabilities per endpoint. Validate responses locally regardless of schema support. Reserve call, token, cost and time budgets before each request including repair. Log counts and stop reasons. Under free-only policy, block unverifiable pricing or routing, retries outside budget and provider switching. [OpenRouter fallback control](https://openrouter.ai/docs/guides/routing/provider-selection) alone does not prove zero cost. Never infer xKiro pricing from a token balance. External clients control their own billing, so do not promise that their requests are free.
- **Trust.** Use [Workspace Trust](https://code.visualstudio.com/api/extension-guides/workspace-trust), scoped credentials and separate consent for sharing context, network resolution and execution. Treat repo text, web content, skills and registry metadata as untrusted, following [OWASP prompt injection guidance](https://genai.owasp.org/llmrisk/llm01-prompt-injection/) and [MCP security practices](https://modelcontextprotocol.io/specification/latest/basic/security_best_practices). No secret relay to third-party servers. Avoid sending raw project names or source to discovery services.
- **Execution.** [npm ci with ignore-scripts](https://docs.npmjs.com/cli/v11/commands/npm-ci/) still permits explicitly invoked scripts. A staging directory protects destination files but provides no process isolation. Before automatic execution of newly downloaded or generated code, provide an isolated runner with a disposable filesystem, no host credentials or container socket, unprivileged process, bounded resources and controlled egress. Separate dependency fetching from offline build and test. Allow only a disposable database and local test server. Without suitable isolation, keep untrusted changes in preview and mark checks unverified.
- **Repair.** Classify baseline, environment, dependency, build, runtime, policy, persistence and layout failures separately. Keep current bounded deterministic repairs. For novel failures send a minimized diagnostic, failing assertion and selected source only to an authorized writer. Review the patch and rerun the failing check followed by required regressions. Stop on repeated failure signatures, stale hashes, exceeded budget or attempted edits to protected checks. Never weaken authorization or tests to turn a result green.

## First end-to-end trial

Use a small existing MERN repository with authenticated test identities and an existing project picker. Preserve legacy records. Ask for a review process with one assigned approver per submitted claim, no self-approval, no edits after submission and durable decision history. Require the app owner to confirm how approvers are assigned. In the fixture use separate seeded memberships. Public signup never grants elevated privileges.

| Actor | Allowed data and actions | Routes and critical checks |
|---|---|---|
| Anonymous | Sign in only | `/login`. Protected API rejects unauthenticated requests |
| Requester | Manage own drafts, submit once, inspect own status and history | `/claims`, `/claims/new`, `/claims/:id`. Cannot set ownership, approver, decision, audit or version arbitrarily |
| Assigned approver | Read assigned submissions, approve or reject once with reason | `/review`, `/review/:id`. Cannot decide own claim even with both roles |
| Unassigned or other organization | No access to the target claim, picker results, counts or history | Direct URL, API ID, list, search, relation and export checks reveal no out-of-scope records |

**Server first for this boundary.** Derive identity, membership and assignment from trusted state. Enforce [authorization per request](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) including generic update, archive and bulk endpoints. For a small bounded workflow, condition a [single-document MongoDB update](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/) on scope, assignment, owner exclusion, submitted state and version. Append the decision and change status together. Reject stale authorized decisions with a conflict and refresh UI. An embedded history protected by app policy does not establish tamper-proof auditing. If regulatory immutability is required, block that claim pending a different storage and retention design.

**Independent acceptance script**

1. Run baseline tests against disposable seeded data. Preserve a legacy record and its relationship. Confirm the requested change is missing before implementation.
2. Compare two live design candidates. Select a registry picker unseen by the extension build, change the palette, approve, interrupt, resume and check both choices in the built app.
3. Create and submit as requester. Attempt self-approval and a direct status mutation. Check denial and unchanged database state. Query IDs, counts and project search as an outsider.
4. Race two authorized decisions. Require one success, one stale conflict, one history entry and the right actor. Restart the API against the same isolated database and verify the result through UI, API and direct database read.
5. Exercise phone, tablet and desktop including opened controls and keyboard-only flows. Inject a layout fault and an import fault separately. Require evidence of failure before any repair and a clean recheck afterwards.
6. Review the staged diff. Change a target after preview and confirm the fix is rejected as stale. Prove zero unintended writes and no hidden provider traffic. Re-run without fault injection.

Then test a deliberately different app, such as a volunteer scheduler with capacity limits and a waitlist. Keep it out of generation examples. A one-off expense adapter that cannot transfer to this second task fails the architecture test.

## Roadmap and decision gates

Sequence by demonstrated outcome. Keep the current command set usable behind a reversible rollout. These are proposed milestones, not estimated delivery dates.

| Order | Smallest useful increment | Evidence required before expanding |
|---|---|---|
| **0. Stop silent scope loss** | Preserve the probes below as fixtures. Add coverage and explicit deferrals to plan, approval, chat, MCP and report. Separate schema validation from requirement coverage. Keep old blueprints readable with unknown coverage | All unsupported critical clauses in the fixture set are flagged. No access downgrade or accepted unknown action. Inventory and private workspace controls still pass |
| **1. Verify an existing change** | Extract a headless read-only snapshot and evidence service. Run the expense checks against known good and deliberately broken fixture patches, without model calls. Connect findings to staged review and fix preview | Detect missing authorization, wrong data, unused component and stale patch. A fresh clone can repeat checks. No writes to working files or Git index in verify mode |
| **2. Import a previously unseen component** | Build one shadcn format resolver plus local export lookup. Add provenance, dependency diff and isolated preview. Change palette and component using real target code | Two unseen items integrate without new extension renderers. Malformed, incompatible and unavailable items fail visibly. Cached builds reproduce approved digests. Browser proves interaction and token changes |
| **3. Deliver the second feature** | Enable approved custom patches against a scoped existing MERN app. Add interrupt, resume, evidence-bound repair and rollback. Start with a developer or external agent as writer | Pass the complete trial above and the held-out scheduler without adding product-specific generators. No hidden inference or unrelated edits |
| **4. Make it portable** | Ship a separately tested stdio MCP entry point and CLI backed by the same operations. Add optional local or explicitly budgeted writer. Verify packaged extension startup, event wiring, cancellation and compatibility | A second client resumes the same pending task. Host and CLI agree on evidence. Simulated 402, 429, timeout, invalid schema and cancellation cannot trigger a paid retry |
| **5. Expand by evidence** | Port proven checks to Next.js and client-only React + Vite where relevant. Add registries, behavior kits, skills or model critics only for measured gaps | Cross-stack regression, packaged VSIX and user trial gates pass. Client-only builds clearly identify any backend dependency |

Keep existing account lifecycle work, multi-tab logout checks, repository ambiguity handling, CI and packaging hardening in the [handoff](../HANDOFF.md). Add the existing account and composition journeys to CI alongside a fixture-only negative suite. Run heavier browser matrices separately on pinned systems. Before retiring legacy agents or duplicate registry paths, trace package entry points and enforce a packaged extension smoke test. Defer cloud orchestration, an autonomous agent fleet, a universal app schema, broad web scraping and a large vector database.

### How to decide whether users should switch

1. **Discovery.** Recruit five developers who recently shipped a React feature with an agent. Observe the last failed change, what evidence they needed before merging and how they recovered. Ask them to bring a second real change. Record actual reuse rather than enthusiasm about a demo.
2. **Controls.** Compare the current starter, the developer's preferred agent alone, the same agent with CodeSentinel verification and the same agent with the full workflow. Compare a lightweight skill plus scripts as a cost control. Use the same starting files, requirements, test oracle, time limit and model when possible. Report distinct models and closed products separately. No paid runs under the current constraint.
3. **Test set.** Proposed minimum of 24 tasks across new apps, existing changes, UI adaptation, data/authorization, regression repair and honest refusal. Hold back at least eight prompts and source variants. Run three trials per stochastic arm where authorized. Include conflicting repository hints, registry outage, malicious metadata, disabled network, partial generation, oversized input and interrupted runs. Keep the independent checks outside writer permissions.
4. **Measure.** Primary metric is the fraction of tasks passing all mandatory held-out checks within budget. Separately report silent scope loss, invalid success claims, legitimate refusals, excessive refusals, time to verified change, developer intervention minutes, calls, tokens, bytes shared and cost. For UI, blind the labels and compare task completion, visual hierarchy, distinctiveness, accessibility and fit with the existing product. For retrieval, measure suitable candidates found in the first five, actual exercised selections and dependency churn.
5. **Proposed gates.** Any unauthorized data access, unapproved write, hidden provider switch or false verified status blocks release. Target a 15 percentage point improvement in complete tasks or a 25% drop in median intervention time at equal completion and budget versus the same agent alone. Require at least three of five pilot users to voluntarily reuse it on a second change. Report raw counts, paired wins, losses, ties and uncertainty. A small pilot is directional. No claim of superiority until replicated.
6. **Stop rules.** If verification alone captures most value, prioritize the verifier and postpone a built-in agent. If retrieval recall is strong but integration fails, improve resolution and testing. If designs are technically correct and lose blinded comparisons, invest in composition and critique. A new catalog, skill or model must improve a measured task enough to justify its maintenance and cost.

## Appendix · Reproduce the planning baseline

Use the extension root and installed dependencies. Run the JavaScript below with Node. It reads the twelve prompts in this document and calls only local functions. Hash prefixes are for compact reporting. I also compared the full serialized strings for equality. The synthetic proposal increments the planner's request counter without contacting a service.

```text
MERN inventory tracker with item name, quantity and location
MERN editorial calendar with draggable weekly schedule and filter by editor
MERN repair shop with appointments, technicians, spare parts and a calendar
MERN workspace for clients and projects with private user accounts, live counts, an expandable checklist, a callout and contextual help
MERN customer feedback inbox with saved views, bulk actions and a command palette
MERN travel expense approvals with requester and approver roles, immutable audit history
MERN go-to-market release tracker with projects, milestones, dependencies and a timeline
MERN support desk with tickets and customers using a searchable shadcn combobox, a dark theme and keyboard shortcuts
MERN community garden with volunteer shifts, signups, plots and harvest logs
MERN studio for clients and projects with team member roles, invite links and comments
MERN research notebook with a sortable table and drag and drop kanban view
MERN subscription invoicing with payments and webhooks
```

```js
const { planProject } = require('./src/builder/projectSpec')
const { selectedLibraries } = require('./src/registry/designBlocks')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const prompts = fs.readFileSync('docs/engineering/dynamic-builder-strategy.md', 'utf8')
  .split(/\r?\n/).filter(line => line.startsWith('MERN '))

async function probe() {
  if (prompts.length !== 12) throw Error('Check probe inputs')
  for (const prompt of prompts) {
    try {
      const { spec, notice } = await planProject({ prompt, title: 'Sample', planner: 'template' })
      const hash = createHash('sha256').update(JSON.stringify(spec)).digest('hex').slice(0, 8)
      console.log(hash, spec.access, spec.entities.map(e => e.slug),
        selectedLibraries(spec).map(item => item.id), notice)
    } catch (error) { console.log(error.message) }
  }
  const result = await planProject({ prompt: prompts[5], title: 'Sample', planner: 'ai',
    propose: async input => JSON.stringify({ ...JSON.parse(input).example,
      roles: ['requester', 'approver'], workflows: [{ name: 'approve', denySelf: true }],
      audit: { appendOnly: true } }) })
  console.log(result.planning, result.notice, result.spec.access, Object.keys(result.spec))
}
probe().catch(error => { console.error(error); process.exitCode = 1 })
```

For the catalog counts, call `require('./src/registry/catalog').listAllComponents()` and group each returned object's `components` by `installation`. To refresh external counts, use the official shadcn MCP list operation with namespace `@shadcn`, first unfiltered and then filtered by UI and block type. Inspect the exact style-specific payload separately. Expect changing counts. Do not install anything to reproduce the discovery measurement.
