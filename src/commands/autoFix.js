const { runEditorFix } = require('../review/vscodeFix');

module.exports = { autoFixCommand: () => runEditorFix(false) };
