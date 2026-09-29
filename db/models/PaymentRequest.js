const { getPool } = require('../init');

/**
 * Valid statuses and their allowed forward transitions.
 * A status update is rejected if it would move backwards in this order:
 *   PENDING → VALIDATED → APPROVED
 *                       ↘ EXPIRED
 *                       ↘ CANCELLED
 *                       ↘ FAILED
 */
const STATUS = Object.freeze({
  PENDING:   'PENDING',
  VALIDATED: 'VALIDATED',
  CANCELLED: 'CANCELLED',
  FAILED: 'FAILED',
  EXPIRED:   'EXPIRED',
  APPROVED:  'APPROVED',
});

/** Numeric rank used to detect regressions. Higher = further along. */
const STATUS_RANK = Object.freeze({
  [STATUS.PENDING]:   0,
  [STATUS.VALIDATED]: 1,
  [STATUS.CANCELLED]: 2,
  [STATUS.FAILED]: 3,
  [STATUS.EXPIRED]:   4,
  [STATUS.APPROVED]:  5,
});

/**
 * Allowed transitions: maps each status to the set of statuses it may move TO.
 * Any transition not listed here is a regression and will be blocked.
 */
const ALLOWED_TRANSITIONS = Object.freeze({
  [STATUS.PENDING]:   new Set([STATUS.VALIDATED, STATUS.CANCELLED, STATUS.EXPIRED]),
  [STATUS.VALIDATED]: new Set([STATUS.APPROVED,  STATUS.EXPIRED]),
  [STATUS.EXPIRED]:   new Set(),   // terminal
  [STATUS.APPROVED]:  new Set(),   // terminal
  [STATUS.CANCELLED]: new Set(),   // terminal
  [STATUS.FAILED]: new Set(),   // terminal
});

class PaymentRequest {

  static async create(data) {
    const pool = await getPool();

    const result = await pool.query(
      `
      INSERT INTO payment_requests (
        request_id,
        amount,
        payer_phone,
        external_reference,
        request_signature,
        status
      )
      VALUES ($1,$2,$3,$4,$5,$6)
      RETURNING *
      `,
      [
        data.request_id,
        data.amount,
        data.payer_phone,
        data.external_reference,
        data.request_signature,
        data.status,
      ]
    );

    return result.rows[0];
  }

  static async updateStatus(id, status) {
    const pool = await getPool();

    const result = await pool.query(
      `
      UPDATE payment_requests
      SET
        status = $1,
        updated_at = NOW()
      WHERE id = $2
      RETURNING *
      `,
      [status, id]
    );

    return result.rows[0];
  }



  static async updateAwashResponse(id, awashRequestId, expiresAt) {
    const pool = await getPool();

    const result = await pool.query(
      `
      UPDATE payment_requests
      SET
        awash_request_id = $1,
        expires_at = $2,
        updated_at = NOW()
      WHERE id = $3
      RETURNING *
      `,
      [awashRequestId, expiresAt, id]
    );

    return result.rows[0];
  }

  static async getById(id) {
    const pool = await getPool();

    const result = await pool.query(
      `SELECT * FROM payment_requests WHERE id = $1`,
      [id]
    );

    return result.rows[0];
  }

  static async getByRequestId(requestId) {
    const pool = await getPool();

    const result = await pool.query(
      `SELECT * FROM payment_requests WHERE request_id = $1`,
      [requestId]
    );

    return result.rows[0];
  }

  static async getByExternalReference(ref) {
    const pool = await getPool();

    const result = await pool.query(
      `SELECT * FROM payment_requests WHERE external_reference = $1`,
      [ref]
    );

    return result.rows[0];
  }
    static async getStatusByReference(ref) {
    const pool = await getPool();

    const result = await pool.query(
      `SELECT status FROM payment_requests WHERE external_reference = $1`,
      [ref]
    );

    return result.rows[0];
  }

  static async getByAwashRequestId(requestId) {
    const pool = await getPool();

    const result = await pool.query(
      `SELECT * FROM payment_requests WHERE awash_request_id = $1`,
      [requestId]
    );

    return result.rows[0];
  }

  static async getAll(limit = 10, offset = 0) {
    const pool = await getPool();

    const result = await pool.query(
      `
      SELECT *
      FROM payment_requests
      ORDER BY created_at DESC
      LIMIT $1 OFFSET $2
      `,
      [limit, offset]
    );

    return result.rows;
  }

  static async getByStatus(status, limit = 10, offset = 0) {
    const pool = await getPool();

    const result = await pool.query(
      `
      SELECT *
      FROM payment_requests
      WHERE status = $1
      ORDER BY created_at DESC
      LIMIT $2 OFFSET $3
      `,
      [status, limit, offset]
    );

    return result.rows;
  }

  static async getCount() {
    const pool = await getPool();

    const result = await pool.query(
      `SELECT COUNT(*) FROM payment_requests`
    );

    return Number(result.rows[0].count);
  }

  static async getCountByStatus(status) {
    const pool = await getPool();

    const result = await pool.query(
      `SELECT COUNT(*) FROM payment_requests WHERE status = $1`,
      [status]
    );

    return Number(result.rows[0].count);
  }

  static async getCountByReturnMessage(returnMessage) {
    const pool = await getPool();

    const result = await pool.query(
      `SELECT COUNT(*) FROM payment_requests WHERE return_message = $1`,
      [returnMessage]
    );

    return Number(result.rows[0].count);
  }
  /**
   * Transition the status of a payment request, rejecting any regression.
   *
   * @param {number|string} id        - Row id
   * @param {string}        newStatus - One of the STATUS constants
   * @returns {object} Updated row, or throws on invalid / regressed transition
   */
  static async updateStatusGuarded(id, newStatus) {
    if (!STATUS[newStatus]) {
      throw new Error(
        `Unknown status "${newStatus}". Valid values: ${Object.keys(STATUS).join(', ')}`
      );
    }

    const pool = await getPool();

    const current = await pool.query(
      `SELECT status FROM payment_requests WHERE id = $1`,
      [id]
    );

    if (!current.rows[0]) {
      throw new Error(`PaymentRequest with id ${id} not found`);
    }

    const currentStatus = current.rows[0].status;

    if (currentStatus === newStatus) {
      // No-op: already in target state — return current row unchanged
      const row = await pool.query(
        `SELECT * FROM payment_requests WHERE id = $1`,
        [id]
      );
      return row.rows[0];
    }

    const allowed = ALLOWED_TRANSITIONS[currentStatus];
    if (!allowed || !allowed.has(newStatus)) {
      throw new Error(
        `Status regression detected: cannot move "${currentStatus}" → "${newStatus}". ` +
        `Allowed from "${currentStatus}": ${[...allowed].join(', ') || 'none (terminal state)'}`
      );
    }

    const result = await pool.query(
      `
      UPDATE payment_requests
      SET status = $1, updated_at = NOW()
      WHERE id = $2
      RETURNING *
      `,
      [newStatus, id]
    );

    return result.rows[0];
  }

  /** Expose STATUS constants for external use without importing separately */
  static get STATUS() {
    return STATUS;
  }

  /** Expose transition map for callers that want to pre-validate */
  static get ALLOWED_TRANSITIONS() {
    return ALLOWED_TRANSITIONS;
  }
}

module.exports = PaymentRequest;
