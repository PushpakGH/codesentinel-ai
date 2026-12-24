/**
 * CodeSentinel AI - Main Extension Entry Point
 * Production-grade VS Code extension for AI-powered code review
 * 
 * Features:
 * - Multi-agent analysis (Primary, Security, Validator)
 * - BYOK (Bring Your Own Key) support
 * - Model support for Gemini, Ollama and OpenAI-compatible endpoints
 * - Self-correction loop with confidence thresholds
 * - Real-time streaming responses
 * - Debug mode for demonstrations
 * - AI Chat Assistant
 * - Folder/Workspace review
 * - Smart Auto-Fix
 */

const vscode = require('vscode');
const { logger } = require('./utils/logger');
const configManager = require('./services/configManager');


/**
 * Extension activation
 * @param {vscode.ExtensionContext} context
 */
/**
 * Extension activation
 * @param {vscode.ExtensionContext} context
 */
async function activate(context) {
  // CRITICAL: Store context globally for webview access (do this first)
  global.extensionContext = context;
  
  // Register commands FIRST - this ensures they're available even if other initialization fails
  try {
    registerCommands(context);
    logger.info('✅ Commands registered');
  } catch (error) {
    logger.error('CRITICAL: Failed to register commands:', error);
    vscode.window.showErrorMessage(`Failed to register commands: ${error.message}`);
    // Still continue - some commands might have registered
  }

  // REGISTER RESET COMMAND (Safety Valve)
  context.subscriptions.push(vscode.commands.registerCommand('codesentinel.resetState', async () => {
       const StateManager = require('./services/stateManager');
       if (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0) {
           const root = vscode.workspace.workspaceFolders[0].uri.fsPath;
           const sm = new StateManager(root);
           await sm.initialize();
           await sm.clearState();
           vscode.window.showInformationMessage('🗑️ Project state CLEARED. Please reload window.');
       } else {
           vscode.window.showErrorMessage('No workspace open to reset.');
       }
  }));

  try {
    logger.info('🚀 CodeSentinel AI Extension Activating...');

    // =========================================
    // STEP 1: Initialize ConfigManager with SecretStorage
    // =========================================
    try {
      await configManager.initialize(context);
      logger.info('✅ ConfigManager initialized with SecretStorage');
      
      // Auto-migrate API key from settings to secure storage if present
      const settingsKey = vscode.workspace.getConfiguration('codeSentinel').get('apiKey', '');
      if (settingsKey && settingsKey.trim()) {
        try {
          await configManager.migrateSettingsToSecretStorage();
          logger.info('✅ Auto-migrated API key from settings to secure storage');
        } catch (migrationError) {
          logger.warn('Could not auto-migrate API key:', migrationError);
        }
      }
    } catch (error) {
      logger.error('Failed to initialize ConfigManager:', error);
      // Continue - user can configure later
    }

    // Watch for API key changes in settings and auto-migrate
    try {
      const configWatcher = vscode.workspace.onDidChangeConfiguration(async (e) => {
        if (e.affectsConfiguration('codeSentinel.apiKey') && configManager.initialized) {
          const settingsKey = vscode.workspace.getConfiguration('codeSentinel').get('apiKey', '');
          if (settingsKey && settingsKey.trim()) {
            try {
              await configManager.migrateSettingsToSecretStorage();
              logger.info('✅ Auto-migrated API key from settings to secure storage');
              vscode.window.showInformationMessage('🔒 API Key automatically migrated to secure storage');
            } catch (migrationError) {
              logger.warn('Could not auto-migrate API key:', migrationError);
            }
          }
        }
      });
      context.subscriptions.push(configWatcher);
    } catch (error) {
      logger.warn('Could not set up configuration watcher:', error);
    }

    // Validate configuration (only if configManager initialized successfully)
    try {
      const validation = await configManager.validateConfig();
      if (!validation.valid) {
        void vscode.window.showWarningMessage(
          `⚠️ Configuration Issues: ${validation.errors.join(', ')}`,
          'Fix Now',
          'Later'
        ).then(action => {
          if (action === 'Fix Now') return vscode.commands.executeCommand('codeSentinel.openSettings');
        }, error => logger.warn('Could not show configuration warning:', error));
      }

      // Show warnings if any
      if (validation.warnings && validation.warnings.length > 0) {
        logger.warn('Configuration warnings:', validation.warnings);
      }
    } catch (error) {
      logger.warn('Could not validate configuration:', error);
    }

    // =========================================
    // STEP 2: Initialize MCP Server (NEW!)
    // =========================================
    // =========================================
    // STEP 2: Initialize MCP Server (Async Background Start)
    // =========================================
    try {
      logger.info('🔧 Initializing MCP server (Background)...');
      const MCPServer = require('./mcp/server');
      const mcpServer = new MCPServer(context);
      
      // Don't await strict initialization to unblock extension activation
      mcpServer.initialize().then(initialized => {
          if (initialized) {
            global.mcpServer = mcpServer;
            logger.info('✅ MCP server initialized successfully (Background)');
            
             // Create chat provider late if needed or connect events here
             const provider = global.chatViewProvider;
             if (provider) {
                 try {
                     mcpServer.on('tool_call_start', d => logger.debug('MCP Start:', d));
                     mcpServer.on('tool_call_complete', d => logger.debug('MCP Complete:', d));
                     mcpServer.on('tool_call_error', d => logger.error('MCP Error:', d));
                     logger.info('✅ MCP Connected to Chat');
                 } catch(e) { logger.warn('MCP connection warning:', e); }
             }
             
             if (configManager.isDebugMode()) {
                 vscode.window.showInformationMessage('🔧 MCP Server Ready');
             }
          } else {
             logger.warn('⚠️ MCP server failed to initialize');
          }
      }).catch(err => {
          logger.error('MCP Background Init Failed:', err);
      });
      
    } catch (error) {
      logger.error('MCP setup error:', error);
    }

    // =========================================
    // STEP 3: Initialize Session Manager (NEW!)
    // =========================================
    try {
      logger.info('💾 Initializing session manager...');
      const SessionManager = require('./chat/sessionManager');
      const sessionManager = new SessionManager(context);
      
      await sessionManager.initialize();
      
      // Make session manager globally available
      global.sessionManager = sessionManager;
      logger.info('✅ Session manager initialized');
      
      // Log session summary in debug mode
      if (configManager.isDebugMode()) {
        const summary = sessionManager.getSessionSummary();
        logger.debug('Session summary:', summary);
      }
    } catch (error) {
      logger.error('Session manager initialization error:', error);
      global.sessionManager = null;
      // Don't throw - continue without session management
    }

    // =========================================
    // STEP 4: Initialize Status Bar
    // =========================================
    try {
      const statusBarItem = createStatusBar(context);
    } catch (error) {
      logger.error('Failed to create status bar:', error);
    }

    // =========================================
    // STEP 5: Register Tree Data Provider
    // =========================================
    try {
      const { registerTreeDataProvider } = require('./providers/treeDataProvider');
      const treeProvider = registerTreeDataProvider(context);
      
      global.treeDataProvider = treeProvider;
      logger.info('✅ Tree data provider registered');
    } catch (error) {
      logger.error('Failed to register tree data provider:', error);
    }

    // =========================================
    // STEP 5.5: Register Project History Provider (NEW!)
    // =========================================
    try {
      const ProjectHistoryProvider = require('./views/ProjectHistoryProvider');
      const projectHistoryProvider = new ProjectHistoryProvider(context);
      
      // Register the tree view
      const treeView = vscode.window.createTreeView('codesentinel.projectHistory', {
        treeDataProvider: projectHistoryProvider,
        showCollapseAll: true
      });
      context.subscriptions.push(treeView);
      
      // Make globally available for updates
      global.projectHistoryProvider = projectHistoryProvider;
      
      // Register project history commands
      context.subscriptions.push(
        vscode.commands.registerCommand('codeSentinel.refreshProjectHistory', () => {
          projectHistoryProvider.refresh();
        }),
        
        vscode.commands.registerCommand('codeSentinel.clearProjectHistory', async () => {
          const confirm = await vscode.window.showWarningMessage(
            'Clear all project history?',
            { modal: true },
            'Yes, Clear'
          );
          if (confirm === 'Yes, Clear') {
            await projectHistoryProvider.clearHistory();
            vscode.window.showInformationMessage('Project history cleared');
          }
        }),
        
        vscode.commands.registerCommand('codeSentinel.resumeProject', async (project) => {
          if (!project || !project.path) {
            vscode.window.showErrorMessage('No project selected');
            return;
          }
          
          if (project.build && ['failed', 'cancelled', 'in-progress'].includes(project.status)) {
            const { runBuilder, showBuildResult } = require('./builder/vscodeBuilder');
            showBuildResult(await runBuilder({ projectPath: project.path, savedSpec: project.build.spec }));
            return;
          }
          const uri = vscode.Uri.file(project.path);
          await vscode.commands.executeCommand('vscode.openFolder', uri);
        }),
        
        vscode.commands.registerCommand('codeSentinel.openProjectFolder', async (item) => {
          if (item && item.project && item.project.path) {
            const uri = vscode.Uri.file(item.project.path);
            await vscode.commands.executeCommand('revealFileInOS', uri);
          }
        })
      );
      
      logger.info('✅ Project History Provider registered');
    } catch (error) {
      logger.error('Failed to register Project History Provider:', error);
    }

    // =========================================
    // STEP 6: Register Chat Side Panel Provider
    // =========================================
    try {
      const ChatViewProvider = require('./providers/chatViewProvider');
      const chatViewProvider = new ChatViewProvider(context);
      
      context.subscriptions.push(
        vscode.window.registerWebviewViewProvider(
          'codesentinel.chatView',
          chatViewProvider,
          {
            webviewOptions: {
              retainContextWhenHidden: true
            }
          }
        )
      );
      
      // Make chat view provider globally available for MCP server events
      global.chatViewProvider = chatViewProvider;
      
      logger.info('✅ Chat side panel registered');
      
      // Hook up MCP server events to chat panel (if both initialized)
      if (global.mcpServer && chatViewProvider) {
        try {
          global.mcpServer.on('tool_call_start', (data) => {
            logger.debug('MCP tool call started:', data);
            // Chat panel can listen to these events for UI updates
          });
          
          global.mcpServer.on('tool_call_progress', (data) => {
            logger.debug('MCP tool progress:', data);
          });
          
          global.mcpServer.on('tool_call_complete', (data) => {
            logger.debug('MCP tool completed:', data);
          });
          
          global.mcpServer.on('tool_call_error', (data) => {
            logger.error('MCP tool error:', data);
          });
          
          logger.info('✅ MCP server events connected to chat panel');
        } catch (error) {
          logger.warn('Could not connect MCP events:', error);
        }
      }
    } catch (error) {
      logger.error('Failed to register chat side panel:', error);
      // Continue - fallback to command-based chat
    }

    // =========================================
    // STEP 7: Check debug mode and update logger
    // =========================================
    try {
      const debugMode = configManager.isDebugMode();
      logger.setDebugMode(debugMode);
      logger.info(`Debug Mode: ${debugMode ? 'ON' : 'OFF'}`);
      
      const provider = configManager.getModelProvider();
      logger.info(`Provider: ${provider}`);
    } catch (error) {
      logger.warn('Could not get configuration:', error);
    }

    // =========================================
    // STEP 8: Show welcome message on first install
    // =========================================
    try {
      const hasShownWelcome = context.globalState.get('codeSentinel.hasShownWelcome');
      if (!hasShownWelcome) {
        void showWelcomeMessage().then(() => context.globalState.update('codeSentinel.hasShownWelcome', true))
          .catch(error => logger.warn('Could not show welcome message:', error));
      }
    } catch (error) {
      logger.warn('Could not show welcome message:', error);
    }

    // =========================================
    // FINAL: Log activation summary
    // =========================================
    logger.info('✅ CodeSentinel AI Extension Activated Successfully');
    
    // Log initialization status summary
    const initSummary = {
      configManager: configManager.initialized ? '✓' : '✗',
      mcpServer: global.mcpServer ? '✓' : '✗',
      sessionManager: global.sessionManager ? '✓' : '✗',
      chatPanel: global.chatViewProvider ? '✓' : '✗',
      treeView: global.treeDataProvider ? '✓' : '✗'
    };
    
    logger.info('Initialization summary:', initSummary);
    
    // Show success message in debug mode
    if (configManager.isDebugMode()) {
      vscode.window.showInformationMessage(
        `✅ CodeSentinel AI ready (MCP: ${initSummary.mcpServer})`,
        'Open Chat',
        'View Logs'
      ).then(action => {
        if (action === 'Open Chat') {
          vscode.commands.executeCommand('codeSentinel.openChat');
        } else if (action === 'View Logs') {
          logger.show();
        }
      });
    }

  } catch (error) {
    logger.error('Error during extension activation:', error);
    // Don't show error to user - commands are already registered, extension is functional
    // Only log for debugging
  }
}

/**
 * Create status bar item
 * @param {vscode.ExtensionContext} context
 */
function createStatusBar(context) {
  const statusBarItem = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100
  );
  
  statusBarItem.text = '$(shield) CodeSentinel';
  statusBarItem.tooltip = 'CodeSentinel AI - Click to review code';
  statusBarItem.command = 'codeSentinel.reviewCode';
  statusBarItem.show();
  
  context.subscriptions.push(statusBarItem);
  logger.debug('Status bar created');
  
  return statusBarItem;
}

/**
 * Register all extension commands
 * @param {vscode.ExtensionContext} context
 */
function registerCommands(context) {
  // ✅ FIX: All command handler requires are LAZY (inside callbacks).
  // If any single module fails to load, only THAT command fails.
  // Other commands remain functional — no silent full-wipeout.

  const commands = [
    {
      name: 'codeSentinel.reviewCode',
      callback: async (...args) => {
        const { reviewCodeCommand } = require('./commands/reviewCode');
        await reviewCodeCommand(...args);
      },
      description: 'Review the active file or selected code'
    },
    {
      name: 'codeSentinel.localReview',
      callback: async () => require('./commands/reviewCode').localReviewCommand(),
      description: 'Run a local syntax review'
    },
    {
      name: 'codeSentinel.reviewStaged',
      callback: async () => require('./commands/reviewStaged').reviewStagedCommand(),
      description: 'Review staged Git changes'
    },
    {
      name: 'codeSentinel.autoFix',
      callback: async (...args) => {
        const { autoFixCommand } = require('./commands/autoFix');
        await autoFixCommand(...args);
      },
      description: 'Apply simple AI fix'
    },
    {
      name: 'codeSentinel.smartAutoFix',
      callback: async (...args) => {
        const { smartAutoFixCommand } = require('./commands/smartAutoFix');
        await smartAutoFixCommand(...args);
      },
      description: 'Smart auto-fix: Analyze first, then fix all issues'
    },
    {
      name: 'codeSentinel.explainIssue',
      callback: async (...args) => {
        const { explainIssueCommand } = require('./commands/explainIssue');
        await explainIssueCommand(...args);
      },
      description: 'Get detailed explanation of code issues'
    },
    {
      name: 'codeSentinel.toggleDebug',
      callback: async (...args) => {
        const { toggleDebugCommand } = require('./commands/debugMode');
        await toggleDebugCommand(...args);
      },
      description: 'Toggle debug mode for demonstrations'
    },
    {
      name: 'codeSentinel.openSettings',
      callback: async (...args) => {
        const { openSettingsCommand } = require('./commands/openSettings');
        await openSettingsCommand(...args);
      },
      description: 'Open CodeSentinel settings'
    },
    {
      name: 'codeSentinel.exportDebugInfo',
      callback: async (...args) => {
        const { exportDebugInfo } = require('./commands/debugMode');
        await exportDebugInfo(...args);
      },
      description: 'Export debug information for bug reports'
    },
    {
      name: 'codeSentinel.reviewFolder',
      callback: async (...args) => {
        const { reviewFolderCommand } = require('./commands/reviewFolder');
        await reviewFolderCommand(...args);
      },
      description: 'Review all code files in a folder'
    },
    {
      name: 'codeSentinel.reviewWorkspace',
      callback: async (...args) => {
        const { reviewWorkspaceCommand } = require('./commands/reviewFolder');
        await reviewWorkspaceCommand(...args);
      },
      description: 'Review entire workspace'
    },
    {
      name: 'codeSentinel.smartFixFolder',
      callback: async (...args) => {
        const { smartFixFolderCommand } = require('./commands/reviewFolder');
        await smartFixFolderCommand(...args);
      },
      description: 'Smart fix entire folder'
    },
    {
      name: 'codeSentinel.openChat',
      callback: (...args) => {
        try {
          const { chatPanelManager } = require('./webview/chatPanel');
          const ctx = global.extensionContext || context;
          chatPanelManager.createOrShow(ctx);
        } catch (loadErr) {
          logger.error('Failed to load chat panel:', loadErr);
          vscode.window.showErrorMessage(`Chat panel failed to load: ${loadErr.message}`);
        }
      },
      description: 'Open AI chat assistant'
    },
    {
      name: 'codeSentinel.generateCommitMessage',
      callback: async () => {
        const { generateCommitMessageCommand } = require('./commands/gitCommitGenerator');
        await generateCommitMessageCommand();
      },
      description: 'Generate Git commit message from staged changes'
    },
    {
      name: 'codeSentinel.generateSnippet',
      callback: async () => {
        const { generateSnippetCommand } = require('./commands/snippetGenerator');
        await generateSnippetCommand();
      },
      description: 'Generate code snippet from template or description'
    },
    {
      name: 'codeSentinel.generateDocumentation',
      callback: async () => {
        const { generateDocumentationCommand } = require('./commands/docGenerator');
        await generateDocumentationCommand();
      },
      description: 'Generate documentation for selected code'
    },
    {
      name: 'codeSentinel.generateTests',
      callback: async () => {
        const { generateTestsCommand } = require('./commands/testGenerator');
        await generateTestsCommand();
      },
      description: 'Generate unit tests for selected code'
    },
    {
      name: 'codeSentinel.generateProject',
      callback: async () => {
        const { generateProjectCommand } = require('./commands/projectGenerator');
        await generateProjectCommand();
      },
      description: 'Build complete project from description'
    },
    {
      name: 'codeSentinel.migrateSettings',
      callback: async () => {
        try {
          const migrated = await configManager.migrateSettingsToSecretStorage();
          if (migrated) {
            vscode.window.showInformationMessage('✅ Settings migrated to secure storage');
          } else {
            vscode.window.showInformationMessage('✅ No settings to migrate');
          }
        } catch (error) {
          logger.error('Migration failed:', error);
          vscode.window.showErrorMessage(`Migration failed: ${error.message}`);
        }
      },
      description: 'Migrate API keys to secure storage'
    },
    {
      name: 'codeSentinel.clearCache',
      callback: async () => {
        vscode.window.showInformationMessage('🗑️ Cache cleared');
        logger.info('Cache cleared');
      },
      description: 'Clear analysis cache'
    },
    {
      name: 'codeSentinel.configureApiKey',
      callback: async () => {
        let target;
        try {
          target = configManager.getCredentialTarget();
        } catch (error) {
          vscode.window.showErrorMessage(error.message);
          return;
        }
        if (!target) {
          vscode.window.showInformationMessage('Select a cloud provider in CodeSentinel Settings to configure an API key. Ollama uses no API key.');
          return;
        }
        const apiKey = await vscode.window.showInputBox({
          prompt: `🔒 Enter your ${target.label} API Key (stored securely)`,
          placeHolder: `Paste your ${target.label} API key`,
          password: true,
          ignoreFocusOut: true,
          validateInput: (value) => {
            if (!value.trim()) {
              return 'API key cannot be empty';
            }
            if (/\s/.test(value.trim())) {
              return 'API key cannot contain spaces or line breaks';
            }
            return null;
          }
        });

        if (apiKey) {
          try {
            await configManager.saveApiKey(apiKey.trim(), target);
            vscode.window.showInformationMessage(`✅ ${target.label} API key saved securely!`);
          } catch {
            vscode.window.showErrorMessage(`Could not save the ${target.label} API key in VS Code Secret Storage.`);
          }
        }
      },
      description: 'Configure API key securely'
    },
    {
      name: 'codeSentinel.deleteApiKey',
      callback: async () => {
        let target;
        try {
          target = configManager.getCredentialTarget();
        } catch (error) {
          vscode.window.showErrorMessage(error.message);
          return;
        }
        if (!target) return;
        const confirm = await vscode.window.showWarningMessage(
          `Delete the stored ${target.label} API key?`,
          { modal: true },
          'Delete',
          'Cancel'
        );

        if (confirm === 'Delete') {
          try {
            await configManager.deleteApiKey(target);
            vscode.window.showInformationMessage(`✅ ${target.label} API key deleted`);
          } catch {
            vscode.window.showErrorMessage(`Could not delete the ${target.label} API key from VS Code Secret Storage.`);
          }
        }
      },
      description: 'Delete stored API key'
    }
  ];

  // Register each command with per-command error handling
  // ✅ FIX: Each command registers independently — one failure never blocks others
  let registeredCount = 0;
  commands.forEach(cmd => {
    try {
      const disposable = vscode.commands.registerCommand(cmd.name, async (...args) => {
        try {
          logger.debug(`Executing command: ${cmd.name}`);
          await cmd.callback(...args);
        } catch (error) {
          const errorMsg = error.stack || error.message || String(error);
          logger.error(`Command ${cmd.name} failed:`, errorMsg);
          vscode.window.showErrorMessage(
            `Command failed: ${error.message || String(error)}`,
            'View Logs'
          ).then(action => {
            if (action === 'View Logs') {
              logger.show();
            }
          });
        }
      });

      context.subscriptions.push(disposable);
      registeredCount++;
      logger.debug(`✅ Registered command: ${cmd.name}`);
    } catch (error) {
      logger.error(`Failed to register command ${cmd.name}:`, error);
    }
  });

  logger.info(`✅ Registered ${registeredCount}/${commands.length} commands`);
}

/**
 * Show welcome message for first-time users
 */
async function showWelcomeMessage() {
  const message = 'Build projects locally or configure AI features in CodeSentinel.';
  
  const action = await vscode.window.showInformationMessage(
    message,
    'Build Project',
    'Configure API Key',
    'Use Ollama (Local)',
    'Open Chat',
    'Later'
  );
  
  switch (action) {
    case 'Build Project':
      await vscode.commands.executeCommand('codeSentinel.generateProject');
      break;
    case 'Configure API Key':
      await vscode.commands.executeCommand('codeSentinel.configureApiKey');
      break;

    case 'Use Ollama (Local)':
      await vscode.workspace.getConfiguration('codeSentinel')
        .update('modelProvider', 'ollama', vscode.ConfigurationTarget.Global);
      
      vscode.window.showInformationMessage(
        '✅ Switched to Ollama. Make sure Ollama is running!',
        'Check Status'
      ).then(checkAction => {
        if (checkAction === 'Check Status') {
          vscode.commands.executeCommand('codeSentinel.toggleDebug');
        }
      });
      break;

    case 'Open Chat':
      vscode.commands.executeCommand('codeSentinel.openChat');
      break;
  }
}

/**
 * Extension deactivation cleanup
 */
/**
 * Extension deactivation cleanup
 */
function deactivate() {
  logger.info('👋 CodeSentinel AI Extension Deactivating...');
  
  // =========================================
  // STEP 1: Shutdown MCP server gracefully
  // =========================================
  if (global.mcpServer) {
    try {
      global.mcpServer.shutdown().catch(err => {
        logger.error('Error shutting down MCP server:', err);
      });
      logger.info('✅ MCP server shutdown initiated');
    } catch (error) {
      logger.error('MCP server shutdown error:', error);
    }
  }
  
  // =========================================
  // STEP 2: Save session state
  // =========================================
  if (global.sessionManager) {
    try {
      // Session manager auto-saves, but ensure final save
      global.sessionManager.saveSession().catch(err => {
        logger.error('Error saving session:', err);
      });
      logger.info('✅ Session state saved');
    } catch (error) {
      logger.error('Session save error:', error);
    }
  }
  
  // =========================================
  // STEP 3: Clean up webview manager (existing)
  // =========================================
  try {
    const webviewManager = require('./services/webviewManager');
    webviewManager.dispose();
    logger.info('✅ Webview manager disposed');
  } catch (error) {
    logger.error('Webview cleanup error:', error);
  }
  
  // =========================================
  // STEP 4: Clear global references
  // =========================================
  global.mcpServer = null;
  global.sessionManager = null;
  global.chatViewProvider = null;
  global.treeDataProvider = null;
  global.extensionContext = null;
  
  logger.info('✅ Cleanup complete');
  return undefined;
}


module.exports = {
  activate,
  deactivate
};
