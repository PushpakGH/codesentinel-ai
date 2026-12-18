/**
 * MCP Tool Handlers
 * Implements all MCP tools by delegating to existing agents and services
 */

const { logger } = require('../utils/logger');
const vscode = require('vscode');
const { validateToolInput } = require('./toolCatalog');
const { PLANNERS } = require('../builder/projectSpec');

/**
 * Main router for all tool calls
 */
async function handleToolCall(toolName, input, mcpServer, { signal, notify } = {}) {
  signal?.throwIfAborted();
  const params = validateToolInput(toolName, input ?? {});
  const progress = (phase, percent) => {
    const detail = { tool: toolName, phase, percent };
    mcpServer.emit('tool_progress', detail);
    notify?.(detail);
  };
  logger.info(`Handling tool call: ${toolName}`);
  return handlers[toolName](params, progress, signal);
}

async function handlePlanProject(params, progress, signal) {
  const { prompt, projectType = 'auto', planner = 'template' } = params || {};
  require('../builder/requirements').validateBrief(prompt);
  if (planner !== 'template' && !vscode.workspace.isTrusted) throw new Error('Trust the workspace before using the AI planner.');
  const { planProject, proposeWithConfiguredProvider } = require('../builder/projectSpec');
  const { describeBlueprint } = require('../builder/blueprintArtifacts');
  progress('Planning', 10);
  const repository = params.workspaceIndex === undefined ? undefined :
    await require('../builder/vscodeContext').previewContext(vscode.workspace.workspaceFolders?.[params.workspaceIndex], prompt,
      planner === 'template' ? 'the MCP client' : 'the MCP client and configured AI provider', signal);
  const plan = await planProject({ prompt, choice: projectType, title: 'Project blueprint', planner, signal,
    repository, access: params.access,
    propose: planner !== 'template' ? proposeWithConfiguredProvider : undefined });
  progress('Blueprint ready', 100);
  return { status: plan.scope.status === 'planned' ? 'planned' : 'needs-review', ...plan,
    ...(repository ? { repository } : {}), markdown: describeBlueprint(plan.spec, plan.scope) };
}

/**
 * Tool: generate_project
 * Uses the same approved build flow as the VS Code command.
 */
async function handleGenerateProject(params, progress, signal) {
  const { prompt, projectPath, projectType = 'auto', blueprint, planner } = params || {};
  if ((!blueprint && typeof prompt !== 'string') || typeof projectPath !== 'string' || typeof projectType !== 'string') {
    throw new Error('Provide a project description or blueprint, absolute destination, and supported project type.');
  }
  const savedSpec = blueprint && require('../builder/projectSpec').restoreSpec(blueprint);
  if (savedSpec && params.access !== undefined && params.access !== savedSpec.access) throw new Error('The blueprint and requested access mode disagree.');
  if (planner !== undefined && !PLANNERS.includes(planner)) throw new Error('Choose the local or AI blueprint planner.');
  if (savedSpec && projectType !== 'auto' && projectType !== savedSpec.stack) throw new Error('The blueprint and requested stack disagree.');
  const { runBuilder } = require('../builder/vscodeBuilder');
  return runBuilder({ prompt, projectPath, choice: projectType, ...(params.access ? { access: params.access } : {}),
    ...(planner ? { planner } : {}), ...(savedSpec ? { savedSpec } : {}) }, progress, signal);
}

/**
 * Tool: install_components
 */
async function handleInstallComponents(params, progress, signal) {
  const { registry, components, projectPath } = params || {};
  if (!vscode.workspace.isTrusted) throw new Error('Trust the workspace before installing components.');
  if (typeof registry !== 'string' || !Array.isArray(components) || !components.length || components.length > 25 ||
      components.some(name => typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/i.test(name)) || typeof projectPath !== 'string') {
    throw new Error('Provide a registry, up to 25 component names, and a project path.');
  }
  if (registry !== 'codesentinel') {
    const { getRegistry } = require('../registry/registryIndex');
    const upstream = getRegistry(registry);
    if (!upstream) throw new Error('Choose a specific registry from component discovery.');
    const { componentContext } = require('../registry/catalog');
    const details = await componentContext(registry, components);
    return { status: 'manual', success: false, registry, installed: [], available: details.components.map(item => item.name),
      projectBuilderComponents: details.components.filter(item => item.installation === 'project-builder').map(item => item.name),
      unknown: details.unknown, documentation: upstream.website,
      message: 'Project Builder includes compatible components selected in its blueprint. For an existing project, use the upstream installation instructions.' };
  }
  const { installBundled } = require('../registry/bundledComponents');
  const result = await installBundled(projectPath, components, async (directory, names) =>
    await vscode.window.showInformationMessage('Add bundled React components?', {
      modal: true, detail: directory + '\n' + names.join(', ')
    }, 'Add Components') === 'Add Components' && !signal?.aborted);
  progress(result.status, 100);
  return result;
}

/**
 * Tool: discover_components
 */
async function handleDiscoverComponents({ registry = 'all', category }) {
  const { listComponents, listAllComponents } = require('../registry/catalog');
  if (registry !== 'all') return listComponents(registry, category);
  const registries = await listAllComponents(category);
  return { registries, totalRegistries: Object.keys(registries).length, message: 'Component discovery complete for all registries' };
}

/**
 * Tool: review_code
 */
async function handleReviewCode(params, progress, signal) {
  const { code, language, fileName, mode = 'ai' } = params || {};
  if (typeof code !== 'string' || typeof language !== 'string' || !['local', 'ai'].includes(mode)) {
    throw new Error('Provide source code, a language, and a supported review mode.');
  }
  if (mode === 'ai' && !vscode.workspace.isTrusted) throw new Error('Trust the workspace before requesting an AI review.');
  const { analyzeEntries } = require('../review/vscodeReview');
  const { reviewSummary } = require('../review/report');
  const file = typeof fileName === 'string' ? fileName.slice(0, 200) : 'Source';
  progress('analyzing', 20);
  const report = await analyzeEntries([{ source: code, language, file }], { mode, title: 'Code review', signal });
  const status = report.sources[0].status;
  progress(status, 100);
  return { status, success: status === 'complete', summary: report.summary, issues: report.issues,
    sources: report.sources, riskScore: report.summary.riskScore, totalIssues: report.summary.totalIssues, message: reviewSummary(report) };
}

/**
 * Tool: fix_code
 */
async function handleFixCode(params, progress, signal) {
  const { code, issues = [], language } = params || {};
  if (typeof code !== 'string' || typeof language !== 'string' || !Array.isArray(issues)) {
    throw new Error('Provide source code, a language, and optional review findings.');
  }
  if (!vscode.workspace.isTrusted) throw new Error('Trust the workspace before requesting an AI fix.');
  const { proposeFix } = require('../review/fixEngine');
  progress('generating', 30);
  const result = await proposeFix({ source: code, start: 0, end: code.length, language }, { issues, signal });
  progress(result.status, 100);
  return { status: result.status, success: true, fixedCode: result.candidate || code, syntaxChecked: result.syntaxChecked ?? false };
}

/**
 * Tool: generate_tests
 */
async function handleGenerateTests(params, progress, signal) {
  const { code, framework = 'auto', language } = params;
  
  if (!code || !language) {
    throw new Error('Missing required parameters: code and language');
  }
  if (!vscode.workspace.isTrusted) throw new Error('Trust the workspace before requesting AI-generated tests.');

  logger.info(`Generating ${framework} tests for ${language} code...`);
  
  progress('analyzing', 30);

  try {
    const { generateTestsForCode } = require('../commands/testGenerator');
    
    const testCode = await generateTestsForCode(code, language, framework, { signal, allowFallback: false });
    
    progress('complete', 100);

    return {
      success: true,
      testCode: testCode,
      framework: framework,
      language: language,
      message: 'Test generation complete'
    };
    
  } catch (error) {
    logger.error('generate_tests failed:', error);
    throw new Error(`Test generation failed: ${error.message}`);
  }
}

/**
 * Tool: search_components
 * Semantic search for components driven by UniversalRegistry
 */
async function handleSearchComponents(params) {
  const { query, style_preference = 'neutral', builder_only = false, slot, registry } = params || {};

  if (typeof query !== 'string' || !query.trim() || query.length > 200) {
    throw new Error('Provide a component search of up to 200 characters.');
  }

  logger.info(`Searching components: "${query}" (style: ${style_preference})`);

  try {
    const { UniversalRegistry, getRegistry } = require('../registry/registryIndex');
    
    const { searchDesignBlocks, searchDesignReferences, slots } = require('../registry/designBlocks');
    if (slot !== undefined && !slots.includes(slot)) throw new Error('Choose a valid builder component slot.');
    const builderMatches = searchDesignBlocks(query, { style: style_preference, slot, registry });
    const external = builder_only || slot ? [] : await UniversalRegistry.findBestMatch(query, style_preference);
    const references = builder_only || slot ? [] : searchDesignReferences(query, style_preference);
    const { listBundled } = require('../registry/bundledComponents');
    const term = query.toLowerCase().trim();
    const bundled = builder_only || slot || (registry && registry !== 'codesentinel') ? [] :
      listBundled().components.filter(item => item.name === term).map(item => ({ ...item, registry: 'codesentinel', score: 1 }));
    const matches = new Map();
    for (const item of [...bundled, ...builderMatches, ...references, ...external]) {
      if (registry && item.registry !== registry) continue;
      const id = `${item.registry}/${item.upstreamName || item.name}`;
      if (!matches.has(id)) matches.set(id, item);
    }
    const results = [...matches.values()];
    
    // Limit results to top 10 to keep context manageable
    const topResults = results.slice(0, 10).map(r => ({
      name: r.name,
      registry: r.registry,
      score: r.score.toFixed(2),
      description: r.description,
      tags: r.tags,
      useCase: r.useCase,
      ...(r.slot ? { slot: r.slot, contract: r.contract, matched: r.matched, columns: r.columns,
        ...(!r.contract.automatic ? { blueprintId: r.name } : {}) } : {}),
      ...(r.upstreamName ? { upstreamName: r.upstreamName, dependency: r.dependency } : {}),
      ...(r.url || getRegistry(r.registry)?.website ? { url: r.url || getRegistry(r.registry).website } : {}),
      ...(r.license ? { license: r.license } : {}),
      installation: r.installation || 'review-upstream'
    }));

    return {
      success: true,
      query,
      style_preference,
      total_found: results.length,
      top_matches: topResults,
      message: `Found ${results.length} components matching "${query}"`
    };

  } catch (error) {
    logger.error('search_components failed:', error);
    throw new Error(`Component search failed: ${error.message}`);
  }
}

async function handleWorkspaceReview({ workspaceIndex = 0 }, progress, signal) {
  const folder = vscode.workspace.workspaceFolders?.[workspaceIndex];
  if (!vscode.workspace.isTrusted || folder?.uri.scheme !== 'file') throw new Error('Choose a trusted local workspace folder.');
  const { reviewWorkspace } = require('../review/workspaceReview');
  const report = await reviewWorkspace(folder.uri.fsPath, { signal, onFile: (_, index, total) => {
    if (index % 10 === 0) progress('Checking local modules', Math.floor(index * 100 / total));
  } });
  progress('Analysis complete', 100);
  const { summary, dependencies } = report;
  const partial = summary.limited || summary.partial || summary.skipped || !summary.reviewed;
  return { status: partial ? 'partial' : 'complete', summary: { ...summary, folderPath: undefined }, dependencies,
    omitted: Math.max(0, report.issues.length - 50),
    issues: report.issues.slice(0, 50).map(({ file, line, type, code, title, severity }) =>
      ({ file, line, type, severity, title: type === 'syntax' ? `Syntax error TS${code}` : title })) };
}

const handlers = {
  prepare_source: ({ prompt, bundle, projectPath }, progress, signal) =>
    require('../delivery/vscodeSource').reviewSource(prompt, bundle, projectPath, signal),
  scope_change: ({ prompt }) => require('../delivery/operations').scopeChange(prompt),
  inspect_project: async ({ workspaceIndex = 0, query }, progress, signal) => {
    const folder = vscode.workspace.workspaceFolders?.[workspaceIndex];
    if (!vscode.workspace.isTrusted || folder?.uri.scheme !== 'file') throw new Error('Choose a trusted local workspace folder.');
    const result = await require('../delivery/operations').readOperation('inspect_project', { query }, folder.uri.fsPath, signal);
    const action = 'Share Paths and Hashes';
    const preview = await vscode.workspace.openTextDocument({ language: 'json', content: JSON.stringify(result, null, 2) });
    await vscode.window.showTextDocument(preview, { preview: true });
    if (await vscode.window.showInformationMessage('Share this project map with the MCP client?', action) !== action) {
      throw new Error('Project map sharing was cancelled.');
    }
    signal?.throwIfAborted();
    return result;
  },
  review_workspace: handleWorkspaceReview,
  plan_project: handlePlanProject,
  generate_project: handleGenerateProject,
  install_components: handleInstallComponents,
  discover_components: handleDiscoverComponents,
  review_code: handleReviewCode,
  fix_code: handleFixCode,
  generate_tests: handleGenerateTests,
  search_components: handleSearchComponents,
  get_component_context: async ({ registry, components }) => {
    const result = await require('../registry/catalog').componentContext(registry, components);
    const { componentExample } = require('../builder/blueprintContext');
    return { ...result, components: result.components.map(item => item.installation === 'project-builder'
      ? { ...item, example: componentExample(item.name) } : item) };
  }
};

module.exports = { handleToolCall };
