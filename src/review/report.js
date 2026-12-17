// @ts-check
const { SEVERITIES, fingerprint, reviewSource } = require('./reviewEngine');
const { realpath } = require('node:fs/promises');
const { readSource, within } = require('./sources');

async function reviewBatch(entries, options = {}) {
  const { signal, onFile = () => {}, mode = 'ai' } = options;
  const results = [];
  let unavailable = false;
  for (let index = 0; index < entries.length; index++) {
    signal?.throwIfAborted();
    const entry = entries[index];
    onFile(entry, index);
    try {
      let source = entry.source;
      if (source === undefined) {
        const filename = await realpath(entry.fullPath);
        if (options.folderPath && !within(options.folderPath, filename)) throw new Error('Source moved outside the review folder.');
        source = await readSource(filename);
      }
      const outcome = await reviewSource({ ...options, ...entry, source, mode: unavailable ? 'local' : mode });
      if (unavailable && outcome.status !== 'skipped') {
        outcome.status = 'partial';
        outcome.reason = 'Local checks ran after the AI provider became unavailable.';
      }
      unavailable ||= outcome.ai === 'unavailable';
      results.push({ file: entry.file, fullPath: entry.fullPath, uri: entry.uri, sourceHash: fingerprint(source),
        linesOfCode: source ? source.split(/\r\n|\r|\n/).length : 0, language: entry.language, ...outcome });
    } catch {
      signal?.throwIfAborted();
      results.push({ file: entry.file, fullPath: entry.fullPath, status: 'skipped', issues: [], reason: 'Source could not be read.' });
    }
  }
  return results;
}

/**
 * @param {Array} results
 * @param {{title?:string, skipped?:number, limited?:boolean, start?:number, mode?:string, folderPath?:string}} [options]
 */
function makeReport(results, { title = 'Code review', skipped = 0, limited = false, start = Date.now(), mode = 'ai', folderPath } = {}) {
  const issues = results.flatMap(result => result.issues.map(issue => ({ ...issue, file: result.file,
    filePath: result.fullPath, uri: result.uri, sourceHash: result.sourceHash })));
  issues.sort((a, b) => SEVERITIES[b.severity] - SEVERITIES[a.severity] || a.line - b.line);
  const counts = Object.fromEntries(Object.keys(SEVERITIES).map(severity => [severity, issues.filter(item => item.severity === severity).length]));
  const summary = { ...counts, totalIssues: issues.length, totalFiles: results.length,
    reviewed: results.filter(item => item.status === 'complete').length,
    partial: results.filter(item => item.status === 'partial').length,
    skipped: skipped + results.filter(item => item.status === 'skipped').length,
    totalLOC: results.reduce((sum, item) => sum + (item.linesOfCode || 0), 0), limited, folderPath,
    riskScore: Math.min(100, issues.reduce((sum, item) => sum + SEVERITIES[item.severity], 0)) };
  const filesByRisk = results.filter(item => item.issues.length).map(item => ({ file: item.file, fullPath: item.fullPath,
    issues: item.issues.length, sourceHash: item.sourceHash, findings: item.issues }));
  return { title, metadata: { latency: Date.now() - start, mode, timestamp: new Date().toISOString() }, summary,
    issues, filesByRisk, sources: results.map(({ file, status, reason }) => ({ file, status, reason })) };
}

function reviewSummary(report) {
  const { summary } = report;
  const scope = `${summary.reviewed} reviewed, ${summary.partial} partial, ${summary.skipped} skipped${summary.limited ? ', file limit reached' : ''}`;
  return `${summary.totalIssues} finding${summary.totalIssues === 1 ? '' : 's'} · ${scope}`;
}

function dependencySummary({ dependencies }) {
  if (!dependencies) return '';
  const { modules, imports, missingChecked, mostImported } = dependencies;
  return [`${modules} modules · ${imports} resolved relative imports on disk`,
    mostImported.length && `Most imported by other files — ${mostImported.map(item => `${item.file} (${item.consumers})`).join(', ')}`,
    !missingChecked && 'Unresolved imports were not checked because the inventory was incomplete.'].filter(Boolean).join('\n');
}

module.exports = { reviewBatch, makeReport, reviewSummary, dependencySummary };
