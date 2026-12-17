# Project Builder implementation notes

Read [the handoff](../HANDOFF.md) for current priorities and [the original audit](project-builder-improvement-plan.md) for historical decisions.

## Build from an existing repository

Open the reference folder in a trusted VS Code window. Run **CodeSentinel: Build Project**, describe the product, choose a stack and planner, then select a new destination and folder name. In **Project context**, choose the reference folder. Inspect the read-only JSON preview before choosing **Use locally** or **Share this context**. Closing the preview or declining ends planning. The default description-only option skips indexing. The builder always writes a new project.

A minimal reference file for testing is shown below. Save it as `contracts.ts` in the reference workspace.

```ts
export interface Client { name: string }
export type Project = {
  name: string
  clientId: string
  phase: 'Brief' | 'Design' | 'Delivered'
  estimate: number
}
export interface Milestone {
  name: string
  projectId: string
  deadline: Date
  approved: boolean
}
```

Try “Build a MERN studio for clients, projects and milestones with tabs, daisyUI Steps and an FAQ.” Choose **Local blueprint** for zero model calls. Review the three collection routes, fields and relationships before approval. Select **Build and Test MongoDB** to verify writes in a disposable local database. Start a separate development database when using the generated app.

## How the planner obtains context

1. [The workspace adapter](../../src/builder/vscodeContext.js) selects a trusted local workspace. MCP callers can supply a zero-based `workspaceIndex` to `plan_project`. The approval identifies the MCP client and any provider that will receive the context. Pass the returned `spec` as `blueprint` to `generate_project` to reuse the plan without another request.
2. [The indexer](../../src/builder/repositoryContext.js) reads saved JS and TS, hashes content and caches structural metadata for up to 1,000 distinct language and content pairs in memory. It scans again per invocation and reuses unchanged parses. Edits and deletions take effect on the next invocation. There is no background watcher, persistent database, embedding service or model dependency.
3. The scan uses the review engine's file boundaries, parser and local import resolution. Limits are 20,000 directory entries, 1,000 candidate sources, 256 KiB per file and 16 MiB overall. It skips hidden and output directories, symlinks, fixtures, test files, declarations, unreadable files and sources that match credential heuristics. It does not enforce arbitrary Git ignore rules. Review the preview because identifiers, filenames and enum labels can be sensitive.
4. Query words rank filenames and exported symbols. Direct import neighbors receive a smaller score. The preview includes at most six matching paths, eight exports per path, known framework and library hints and up to five inferred collection definitions. The entire context is capped at 6,000 characters. Source bodies, executable commands and absolute paths are excluded.
5. [Planning](../../src/builder/projectSpec.js) honors explicit stack selection first. With automatic selection, explicit framework names take priority over detected imports. Matching exported TypeScript interfaces and object type aliases seed database forms and APIs. Required primitive fields, dates and short string unions map to supported inputs. A string field such as `clientId` maps to a required relation when `Client` is unambiguous. A record must have a text label field. Optional fields, inheritance, nested types and unresolved or cyclic relationships can prevent inference. Inspect the preview if a requested model is absent.
6. An AI plan that drops or changes inferred contract fields is rejected. AI repair may ask for one correction if that planner was selected. If planning still fails, the local blueprint is shown for review. Explicit edits during approval are validated separately. Saved blueprints bypass retrieval and planning. The report stores counts for repository context, while the generated app necessarily contains approved field names and labels.

## How a failing build is handled

[Build orchestration](../../src/builder/buildProject.js) operates in a fresh temporary directory. [Repair](../../src/builder/buildRepair.js) runs locally and only considers generated source files in the scaffold manifest. It does not run model commands or change tests, package versions, configuration or validation thresholds.

| Failure | Permitted action | Required evidence |
| --- | --- | --- |
| Wrong casing or path of a relative import | Resolve a single compatible generated module with the same basename and replace that import literal | Reparse the entire staged project |
| One compiler error TS2304 | Extend an existing named import when one directly imported local module declares the missing export | Repeat source analysis and the actual typecheck |
| Other compiler errors, ambiguous paths, invalid syntax, install, contract, bundling, startup or database failures | Stop and retain diagnosis where available | No completed destination folder |

Only one repair is allowed per eligible stage. A second failure in that stage ends the build. The report retains the failed attempt, repair kind, relative file, target, before and after hashes, and the retry result. Inspect the final status and check order. A successful edit alone cannot mark a project verified. With installation disabled the maximum status is `prepared`.

## Verification

- [Context tests](../../tests/repositoryContext.test.js) cover retrieval, cache invalidation, contract preservation, credential filtering and MCP approval.
- [Repair tests](../../tests/buildRepair.test.js) cover import casing, stale writes, cancellation, uncertainty, bounded retries and failure cleanup.
- [Browser suite](../../tests/smokeProjectBuilder.cjs) builds five applications. It injects a missing import into the generated studio API, invokes the real compiler and verifies the corrected build. It uses a deterministic blueprint callback, a real browser and a real MongoDB instance. It checks links across three collections after restarting the API. Browser layout assertions cover the overview and saved data views at 390, 768 and 1440 pixels.
- [VS Code host smoke](../../tests/vscodeExtensionSmoke.cjs) exercises the packaged extension in an isolated test workspace. The preview approval callback is automated. It does not test a human clicking the picker or a live AI provider.
