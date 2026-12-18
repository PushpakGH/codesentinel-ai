// @ts-check
const { createHash, randomUUID } = require('node:crypto');
const { diagnose } = require('./buildRepair');

const reportPath = 'docs/build-report.json';

function createBuildReport() {
  const id = randomUUID();
  const started = Date.now();
  const checks = [];
  let plan;

  return {
    approved(spec, source, planning, testMongo, repository, visual = false, scope = undefined) {
      plan = { source, access: spec.access, blueprintSha256: createHash('sha256').update(JSON.stringify(spec)).digest('hex'), planning,
        ...(repository ? { repository: { matchedFiles: repository.matches.length, suggestedCollections: repository.entities.length } } : {}),
        visual, scope, ...(spec.entities.length ? { testMongo } : {}) };
    },
    async run(check, operation) {
      const time = Date.now();
      try {
        const result = await operation();
        checks.push({ check, status: 'passed', durationMs: Date.now() - time, ...(result?.evidence ? { evidence: result.evidence } : {}) });
        return result;
      } catch (error) {
        const diagnosis = diagnose(check, error);
        checks.push({ check, status: 'failed', durationMs: Date.now() - time, ...(diagnosis ? { diagnosis } : {}),
          ...(check === 'visual verification' && error.layout ? { evidence: error.layout } : {}) });
        throw error;
      }
    },
    skipped(check, reason) { checks.push({ check, status: 'skipped', reason }); },
    snapshot(status) {
      return { version: 1, id, status, startedAt: new Date(started).toISOString(), durationMs: Date.now() - started,
        ...(plan ? { plan } : {}), checks: checks.slice() };
    }
  };
}

module.exports = { createBuildReport, reportPath };
