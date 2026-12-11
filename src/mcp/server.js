/**
 * CodeSentinel AI - Embedded MCP Server
 * Production-ready implementation with full error handling
 * 
 * This runs INSIDE the VS Code extension process, not as a separate server.
 * External clients (Claude Desktop) can still connect via stdio transport.
 */

const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const EventEmitter = require('events');
const { logger } = require('../utils/logger');

class MCPServer extends EventEmitter {
  constructor(extensionContext) {
    super();
    this.context = extensionContext;
    this.server = null;
    this.transport = null;
    this.initialized = false;
    this.externalMode = false; // true if started for Claude Desktop
    this.on('tool_progress', data => this.emit('tool_call_progress', data));
  }

  /**
   * Initialize MCP server (registers handlers)
   * Call this during extension activation
   */
  async initialize() {
    if (this.initialized) {
      logger.warn('MCP server already initialized');
      return true;
    }

    logger.info('🚀 Initializing embedded MCP server...');

    try {
      // Create MCP server instance
      this.server = new Server(
        {
          name: 'codesentinel-ai',
          version: '1.0.0',
        },
        {
          capabilities: {
            tools: {},
            resources: {},
            prompts: {}
          },
        }
      );

      // Register all handlers
      await this._registerTools();
      await this._registerResources();
      await this._registerPrompts();

      this.initialized = true;
      logger.info('✅ MCP server initialized successfully');
      
      return true;
    } catch (error) {
      logger.error('❌ Failed to initialize MCP server:', error);
      // Don't throw - allow extension to continue without MCP
      return false;
    }
  }

  /**
   * Start external transport (for Claude Desktop)
   * This is OPTIONAL - only call if you want external MCP clients
   */
  async startExternalTransport() {
    if (!this.initialized) {
      throw new Error('MCP server not initialized. Call initialize() first.');
    }

    if (this.externalMode) {
      logger.warn('External transport already started');
      return;
    }

    try {
      logger.info('Starting stdio transport for external MCP clients...');
      
      this.transport = new StdioServerTransport();
      await this.server.connect(this.transport);
      
      this.externalMode = true;
      logger.info('✅ MCP server listening on stdio (Claude Desktop can connect)');
    } catch (error) {
      logger.error('Failed to start external transport:', error);
      // Don't throw - internal mode still works
    }
  }

  /**
   * Internal method for chat panel to call MCP tools
   * This is the primary method your chat panel will use
   * 
   * @param {string} toolName - Tool to call (e.g., 'generate_project')
   * @param {object} params - Tool parameters
   * @returns {Promise<object>} Tool result
   */
  async callTool(toolName, params, options) {
    if (!this.initialized) {
      throw new Error('MCP server not initialized');
    }

    logger.info(`🔧 Internal MCP tool call: ${toolName}`);
    
    // Emit start event for progress tracking
    this.emit('tool_call_start', { 
      tool: toolName, 
      timestamp: Date.now()
    });
    
    try {
      // Dynamically load tool handler
      const toolHandlers = require('./toolHandlers');
      const result = await toolHandlers.handleToolCall(toolName, params, this, options);
      
      // Emit success event
      this.emit('tool_call_complete', { 
        tool: toolName, 
        status: result?.status || 'completed',
        timestamp: Date.now()
      });
      
      logger.info(`Tool ${toolName}: ${result?.status || 'completed'}`);
      return result;
      
    } catch (error) {
      logger.error(`Tool ${toolName} failed:`, error);
      
      // Emit error event
      this.emit('tool_call_error', { 
        tool: toolName, 
        error: error.message,
        timestamp: Date.now()
      });
      
      throw error;
    }
  }

  /**
   * Internal method to read MCP resources
   * 
   * @param {string} uri - Resource URI (e.g., 'codesentinel://design-system/layout-patterns')
   * @returns {Promise<object>} Resource content
   */
  async readResource(uri) {
    if (!this.initialized) {
      throw new Error('MCP server not initialized');
    }

    logger.info(`📖 Reading MCP resource: ${uri}`);
    
    try {
      const resourceHandlers = require('./resourceHandlers');
      const result = await resourceHandlers.handleResourceRead(uri);
      
      logger.debug(`✅ Resource ${uri} read successfully`);
      return result;
      
    } catch (error) {
      logger.error(`Failed to read resource ${uri}:`, error);
      throw error;
    }
  }

  /**
   * Get available prompt templates
   * 
   * @returns {Promise<Array>} List of prompts
   */
  async listPrompts() {
    if (!this.initialized) {
      throw new Error('MCP server not initialized');
    }

    const promptTemplates = require('./promptTemplates');
    return promptTemplates.getAvailablePrompts();
  }

  /**
   * Execute a prompt template
   * 
   * @param {string} promptName - Name of prompt template
   * @param {object} variables - Variables to fill in template
   * @returns {Promise<object>} Prompt result
   */
  async executePrompt(promptName, variables) {
    if (!this.initialized) {
      throw new Error('MCP server not initialized');
    }

    logger.info(`📝 Executing prompt template: ${promptName}`);
    
    const promptTemplates = require('./promptTemplates');
    return await promptTemplates.executePrompt(promptName, variables, this);
  }

  // =========================================
  // PRIVATE METHODS - Handler Registration
  // =========================================

  async _registerTools() {
    const { CallToolRequestSchema, ListToolsRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
    
    const { listTools } = require('./toolCatalog');
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: listTools() }));

    this.server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
      const { name, arguments: args, _meta } = request.params;
      const notify = _meta?.progressToken === undefined ? undefined : data => {
        void extra.sendNotification({ method: 'notifications/progress', params: {
          progressToken: _meta.progressToken, progress: data.percent, total: 100, message: data.phase
        } }).catch(() => {});
      };
      try {
        const result = await this.callTool(name, args, { signal: extra.signal, notify });
        return {
          isError: result?.status === 'failed',
          ...(result && typeof result === 'object' && !Array.isArray(result) ? { structuredContent: result } : {}),
          content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result, null, 2) }]
        };
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: `Error: ${error.message}` }] };
      }
    });

    logger.debug('✅ MCP tools registered');
  }

  async _registerResources() {
    const { ListResourcesRequestSchema, ReadResourceRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
    
    this.server.setRequestHandler(ListResourcesRequestSchema, async () => {
      logger.debug('MCP client requesting resource list');
      
      return {
        resources: [
          ...Object.entries(require('../builder/blueprintContext').resources).map(([uri, resource]) => ({ uri, name: resource.name, mimeType: 'application/json' })),
          {
            uri: 'codesentinel://design-system/layout-patterns',
            name: 'Layout Design Patterns',
            description: 'Professional layout patterns for different page types (hero, dashboard, form, grid, table)',
            mimeType: 'application/json',
          },
          {
            uri: 'codesentinel://design-system/component-selection',
            name: 'Component Selection Rules',
            description: 'Rules for choosing components from different registries based on use case',
            mimeType: 'application/json',
          },
          {
            uri: 'codesentinel://registry/components',
            name: 'Available Components',
            description: 'Checked-in registry metadata, with build-ready and upstream components.',
            mimeType: 'application/json',
          },
          {
            uri: 'codesentinel://registry/shadcn',
            name: 'Shadcn UI Components',
            description: 'Detailed component list for shadcn/ui registry',
            mimeType: 'application/json',
          },
          {
            uri: 'codesentinel://registry/magicui',
            name: 'Magic UI Components',
            description: 'Animated components from Magic UI',
            mimeType: 'application/json',
          },
          {
            uri: 'codesentinel://registry/aceternity',
            name: 'Aceternity UI Components',
            description: 'Beautiful animated components from Aceternity',
            mimeType: 'application/json',
          },
          {
            uri: 'codesentinel://project/current-state',
            name: 'Current Project State',
            description: 'Routes, stack, and latest build status for the active trusted project.',
            mimeType: 'application/json',
          },
          {
            uri: 'codesentinel://project/build-report',
            name: 'Project build report',
            description: 'Recorded check outcomes for the active trusted project.',
            mimeType: 'application/json',
          }
        ],
      };
    });

    this.server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
      const { uri } = request.params;
      logger.debug(`External MCP resource read: ${uri}`);
      
      const resourceHandlers = require('./resourceHandlers');
      return await resourceHandlers.handleResourceRead(uri);
    });

    logger.debug('✅ MCP resources registered');
  }

  async _registerPrompts() {
    const { ListPromptsRequestSchema, GetPromptRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
    
    this.server.setRequestHandler(ListPromptsRequestSchema, async () => {
      logger.debug('MCP client requesting prompt list');
      
      const promptTemplates = require('./promptTemplates');
      return {
        prompts: promptTemplates.getAvailablePrompts()
      };
    });

    this.server.setRequestHandler(GetPromptRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;
      logger.debug(`External MCP prompt request: ${name}`);
      
      const promptTemplates = require('./promptTemplates');
      const result = await promptTemplates.getPromptTemplate(name, args);
      return { description: result.description, messages: [{ role: 'user', content: { type: 'text', text: result.prompt } }] };
    });

    logger.debug('✅ MCP prompts registered');
  }

  /**
   * Shutdown MCP server gracefully
   */
  async shutdown() {
    logger.info('Shutting down MCP server...');
    
    if (this.transport) {
      try {
        await this.server.close();
        logger.info('✅ MCP server shutdown complete');
      } catch (error) {
        logger.error('Error during MCP server shutdown:', error);
      }
    }
    
    this.initialized = false;
    this.externalMode = false;
  }
}

module.exports = MCPServer;
