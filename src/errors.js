/**
 * Raised when an action or an imported event violates a guarantee.
 * `code` is stable and machine-readable; see docs/GUARANTEES.md.
 */
export class PolicyError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {object} [detail]
   */
  constructor(code, message, detail) {
    super(`${code}: ${message}`);
    this.name = 'PolicyError';
    this.code = code;
    this.detail = detail;
  }
}

/** Raised when an exported record fails structural or integrity checks on import. */
export class IntegrityError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {object} [detail]
   */
  constructor(code, message, detail) {
    super(`${code}: ${message}`);
    this.name = 'IntegrityError';
    this.code = code;
    this.detail = detail;
  }
}
