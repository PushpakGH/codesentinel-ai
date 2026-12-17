const { reviewSummary, dependencySummary } = require('./report');
const { SEVERITIES } = require('./reviewEngine');

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = value => String(value ?? '').replace(/[&<>"']/g, match => entities[match]);

function reportHtml(report, nonce, id) {
  const { summary, metadata, sources, issues } = report;
  const incomplete = summary.partial || summary.skipped || summary.limited;
  const outcomes = sources.filter(item => item.reason);
  const filter = issues.length > 0 ? `<label>Severity <select id="severity"><option value="all">All findings</option>${Object.keys(SEVERITIES)
    .map(severity => `<option value="${severity}">${severity}</option>`).join('')}</select></label>` : '';
  const cards = issues.map((issue, index) => {
    const severity = Object.hasOwn(SEVERITIES, issue.severity) ? issue.severity : 'low';
    return `<article data-severity="${severity}">
      <div class="issue-heading"><h2>${escape(issue.title)}</h2><span class="level ${severity}">${severity}</span></div>
      <p class="location">${escape(issue.file)} · Line ${escape(issue.line)} · ${issue.source === 'local' ? 'Local parser' : 'AI finding'}</p>
      <p>${escape(issue.description)}</p>
      ${issue.evidence ? `<pre><code>${escape(issue.evidence)}</code></pre>` : ''}
      ${issue.suggestion ? `<p><strong>Remediation</strong> ${escape(issue.suggestion)}</p>` : ''}
      ${issue.uri || issue.filePath ? `<button type="button" data-index="${index}">Open Source</button>` : ''}
    </article>`;
  }).join('');

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'">
  <title>CodeSentinel Review</title><style nonce="${nonce}">
  *{box-sizing:border-box} body{margin:0;color:var(--vscode-foreground);background:var(--vscode-editor-background);font:var(--vscode-font-size,13px)/1.55 var(--vscode-font-family,system-ui)}
  main{max-width:65rem;margin:0 auto;padding:clamp(.8rem,4vw,2rem)} h1{font-size:1.9rem;margin:0} h2{font-size:1.12rem;margin:0} p,li{overflow-wrap:anywhere}
  header{border-bottom:1px solid var(--vscode-panel-border);margin-bottom:1.2rem;padding-bottom:.75rem} header p,.location{color:var(--vscode-descriptionForeground)}
  .summary-line,.issue-heading{display:flex;justify-content:space-between;align-items:baseline;gap:.65rem;flex-wrap:wrap}
  article,details{border:1px solid var(--vscode-panel-border);border-radius:.35rem;padding:1rem;margin-top:.65rem}
  .level{font-weight:650;text-transform:capitalize}.critical,.high{color:var(--vscode-errorForeground)}.medium{color:var(--vscode-editorWarning-foreground)}
  pre{padding:.55rem;overflow:auto;max-width:100%;background:var(--vscode-textCodeBlock-background);border-radius:.2rem}
  button,select{font:inherit;min-height:2.1rem;border:1px solid var(--vscode-button-border,transparent);padding:.2rem .55rem;border-radius:.2rem}
  button{background:var(--vscode-button-background);color:var(--vscode-button-foreground);cursor:pointer}button:hover{background:var(--vscode-button-hoverBackground)}
  select{background:var(--vscode-dropdown-background);color:var(--vscode-dropdown-foreground);border-color:var(--vscode-dropdown-border)}
  :focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:2px} summary{cursor:pointer;font-weight:650}
  @media(max-width:420px){main{padding:.75rem}article,details{padding:.7rem}.summary-line{display:block}}
  </style></head><body><main>
  <header><h1>${escape(report.title)}</h1><p>${report.dependencies ? 'Syntax and relative imports' : metadata.mode === 'local' ? 'Local syntax checks' : 'Source review'} · ${escape(metadata.latency)} ms</p>
  ${report.dependencies ? `<p>${escape(dependencySummary(report)).replaceAll('\n', '<br>')}</p>` : ''}</header>
  <div class="summary-line"><p role="status" id="coverage">${escape(reviewSummary(report))}</p>${filter}</div>
  ${incomplete ? '<p>Some checks could not finish. See review coverage below.</p>' : ''}
  ${outcomes.length ? `<details><summary>Review coverage</summary><ul>${outcomes.map(item => `<li>${escape(item.file || 'Source')} · ${escape(item.reason)}</li>`).join('')}</ul></details>` : ''}
  ${cards || (summary.reviewed ? '<p>The completed checks returned no findings.</p>' : '<p>No findings are available for this review.</p>')}
  <p id="filter-status" role="status" hidden>No findings match this severity.</p>
  </main><script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const filter = document.getElementById('severity');
    filter?.addEventListener('change', () => {
      let visible = false;
      for (const item of document.querySelectorAll('article')) {
        item.hidden = filter.value !== 'all' && item.dataset.severity !== filter.value;
        if (!item.hidden) visible = true;
      }
      document.getElementById('filter-status').hidden = visible;
    });
    document.addEventListener('click', event => {
      const button = event.target.closest('button[data-index]');
      if (button) vscode.postMessage({command:'openSource', reportId:'${id}', index:Number(button.dataset.index)});
    });
  </script></body></html>`;
}

module.exports = { reportHtml };
