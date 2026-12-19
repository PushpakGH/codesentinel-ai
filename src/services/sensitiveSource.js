// @ts-check
/** @param {string} source */
function hasSensitiveSource(source) {
  return /\b(?:api[_-]?key|client[_-]?secret|access[_-]?token|password)\s*=\s*(?!document\.(?:getElementById|querySelector)\s*\()[a-zA-Z0-9_+./=-]{16,}/i.test(source) ||
    /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:gh[pousr]_[a-zA-Z0-9]{24,}|AIza[a-zA-Z0-9_-]{30,}|AKIA[A-Z0-9]{16})\b/i.test(source) ||
    /\b(?:AQ\.|sk-(?:or-v1|xt|proj)-)[a-zA-Z0-9_-]{30,}/.test(source) ||
    /\b(?:api[_-]?key|client[_-]?secret|access[_-]?token|password)\s*[:=]\s*['"][^'"\r\n]{16,}['"]/i.test(source);
}

module.exports = { hasSensitiveSource };
