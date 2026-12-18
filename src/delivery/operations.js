// @ts-check
const { snapshot, inspectSnapshot } = require('./snapshot');
const { splitBrief } = require('../builder/requirements');

const definitions = [
  { name: 'inspect_project', description: 'Map saved project sources across stacks. Returns selected paths and hashes, never source bodies. Does not run scripts.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { query: { type: 'string', maxLength: 6000 } } } },
  { name: 'scope_change', description: 'Break an arbitrary stack request into traceable requirements for source generation. No provider or file writes.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { prompt: { type: 'string', maxLength: 6000 } }, required: ['prompt'] } }
];

function scopeChange(prompt) {
  const requirements = splitBrief(prompt).map((phrase, i) => ({ id: 'R' + (i + 1), phrase }));
  return { requirements, status: 'unverified', responsibilities: [
    'Define users, their allowed actions, data boundaries and failure cases.',
    'Map relevant journeys to routes, commands, data changes and UI states.',
    'Implement working source, safe defaults, tests and setup instructions.',
    'Identify operational dependencies, migrations, recovery and deployment risks.',
    'Verify each requirement independently and disclose unavailable checks.'
  ] };
}

async function readOperation(name, args, directory, signal = undefined) {
  signal?.throwIfAborted();
  if (name === 'scope_change') return scopeChange(args.prompt);
  if (name !== 'inspect_project' || typeof (args.query ?? '') !== 'string' || args.query?.length > 6000) {
    throw new Error('Choose a supported read-only operation.');
  }
  return inspectSnapshot(await snapshot(directory, signal), args.query);
}

async function serve(directory) {
  const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
  const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
  const { ListToolsRequestSchema, CallToolRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
  const version = JSON.parse(require('node:fs').readFileSync(require.resolve('../../package.json'), 'utf8')).version;
  const server = new Server({ name: 'codesentinel-local', version }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: definitions }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
    const value = await readOperation(params.name, params.arguments ?? {}, directory, signal);
    return { content: [{ type: 'text', text: JSON.stringify(value) }] };
  });
  await server.connect(new StdioServerTransport());
  return server;
}

module.exports = { definitions, scopeChange, readOperation, serve };
