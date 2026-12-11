/**
 * MCP Tool Handlers
 * Implements all MCP tools by delegating to existing agents and services
 */

const { logger } = require('../utils/logger');
const vscode = require('vscode');

/**
 * Main router for all tool calls
 */
async function handleToolCall(toolName, params, mcpServer) {
  logger.info(`Handling tool call: ${toolName}`);
  
  switch (toolName) {
    case 'plan_project':
      return await handlePlanProject(params);
    case 'generate_project':
      return await handleGenerateProject(params, mcpServer);
      
    case 'install_components':
      return await handleInstallComponents(params, mcpServer);
      
    case 'discover_components':
      return await handleDiscoverComponents(params, mcpServer);
      
    case 'review_code':
      return await handleReviewCode(params, mcpServer);
      
    case 'fix_code':
      return await handleFixCode(params, mcpServer);
      
    case 'generate_tests':
      return await handleGenerateTests(params, mcpServer);

    case 'search_components':
      return await handleSearchComponents(params, mcpServer);
      
    default:
      throw new Error(`Unknown tool: ${toolName}`);
  }
}

async function handlePlanProject(params) {
  const { prompt, projectType = 'auto', planner = 'template' } = params || {};
  if (!['template', 'ai'].includes(planner)) throw new Error('Choose the local or AI blueprint planner.');
  if (planner === 'ai' && !require('vscode').workspace.isTrusted) throw new Error('Trust the workspace before using the AI planner.');
  const { planProject, proposeWithConfiguredProvider } = require('../builder/projectSpec');
  const { describeBlueprint } = require('../builder/blueprintArtifacts');
  const plan = await planProject({ prompt, choice: projectType, title: 'Project blueprint',
    propose: planner === 'ai' ? proposeWithConfiguredProvider : undefined });
  return { status: 'planned', ...plan, markdown: describeBlueprint(plan.spec) };
}

/**
 * Tool: generate_project
 * Delegates to existing ProjectBuilderAgent
 */
async function handleGenerateProject(params, mcpServer) {
  const { prompt, projectPath, projectType = 'auto', blueprint, planner } = params || {};
  if ((!blueprint && typeof prompt !== 'string') || typeof projectPath !== 'string' || typeof projectType !== 'string') {
    throw new Error('Provide a project description or blueprint, absolute destination, and supported project type.');
  }
  const savedSpec = blueprint && require('../builder/projectSpec').restoreSpec(blueprint);
  if (planner !== undefined && !['template', 'ai'].includes(planner)) throw new Error('Choose the local or AI blueprint planner.');
  if (savedSpec && projectType !== 'auto' && projectType !== savedSpec.stack) throw new Error('The blueprint and requested stack disagree.');
  const { runBuilder } = require('../builder/vscodeBuilder');
  return await runBuilder({ prompt, projectPath, choice: projectType, ...(planner ? { planner } : {}), ...(savedSpec ? { savedSpec } : {}) }, (phase, percent) => {
    mcpServer.emit('tool_progress', { tool: 'generate_project', phase, percent });
  });
}

/**
 * Tool: install_components
 */
async function handleInstallComponents(params, mcpServer) {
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
    const { getComponentDetails } = require('../registry/registryTools');
    const details = await getComponentDetails(registry, components);
    return { status: 'manual', success: false, registry, installed: [], available: details.details.filter(item => item.found).map(item => item.name),
      unknown: details.details.filter(item => !item.found).map(item => item.name), documentation: upstream.website,
      message: 'Review the upstream registry and its project-specific installation instructions. Automatic installation is available for bundled CodeSentinel components.' };
  }
  const { installBundled } = require('../registry/bundledComponents');
  const result = await installBundled(projectPath, components, async (directory, names) =>
    await vscode.window.showInformationMessage('Add bundled React components?', {
      modal: true, detail: directory + '\n' + names.join(', ')
    }, 'Add Components') === 'Add Components');
  mcpServer.emit('tool_progress', { tool: 'install_components', phase: result.status, percent: 100 });
  return result;
}

/**
 * Tool: discover_components
 */
async function handleDiscoverComponents(params) {
  const { registry = 'all', category } = params || {};
  const { listBundled } = require('../registry/bundledComponents');
  const { searchDesignBlocks } = require('../registry/designBlocks');
  const bundled = listBundled(category);
  const designs = searchDesignBlocks('', { slot: category, limit: 100 });
  const local = { ...bundled, totalComponents: bundled.totalComponents + designs.length, components: [...bundled.components, ...designs] };
  if (registry === 'codesentinel') return local;
  
  logger.info(`Discovering components from registry: ${registry}`);
  
  try {
    const registryTools = require('../registry/registryTools');
    const { AVAILABLE_REGISTRIES } = require('../registry/registryIndex');
    
    if (registry === 'all') {
      // Fetch from all registries
      const allComponents = { codesentinel: local };
      
      for (const reg of AVAILABLE_REGISTRIES) {
        if (!reg.supported) continue;
        
        try {
          const result = await registryTools.listComponents(reg.id, category);
          allComponents[reg.id] = result;
        } catch (error) {
          logger.warn(`Failed to fetch ${reg.id}:`, error.message);
          allComponents[reg.id] = { error: error.message };
        }
      }
      
      return {
        registries: allComponents,
        totalRegistries: Object.keys(allComponents).length,
        message: 'Component discovery complete for all registries'
      };
      
    } else {
      // Fetch from specific registry
      const result = await registryTools.listComponents(registry, category);
      
      return {
        registry: registry,
        totalComponents: result.totalComponents || 0,
        categories: result.categories || [],
        components: result.components || [],
        message: `Found ${result.totalComponents || 0} components in ${registry}`
      };
    }
    
  } catch (error) {
    logger.error('discover_components failed:', error);
    throw new Error(`Component discovery failed: ${error.message}`);
  }
}

/**
 * Tool: review_code
 */
async function handleReviewCode(params, mcpServer) {
  const { code, language, fileName, mode = 'ai' } = params || {};
  if (typeof code !== 'string' || typeof language !== 'string' || !['local', 'ai'].includes(mode)) {
    throw new Error('Provide source code, a language, and a supported review mode.');
  }
  if (mode === 'ai' && !vscode.workspace.isTrusted) throw new Error('Trust the workspace before requesting an AI review.');
  const { analyzeEntries } = require('../review/vscodeReview');
  const { reviewSummary } = require('../review/report');
  const file = typeof fileName === 'string' ? fileName.slice(0, 200) : 'Source';
  mcpServer.emit('tool_progress', { tool: 'review_code', phase: 'analyzing', percent: 20 });
  const report = await analyzeEntries([{ source: code, language, file }], { mode, title: 'Code review' });
  const status = report.sources[0].status;
  mcpServer.emit('tool_progress', { tool: 'review_code', phase: status, percent: 100 });
  return { status, success: status === 'complete', summary: report.summary, issues: report.issues,
    sources: report.sources, riskScore: report.summary.riskScore, totalIssues: report.summary.totalIssues, message: reviewSummary(report) };
}

/**
 * Tool: fix_code
 */
async function handleFixCode(params, mcpServer) {
  const { code, issues = [], language } = params || {};
  if (typeof code !== 'string' || typeof language !== 'string' || !Array.isArray(issues)) {
    throw new Error('Provide source code, a language, and optional review findings.');
  }
  if (!vscode.workspace.isTrusted) throw new Error('Trust the workspace before requesting an AI fix.');
  const { proposeFix } = require('../review/fixEngine');
  mcpServer.emit('tool_progress', { tool: 'fix_code', phase: 'generating', percent: 30 });
  const result = await proposeFix({ source: code, start: 0, end: code.length, language }, { issues });
  mcpServer.emit('tool_progress', { tool: 'fix_code', phase: result.status, percent: 100 });
  return { status: result.status, success: true, fixedCode: result.candidate || code, syntaxChecked: result.syntaxChecked ?? false };
}

/**
 * Tool: generate_tests
 */
async function handleGenerateTests(params, mcpServer) {
  const { code, framework = 'auto', language } = params;
  
  if (!code || !language) {
    throw new Error('Missing required parameters: code and language');
  }

  logger.info(`Generating ${framework} tests for ${language} code...`);
  
  mcpServer.emit('tool_progress', {
    tool: 'generate_tests',
    phase: 'analyzing',
    percent: 30
  });

  try {
    const { generateTestsForCode } = require('../commands/testGenerator');
    
    const testCode = await generateTestsForCode(code, language, framework);
    
    mcpServer.emit('tool_progress', {
      tool: 'generate_tests',
      phase: 'complete',
      percent: 100
    });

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
  const { query, style_preference = 'neutral', builder_only = false, slot } = params || {};

  if (typeof query !== 'string' || !query.trim() || query.length > 200) {
    throw new Error('Provide a component search of up to 200 characters.');
  }

  logger.info(`Searching components: "${query}" (style: ${style_preference})`);

  try {
    const { UniversalRegistry } = require('../registry/registryIndex');
    
    const { searchDesignBlocks, searchDesignReferences, slots } = require('../registry/designBlocks');
    if (slot !== undefined && !slots.includes(slot)) throw new Error('Choose a valid builder component slot.');
    const builderMatches = searchDesignBlocks(query, { style: style_preference, slot });
    const external = builder_only || slot ? [] : await UniversalRegistry.findBestMatch(query, style_preference);
    const references = builder_only || slot ? [] : searchDesignReferences(query, style_preference);
    const { listBundled } = require('../registry/bundledComponents');
    const term = query.toLowerCase().trim();
    const bundled = builder_only || slot ? [] :
      listBundled().components.filter(item => item.name === term).map(item => ({ ...item, registry: 'codesentinel', score: 1 }));
    const matches = new Map();
    for (const item of [...bundled, ...builderMatches, ...references, ...external]) {
      const id = `${item.registry}/${item.name}`;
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
      ...(r.slot ? { slot: r.slot, columns: r.columns } : {}),
      ...(r.url ? { url: r.url } : {}),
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

module.exports = {
  handleToolCall,
  handleGenerateProject,
  handleInstallComponents,
  handleDiscoverComponents,
  handleReviewCode,
  handleFixCode,
  handleGenerateTests,
  handleSearchComponents
};
