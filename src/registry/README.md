# Project Builder component registry

The active builder uses the same allowlist for AI planning, Design Review and MCP. Discovery alone does not permit package installation. The model supplies a blueprint with IDs, content and internal links. Only the checked-in templates choose imports, package versions and file paths.

## How to choose components

Use `discover_components` to browse snapshots or `search_components` with `builder_only: true` to search components the builder can render. Filter by `registry` or `slot` to narrow results. For example, `{"query":"tabs","registry":"base-ui","builder_only":true}` returns `base-ui-tabs`. Pass either `tabs` or `base-ui-tabs` to `get_component_context` with that registry.

| Blueprint ID | Section | Implementation |
| --- | --- | --- |
| `base-ui-tabs` | composition | [Base UI Tabs](https://base-ui.com/react/components/tabs) with at least two panels |
| `shadcn-accordion` | faq | A [shadcn-style accordion](https://ui.shadcn.com/docs/components/radix/accordion) built with Radix primitives and project styles |
| `daisyui-card` | features | [daisyUI Card](https://daisyui.com/components/card/) with responsive columns |
| `daisyui-steps` | steps | [daisyUI Steps](https://daisyui.com/components/steps/) with numbered tasks |

These work alongside CodeSentinel blocks. Entries marked `review-upstream` are references for manual use. The separate `install_components` tool only copies bundled components into existing projects with approval.

The VS Code design preview approximates the selected layout without loading scripts. The generated app imports the approved renderers. Check `docs/blueprint.md` for page choices and the scaffold evidence in `docs/build-report.json` for source links, files and package pins.

## Adding a renderer

1. Check the upstream license and API. Update the snapshot in `data/` and the metadata in `registryIndex.js`. Counts describe the embedded snapshot.
2. Register the slot, library, upstream name, documentation, renderer entry and dependency in `designBlocks.js`. Add the renderer to `src/builder/templates/shared/` and update the script-free preview and token styles.
3. Pin the dependency in the Next.js, Vite and MERN web starter manifests and regenerate their npm locks. Generation removes unselected direct dependencies from the app manifest and matching lock root. The lock can retain unused package metadata.
4. Test upstream-name resolution, approval changes and rendering. Run `npm test -- --runInBand` and `npm run test:builder:smoke`. The smoke suite uses Playwright, Chromium and local MongoDB. Set `BUILDER_PLAYWRIGHT` and `BUILDER_CHROMIUM` for non-default installations. The isolated database checks require `mongod` on PATH.
