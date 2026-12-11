const { runEditorFix } = require('../review/vscodeFix');

module.exports = { smartAutoFixCommand: () => runEditorFix(true) };
