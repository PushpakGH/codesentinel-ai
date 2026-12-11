const prompts = {
  create_dashboard: {
    description: 'Plan a single-user dashboard with MongoDB-backed records and live counts.',
    stack: 'mern',
    option: { name: 'features', description: 'Records and tasks the dashboard should support.' },
    example: 'Inventory records and a live count of items'
  },
  create_landing_page: {
    description: 'Plan a public React and Vite landing page with a clear user journey.',
    stack: 'vite-react',
    option: { name: 'productName', description: 'Product or event name.' },
    example: 'A neighborhood workshop'
  },
  create_blog: {
    description: 'Plan a Next.js publication with an overview and editorial pages.',
    stack: 'nextjs',
    option: { name: 'topic', description: 'The publication topic and intended audience.' },
    example: 'Practical gardening for new growers'
  }
};

function getAvailablePrompts() {
  return Object.entries(prompts).map(([name, { description, option }]) => ({
    name, description, arguments: [option]
  }));
}

async function getPromptTemplate(name, args = {}) {
  if (!Object.hasOwn(prompts, name)) throw new Error('Unknown Project Builder prompt.');
  const { description, stack, option, example } = prompts[name];
  const input = args[option.name] ?? example;
  if (typeof input !== 'string' || !input.trim() || input.length > 500) throw new Error('Use up to 500 characters for the prompt input.');
  const prompt = [
    description,
    'Project brief: ' + input.trim(),
    'Use routes that match the actual journey and registry components suited to the audience.',
    'Preview the blueprint and design before building. Verify direct routes and use the build report to identify remaining checks.'
  ].join('\n');
  return { description, prompt, projectType: stack };
}

async function executePrompt(name, args = {}, server) {
  const template = await getPromptTemplate(name, args);
  return server.callTool('generate_project', {
    prompt: template.prompt, projectPath: args.projectPath, projectType: template.projectType
  });
}

module.exports = { getAvailablePrompts, getPromptTemplate, executePrompt };
