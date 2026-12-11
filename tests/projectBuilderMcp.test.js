const { EventEmitter } = require('node:events');

jest.mock('vscode', () => ({ workspace: { isTrusted: true } }), { virtual: true });
jest.mock('../src/builder/vscodeBuilder', () => ({ runBuilder: jest.fn() }));

const { runBuilder } = require('../src/builder/vscodeBuilder');
const { handleToolCall } = require('../src/mcp/toolHandlers');

test('MCP forwards the selected stack and returns the actual builder status', async () => {
  const events = new EventEmitter();
  const progress = jest.fn();
  events.on('tool_progress', progress);
  runBuilder.mockImplementation(async (_request, onProgress) => {
    onProgress('Checking build', 70);
    return { status: 'prepared', success: false, projectType: 'mern' };
  });
  const result = await handleToolCall('generate_project', { prompt: 'Build inventory', projectType: 'mern', projectPath: '/new/inventory' }, events);
  expect(runBuilder.mock.calls[0][0]).toEqual({ prompt: 'Build inventory', choice: 'mern', projectPath: '/new/inventory' });
  expect(progress).toHaveBeenCalledWith({ tool: 'generate_project', phase: 'Checking build', percent: 70 });
  expect(result).toEqual({ status: 'prepared', success: false, projectType: 'mern' });
});

test('MCP registry search awaits results and prioritizes exact bundled components', async () => {
  const result = await handleToolCall('search_components', { query: 'button' }, new EventEmitter());
  expect(result.top_matches[0]).toMatchObject({ name: 'button', registry: 'codesentinel', installation: 'bundled' });
  expect(result.top_matches.length).toBeGreaterThan(1);
});
