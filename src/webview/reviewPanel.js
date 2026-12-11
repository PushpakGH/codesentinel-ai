const webviewManager = require('../services/webviewManager');

function showReviewResults(report) {
  webviewManager.updateContent(report);
}

module.exports = { showReviewResults };
