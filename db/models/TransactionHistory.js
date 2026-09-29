const { getPool } = require('../init');

class TransactionHistory {

  static async create(data) {
    const pool = await getPool();

    const result = await pool.query(
      `
      INSERT INTO transaction_history (
        payment_request_id,
        external_reference,
        transaction_id,
        status,
        return_code,
        return_message,
        awash_request_id,
        response_data,
        amount,
        payer_phone
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT DO NOTHING
      RETURNING *
      `,
      [
        data.payment_request_id,
        data.external_reference,
        data.transaction_id,
        data.status,
        data.return_code,
        data.return_message,
        data.awash_request_id,
        JSON.stringify(data.response_data),
        data.amount,
        data.payer_phone,
      ]
    );

    return result.rows[0] || null;
  }

  static async getByTransactionId(transactionId) {
    const pool = await getPool();

    const result = await pool.query(
      `
      SELECT *
      FROM transaction_history
      WHERE transaction_id = $1
      LIMIT 1
      `,
      [transactionId]
    );

    return result.rows[0];
  }

  static async getByPaymentRequestId(id) {
    const pool = await getPool();

    const result = await pool.query(
      `
      SELECT *
      FROM transaction_history
      WHERE payment_request_id = $1
      ORDER BY created_at DESC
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
      FROM transaction_history
      ORDER BY created_at DESC
      LIMIT $1 OFFSET $2
      `,
      [limit, offset]
    );

    return result.rows;
  }

  // Added: getByStatus with paging
  static async getByStatus(status, limit = 10, offset = 0) {
    const pool = await getPool();

    const result = await pool.query(
      `
      SELECT *
      FROM transaction_history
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
      `SELECT COUNT(*) FROM transaction_history`
    );

    return Number(result.rows[0].count);
  }

  // Added: count by status
  static async getCountByStatus(status) {
    const pool = await getPool();

    const result = await pool.query(
      `SELECT COUNT(*) FROM transaction_history WHERE status = $1`,
      [status]
    );

    return Number(result.rows[0].count);
  }

  static async getStatistics(startDate, endDate) {
    const pool = await getPool();

    let query = `
      SELECT
        COUNT(*) AS total_transactions,
        COALESCE(SUM(amount), 0) AS total_amount
      FROM transaction_history
      WHERE 1=1
    `;

    const params = [];

    if (startDate) {
      params.push(startDate);
      query += ` AND transaction_date >= $${params.length}`;
    }

    if (endDate) {
      params.push(endDate);
      query += ` AND transaction_date <= $${params.length}`;
    }

    const result = await pool.query(query, params);

    return result.rows[0];
  }
}

module.exports = TransactionHistory;