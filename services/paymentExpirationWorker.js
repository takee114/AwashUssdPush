const { Worker } = require('bullmq');
const { PaymentRequest, TransactionHistory } = require('../db/models');
const { initializeDatabase, closePool } = require('../db/init');
const { REDIS_URL } = require('../utils/config');

const redisUrl = new URL(REDIS_URL);
const connection = {
  host: redisUrl.hostname,
  port: Number(redisUrl.port) || 6379,
  maxRetriesPerRequest: null,
};

if (redisUrl.username) connection.username = decodeURIComponent(redisUrl.username);
if (redisUrl.password) connection.password = decodeURIComponent(redisUrl.password);
if (redisUrl.pathname.length > 1) connection.db = Number(redisUrl.pathname.slice(1));
if (redisUrl.protocol === 'rediss:') connection.tls = {};

async function expirePayment(job) {
  const { paymentRecordId } = job.data;
  const paymentRecord = await PaymentRequest.getById(paymentRecordId);

  if (!paymentRecord || [
    PaymentRequest.STATUS.APPROVED,
    PaymentRequest.STATUS.CANCELLED,
    PaymentRequest.STATUS.FAILED,
    PaymentRequest.STATUS.EXPIRED,
  ].includes(paymentRecord.status)) {
    return;
  }

  await PaymentRequest.updateStatusGuarded(
    paymentRecordId,
    PaymentRequest.STATUS.EXPIRED
  );

  await TransactionHistory.create({
    payment_request_id: paymentRecord.id,
    external_reference: paymentRecord.external_reference,
    transaction_id:     null,
    status:             PaymentRequest.STATUS.EXPIRED,
    return_code:        null,
    return_message:     'Payment expired by background worker',
    response_data:      { source: 'paymentExpirationWorker', paymentRecordId },
    amount:             paymentRecord.amount,
    payer_phone:        paymentRecord.payer_phone,
  });
}

async function startWorker() {
  await initializeDatabase();

  const worker = new Worker('payment-expiration', expirePayment, {
    connection,
    concurrency: 10,
  });

  worker.on('completed', (job) => {
    console.log(`Payment expiration job ${job.id} completed`);
  });
  worker.on('failed', (job, error) => {
    console.error(`Payment expiration job ${job?.id ?? 'unknown'} failed:`, error);
  });

  async function shutdown(signal) {
    console.log(`${signal} received - stopping payment expiration worker`);
    await worker.close();
    await closePool();
    process.exit(0);
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startWorker().catch((error) => {
  console.error('Failed to start payment expiration worker:', error);
  process.exit(1);
});
