/**
 * @deprecated Use projectGenerator.js — kept for backward-compatible requires.
 * The registered VS Code command is codeSentinel.generateProject → projectGenerator.
 */
const { generateProjectCommand } = require('./projectGenerator');

module.exports = generateProjectCommand;
module.exports.generateProjectCommand = generateProjectCommand;
