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
  const { prompt, projectType = 'auto' } = params || {};
  const { planProject } = require('../builder/projectSpec');
  const { describeBlueprint } = require('../builder/blueprintArtifacts');
  const { spec } = await planProject({ prompt, choice: projectType, title: 'Project blueprint' });
  return { status: 'planned', source: 'template', spec, markdown: describeBlueprint(spec) };
}

/**
 * Tool: generate_project
 * Delegates to existing ProjectBuilderAgent
 */
async function handleGenerateProject(params, mcpServer) {
  const { prompt, projectPath, projectType = 'auto', blueprint } = params || {};
  if ((!blueprint && typeof prompt !== 'string') || typeof projectPath !== 'string' || typeof projectType !== 'string') {
    throw new Error('Provide a project description or blueprint, absolute destination, and supported project type.');
  }
  const savedSpec = blueprint && require('../builder/projectSpec').restoreSpec(blueprint);
  if (savedSpec && projectType !== 'auto' && projectType !== savedSpec.stack) throw new Error('The blueprint and requested stack disagree.');
  const { runBuilder } = require('../builder/vscodeBuilder');
  return await runBuilder({ prompt, projectPath, choice: projectType, ...(savedSpec ? { savedSpec } : {}) }, (phase, percent) => {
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
  if (registry === 'codesentinel') return listBundled(category);
  
  logger.info(`Discovering components from registry: ${registry}`);
  
  try {
    const registryTools = require('../registry/registryTools');
    const { AVAILABLE_REGISTRIES } = require('../registry/registryIndex');
    
    if (registry === 'all') {
      // Fetch from all registries
      const allComponents = { codesentinel: listBundled(category) };
      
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
  const { code, language, fileName } = params;
  
  if (!code || !language) {
    throw new Error('Missing required parameters: code and language');
  }

  logger.info(`Reviewing ${language} code...`);
  
  mcpServer.emit('tool_progress', {
    tool: 'review_code',
    phase: 'analyzing',
    percent: 30
  });

  try {
    const { reviewCodeForChat } = require('../commands/reviewCode');
    
    const result = await reviewCodeForChat(code, language, fileName || 'untitled');
    
    mcpServer.emit('tool_progress', {
      tool: 'review_code',
      phase: 'complete',
      percent: 100
    });

    return {
      success: true,
      summary: result.summary || {},
      issues: result.issues || [],
      riskScore: result.summary?.riskScore || 0,
      totalIssues: result.summary?.totalIssues || 0,
      message: `Code review complete: ${result.summary?.totalIssues || 0} issues found`
    };
    
  } catch (error) {
    logger.error('review_code failed:', error);
    throw new Error(`Code review failed: ${error.message}`);
  }
}

/**
 * Tool: fix_code
 */
async function handleFixCode(params, mcpServer) {
  const { code, issues, language } = params;
  
  if (!code || !language) {
    throw new Error('Missing required parameters: code and language');
  }

  logger.info('Applying AI fixes to code...');
  
  mcpServer.emit('tool_progress', {
    tool: 'fix_code',
    phase: 'analyzing',
    percent: 20
  });

  try {
    const aiClient = require('../services/aiClient');
    await aiClient.initialize();
    
    const fixPrompt = `You are an expert code fixer.

Original code:
\`\`\`${language}
${code}
\`\`\`

Issues to fix:
${issues ? issues.map((issue, i) => `${i + 1}. ${issue}`).join('\n') : 'General improvements needed'}

Generate FIXED code that:
1. Resolves all mentioned issues
2. Maintains original functionality
3. Follows best practices for ${language}
4. Has proper error handling

Return ONLY the fixed code, no explanations.`;

    mcpServer.emit('tool_progress', {
      tool: 'fix_code',
      phase: 'generating',
      percent: 60
    });

    const fixedCode = await aiClient.generate(fixPrompt, {
      systemPrompt: 'You are a code fixing expert. Return only code, no markdown fences.',
      maxTokens: 8000
    });

    mcpServer.emit('tool_progress', {
      tool: 'fix_code',
      phase: 'complete',
      percent: 100
    });

    // Clean up code fences if AI added them
    const cleanedCode = fixedCode
      .replace(/```[a-z]*\n/g, '')
      .replace(/```$/g, '')
      .trim();

    return {
      success: true,
      fixedCode: cleanedCode,
      issuesFixed: issues?.length || 0,
      message: 'Code fixes applied successfully'
    };
    
  } catch (error) {
    logger.error('fix_code failed:', error);
    throw new Error(`Code fixing failed: ${error.message}`);
  }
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
  const { query, style_preference = 'neutral' } = params;

  if (typeof query !== 'string' || !query.trim() || query.length > 200) {
    throw new Error('Provide a component search of up to 200 characters.');
  }

  logger.info(`Searching components: "${query}" (style: ${style_preference})`);

  try {
    const { UniversalRegistry } = require('../registry/registryIndex');
    
    // UniversalRegistry is now the singleton instance
    const external = await UniversalRegistry.findBestMatch(query, style_preference);
    const { listBundled } = require('../registry/bundledComponents');
    const term = query.toLowerCase().trim();
    const bundled = listBundled().components.filter(item => item.name === term).map(item => ({ ...item, registry: 'codesentinel', score: 1 }));
    const results = [...bundled, ...external];
    
    // Limit results to top 10 to keep context manageable
    const topResults = results.slice(0, 10).map(r => ({
      name: r.name,
      registry: r.registry,
      score: r.score.toFixed(2),
      description: r.description,
      tags: r.tags,
      useCase: r.useCase,
      installation: r.registry === 'codesentinel' ? 'bundled' : 'review-upstream'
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
