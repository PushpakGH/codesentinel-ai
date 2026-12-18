const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { STACKS } = require('./projectSpec');
const { describeBlueprint, describeApi } = require('./blueprintArtifacts');
const { designRules } = require('./designPlan');
const { adapters, selectedLibraries } = require('../registry/designBlocks');

const templates = path.join(__dirname, 'templates');
const workspaceManifests = ['apps/web/package.json', 'apps/api/package.json', 'packages/contracts/package.json'];

function writeRegistryIndex(components) {
  const lines = [
    'import type { ComponentType, ReactNode } from "react";',
    'import type { LayoutNode, Section } from "./model";',
    ...components.map(([, block]) => `import { ${block.entry} } from "./${block.entry}";`),
    '',
    'export type RegistrySectionProps = { section: Section; renderNode: (node: LayoutNode) => ReactNode };',
    '',
    'export const registrySections: Readonly<Record<string, ComponentType<RegistrySectionProps> | undefined>> = {',
    ...components.filter(([, block]) => !block.kind).map(([id, block]) => `  ${JSON.stringify(id)}: ${block.entry},`),
    '};',
    '',
    'export type RegistryNodeProps = { node: LayoutNode; children?: ReactNode; count?: number | null };',
    'export const registryNodes: Readonly<Record<string, ComponentType<RegistryNodeProps> | undefined>> = {',
    ...components.filter(([, block]) => block.kind).map(([id, block]) => `  ${JSON.stringify(id)}: ${block.entry},`),
    '};',
    ''
  ];
  return lines.join('\n');
}

async function writeTemplate(destination, spec, projectPath, coverage = undefined) {
  const flavor = { nextjs: 'next', 'vite-react': 'vite', mern: 'mern' }[spec.stack];
  const web = flavor === 'mern' ? 'apps/web/' : '';
  const model = flavor === 'mern' ? 'packages/contracts/index.ts' : 'src/model.ts';
  const modelDir = path.posix.dirname(model);
  const files = {
    'package.json': `${flavor}/package.json`,
    'package-lock.json': `${flavor}/package-lock.json`,
    'tsconfig.json': 'shared/tsconfig.json.template',
    [`${web}src/Site.tsx`]: 'shared/Site.tsx.template',
    [`${web}src/Records.tsx`]: 'shared/Records.tsx.template',
    [model]: 'shared/model.ts.template'
  };
  const selected = selectedLibraries(spec);
  if (spec.access !== 'private') files[`${web}src/Account.tsx`] = 'shared/LocalAccess.tsx.template';
  if (spec.entities.length) files[flavor === 'mern' ? 'apps/api/auth.ts' : 'src/auth.ts'] = 'shared/auth.ts.template';
  const registryComponents = selected.filter(({ block }) => !block.requires).map(({ id, block }) => [id, block]);
  for (const { block } of selected) files[`${web}src/${block.entry}.tsx`] = `shared/${block.entry}.tsx.template`;
  if (flavor === 'next') {
    Object.assign(files, {
      'app/layout.tsx': 'next/layout.tsx.template',
      'app/[[...slug]]/page.tsx': 'next/page.tsx.template',
      'app/api/health/route.ts': 'next/health.ts.template'
    });
    if (spec.entities.length) {
      files['app/api/[collection]/[[...id]]/route.ts'] = 'next/records.ts.template';
      files['src/mongo.ts'] = 'shared/mongo.ts.template';
    }
  } else {
    files[`${web}index.html`] = 'shared/index.html.template';
    files[`${web}src/main.tsx`] = 'shared/main.tsx.template';
  }
  if (flavor === 'mern') {
    Object.assign(files, {
      'apps/web/vite.config.ts': 'mern/vite.config.ts.template',
      'apps/api/server.ts': 'mern/server.ts.template',
      'apps/api/mongo.ts': 'shared/mongo.ts.template',
      'scripts/dev.mjs': 'mern/dev.mjs.template'
    });
    for (const manifest of workspaceManifests) files[manifest] = `mern/${manifest}`;
  }

  const manifestPath = `${web}package.json`;
  const manifest = JSON.parse(await fs.readFile(path.join(templates, files[manifestPath]), 'utf8'));
  const lock = JSON.parse(await fs.readFile(path.join(templates, files['package-lock.json']), 'utf8'));
  const locked = lock.packages[web ? 'apps/web' : ''];
  const selectedPackages = new Set(selected.map(({ block }) => block.dependency));
  for (const { dependency } of Object.values(adapters)) {
    if (!dependency || selectedPackages.has(dependency)) continue;
    delete manifest.dependencies[dependency];
    delete locked.dependencies[dependency];
  }
  const components = selected.map(({ id, routes, block: { registry, upstreamName, entry, dependency, url } }) => {
    const version = manifest.dependencies[dependency];
    if (!version || version !== locked.dependencies[dependency] || version !== lock.packages[`node_modules/${dependency}`]?.version) {
      throw new Error(`Missing or mismatched package pin for ${id}.`);
    }
    return { id, registry, upstreamName, routes, file: `${web}src/${entry}.tsx`, dependency, version, url };
  });
  delete files[manifestPath];
  delete files['package-lock.json'];
  const databaseName = `codesentinel_${createHash('sha256').update(projectPath).digest('hex').slice(0, 14)}`;
  const outputs = {
    [manifestPath]: JSON.stringify(manifest, null, 2) + '\n',
    'package-lock.json': JSON.stringify(lock, null, 2) + '\n',
    [`${web}src/site.css`]: (await fs.readFile(path.join(templates, 'shared/site.css.template'), 'utf8')) + '\n' + designRules(spec.design),
    [`${web}src/RegistrySections.ts`]: writeRegistryIndex(registryComponents),
    [`${modelDir}/project.json`]: JSON.stringify({ ...spec, databaseName }, null, 2) + '\n',
    'docs/blueprint.md': describeBlueprint(spec, coverage),
    'scripts/contract.test.mjs': (await fs.readFile(path.join(templates, 'shared/contract-test.mjs.template'), 'utf8')).replace('__MODEL_PATH__', `../${model}`),
    'AGENTS.md': '# Generated project guidance\n\nUse `docs/blueprint.md` to understand routes, data, and user journeys. Read `docs/build-report.json` for the initial build evidence and skipped checks. Keep API documentation aligned with changes using `docs/openapi.json` when present. Run `npm run typecheck`, `npm run test:contract`, and `npm run build` before handoff. Start the app locally and verify the changed journey.\n',
    '.gitignore': 'node_modules/\n.next/\ndist/\n.env\n.env.*\n!.env.example\n*.tsbuildinfo\n',
    'README.md': readme(spec)
  };
  if (flavor !== 'vite') outputs['docs/openapi.json'] = JSON.stringify(describeApi(spec, databaseName), null, 2) + '\n';
  if (spec.entities.length) outputs['.env.example'] = `MONGODB_URI=mongodb://127.0.0.1:27017\nMONGODB_DATABASE=${databaseName}\n`;
  if (flavor === 'mern') {
    outputs['apps/api/model.ts'] = "export * from '../../packages/contracts/index.ts';\n";
    outputs['apps/web/src/model.ts'] = "export * from '../../../packages/contracts/index.ts';\n";
  }
  const paths = [];
  for (const name of Object.keys({ ...files, ...outputs })) {
    const output = path.join(destination, name);
    await fs.mkdir(path.dirname(output), { recursive: true });
    if (Object.hasOwn(files, name)) await fs.copyFile(path.join(templates, files[name]), output);
    else await fs.writeFile(output, outputs[name], 'utf8');
    paths.push(name);
  }
  return { files: paths, evidence: { components } };
}

function readme(spec) {
  const database = spec.entities.length ? [
    '', 'Start a local MongoDB server on port 27017 before using the records page.',
    `To use a different database, copy \`.env.example\` to \`.env\` and set the connection variables. The browser uses same-origin endpoints for ${spec.entities.map(entity => `\`/api/${entity.slug}\``).join(', ')}.`,
    ...(spec.access === 'private' ? [
      '', '## Private accounts', '',
      'Visit `/register` to create a username and password. Sign in at `/login`. Registration is open to anyone who can reach the app. Each account has its own records, counts and relationships. The generated schema and static assets are public.',
      'Use a dedicated MongoDB database per app. Existing ownerless records stay hidden. Do not assign them automatically. Users, sessions and login counters use the reserved `_auth_` collections.',
      'Passwords use salted scrypt hashes. Sessions expire after 12 hours and are revoked on sign-out. If writing an API client, send the session cookie and the `X-Workspace` header set to `1` for changes. See `docs/openapi.json`.',
      'This is a local starter. For deployment use HTTPS, restrict registration as needed, configure trusted hosts, and add account recovery and abuse monitoring. It has no administrator, team sharing, email verification or password reset.'
    ] : ['The starter binds to localhost and is designed for one local user. Add authentication and access controls before exposing it to other users.'])
  ] : [];
  return [
    `# ${STACKS[spec.stack]} project`, '',
    'Use Node.js 22.18+ on the 22.x line, or Node.js 24+. Run these commands in the project folder.', '',
    '```sh', 'npm ci --ignore-scripts', 'npm run dev', '```', ...database, '',
    'Read `docs/blueprint.md` for the app structure and acceptance checks. Run `npm run typecheck`, `npm run test:contract`, and `npm run build`. Run `npm start` after a production build to serve it locally.', '',
    spec.stack === 'mern' ? 'The workspace contains `apps/web`, `apps/api`, and `packages/contracts`. Development proxies API requests from Vite to Express. The production server serves both the React build and API.' :
      spec.stack === 'nextjs' ? 'Next.js App Router handles navigation and provides `/api/health`. The project plan lives in `src/project.json`.' : 'The project plan and routes live in `src/project.json`.', ''
  ].join('\n');
}

module.exports = { writeTemplate };
