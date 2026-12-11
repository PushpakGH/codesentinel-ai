const layouts = {
  editorial: { purpose: 'Portfolio, publication, or other content-led public site', composition: 'Editorial hierarchy, wide hero, readable article widths' },
  studio: { purpose: 'Creative studio, launch, or product site', composition: 'Split hero, high-contrast surfaces, flexible feature grid' },
  workspace: { purpose: 'Operational app with frequent filtering, editing, or data review', composition: 'Compact navigation, live counts, and focused records views' }
};

const sections = {
  features: { purpose: 'Explain concrete features or services', shape: { type: 'features', heading: 'What you can do', items: [{ title: 'Plan the work', body: 'See priorities for the next milestone.' }] } },
  steps: { purpose: 'Explain a real workflow in its natural order', shape: { type: 'steps', heading: 'How it works', items: [{ title: 'Create a project', body: 'Give it a clear name and owner.' }] } },
  faq: { purpose: 'Answer actual questions with keyboard-accessible disclosure', shape: { type: 'faq', heading: 'Questions', items: [{ title: 'Where is work saved?', body: 'Records are stored in MongoDB.' }] } },
  metrics: { purpose: 'Read real MongoDB counts for selected collections', shape: { type: 'metrics', heading: 'Current activity', collections: ['projects'] } }
};

const guidance = {
  version: 2,
  product: 'Map the request to real user journeys. Give distinct tasks their own pages. Assign a heading, concrete page copy, and relevant sections. Use layout and tone appropriate to the audience. Skip invented testimonials, fabricated metrics, or placeholder copy.',
  architecture: 'The selected template owns code and dependencies. Express or Next.js provides MongoDB-backed CRUD for the proposed collections. Choose text, number, date, boolean, select, or relation fields. Required relations must form an acyclic dependency graph. Use explicit collection slugs and add an overview at /.',
  implementation: 'A records route is generated for each collection. Use table for structured comparisons and cards for item-focused browsing. Search and editing use the installed primitives. Metrics read live API counts. A call to action must target an approved internal route.',
  release: 'The builder validates the plan, asks for approval, stages files, installs pinned dependencies, checks types and contracts, builds, and verifies server startup. The generated app includes the blueprint and OpenAPI contract.'
};

const external = [
  { name: 'shadcn/ui', role: 'Review component source and repository-specific installation instructions.', url: 'https://ui.shadcn.com/docs/mcp' },
  { name: 'Radix Primitives', role: 'Inspect accessible interaction patterns for dialogs, menus, and disclosures.', url: 'https://www.radix-ui.com/primitives/docs/overview/introduction' },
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
const content = object({ title: string, body: string });
const sectionSchema = object({ type: choice(sections), heading: string, items: array(content), collections: array(string) }, ['type', 'heading']);
const fieldSchema = object({ key: string, label: string, type: choice(fieldExamples), options: array(string), collection: string }, ['key', 'label', 'type']);
const responseSchema = object({
  title: string,
  description: string,
  layout: choice(layouts),
  pages: array(object({ route: string, label: string, heading: string, body: string, sections: array(sectionSchema),
    action: object({ route: string, label: string }) }, ['route', 'label', 'heading', 'body', 'sections'])),
  entities: array(object({ slug: string, label: string, view: { type: 'string', enum: ['cards', 'table'] }, fields: array(fieldSchema) }))
});

const resources = {
  'codesentinel://builder/design-patterns': { name: 'Builder design patterns', layouts, sections, external },
  'codesentinel://builder/sdlc': { name: 'Builder SDLC and release checks', ...guidance, fieldExamples }
};

module.exports = { layouts, sections, fieldExamples, guidance, resources, responseSchema };
