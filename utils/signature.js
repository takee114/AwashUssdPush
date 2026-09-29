const crypto = require('crypto');

/**
 * Generate a SHA-256 hex signature from password + requestId.
 * @param {string} password
 * @param {string} requestId
 * @returns {string}
 */
function generateSignature(password, requestId) {
  return crypto
    .createHash('sha256')
    .update(password + requestId)
    .digest('hex');
}

/**
 * Generate a unique request ID (UUID v4).
 * @returns {string}
 */
function generateRequestId() {
  return crypto.randomUUID();
}

module.exports = { generateSignature, generateRequestId };
