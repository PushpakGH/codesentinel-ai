/**
 * MCP Resource Handlers
 * Provides read-only access to design system, component registry, and project state
 */

const { logger } = require('../utils/logger');

/**
 * Main router for resource reads
 */
async function handleResourceRead(uri) {
  logger.info(`Reading resource: ${uri}`);
  
  try {
    const resources = require('../builder/blueprintContext').resources;
    const blueprint = Object.hasOwn(resources, uri) && resources[uri];
    if (blueprint) return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(blueprint, null, 2) }] };
    // Route based on URI prefix
    if (uri.startsWith('codesentinel://design-system/')) {
      return await handleDesignSystemResource(uri);
    }
    
    if (uri.startsWith('codesentinel://registry/')) {
      return await handleRegistryResource(uri);
    }
    
    if (uri.startsWith('codesentinel://project/')) {
      return await handleProjectResource(uri);
    }
    
    throw new Error(`Unknown resource URI: ${uri}`);
    
  } catch (error) {
    logger.error(`Failed to read resource ${uri}:`, error);
    throw error;
  }
}

/**
 * Handle design-system resources
 */
async function handleDesignSystemResource(uri) {
  const { resources } = require('../builder/blueprintContext');
  const aliases = {
    'codesentinel://design-system/layout-patterns': 'codesentinel://builder/design-patterns',
    'codesentinel://design-system/component-selection': 'codesentinel://builder/component-catalog',
    'codesentinel://design-system/responsive-design': 'codesentinel://builder/design-patterns',
    'codesentinel://design-system/spacing-typography': 'codesentinel://builder/component-catalog'
  };
  const key = aliases[uri];
  if (!key) throw new Error('Unknown design-system resource.');
  return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(resources[key], null, 2) }] };
}

/**
 * Handle registry resources
 */
async function handleRegistryResource(uri) {
  const { listAllComponents } = require('../registry/catalog');
  switch (uri) {
    case 'codesentinel://registry/components':
      return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(await listAllComponents(), null, 2) }] };

    case 'codesentinel://registry/codesentinel':
      return getSingleRegistryResource(uri, 'codesentinel');
    case 'codesentinel://registry/react-aria':
      return getSingleRegistryResource(uri, 'react-aria');
    case 'codesentinel://registry/shadcn':
      return await getSingleRegistryResource(uri, 'shadcn');
      
    case 'codesentinel://registry/magicui':
      return await getSingleRegistryResource(uri, 'magicui');
      
    case 'codesentinel://registry/aceternity':
      return await getSingleRegistryResource(uri, 'aceternity');
      
    case 'codesentinel://registry/motion-primitives':
      return await getSingleRegistryResource(uri, 'motion-primitives');
      
    case 'codesentinel://registry/daisyui':
      return await getSingleRegistryResource(uri, 'daisyui');
      
    default:
      throw new Error(`Unknown registry resource: ${uri}`);
  }
}

/**
 * Helper to get single registry data
 */
async function getSingleRegistryResource(uri, registryId) {
  const { listComponents } = require('../registry/catalog');
  
  try {
    const result = await listComponents(registryId);
    
    return {
      contents: [{
        uri,
        mimeType: 'application/json',
        text: JSON.stringify(result, null, 2)
      }]
    };
  } catch (error) {
    throw new Error(`Failed to load ${registryId}: ${error.message}`);
  }
}

/**
 * Handle project resources
 */
async function handleProjectResource(uri) {
  if (!['codesentinel://project/current-state', 'codesentinel://project/build-report'].includes(uri)) {
    throw new Error('Unknown project resource.');
  }
  const vscode = require('vscode');
  const current = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const project = vscode.workspace.isTrusted && current && global.projectHistoryProvider?.projects
    .find(entry => entry.path === current && entry.build);
  let data = { hasProject: false };
  if (project && uri.endsWith('/build-report')) {
    data = { hasProject: true, report: project.build.report ?? null };
  } else if (project) {
    const { spec } = project.build;
    const entities = spec.entities || (spec.entity ? [spec.entity] : []);
    data = { hasProject: true, status: project.status, projectType: spec.stack,
      routes: [...spec.pages.map(page => page.route), ...entities.map(entity => '/' + entity.slug)],
      database: entities.length ? 'mongodb' : null };
  }
  return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }] };
}

module.exports = {
  handleResourceRead,
  handleDesignSystemResource,
  handleRegistryResource,
  handleProjectResource
};
