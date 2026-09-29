const { Pool, Client } = require('pg');

const DB_HOST = process.env.DB_HOST;
const DB_PORT = process.env.DB_PORT;
const DB_USER = process.env.DB_USER;
const DB_PASSWORD = process.env.DB_PASSWORD ;
const DB_NAME = process.env.DB_NAME ;

let pool = null;

/**
 * Create database if it does not exist
 */
async function createDatabaseIfNotExists() {
  const client = new Client({
    host: DB_HOST,
    port: DB_PORT,
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME
  });

  await client.connect();

  try {
    const result = await client.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [DB_NAME]
    );

    if (result.rowCount === 0) {
      console.log(`Creating database "${DB_NAME}"...`);
      await client.query(`CREATE DATABASE "${DB_NAME}"`);
      console.log(`Database "${DB_NAME}" created successfully`);
    } else {
      console.log(`Database "${DB_NAME}" already exists`);
    }
  } finally {
    await client.end();
  }
}

/**
 * Initialize Pool
 */
async function initializePool() {
  if (!pool) {
    pool = new Pool({
      host: DB_HOST,
      port: DB_PORT,
      user: DB_USER,
      password: DB_PASSWORD,
      database: DB_NAME,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000
    });

    pool.on('error', err => {
      console.error('Unexpected PostgreSQL error:', err);
    });
  }

  return pool;
}

/**
 * Return initialized pool
 */
function getPool() {
  if (!pool) {
 initializeDatabase();
  }

  return pool;
}

/**
 * Test connection
 */
async function checkConnection() {
  await initializePool();

  const client = await pool.connect();

  try {
    const result = await client.query('SELECT NOW()');
    console.log('PostgreSQL Connected:', result.rows[0].now);
    return true;
  } finally {
    client.release();
  }
}

/**
 * Create tables and indexes
 */
async function initializeDatabase() {
  await createDatabaseIfNotExists();
  await initializePool();

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    await client.query(`
      CREATE TABLE IF NOT EXISTS payment_requests (
        id SERIAL PRIMARY KEY,
        request_id UUID UNIQUE NOT NULL,
        amount DECIMAL(10,2) NOT NULL,
        payer_phone VARCHAR(20) NOT NULL,
        expires_at TIMESTAMP,
        external_reference VARCHAR(100) UNIQUE NOT NULL,
        request_signature VARCHAR(255) NOT NULL,
        status VARCHAR(20) DEFAULT 'PENDING',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS transaction_history (
        id SERIAL PRIMARY KEY,
        payment_request_id INTEGER NOT NULL,
        external_reference VARCHAR(100) NOT NULL,
        transaction_id VARCHAR(100),
        status VARCHAR(20) NOT NULL,
        return_code VARCHAR(20),
        return_message TEXT,
        response_data JSONB,
         awash_request_id  VARCHAR(10),
        amount DECIMAL(10,2),
        payer_phone VARCHAR(20),
        transaction_date TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_payment_request
          FOREIGN KEY(payment_request_id)
          REFERENCES payment_requests(id)
          ON DELETE CASCADE
      );
    `);

    await client.query(`
    CREATE TABLE IF NOT EXISTS callbacks (
    id SERIAL PRIMARY KEY,

    payment_request_id INTEGER,

    external_reference VARCHAR(100),

    amount DECIMAL(10,2) NOT NULL,

    payer_phone VARCHAR(20) NOT NULL,

    status VARCHAR(20),

    transaction_id VARCHAR(100),

    return_code INTEGER,

    return_message TEXT,

    date_requested TIMESTAMP,

    date_approved TIMESTAMP,

    received_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    processed BOOLEAN DEFAULT FALSE,

    processed_at TIMESTAMP,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_callback_payment_request
        FOREIGN KEY(payment_request_id)
        REFERENCES payment_requests(id)
        ON DELETE SET NULL
);
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id SERIAL PRIMARY KEY,
        entity_type VARCHAR(50) NOT NULL,
        entity_id INTEGER,
        action VARCHAR(20) NOT NULL,
        old_values JSONB,
        new_values JSONB,
        user_ip VARCHAR(45),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_pr_request_id
      ON payment_requests(request_id)
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_pr_external_reference
      ON payment_requests(external_reference)
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_pr_status
      ON payment_requests(status)
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_th_payment_request_id
      ON transaction_history(payment_request_id)
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_th_external_reference
      ON transaction_history(external_reference)
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_th_status
      ON transaction_history(status)
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_cb_payment_request_id
      ON callbacks(payment_request_id)
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_cb_processed
      ON callbacks(processed)
    `);

    await client.query('COMMIT');

    console.log('Database initialized successfully');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Database initialization failed:', error);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Close pool
 */
async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
    console.log('PostgreSQL pool closed');
  }
}

module.exports = {
  initializeDatabase,
  checkConnection,
  createDatabaseIfNotExists,
  closePool,
  getPool
};