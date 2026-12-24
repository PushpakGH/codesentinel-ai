# CodeSentinel AI — Code Review & Project Builder

> **v2.0.0** · AI-powered code review and a template-based VS Code project builder.

---

## 🚀 What's New in v2.0.0

| Feature | Status |
|---|---|
| 🏗️ **AI Project Builder** — create Next.js, React + Vite, and MERN projects | ✅ New |
| 🔬 **AST Code Validation Engine** — compiler-level JSX/TS repair | ✅ New |
| 🛡️ **MCP Server** — Model Context Protocol integration | ✅ New |
| 🧪 **Automated Test Suite** — Jest coverage for AST and builder workflows | ✅ New |
| 🔄 **CI/CD Pipeline** — GitHub Actions on every commit | ✅ New |
| 🔐 **Security Hardening** — path traversal, command injection prevention | ✅ New |

---

## Project Builder

Run **CodeSentinel: Build Project** from the Command Palette or select **Build Project** in the chat sidebar. Choose a stack and a planning mode. Select a parent directory and name a new folder. Choose **Review Blueprint** to inspect the layout, routes, and data model. You can edit and revalidate the blueprint before approving the build.

| Stack | What it generates |
| --- | --- |
| Next.js | TypeScript App Router pages, an API health route, and optional MongoDB-backed collections. |
| React + Vite | TypeScript React pages and direct route loading, with editorial and studio layouts, features, steps, and FAQs. |
| MERN | React + Vite, Express, Node.js, and MongoDB. Generate multiple related collections with select fields, searchable records, and live counts. |

Example prompts

- “Build a React + Vite portfolio with an About page.”
- “Build a MERN inventory tracker with an About page.”
- “Build a Next.js task tracker that persists to MongoDB.”
- “Build a MERN event check-in app.”
- “Build a MERN creative studio for clients and projects. Show project phases in a table and live counts on the overview.”
- “Build a React + Vite studio site for a night garden, with a feature grid, a visitor FAQ, and a link to the visitor page.”

Use Node.js 22.18 or later on the 22.x line, or Node.js 24+. For a database-backed starter, start MongoDB on localhost or copy the generated `.env.example` to `.env` and configure `MONGODB_URI`. Run `npm run dev` in the generated folder. The generated README describes production build and startup.

**Local blueprint** spends zero API credits. **AI blueprint and design** sends one planning request to the configured provider. The planner gets component recommendations ranked by the project description and chooses blocks for each page. It can also compose new sections from nested groups, copy, disclosures, internal links, and live MongoDB counts. Design choices include palette, custom accent, typography, spacing, navigation, corner radius, and motion. A failed or invalid response presents a clearly labeled local blueprint.

At approval, choose **Review Design** to see a visual preview and change the page, hero, section components, grid columns, records layout, or theme before writing files. If you chose AI planning, **Ask AI to revise the design** sends one separate request using your feedback and preserves the project’s routes and data schema. **Review Blueprint** lets you edit the full validated plan. `codeSentinel.projectBuilderUseAI` sets the preferred planning mode.

**AI blueprint with repair** adds at most one request after an invalid or incomplete model response. The builder uses validator feedback, retains a valid initial plan if correction fails, and asks for approval before writing files. `docs/build-report.json` records the approved plan fingerprint, planning requests, and the checks that passed or were skipped. Failed attempts keep their last report in Project History. Build verification checks direct routes, built JavaScript, and API responses without writing to the configured MongoDB.

The generated project includes `docs/blueprint.md`, `docs/openapi.json` for stacks with an API, generated contract tests, and `AGENTS.md` guidance for later development. The supported scope covers informational pages and single-user workflows with up to five collections. Authentication, payments, multi-tenant access, and arbitrary custom logic require separate implementation.

A verified result passed installation, typechecking, schema contract tests, a production build, and local server startup. With `codeSentinel.autoInstallDependencies` disabled, the builder prepares files for you to verify. Project History allows retrying a failed or cancelled build from its approved plan.

MCP `plan_project` defaults to a local blueprint and accepts `planner: "ai"` for the configured provider. Pass its `spec` to `generate_project` as `blueprint` to build that plan after VS Code approval. Use `search_components` with `builder_only: true` to search the build-ready blocks. The shared catalog is available at `codesentinel://builder/component-catalog`, with design guidance and vetted upstream references. Bundled blocks ship with the generated app. External catalog entries provide source and setup references for separate installation.

MCP also supports `planner: "ai-repair"` and `get_component_context` for up to eight exact catalog items. Results provide structured JSON and progress notifications. The active trusted project exposes its latest evidence through `codesentinel://project/build-report`.

[Project Builder engineering plan and evidence](docs/engineering/project-builder-improvement-plan.md)

---

## Code review

- **Review Code** reviews the selection or the active file. The editor, chat, folder, and MCP reviews share the same engine. AI findings must cite text from the reported source line. Reports identify partial coverage and skipped sources.
- **Run Local Syntax Review** checks a complete JavaScript or TypeScript file through the local parser. It uses zero model requests.
- **Review Staged Changes** is available in Source Control and the Command Palette. Choose local or AI review. The command reads the Git index and reports findings on staged additions and replacements. Staged deletions, unrelated working-tree edits, and unsupported files are outside its scope.
- An AI review uses one request per file. Editor and chat reviews can make one optional verification request when a finding falls below the configured confidence threshold. Batch reviews are limited to 20 files. MCP `review_code` supports `mode: "local"` and returns coverage alongside findings.

---

## Fix previews

Use **CodeSentinel: Preview Smart Fix** to review the active file or selection, generate a replacement, and open a read-only diff. Apply the fix from the confirmation prompt. The editor preserves the original document, version, and selected range for the entire operation. If the source changes, generate a new preview. A JavaScript or TypeScript fix must pass a syntax comparison against the original file. Folder fixes reuse findings and preview each selected file separately. The regular **Apply AI Fix** command also opens a diff by default. MCP `fix_code` returns a proposed replacement for the caller to review.

---

## 💬 AI Chat

- **Side Panel**: Always accessible from the activity bar, persistent chat history
- **Full Webview**: Pop out to a full panel for deep debugging sessions
- Natural language commands: `"review test.js"`, `"explain this function"`, `"fix this error"`
- Configurable history window (10–200 messages)

---

## 🎯 Other Commands

| Command | Description |
|---|---|
| `CodeSentinel: Build Project` | 🏗️ **Build full project from description** |
| `CodeSentinel: Review Code` | Evidence-based file or selection review |
| `CodeSentinel: Apply Smart Fix` | Analyze + fix all issues |
| `CodeSentinel: Generate Commit Message` | AI conventional commit from staged changes |
| `CodeSentinel: Generate Documentation` | JSDoc/docstring generation |
| `CodeSentinel: Generate Unit Tests` | Test case scaffolding (Jest, Vitest, Pytest…) |
| `CodeSentinel: Generate Code Snippet` | Boilerplate from description |
| `CodeSentinel: Review Folder` | Recursively review a folder |
| `CodeSentinel: Review Workspace` | Full workspace analysis |
| `CodeSentinel: Open AI Chat` | Launch chat panel |
| `CodeSentinel: Configure API Key (Secure)` | Save the selected provider’s key in VS Code Secret Storage |
| `CodeSentinel: Toggle Debug Mode` | Verbose logging for demos |

---

## ⚙️ Setup

### Option A — Gemini (Cloud, Recommended)

1. Get a free API key: https://aistudio.google.com/app/apikey
2. `Ctrl+Shift+P` → **CodeSentinel: Configure API Key (Secure)**
3. Set `codeSentinel.modelProvider` to `"gemini"` or `"auto"`

### Option B — Ollama (Local / Offline / Free)

1. Install Ollama: https://ollama.ai
2. Pull a model:
   ```bash
   ollama pull deepseek-r1:7b
   ```
3. Set `codeSentinel.modelProvider` to `"ollama"` or `"auto"`

The `"auto"` mode tries Gemini first and falls back to Ollama — best of both worlds.

### Option C — OpenRouter, xKiro, or a compatible endpoint

1. In VS Code User Settings, set `codeSentinel.modelProvider` and its matching model setting.

   | Provider value | Model setting | Base URL |
   |---|---|---|
   | `openrouter` | `codeSentinel.openRouterModel` | Built in |
   | `xkiro` | `codeSentinel.xKiroModel` | Built in |
   | `openai-compatible` | `codeSentinel.openAICompatibleModel` | Set `codeSentinel.openAICompatibleBaseUrl` |

2. Copy the exact model ID from the provider’s catalog. For OpenRouter free models, keep the `:free` suffix if the ID includes it. xKiro uses full IDs such as `vendor/model` for models available on your plan.
3. Run **CodeSentinel: Configure API Key (Secure)** and enter your key for that provider. The selected provider handles requests and determines billing based on its plan and model.

Compatible endpoints must support OpenAI Chat Completions. Staged review and fix preview use JSON object mode, so choose a model that supports it. A loopback endpoint can run without a key. A named provider or custom endpoint uses the model you selected without cross-provider fallback.

---

## ⚙️ Configuration

```jsonc
{
  // Model
  "codeSentinel.modelProvider": "auto",             // "gemini" | "ollama" | "openrouter" | "xkiro" | "openai-compatible"
  "codeSentinel.geminiModel": "gemini-3.5-flash-lite",
  "codeSentinel.ollamaModel": "deepseek-r1:7b",

  // Project Builder
  "codeSentinel.autoInstallDependencies": true,     // Auto-run npm install after build

  // Chat
  "codeSentinel.chatHistoryLimit": 50,              // 10-200 messages

  // Agents
  "codeSentinel.enableSecurityAgent": true,
  "codeSentinel.enableValidatorAgent": true,
  "codeSentinel.confidenceThreshold": 85,           // Self-correction trigger (0-100)

  // Auto-fix
  "codeSentinel.applyFixesDirectly": false,         // true = no confirmation dialog
  "codeSentinel.enableStreaming": true,

  // Debug
  "codeSentinel.debugMode": false
}
```

---

## 🐛 Troubleshooting

### Project Builder Issues

| Issue | What to check |
| --- | --- |
| Build failed | Check the reported installation, typecheck, build, or startup error. Use Project History to retry the same plan. |
| Project needs verification | Run `npm ci --ignore-scripts`, `npm run typecheck`, and `npm run build`. |
| Records page cannot connect | Start local MongoDB or check the generated project's `MONGODB_URI`. |

### General

- **Reload**: `Ctrl+Shift+P` → "Developer: Reload Window"
- **View Logs**: View → Output → Select "CodeSentinel AI"
- **Node.js version**: Must be ≥ 18.0.0

---

## Requirements

- VS Code **1.85.0+**
- Node.js **18+**
- Gemini API key **or** Ollama running locally

---

## License

[MIT](LICENSE)

---

## Links

- 🐛 [Report Issues](https://github.com/PushpakGH/codesentinel-ai/issues)
- 📖 [GitHub Repository](https://github.com/PushpakGH/codesentinel-ai)
- 🏪 [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=PushpakBadgujar1.codesentinel-ai)
