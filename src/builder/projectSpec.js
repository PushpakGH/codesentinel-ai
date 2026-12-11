const STACKS = Object.freeze({ nextjs: 'Next.js', 'vite-react': 'React + Vite', mern: 'MERN' });
const SPEC_VERSION = 2;
const MAX_PROMPT_LENGTH = 6000;
const { layouts, sections, fieldExamples, guidance, responseSchema } = require('./blueprintContext');
const SLUG = /^[a-z][a-z0-9-]{0,30}$/;

const DOMAINS = [
  [/\b(?:inventory|stock|warehouse)\b/i, 'Inventory', 'items', 'Item', [
    { key: 'name', label: 'Item name', type: 'text' },
    { key: 'quantity', label: 'Quantity', type: 'number' },
    { key: 'location', label: 'Location', type: 'text' }
  ]],
  [/\b(?:events?|attendees?|check[ -]?ins?)\b/i, 'Event check-ins', 'attendees', 'Attendee', [
    { key: 'name', label: 'Attendee name', type: 'text' },
    { key: 'event', label: 'Event', type: 'text' },
    { key: 'checkedIn', label: 'Checked in', type: 'boolean' }
  ]],
  [/\b(?:to[ -]?do|tasks?)\b/i, 'Task tracker', 'tasks', 'Task', [
    { key: 'name', label: 'Task name', type: 'text' },
    { key: 'dueDate', label: 'Due date', type: 'date' },
    { key: 'done', label: 'Completed', type: 'boolean' }
  ]]
];

function selectStack(prompt, choice = 'auto') {
  if (['react', 'vite'].includes(choice)) return 'vite-react';
  if (choice !== 'auto') {
    if (!Object.hasOwn(STACKS, choice)) throw new Error('Choose Next.js, React + Vite, or MERN.');
    return choice;
  }
  if (/\bmern\b/i.test(prompt)) return 'mern';
  if (/\bnext(?:\.js|js)\b/i.test(prompt)) return 'nextjs';
  if (/\b(?:mongodb|express|full[ -]?stack|backend)\b/i.test(prompt)) return 'mern';
  return /\b(?:react|vite)\b/i.test(prompt) ? 'vite-react' : 'nextjs';
}

function createLocalSpec(prompt, stack, title) {
  const database = stack === 'mern' || (stack === 'nextjs' && /\b(?:mongo(?:db)?|database|persist\w*|full[ -]?stack|backend|crud)\b/i.test(prompt));
  if (stack === 'vite-react' && /\b(?:mongodb|database|express|full[ -]?stack|backend)\b/i.test(prompt)) {
    throw new Error('This request needs a server. Choose MERN or Next.js with MongoDB.');
  }
  const domain = DOMAINS.find(([pattern]) => pattern.test(prompt));
  const [, domainTitle, slug, label, fields] = domain || [null, title, 'records', 'Record', [
    fieldExamples.text, { key: 'notes', label: 'Notes', type: 'text' }
  ]];
  const entities = database ? [{ slug, label, fields, view: 'cards' }] : [];
  const studio = database && /\bclients?\b/i.test(prompt) && /\bprojects?\b/i.test(prompt);
  const name = studio ? 'Studio workspace' : domainTitle;
  if (studio) {
    entities.splice(0, 1,
      { slug: 'clients', label: 'Client', view: 'cards', fields: [{ ...fieldExamples.text, label: 'Client name' }] },
      { slug: 'projects', label: 'Project', view: 'table', fields: [{ ...fieldExamples.text, label: 'Project name' }, fieldExamples.relation, fieldExamples.select] });
  }
  const layout = database ? 'workspace' : /\b(?:studio|neon|launch|product|creative)\b/i.test(prompt) ? 'studio' : 'editorial';
  const home = { route: '/', label: 'Overview', heading: name,
    body: database ? `Create, review, and update ${entities.map(entity => entity.slug).join(' and ')} in one place.` : `Explore ${name}.`,
    sections: studio ? [sections.metrics.shape, { type: 'steps', heading: 'Start a project', items: [
      { title: 'Add a client', body: 'Create a client record to link new projects to.' },
      { title: 'Plan the work', body: 'Add a project, select its client, and track the phase as work progresses.' }
    ] }] : [] };
  const pages = [home];
  for (const [word, heading] of [['about', 'About'], ['features', 'Features'], ['projects', 'Projects'], ['contact', 'Contact']]) {
    if (!entities.some(entity => entity.slug === word) && new RegExp(`\\b${word}\\s+page\\b`, 'i').test(prompt)) {
      pages.push({ route: `/${word}`, label: heading, heading, body: `${heading} for ${name}.`, sections: [] });
    }
  }
  for (const match of prompt.matchAll(/(?:^|[\s`"'])\/(?:[a-z][a-z0-9-]{0,30})(?:\/[a-z][a-z0-9-]{0,30}){0,2}(?=$|[\s,.;!?`"'])/g)) {
    const route = match[0].trim().replace(/^[`"']/, '');
    if (pages.length === 10 || /^\/api(?:\/|$)/.test(route) || pages.some(page => page.route === route) || entities.some(entity => `/${entity.slug}` === route)) continue;
    const words = route.split('/').at(-1).replaceAll('-', ' ');
    const label = words[0].toUpperCase() + words.slice(1);
    pages.push({ route, label, heading: label, body: `${label} at ${name}.`, sections: [] });
  }
  if (/\bfaq\b/i.test(prompt)) {
    const faqPage = pages.find(page => /\/(?:faq|visit|help)$/.test(page.route)) || home;
    faqPage.sections.push({ type: 'faq', heading: 'Common questions', items: [{ title: 'What can I find here?', body: home.body }] });
  }
  return { title: name, description: home.body, layout, pages, entities };
}

function text(value, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /\p{Cc}/u.test(value)) {
    throw new Error('Blueprint contains missing or invalid text.');
  }
  return value.trim();
}

function normalizeEntities(candidate, allowsDatabase, routes) {
  const list = candidate.entities ?? (candidate.entity ? [candidate.entity] : []);
  if (!Array.isArray(list) || (allowsDatabase ? list.length < 1 || list.length > 5 : list.length !== 0)) {
    throw new Error('Database blueprints must define one to five collections.');
  }
  const selections = new Map();
  for (const item of list) {
    if (!item || typeof item.slug !== 'string' || !SLUG.test(item.slug) || item.slug === 'health' ||
        routes.has(`/${item.slug}`) || selections.has(item.slug) || !Array.isArray(item.fields) || !item.fields.length || item.fields.length > 10) {
      throw new Error('Blueprint contains a conflicting collection route or invalid fields.');
    }
    const keys = new Set(['id', 'constructor', 'prototype', 'createdAt', 'updatedAt', 'deletedAt']);
    const fields = item.fields.map(field => {
      if (!field || typeof field.key !== 'string' || !/^[a-z][a-zA-Z0-9]{0,23}$/.test(field.key) || keys.has(field.key) || !Object.hasOwn(fieldExamples, field.type)) {
        throw new Error('Blueprint contains an invalid or duplicate field.');
      }
      keys.add(field.key);
      const result = { key: field.key, label: text(field.label, 40), type: field.type };
      if (field.type === 'select') {
        if (!Array.isArray(field.options) || field.options.length < 2 || field.options.length > 12) throw new Error('Select fields require two to twelve options.');
        result.options = field.options.map(option => text(option, 36));
        if (new Set(result.options).size !== result.options.length) throw new Error('A select field has duplicate options.');
      }
      if (field.type === 'relation') result.collection = text(field.collection, 31);
      return result;
    });
    if (!fields.some(field => field.type === 'text')) throw new Error('Every collection needs a text field to identify its records.');
    const view = item.view ?? 'cards';
    if (!['cards', 'table'].includes(view)) throw new Error('Choose a cards or table records view.');
    selections.set(item.slug, { slug: item.slug, label: text(item.label, 40), view, fields });
    routes.add(`/${item.slug}`);
  }
  const visited = new Set();
  function checkRelation(slug, chain) {
    if (!selections.has(slug)) throw new Error('A relationship points to an unknown collection.');
    if (chain.includes(slug)) throw new Error('Required relationships must allow a record to be created without a cycle.');
    if (visited.has(slug)) return;
    for (const field of selections.get(slug).fields) {
      if (field.type === 'relation') checkRelation(field.collection, [...chain, slug]);
    }
    visited.add(slug);
  }
  for (const slug of selections.keys()) checkRelation(slug, []);
  return [...selections.values()];
}

function normalizeSections(items, entities) {
  if (!Array.isArray(items) || items.length > 5) throw new Error('Use up to five supported sections per page.');
  const collectionSlugs = new Set(entities.map(entity => entity.slug));
  return items.map(section => {
    if (!section || !Object.hasOwn(sections, section.type)) throw new Error('Blueprint contains an unknown section.');
    const heading = text(section.heading, 80);
    if (section.type === 'metrics') {
      const { collections } = section;
      if (!Array.isArray(collections) || !collections.length || collections.some(slug => !collectionSlugs.has(slug)) || new Set(collections).size !== collections.length) {
        throw new Error('Every metric must read a distinct collection in the blueprint.');
      }
      return { type: 'metrics', heading, collections };
    }
    if (!Array.isArray(section.items) || !section.items.length || section.items.length > 6) throw new Error('A content section must have one to six items.');
    return { type: section.type, heading, items: section.items.map(item => ({ title: text(item?.title, 64), body: text(item?.body, 260) })) };
  });
}

function validateSpec(candidate, starter, stack) {
  if (!candidate || !Array.isArray(candidate.pages) || !candidate.pages.length || candidate.pages.length > 10) {
    throw new Error('Blueprint must define one to ten pages.');
  }
  const routes = new Set();
  const pages = candidate.pages.map(page => {
    const { route, label, heading, body } = page || {};
    if (typeof route !== 'string' || !/^\/(?:[a-z][a-z0-9-]{0,30}(?:\/[a-z][a-z0-9-]{0,30}){0,2})?$/.test(route) ||
        /^\/(?:api|_next)(?:\/|$)/.test(route) || routes.has(route)) {
      throw new Error('Blueprint contains an invalid or duplicate route.');
    }
    routes.add(route);
    return { route, label: text(label, 36), heading: text(heading, 80), body: text(body, 480), sections: page.sections ?? [], action: page.action };
  });
  if (!routes.has('/')) throw new Error('Blueprint must include the overview route.');
  const entities = normalizeEntities(candidate, Boolean(starter.entities?.length || starter.entity), routes);
  const layout = candidate.layout ?? starter.layout ?? 'workspace';
  if (!Object.hasOwn(layouts, layout)) throw new Error('Blueprint contains an unknown layout.');
  for (const page of pages) {
    page.sections = normalizeSections(page.sections, entities);
    if (page.action) {
      if (!routes.has(page.action.route)) throw new Error('Page actions must lead to a route in the blueprint.');
      page.action = { label: text(page.action.label, 36), route: page.action.route };
    }
  }
  return { version: SPEC_VERSION, stack, title: text(candidate.title, 80), description: text(candidate.description, 240), layout, pages, entities };
}

function restoreSpec(spec) {
  const hasDatabase = Boolean(spec?.entities?.length || spec?.entity);
  if (!spec || ![1, SPEC_VERSION].includes(spec.version) || !Object.hasOwn(STACKS, spec.stack) ||
      (spec.stack === 'mern' && !hasDatabase) || (spec.stack === 'vite-react' && hasDatabase)) {
    throw new Error('Start a new build to use the current blueprint version.');
  }
  return validateSpec(spec, spec, spec.stack);
}

async function planProject({ prompt, choice, title, propose, signal }) {
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > MAX_PROMPT_LENGTH) {
    throw new Error(`Enter a project description of up to ${MAX_PROMPT_LENGTH} characters.`);
  }
  if (/\b(?:oauth|single sign-on|user authentication|authentication|user roles|role-based|payments?|subscriptions?|file uploads?|multi-tenant|webhooks?)\b/i.test(prompt)) {
    throw new Error('This starter covers content and single-user workflows. The request includes a capability that needs a separate implementation.');
  }
  const stack = selectStack(prompt, choice);
  const starter = createLocalSpec(prompt, stack, title);
  const fallback = validateSpec(starter, starter, stack);
  if (!propose) return { spec: fallback, source: 'template' };
  const databaseEnabled = Boolean(starter.entities.length);
  const context = JSON.stringify({ stack, request: prompt, databaseEnabled, example: starter, layouts,
    sections: Object.values(sections).map(section => section.shape).filter(section => databaseEnabled || section.type !== 'metrics'),
    ...(databaseEnabled ? { fieldExamples } : {}) });
  try {
    const response = await propose(context, { signal, maxTokens: 4200, stream: false, temperature: 0.25, jsonSchema: responseSchema,
      systemPrompt: `CodeSentinel Blueprint v${SPEC_VERSION}. Return a single JSON object shaped like example. ${guidance.product} ${guidance.architecture} ${guidance.implementation} Apply the requested project name and explicit paths. Put FAQ, feature, and metric blocks in the relevant page's sections array. Use pages[].action={label,route} for useful navigation. Entity routes are generated automatically; keep them out of pages. Keep databaseEnabled and stack fixed, and add new pages only for actual user journeys. Return data only, without code or asset URLs.` });
    signal?.throwIfAborted();
    if (typeof response !== 'string' || response.length > 26000) throw new Error('Invalid model response');
    const spec = validateSpec(JSON.parse(response.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')), starter, stack);
    return { spec, source: 'ai' };
  } catch {
    signal?.throwIfAborted();
    return { spec: fallback, source: 'template', notice: 'AI planning was unavailable or invalid. Review the local starter scope before building.' };
  }
}

module.exports = { STACKS, SPEC_VERSION, MAX_PROMPT_LENGTH, planProject, selectStack, validateSpec, restoreSpec };
