const { getPool } = require('../init');

class Callback {

  static async create(data) {
    const pool = await getPool();

    const result = await pool.query(
      `
      INSERT INTO callbacks (
        external_reference,
        amount,
        payer_phone,
        status,
        return_code,
        return_message,
        transaction_id,
        date_requested,
        date_approved,
        processed
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT DO NOTHING
      RETURNING *
      `,
      [
        data.external_reference,
        data.amount,
        data.payer_phone,
        data.status,
        data.return_code,
        data.return_message,
        data.transaction_id,
        data.date_requested,
        data.date_approved,
        data.processed
      ]
    );

    return result.rows[0] || null;
  }

  static async markProcessed(id) {
    const pool = await getPool();

    const result = await pool.query(
      `
      UPDATE callbacks
      SET
        processed = TRUE,
        processed_at = NOW()
      WHERE id = $1
      RETURNING *
      `,
      [id]
    );

    return result.rows[0];
  }

  static async getByTransactionId(transactionId) {
    const pool = await getPool();

    const result = await pool.query(
      `
      SELECT *
      FROM callbacks
      WHERE transaction_id = $1
      LIMIT 1
      `,
      [transactionId]
    );

    return result.rows[0];
  }

  static async getByExternalReference(ref) {
    const pool = await getPool();

    const result = await pool.query(
      `
      SELECT *
      FROM callbacks
      WHERE external_reference = $1
      ORDER BY received_at DESC
      `,
      [ref]
    );

    return result.rows;
  }

  static async getByPaymentRequestId(id) {
    const pool = await getPool();

    const result = await pool.query(
      `
      SELECT *
      FROM callbacks
      WHERE payment_request_id = $1
      ORDER BY received_at DESC
      `,
      [id]
    );

    return result.rows;
  }

  static async getAll(limit = 10, offset = 0) {
    const pool = await getPool();

    const result = await pool.query(
      `
      SELECT *
      FROM callbacks
      ORDER BY received_at DESC
      LIMIT $1 OFFSET $2
      `,
      [limit, offset]
    );

    return result.rows;
  }

  static async getCount() {
    const pool = await getPool();

    const result = await pool.query(
      `SELECT COUNT(*) FROM callbacks`
    );

    return Number(result.rows[0].count);
  }

  static async getUnprocessedCount() {
    const pool = await getPool();

    const result = await pool.query(
      `
      SELECT COUNT(*)
      FROM callbacks
      WHERE processed = FALSE
      `
    );

    return Number(result.rows[0].count);
  }
}

module.exports = Callback;
