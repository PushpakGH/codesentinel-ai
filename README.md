

# CodeSentinel AI – Multi‑Agent Code Review for VS Code

CodeSentinel AI is a **production-grade code review assistant** for VS Code that combines multi‑agent analysis, security scanning, smart auto‑fix, and an integrated AI chat interface. Designed for real-world teams, it supports both **cloud (Gemini)** and **local (Ollama)** models with BYOK security.

***

## Key Features

### Code review

- **Review Code** reviews the selection or the active file. The editor, chat, folder, and MCP reviews share the same engine. AI findings must cite text from the reported source line. Reports identify partial coverage and skipped sources.
- **Run Local Syntax Review** checks a complete JavaScript or TypeScript file through the local parser. It uses zero model requests.
- **Review Staged Changes** is available in Source Control and the Command Palette. Choose local or AI review. The command reads the Git index and reports findings on staged additions and replacements. Staged deletions, unrelated working-tree edits, and unsupported files are outside its scope.
- An AI review uses one request per file. Editor and chat reviews can make one optional verification request when a finding falls below the configured confidence threshold. Batch reviews are limited to 20 files. MCP `review_code` supports `mode: "local"` and returns coverage alongside findings.

### 🚀 **Project Builder** ⭐ NEW in v1.0.9
- **Natural Language Projects**: Describe your project, get a complete codebase
- **Component Discovery**: Automatically finds and uses 125+ pre-built components
- **Multi-Step Planning**: AI creates plan → You approve → AI builds project
- **5 Component Libraries**: shadcn/ui, daisyUI, Magic UI, Aceternity, Motion Primitives
- **Smart Installation**: Auto-runs `npx shadcn add` and `npm install`
- **Security First**: Path traversal prevention, dangerous command blocking
- **File Generation**: Creates pages, routing, configuration files

### Fix previews

Use **CodeSentinel: Preview Smart Fix** to review the active file or selection, generate a replacement, and open a read-only diff. Apply the fix from the confirmation prompt. The editor preserves the original document, version, and selected range for the entire operation. If the source changes, generate a new preview. A JavaScript or TypeScript fix must pass a syntax comparison against the original file. Folder fixes reuse findings and preview each selected file separately. The regular **Apply AI Fix** command also opens a diff by default. MCP `fix_code` returns a proposed replacement for the caller to review.

### 💬 AI Chat (Side Panel + Pop‑Out)  
- Persistent **side panel chat** anchored in the activity bar.  
- Natural language commands like: `review test.js`, `review current file`, `explain this function`.  
- Full **webview chat panel** for deep debugging sessions.  
- Configurable **chat history limit** (e.g., 10–200 messages) for tuning context vs performance.

### 🧠 Conversation Memory  
- Remembers recent messages to provide contextual answers.  
- History window size is configurable via settings (ideal for balancing latency and token usage).

### 🎯 Git Commit Message Generator  
- Analyzes **staged changes** and proposes **conventional commit** messages.  
- Infers scope from changed files (e.g., `auth`, `api`, `ui`).  
- Prefills the Source Control input box and can generate an optional detailed body.

### 📁 Folder & Workspace Review  
- Recursively reviews folders or entire workspaces.  
- Produces risk‑sorted summaries of files and issues.  
- Integrates with a tree view and webview for structured navigation of findings.

### 🔐 Security & BYOK  
- **Bring Your Own Key (BYOK)** for Gemini; keys are stored in the OS keychain.  
- Full **offline mode** with Ollama: code never leaves your machine.  
- Optional defensive security checks and a bounded second pass.

***

## Quick Start

1. Install **CodeSentinel AI** from the VS Code Marketplace.  
2. Open a project folder managed by Git (recommended for commit features).  
3. Use one of the entry points:

- **Code Review**  
  - Select code → Right‑click → **CodeSentinel: Review Code**
- **Smart Fix**  
  - Select code → Right‑click → **CodeSentinel: Preview Smart Fix**
- **Chat**  
  - Click the **CodeSentinel AI** icon in the activity bar → start chatting  
  - Or run: `CodeSentinel: Open AI Chat` from the Command Palette  
- **Commit Message**  
  - Stage changes → run: `CodeSentinel: Generate Commit Message`

***

## Model Setup

### Option A – Gemini (Cloud)

1. Create a free API key:  
   https://aistudio.google.com/app/apikey  
2. In VS Code:  
   - Open **Settings** → search for `CodeSentinel`.  
   - Either:  
     - Run: **CodeSentinel: Configure API Key (Secure)** (recommended, uses secure storage), or
     - Set `codeSentinel.apiKey` directly (legacy, will be migrated to secure storage).  
3. Set provider (if needed):  
   - `codeSentinel.modelProvider = "gemini"` or `"auto"`.

### Option B – Ollama (Local / Offline)

1. Install Ollama:  
   https://ollama.ai  
2. Pull a recommended model (example):  
   ```bash
   ollama pull deepseek-r1:7b
   ```
3. In VS Code Settings:  
   - `codeSentinel.modelProvider = "ollama"` or `"auto"`  
   - Optionally adjust:  
     - `codeSentinel.ollamaModel` (e.g., `deepseek-r1:7b`, `qwen2.5:7b`)  
     - `codeSentinel.ollamaBaseUrl` (default: `http://localhost:11434`)

***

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

## Commands

All commands are available via the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`):

- **CodeSentinel: Review Code**
  Review the active file or selection with source evidence.

- **CodeSentinel: Preview Smart Fix**
  Analyze and generate fixes for the selected code.

- **CodeSentinel: Smart Fix Entire Folder**  
  Run smart fixes across an entire folder (use with care).

- **CodeSentinel: Review Folder**  
  Recursively review a specific folder.

- **CodeSentinel: Review Workspace**  
  Analyze the whole workspace.

- **CodeSentinel: Open AI Chat**  
  Open the chat webview (also available from the side panel).

- **CodeSentinel: Generate Commit Message**  
  Generate an AI‑powered conventional commit message from staged changes.

- **CodeSentinel: Configure API Key (Secure)**
  Securely store the API key for the selected provider.

- **CodeSentinel: Delete API Key**  
  Remove the stored key from secure storage.

- **CodeSentinel: Toggle Debug Mode**  
  Enable verbose logging and reasoning traces (useful for demos / debugging).

  | **`CodeSentinel: Build Project`** | - | **Build complete project from description**  NEW |
### 🚀 Building a Complete Project

The Project Builder creates full-stack applications from natural language descriptions.

**Local blueprint** spends zero API credits. **AI blueprint and design** sends one planning request to the configured provider. The planner gets component recommendations ranked by the project description and chooses blocks for each page. It can also compose new sections from nested groups, copy, disclosures, internal links, and live MongoDB counts. Design choices include palette, custom accent, typography, spacing, navigation, corner radius, and motion. A failed or invalid response presents a clearly labeled local blueprint.

At approval, choose **Review Design** to see a visual preview and change the page, hero, section components, grid columns, records layout, or theme before writing files. If you chose AI planning, **Ask AI to revise the design** sends one separate request using your feedback and preserves the project’s routes and data schema. **Review Blueprint** lets you edit the full validated plan. `codeSentinel.projectBuilderUseAI` sets the preferred planning mode.

MCP `plan_project` defaults to a local blueprint and accepts `planner: "ai"` for the configured provider. Pass its `spec` to `generate_project` as `blueprint` to build that plan after VS Code approval. Use `search_components` with `builder_only: true` to search the build-ready blocks. The shared catalog is available at `codesentinel://builder/component-catalog`, with design guidance and vetted upstream references. Bundled blocks ship with the generated app. External catalog entries provide source and setup references for separate installation.

**AI blueprint with repair** adds at most one request after an invalid or incomplete model response. The builder uses validator feedback, retains a valid initial plan if correction fails, and asks for approval before writing files. `docs/build-report.json` records the approved plan fingerprint, planning requests, and the checks that passed or were skipped. Failed attempts keep their last report in Project History. Build verification checks direct routes, built JavaScript, and API responses without writing to the configured MongoDB.

MCP also supports `planner: "ai-repair"` and `get_component_context` for up to eight exact catalog items. Results provide structured JSON and progress notifications. The active trusted project exposes its latest evidence through `codesentinel://project/build-report`.

**Example Workflow:**

1. **Start Command**
trl+Shift+P → CodeSentinel: Build Project



2. **Describe Your Project**
"Build me a dashboard with user management and charts"



3. **Name Your Project**
my-dashboard



4. **Review AI Plan**
- AI generates detailed plan with pages, components, tech stack
- Plan shown in editor for your approval
- Click "Yes, Build It!" to proceed

5. **Watch It Build**
- Discovers 125+ available components
- Installs required dependencies
- Generates all files (pages, routing, config)
- Runs npm install automatically

6. **Open Your Project**
- Success message with "Open Project" button
- Ready-to-run codebase

**Example Prompts:**
- ✅ "Create a landing page with hero section, features, and pricing table"
- ✅ "Build an e-commerce product catalog with filters and shopping cart"
- ✅ "Make a todo app with drag-and-drop and local storage"
- ✅ "Dashboard with user authentication and data tables"
- ✅ "Portfolio website with animated sections"

**Supported Component Libraries:**
- **shadcn/ui** (65 components) - Forms, navigation, data display
- **daisyUI** (65 components) - Tailwind CSS utility components
- **Magic UI** (30 components) - Animated effects and backgrounds
- **Aceternity UI** (40 components) - Hero sections, 3D cards, parallax
- **Motion Primitives** (50 components) - Framer Motion animations

**What Gets Generated:**
- ✅ Complete folder structure
- ✅ Page components with routing
- ✅ Component imports and usage
- ✅ Tailwind CSS styling
- ✅ package.json with dependencies
- ✅ Configuration files (tailwind.config.js, etc.)

***
| Command | Shortcut | Description |
|---------|----------|-------------|
| `CodeSentinel: Review Code` | - | Multi-agent code review |
| `CodeSentinel: Smart Auto-Fix` | - | Analyze + Fix all issues |
| `CodeSentinel: Generate Snippet` | `Ctrl+Shift+G` | Generate code from description |
| `CodeSentinel: Generate Documentation` | `Ctrl+Shift+D` | Generate docs for selected code |
| `CodeSentinel: Generate Tests` | `Ctrl+Shift+T` | Generate unit tests |
| **`CodeSentinel: Build Project`** | - | **Build complete project from description** ⭐ NEW |
| `CodeSentinel: Open AI Chat` | - | Chat with AI assistant |
| `CodeSentinel: Generate Commit Message` | - | AI commit messages |

## Configuration Highlights

You can configure CodeSentinel AI via **Settings → Extensions → CodeSentinel AI** or by editing `settings.json`:

```jsonc
{
  // Model selection
  "codeSentinel.modelProvider": "auto",          // "gemini" | "ollama" | "auto" | "openrouter" | "xkiro" | "openai-compatible"
  "codeSentinel.geminiModel": "gemini-2.0-flash-exp",
  "codeSentinel.ollamaModel": "deepseek-r1:7b",
  "codeSentinel.ollamaBaseUrl": "http://localhost:11434",

  // Chat behavior
  "codeSentinel.chatHistoryLimit": 50,           // 10–200, controls context window
  "codeSentinel.enableStreaming": true,          // Streaming responses where supported

  // Agents & analysis
  "codeSentinel.enableSecurityAgent": true,
  "codeSentinel.enableValidatorAgent": true,
  "codeSentinel.confidenceThreshold": 85,        // Self-correction trigger

  // Auto-fix behavior
  "codeSentinel.enableAutoFix": true,
  "codeSentinel.applyFixesDirectly": false,      // true = apply without confirmation

  // Display mode
  "codeSentinel.displayMode": "webview",         // "webview" | "markdown"

  // Diagnostics & debug
  "codeSentinel.debugMode": false
}
```

***
## 🔧 Configuration Project Builder

### Project Builder Settings

{
"codeSentinel.autoInstallDependencies": true // Auto-run npm install after build
}

## 🐛 Troubleshooting

### Project Builder Issues

**Problem**: Components not installing  
**Solution**: 
1. Make sure you have Node.js installed
2. Try running `npx shadcn@latest init` manually in your project
3. Check logs: `CodeSentinel: Show Logs`

**Problem**: npm install fails  
**Solution**: 
1. Check your internet connection
2. Delete `node_modules` and `package-lock.json`
3. Run `npm install` manually

**Problem**: Plan not showing  
**Solution**: 
1. Check if you have a workspace folder open
2. Ensure your API key is configured
3. View logs for detailed error messages

**Problem**: Extension not activating  
**Solution**:
1. Reload VS Code: `Ctrl+Shift+P` → "Developer: Reload Window"
2. Check Output panel: View → Output → Select "CodeSentinel"
3. Verify Node.js version: `node --version` (should be >=18.0.0)

### General Issues

Run `CodeSentinel: Show Logs` to see detailed error messages.


### Code Review Settings

{
"codeSentinel.modelProvider": "auto",
"codeSentinel.geminiModel": "gemini-2.0-flash-exp",
"codeSentinel.debugMode": false
}


## Upcoming Features

Planned for future releases:

- **Code Snippet Generator**  
  - Generate boilerplate for common patterns (routes, services, components).  

- **Test Case Generator**  
  - Auto‑generate unit test skeletons based on function signatures.  

- **Documentation Generator**  
  - Create docstrings / JSDoc and inline documentation from code.  

- **Refactoring Suggestions**  
  - Detect code smells and propose refactorings (extraction, decomposition, etc.).  

- **Performance Analyzer**  
  - Identify hot paths, inefficient loops, and expensive operations.  

- **Dependency Checker**  
  - Detect outdated or vulnerable dependencies and suggest upgrades.

***

## Requirements

- VS Code **1.85.0+**  
- Node.js **18+** (for local development)  
- Either:  
  - Gemini API key (for cloud mode), or  
  - Ollama installed and running (for local mode).

***

## License

This project is licensed under the **MIT License**.