const { AjvJsonSchemaValidator } = require('@modelcontextprotocol/sdk/validation/ajv');
const { PLANNERS } = require('../builder/projectSpec');
const { slots } = require('../registry/designBlocks');
const { registryIds } = require('../registry/catalog');
const access = { type: 'string', enum: ['local', 'private'], description: 'Private requires a MongoDB backend and isolates each signed-in user’s records. Local has no sign-in.' };

const definitions = [
  ...require('../delivery/operations').definitions.map(tool => ({
    ...tool, annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: tool.name === 'inspect_project' ? { ...tool.inputSchema, properties: {
      ...tool.inputSchema.properties, workspaceIndex: { type: 'integer', minimum: 0, default: 0 }
    } } : tool.inputSchema
  })),
  {
    name: 'prepare_source',
    description: 'Propose text source for any stack in a NEW folder. Requires VS Code review. Use scope_change IDs, complete files and an acceptance scenario per ID. Only the user can select independent Docker checks and authorize repairs.',
    annotations: { destructiveHint: false, openWorldHint: true },
    inputSchema: { type: 'object', required: ['projectPath', 'prompt', 'bundle'], properties: {
      projectPath: { type: 'string', maxLength: 1024 }, prompt: { type: 'string', maxLength: 6000 },
      bundle: { type: 'object', required: ['stack','files','acceptance'], properties: {
        stack: { type: 'string' }, files: { type: 'array', items: { type: 'object', required: ['path','content','requirements'] } },
        acceptance: { type: 'array', items: { type: 'object', required: ['id','scenario'] } }, registry: { type: 'array' }
      } }
    } }
  },
  {
    name: 'plan_project',
    description: 'Preview routes, design, registry components, and backend collections. AI uses one request. AI repair can use one additional request for a deficient blueprint.',
    annotations: { readOnlyHint: true, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', maxLength: 6000 },
        access,
        workspaceIndex: { type: 'integer', minimum: 0, description: 'Optional trusted workspace number, starting at zero. Requires VS Code approval of the repository context before planning.' },
        projectType: { type: 'string', enum: ['nextjs', 'vite-react', 'mern', 'auto'] },
        planner: { type: 'string', enum: PLANNERS, default: 'template' }
      },
      required: ['prompt']
    }
  },
  {
    name: 'generate_project',
    description: 'Build a Next.js, React and Vite, or MongoDB/Express/React/Node.js project from an approved plan in VS Code.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          maxLength: 6000,
          description: 'Natural language description of journeys, layout, and backend requirements',
        },
        projectPath: {
          type: 'string',
          description: 'Absolute path to a new project folder whose parent already exists.',
        },
        blueprint: {
          type: 'object',
          description: 'A versioned blueprint such as spec from plan_project. This preserves the previewed plan for approval.'
        },
        access,
        planner: { type: 'string', enum: PLANNERS, description: 'Planner to use when no reviewed blueprint is provided.' },
        projectType: {
          type: 'string',
          enum: ['nextjs', 'vite-react', 'mern', 'auto'],
          description: 'Select a template explicitly or infer it from the description.',
        }
      },
      required: ['projectPath'],
      anyOf: [{ required: ['prompt'] }, { required: ['blueprint'] }],
    },
  },
  {
    name: 'install_components',
    description: 'Copy bundled CodeSentinel React components with VS Code approval, or review upstream registry installation information.',
    inputSchema: {
      type: 'object',
      properties: {
        registry: {
          type: 'string',
          enum: registryIds.filter(id => id !== 'react-aria'),
          description: 'Select the registry supplying these components.',
        },
        components: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: 25,
          description: 'Array of component names to install (e.g., ["button", "card", "dialog"])',
        },
        projectPath: {
          type: 'string',
          description: 'Absolute path to project root (must have package.json)',
        }
      },
      required: ['registry', 'components', 'projectPath'],
    },
  },
  {
    name: 'discover_components',
    description: 'Browse the checked-in component registry snapshots. Use search_components to find relevant matches.',
    inputSchema: {
      type: 'object',
      properties: {
        registry: {
          type: 'string',
          enum: ['all', ...registryIds],
          description: 'Registry to query. Use "all" to get components from all registries.',
        },
        category: {
          type: 'string',
          description: 'Optional: Filter by category (e.g., "forms", "navigation", "animations")',
        }
      },
    },
  },
  {
    name: 'get_component_context',
    description: 'Read a bounded set of components by exact name, with their source and build or installation availability.',
    annotations: { readOnlyHint: true, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        registry: { type: 'string', enum: registryIds },
        components: { type: 'array', minItems: 1, maxItems: 8, uniqueItems: true,
          items: { type: 'string', minLength: 1, maxLength: 80, pattern: '^[a-z0-9][a-z0-9-]*$' } }
      },
      required: ['registry', 'components']
    }
  },
  {
    name: 'review_workspace',
    description: 'Analyze a trusted local workspace folder on disk for JS/TS syntax errors, relative imports and cycles. No model calls. Returns a bounded summary without source snippets.',
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: { type: 'object', properties: { workspaceIndex: { type: 'integer', minimum: 0, default: 0 } } }
  },
  {
    name: 'review_code',
    description: 'Review source with line evidence and coverage status. Local mode runs JavaScript and TypeScript syntax checks without a model.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          maxLength: 24000,
          description: 'Source code to review',
        },
        mode: { type: 'string', enum: ['local', 'ai'] },
        language: {
          type: 'string',
          description: 'Programming language (e.g., "javascript", "typescript", "python")',
        },
        fileName: {
          type: 'string',
          description: 'Optional: File name for context',
        }
      },
      required: ['code', 'language'],
    },
  },
  {
    name: 'fix_code',
    description: 'Return a proposed replacement for review. This tool does not write files.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          maxLength: 24000,
          description: 'Source code to fix',
        },
        issues: {
          type: 'array',
          items: { anyOf: [{ type: 'string' }, { type: 'object' }] },
          maxItems: 24,
          description: 'List of issues to fix (from review_code results)',
        },
        language: {
          type: 'string',
          description: 'Programming language',
        }
      },
      required: ['code', 'language'],
    },
  },
  {
    name: 'generate_tests',
    description: 'Generate unit tests for provided code using appropriate testing framework',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          maxLength: 24000,
          description: 'Source code to generate tests for',
        },
        framework: {
          type: 'string',
          enum: ['jest', 'vitest', 'mocha', 'pytest', 'auto'],
          description: 'Testing framework. Use "auto" to detect from project.',
        },
        language: {
          type: 'string',
          description: 'Programming language',
        }
      },
      required: ['code', 'language'],
    },
  },
  {
    name: 'search_components',
    description: 'Search UI components. Use builder_only or slot for renderable results. Use blueprintId only at contract.target. Automatic components require a feature setting. Other results are references.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query (e.g. "animated hero section", "minimal button").',
        },
        builder_only: { type: 'boolean', default: false },
        registry: { type: 'string', enum: registryIds, description: 'Limit results to a specific component library.' },
        slot: { type: 'string', enum: slots },
        style_preference: {
          type: 'string',
          enum: ['minimal', 'animated', 'creative', 'corporate', 'neutral'],
          description: 'Visual style preference to bias the results.',
          default: 'neutral'
        }
      },
      required: ['query'],
    },
  }
];

const validator = new AjvJsonSchemaValidator();
const tools = new Map(definitions.map(tool => {
  const inputSchema = { additionalProperties: false, ...tool.inputSchema };
  const definition = { ...tool, inputSchema };
  return [tool.name, { definition, validate: validator.getValidator(inputSchema) }];
}));

function validateToolInput(name, input) {
  const tool = tools.get(name);
  if (!tool) throw new Error('Unknown CodeSentinel tool.');
  const result = tool.validate(input);
  if (!result.valid) throw new Error(`Invalid arguments for ${name}. ${result.errorMessage}`);
  return result.data;
}

const listTools = () => [...tools.values()].map(tool => tool.definition);

module.exports = { listTools, validateToolInput };
