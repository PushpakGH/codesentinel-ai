// @ts-check
const { pageComponents, adapters, requestedBlocks } = require('../registry/designBlocks');
const { responseSchema } = require('./blueprintContext');
const { hasSensitiveSource } = require('../services/sensitiveSource');

function validateBrief(prompt) {
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 6000) {
    throw new Error('Enter a project description of up to 6000 characters.');
  }
  if (hasSensitiveSource(prompt)) throw new Error('Remove credentials from the project description before planning.');
  if (/[\u202a-\u202e\u2066-\u2069]/u.test(prompt)) throw new Error('Remove hidden text direction overrides from the brief.');
}

// Some providers ignore additionalProperties. Inspect nested objects before the
// normalizer projects them to the subset the starter can actually execute.
function unsupportedFields(value, schema = responseSchema, root = true) {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return !schema.items || value.some(item => unsupportedFields(item, schema.items, false));
  return Object.entries(value).some(([key, item]) => {
    if (root && ['stack', 'access', 'version', 'entity'].includes(key)) {
      return key === 'entity' && unsupportedFields(item, responseSchema.properties.entities.items, false);
    }
    return !schema.properties || !Object.hasOwn(schema.properties, key) || unsupportedFields(item, schema.properties[key], false);
  });
}

/** @type {Array<[RegExp, string]>} */
const risks = [
  [/\b(?:roles?|permissions?|rbac|acl|approv(?:er|al)s?|audit(?:able)?|authori[sz]ation|invites?|invitations?|multi[ -]?tenant|sso|oauth\w*|single sign[ -]?on|(?:google|github|social) (?:login|sign[ -]?in))\b/i,
    'Requires an access or workflow policy beyond owner-only accounts'],
  [/\b(?:payments?|subscriptions?|webhooks?|uploads?|attachments?|attach|billing|checkout)\b/i,
    'Requires a separate integration'],
  [/\b(?:django|fastapi|flask|postgres(?:ql)?|mysql|redis|sqlite|rails|spring|rust|svelte\w*|vue\w*|angular|python|golang|laravel|flutter|swift|kotlin|java|dotnet|ruby|php)\b|\.net\b|\b(?:in|using|with) go\b/i,
    'Requested technology needs a custom stack']
];

function splitBrief(prompt) {
  validateBrief(prompt);
  const parts = prompt.split(/[,;\n]+|[.!?](?=\s|$)|\s+(?:with|and|plus|including)\s+/i).map(s => s.trim()).filter(Boolean);
  if (parts.length > 100) throw new Error('Split this brief into smaller changes with up to 100 clauses each.');
  return parts.length ? parts : [prompt];
}

function normalize(text) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}/]+/gu, ' ').trim();
}

// Positive evidence comes exclusively from structural fields. Titles, marketing
// copy, and a model's own claim that a feature is done cannot satisfy a check.
function capabilities(spec) {
  const facts = new Map();
  const add = (evidence, ...phrases) => {
    for (const phrase of phrases) if (phrase) facts.set(normalize(phrase), evidence);
  };
  add(spec.stack, 'react', 'site', 'visitor site', 'website', 'portfolio', 'studio', 'workspace', 'creative studio');
  if (spec.stack === 'nextjs') add(spec.stack, 'next.js', 'nextjs');
  else add(spec.stack, 'vite');
  if (spec.stack === 'mern') add(spec.stack, 'mern', 'express', 'node.js');
  if (spec.access === 'private') add('owner accounts', 'private', 'accounts', 'user accounts', 'login', 'sign in', 'authentication');
  if (spec.design.palette === 'graphite') add('graphite', 'dark theme', 'dark mode');
  for (const page of spec.pages) {
    add(page.route, page.route, page.route.slice(1));
    for (const id of pageComponents(page)) {
      const block = adapters[id];
      add(id, id, block.label, ...(block.intents || []));
      if (id === 'base-ui-tabs') add(id, 'tabs');
    }
    for (const { type } of page.sections) {
      add(type, type);
      if (type === 'composition') add(type, 'custom composition', 'composition section');
    }
  }
  if (spec.entities.length) add('MongoDB', 'mongodb', 'database', 'backend', 'crud', 'full stack', 'records');
  for (const { slug, view, fields } of spec.entities) {
    add('/' + slug, slug, '/' + slug);
    if (slug === 'items' && ['name','quantity','location'].every(k => fields.some(f => f.key === k))) {
      add('/items', 'inventory', 'inventory tracker', 'stock', 'warehouse', 'item name');
    }
    if (slug === 'attendees' && fields.some(f => f.key === 'checkedIn')) add('/attendees', 'event check in');
    if (view === 'table') add('/' + slug, 'sortable table', 'table');
    for (const field of fields) add('/' + slug + '.' + field.key, field.key);
  }
  return [...facts.entries()].filter(([phrase]) => phrase).sort(([a], [b]) => b.length - a.length);
}

function assessScope(prompt, spec, needsAccounts = false, unknownOutput = false) {
  if (!prompt) return { status: 'unknown', items: [], reason: 'No original brief supplied. Only the saved blueprint can be checked.' };
  const facts = capabilities(spec);
  const selected = new Set(spec.pages.flatMap(pageComponents));
  const items = splitBrief(prompt).map((phrase, index) => {
    const id = 'R' + (index + 1);
    const evidence = new Set();
    let remaining = ' ' + normalize(phrase) + ' ';
    for (const [term, source] of facts) {
      const needle = ' ' + term + ' ';
      if (!remaining.includes(needle)) continue;
      remaining = remaining.replaceAll(needle, ' ');
      evidence.add(source);
    }
    const residual = remaining.replace(/\b(?:a|an|the|build|create|generate|plan|make|me|for|on|using|include|app|application|project|page|pages)\b/g, '').trim();
    const risk = risks.find(([pattern]) => pattern.test(phrase));
    const missing = [...requestedBlocks(phrase)].find(name => !selected.has(name));
    const reason = risk?.[1] || (missing ? 'Missing component ' + missing :
      residual || !evidence.size ? 'No confirmed starter behavior for the complete clause' : undefined);
    return { id, phrase, evidence: [...evidence], status: risk ? 'blocked' : reason ? 'review' : 'planned', reason };
  });
  const gap = (status, reason) => items.push({ id: 'R' + (items.length + 1), phrase: '', evidence: [], status, reason });
  if (needsAccounts && spec.access !== 'private') gap('blocked', 'The requested accounts would be removed');
  if (unknownOutput) gap('blocked', 'Planner supplied unsupported fields. Review the brief or use custom source.');
  const status = items.some(item => item.status === 'blocked') ? 'blocked' :
    items.some(item => item.status === 'review') ? 'review' : 'planned';
  return { status, items };
}

// Persist only controlled reasons and structural evidence, never the raw brief.
function scopeSummary(scope, deferred = false) {
  return { status: deferred ? 'deferred' : scope.status, ...(scope.reason ? { reason: scope.reason } : {}),
    items: scope.items.map(({ id, status, reason, evidence }) => ({
      id, status: deferred && status === 'review' ? 'deferred' : status, evidence, ...(reason ? { reason } : {})
    })) };
}

function describeScope(scope) {
  if (!scope?.items.length) return scope?.reason || '';
  return scope.items.map(({ id, phrase, status, reason, evidence }) =>
    [id, status, phrase, reason || evidence.join(', ')].filter(Boolean).join(' · ')).join('\n');
}

module.exports = { assessScope, describeScope, scopeSummary, splitBrief, unsupportedFields, validateBrief };
