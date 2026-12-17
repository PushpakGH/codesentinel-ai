const { blocks, adapters, nodeAdapters, palettes, fontChoices, spacingChoices, radiusChoices, navigationChoices, motionChoices,
  searchDesignReferences } = require('../registry/designBlocks');

const layouts = {
  editorial: { purpose: 'Portfolio, publication, or other content-led public site', composition: 'Editorial hierarchy, wide hero, readable article widths' },
  studio: { purpose: 'Creative studio, launch, or product site', composition: 'Split hero, high-contrast surfaces, flexible feature grid' },
  workspace: { purpose: 'Operational app with frequent filtering, editing, or data review', composition: 'Compact navigation, live counts, and focused records views' }
};

const sections = {
  features: { purpose: 'Explain concrete features or services', shape: { type: 'features', heading: 'What you can do', items: [{ title: 'Plan the work', body: 'See priorities for the next milestone.' }] } },
  steps: { purpose: 'Explain a real workflow in its natural order', shape: { type: 'steps', heading: 'How it works', items: [{ title: 'Create a project', body: 'Give it a clear name and owner.' }] } },
  faq: { purpose: 'Answer actual questions with keyboard-accessible disclosure', shape: { type: 'faq', heading: 'Questions', items: [{ title: 'Where is work saved?', body: 'Records are stored in MongoDB.' }] } },
  metrics: { purpose: 'Read real MongoDB counts for selected collections', shape: { type: 'metrics', heading: 'Current activity', collections: ['projects'] } },
  composition: { purpose: 'Compose a project-specific section with grouped content, actions, disclosures and real data.',
    shape: { type: 'composition', heading: 'Plan your visit', component: 'canvas-grid', columns: 2,
      nodes: [{ kind: 'group', treatment: 'panel', children: [{ kind: 'copy', title: 'Start here', body: 'Check what is open before you visit.' }] },
        { kind: 'link', title: 'View the schedule', route: '/schedule' }] } }
};

// Examples must obey the selected renderer's contract, including data and layout limits.
function componentExample(id, collection = 'projects') {
  if (!Object.hasOwn(adapters, id)) return undefined;
  const block = adapters[id];
  if (block.requires) return { ...block.requires };
  if (block.kind) {
    const example = { kind: block.kind, component: id };
    if (block.kind === 'count') return { ...example, collection, title: 'Active records' };
    if (block.kind === 'group') return { ...example, title: 'Navigation', children: [{ kind: 'link', route: '/', title: 'Overview' }] };
    return { ...example, title: 'Keyboard navigation', body: 'Use Tab to move between controls.' };
  }
  if (block.slot === 'hero') return { hero: id };
  if (block.slot === 'composition') return {
    type: 'composition', component: id, heading: 'Plan your visit', nodes: [
      { kind: 'group', title: 'Before you arrive', children: [{ kind: 'copy', title: 'Opening times', body: 'Check the schedule before you travel.' }] },
      { kind: 'group', title: 'On arrival', children: [{ kind: 'copy', title: 'Check in', body: 'Have your booking details ready.' }] }
    ]
  };
  const example = { ...sections[block.slot].shape, component: id };
  if (block.slot === 'metrics') example.collections = [collection];
  return example;
}

const guidance = {
  version: 2,
  access: 'Choose private for username and password accounts with server-enforced record ownership on MERN or Next.js with MongoDB. The local option has no login. Private mode supplies /login, /register and /api/auth routes.',
  product: 'Map the request to real user journeys. Give distinct tasks their own pages. Assign a heading, concrete page copy, and relevant sections. Use layout and tone appropriate to the audience. Skip invented testimonials, fabricated metrics, or placeholder copy.',
  architecture: 'The selected template owns code and dependencies. Express or Next.js provides MongoDB-backed CRUD for the proposed collections. Choose text, number, date, boolean, select, or relation fields. Required relations must form an acyclic dependency graph. Use explicit collection slugs and add an overview at /.',
  implementation: 'A records route is generated for each collection. Use table for structured comparisons and cards for item-focused browsing. Search and editing use the installed primitives. Metrics read live API counts. A call to action must target an approved internal route.',
  release: 'The builder validates the plan, asks for approval, stages and scans files, then optionally installs pinned dependencies, checks types and contracts, builds and verifies server startup. Only unambiguous generated imports qualify for one local repair per supported stage. Reports retain failed checks and retries. MongoDB restart testing requires explicit selection.'
};

const external = [
  { name: 'Base UI', role: 'Use tabs to switch between related groups of actions or records.', url: 'https://base-ui.com/react/components/tabs' },
  { name: 'daisyUI', role: 'Use cards for offerings and steps for a sequence of tasks.', url: 'https://daisyui.com/components/' },
  { name: 'shadcn/ui', role: 'Review component source and repository-specific installation instructions.', url: 'https://ui.shadcn.com/docs/mcp' },
  { name: 'Radix Primitives', role: 'Inspect accessible interaction patterns for dialogs, menus, and disclosures.', url: 'https://www.radix-ui.com/primitives/docs/overview/introduction' },
  { name: 'shadcn/ui Blocks', role: 'Browse MIT-licensed compositions that can be adapted to the project’s own design tokens.', url: 'https://ui.shadcn.com/blocks' },
  { name: 'React Aria', role: 'Reference keyboard behavior and accessible interaction patterns for complex components.', url: 'https://react-spectrum.adobe.com/react-aria/' },
  { name: 'Playwright', role: 'Run the generated journey in a browser and verify interaction and responsiveness.', url: 'https://playwright.dev/docs/intro' }
];

const fieldExamples = {
  text: { key: 'name', label: 'Name', type: 'text' },
  number: { key: 'estimate', label: 'Estimate', type: 'number' },
  date: { key: 'dueDate', label: 'Due date', type: 'date' },
  boolean: { key: 'active', label: 'Active', type: 'boolean' },
  select: { key: 'phase', label: 'Phase', type: 'select', options: ['Brief', 'Design', 'Delivered'] },
  relation: { key: 'client', label: 'Client', type: 'relation', collection: 'clients' }
};

const string = { type: 'string' };
const array = items => ({ type: 'array', items });
const object = (properties, required = Object.keys(properties)) => ({ type: 'object', additionalProperties: false, properties, required });
const choice = values => ({ type: 'string', enum: Object.keys(values) });
const options = values => ({ type: 'string', enum: values });
const integer = { type: 'integer', minimum: 2, maximum: 4 };
const content = object({ title: string, body: string });
const layoutNode = depth => object({
  component: choice(nodeAdapters),
  kind: options(depth ? ['group', 'copy', 'link', 'disclosure', 'count'] : ['copy', 'link', 'disclosure', 'count']),
  title: string, body: string, route: string, collection: string, treatment: options(['plain', 'panel', 'accent']),
  ...(depth ? { columns: integer, children: array(layoutNode(depth - 1)) } : {})
}, ['kind']);
const sectionSchema = object({ type: choice(sections), heading: string, component: choice(blocks), columns: integer,
  items: array(content), collections: array(string), nodes: array(layoutNode(2)) }, ['type', 'heading']);
const designSchema = object({ palette: choice(palettes), typography: options(fontChoices), spacing: options(spacingChoices),
  radius: options(radiusChoices), navigation: options(navigationChoices), motion: options(motionChoices), accent: string, rationale: string },
['palette', 'typography', 'spacing', 'radius', 'navigation', 'motion']);
const fieldSchema = object({ key: string, label: string, type: choice(fieldExamples), options: array(string), collection: string }, ['key', 'label', 'type']);
const responseSchema = object({
  title: string,
  description: string,
  layout: choice(layouts),
  design: designSchema,
  pages: array(object({ route: string, label: string, heading: string, body: string, sections: array(sectionSchema),
    hero: options(Object.keys(blocks).filter(id => blocks[id].slot === 'hero')), eyebrow: string,
    action: object({ route: string, label: string }) }, ['route', 'label', 'heading', 'body', 'hero', 'sections'])),
  entities: array(object({ slug: string, label: string, view: { type: 'string', enum: ['cards', 'table'] }, fields: array(fieldSchema) }))
}, ['title', 'description', 'design', 'pages', 'entities']);

const designGuidance = {
  direction: 'Design for the audience and task. Choose a palette, typography, spacing, navigation, corner radius and restrained motion as a coherent direction. Vary hero and section components per page. Explain the visual choice briefly in design.rationale. Use accent only for an intentional, high-contrast six-digit hex color.',
  composition: 'Choose registry components by slot and purpose. When the standard sections do not fit a page, make a composition section from grouped copy, internal actions, disclosures and live record counts. Nest groups for different layouts. Use counts only for actual collections, and routes only for approved pages or record lists. Set columns from 2 to 4 when columns improve scanning.',
  quality: 'Keep keyboard focus visible, make navigation wrap on small screens, and let the app respect reduced motion. Add labels only when they convey information. Do not invent results, organizations, customer quotes, or product claims.'
};

const resources = {
  'codesentinel://builder/design-patterns': { name: 'Builder design patterns', layouts, sections, external, designGuidance },
  'codesentinel://builder/component-catalog': { name: 'Build-ready component catalog', blocks, palettes, schema: designSchema,
    nodeAdapters, automatic: Object.fromEntries(Object.entries(adapters).filter(([, block]) => block.requires)),
    references: external, upstreamComponents: searchDesignReferences('') },
  'codesentinel://builder/harness': { name: 'Builder harness and verification',
    planning: { local: 0, ai: 1, 'ai-repair': 'Up to two requests when the first returned plan needs correction' },
    tools: ['plan_project', 'search_components', 'get_component_context', 'generate_project'],
    workflow: ['Select a stack and plan', 'Check pages, data dependencies and component fit', 'Review design and approve', 'Stage files and check dependency pins', 'Verify contracts, production build and direct routes', 'Optionally test MongoDB across an API restart', 'Save the local project and report'],
    persistence: 'Choose Build and Test MongoDB in VS Code to run a temporary local mongod. The regular build skips persistence testing.',
    visual: 'Choose Build and Check UI at approval to check 390, 768 and 1440 px in a local browser. Database apps require isolated mongod. Known sizing defects allow one CSS repair and rebuild. Inspect docs/visual and the report.',
    evidence: 'Read docs/build-report.json or the active project build-report resource. Skipped checks are explicit.' },
  'codesentinel://builder/sdlc': { name: 'Builder SDLC and release checks', ...guidance, fieldExamples }
};

module.exports = { layouts, sections, fieldExamples, guidance, designGuidance, resources, responseSchema, componentExample };
