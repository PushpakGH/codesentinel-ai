const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { reviewSource } = require('../src/review/reviewEngine');
const { reviewBatch, makeReport } = require('../src/review/report');
const { stagedSources, addedLines } = require('../src/review/gitReview');
const { proposeFix, assertCurrent } = require('../src/review/fixEngine');
const { reportHtml } = require('../src/review/reportHtml');

const finding = { type: 'bug', severity: 'high', line: 2, evidence: 'return left - right;',
  title: 'Subtracts the arguments', description: 'The function name indicates addition.', suggestion: 'Use addition.' };
const source = 'function add(left, right) {\n  return left - right;\n}';
const reply = (issues, confidence = 95) => JSON.stringify({ issues, confidence });

test('review ties findings to the selection offset and discards unsupported evidence', async () => {
  const generate = jest.fn(async () => reply([finding, { ...finding, line: 8 }, { ...finding, evidence: 'unrelated' }]));
  const result = await reviewSource({ source, language: 'javascript', fragment: true, startLine: 12, generate });
  expect(generate).toHaveBeenCalledTimes(1);
  expect(result).toMatchObject({ status: 'partial', issues: [{ line: 13, evidence: finding.evidence }] });
  expect(result.reason).toContain('2 unsupported');
});

test('limits a staged review to added lines and follows the security preference', async () => {
  const generate = async () => reply([finding, { ...finding, line: 1, evidence: 'function add', type: 'bug' }, { ...finding, type: 'security' }]);
  const result = await reviewSource({ source, focusLines: [2], security: false, language: 'javascript', generate });
  expect(result).toMatchObject({ status: 'partial', issues: [{ line: 2, type: 'bug' }] });
});

test('an optional second pass checks the existing findings only', async () => {
  const generate = jest.fn().mockResolvedValueOnce(reply([finding], 50)).mockResolvedValueOnce(reply([finding]));
  const result = await reviewSource({ source, language: 'javascript', verify: true, generate });
  expect(result).toMatchObject({ status: 'complete', secondPass: true, issues: [finding] });
  expect(generate).toHaveBeenCalledTimes(2);
});

test('preserves local syntax evidence if the provider fails and avoids further failed calls in a batch', async () => {
  const generate = jest.fn().mockRejectedValue(new Error('offline'));
  const entries = [{ file: 'a.js', source: 'const broken = ;', language: 'javascript' },
    { file: 'b.js', source: 'const other = ;', language: 'javascript' }];
  const report = makeReport(await reviewBatch(entries, { generate }));
  expect(generate).toHaveBeenCalledTimes(1);
  expect(report.summary).toMatchObject({ reviewed: 0, partial: 2, totalIssues: 2 });
  expect(report.issues.every(issue => issue.source === 'local')).toBe(true);
});

test('malformed output remains partial and a potential key is kept out of provider input', async () => {
  const invalid = await reviewSource({ source, language: 'javascript', generate: async () => 'All looks great' });
  expect(invalid).toMatchObject({ status: 'partial', ai: 'unavailable' });
  const generate = jest.fn();
  const sensitive = await reviewSource({ source: 'const password = "pretend-local-fixture-password";', language: 'javascript', generate });
  expect(sensitive).toMatchObject({ status: 'partial', ai: 'blocked' });
  expect(generate).not.toHaveBeenCalled();
});

test('keeps Gemini authorization keys out of review and fix prompts even without a credential label', async () => {
  const fixture = `const value = "AQ.${'A'.repeat(48)}-";`;
  const generate = jest.fn();
  const result = await reviewSource({ source: fixture, language: 'javascript', generate });
  expect(result).toMatchObject({ status: 'partial', ai: 'blocked' });
  const snapshot = { source: fixture, language: 'javascript', start: 0, end: fixture.length };
  await expect(proposeFix(snapshot, { generate })).rejects.toThrow('may contain a credential');
  expect(generate).not.toHaveBeenCalled();
});

test('reports unsupported local languages and honors cancellation', async () => {
  expect(await reviewSource({ source: 'print(1)', language: 'python', mode: 'local' })).toMatchObject({ status: 'skipped' });
  const controller = new AbortController();
  await expect(reviewSource({ source, signal: controller.signal, generate: async () => { controller.abort(); return reply([finding]); } })).rejects.toThrow();
});

test('parses diff hunks across separately staged additions', () => {
  const diff = '@@ -2 +2 @@\n-old\n+new\n@@ -7,0 +8,2 @@\n+line 8\n+line 9\n';
  expect([...addedLines(diff)]).toEqual([[2, 'new'], [8, 'line 8'], [9, 'line 9']]);
});

test('reads and reviews the actual index while preserving unstaged and untracked files', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codesentinel-git-test-'));
  function git(...args) {
    return execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd: root, encoding: 'utf8' });
  }
  try {
    git('init', '--quiet');
    const main = path.join(root, 'math file.ts');
    await fs.writeFile(main, 'export function add() { return 1; }\n');
    git('add', '--', 'math file.ts');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '--quiet', '--no-gpg-sign', '-m', 'Fixture');
    await fs.writeFile(main, 'export function add() { return 1; }\nexport const count: number = ;\n');
    git('add', '--', 'math file.ts');
    const indexBefore = git('diff', '--cached');
    const working = 'export const count = 42;\n';
    await fs.writeFile(main, working);
    await fs.writeFile(path.join(root, 'untracked.ts'), 'export const other = ;\n');
    // An extension host can forward a Git config count while withholding its values.
    const names = ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0'];
    const previous = names.map(name => process.env[name]);
    process.env.GIT_CONFIG_COUNT = '1';
    process.env.GIT_CONFIG_KEY_0 = 'core.autocrlf';
    delete process.env.GIT_CONFIG_VALUE_0;
    let result;
    try { result = await stagedSources(root); }
    finally {
      names.forEach((name, index) => {
        if (previous[index] === undefined) delete process.env[name];
        else process.env[name] = previous[index];
      });
    }
    expect(result.sources).toHaveLength(1);
    expect(result.sources[0]).toMatchObject({ file: 'math file.ts', focusLines: [2] });
    expect(result.sources[0].source).toContain('count: number = ;');
    const report = makeReport(await reviewBatch(result.sources, { mode: 'local' }));
    expect(report.issues).toMatchObject([{ file: 'math file.ts', line: 2, type: 'syntax' }]);
    expect(await fs.readFile(main, 'utf8')).toBe(working);
    expect(git('diff', '--cached')).toBe(indexBefore);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('fix applies only a selected range in the candidate and blocks new syntax errors', async () => {
  const offset = source.indexOf('left - right');
  const snapshot = { source, language: 'javascript', start: offset, end: offset + 'left - right'.length };
  const proposal = await proposeFix(snapshot, { generate: async () => JSON.stringify({ replacement: 'left + right' }) });
  expect(proposal).toMatchObject({ status: 'ready', candidate: source.replace('left - right', 'left + right'), syntaxChecked: true });
  await expect(proposeFix(snapshot, { generate: async () => JSON.stringify({ replacement: 'left + (' }) })).rejects.toThrow('introduces a syntax error');
});

test('fixes reject different documents and changed contents even if the selection stayed the same', () => {
  const snapshot = { uri: 'file:///fixture.js', source, version: 2 };
  const original = { uri: { toString: () => snapshot.uri }, getText: () => source, version: 2 };
  expect(() => assertCurrent(snapshot, original)).not.toThrow();
  expect(() => assertCurrent(snapshot, { ...original, version: 3 })).toThrow('document changed');
  expect(() => assertCurrent(snapshot, { ...original, getText: () => `${source}\n// Other edit` })).toThrow('document changed');
  expect(() => assertCurrent(snapshot, { ...original, uri: { toString: () => 'file:///other.js' } })).toThrow('document changed');
});

test('review panel escapes model content and describes missing coverage', () => {
  const report = makeReport([{ status: 'partial', file: 'test.js', reason: 'Provider unavailable', issues: [
    { ...finding, title: '<img src=x>', description: '<script>untrusted</script>' }
  ] }]);
  const html = reportHtml(report, 'test-nonce', 'test-id');
  expect(html).toContain("default-src 'none'");
  expect(html).toContain('&lt;script&gt;untrusted&lt;/script&gt;');
  expect(html).not.toContain('<img src=x>');
  expect(html).toContain('1 partial');
});
