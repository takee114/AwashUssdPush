/**
 * Exercise the real BullMQ worker via QueueEvents
 *   node scripts/probePaymentExpiration.js        # new PENDING + expire via worker
 *   node scripts/probePaymentExpiration.js 27     # re-queue existing payment id
 */
const crypto = require('crypto');
const { QueueEvents } = require('bullmq');
const { initializeDatabase, closePool } = require('../db/init');
const { PaymentRequest } = require('../db/models');
const { paymentExpirationQueue } = require('../services/paymentExpirationQueue');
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

async function main() {
  const existingId = process.argv[2] ? Number(process.argv[2]) : null;
  console.log('REDIS host:', redisUrl.hostname, 'REDIS_URL set:', Boolean(process.env.REDIS_URL));

  await initializeDatabase();

  let paymentId = existingId;
  if (!paymentId) {
    const payment = await PaymentRequest.create({
      request_id: crypto.randomUUID(),
      amount: 1,
      payer_phone: '251900000000',
      external_reference: `PROBE-${Date.now()}`,
      request_signature: 'probe',
      status: PaymentRequest.STATUS.PENDING,
    });
    paymentId = payment.id;
    console.log('Created PENDING payment', paymentId);
  } else {
    const row = await PaymentRequest.getById(paymentId);
    console.log('Existing payment', { id: paymentId, status: row?.status, ext: row?.external_reference });
    if (!row) throw new Error(`Payment ${paymentId} not found`);
  }

  const jobId = `payment-expiration-probe-${paymentId}-${Date.now()}`;
  const job = await paymentExpirationQueue.add(
    'expire-payment',
    { paymentRecordId: paymentId },
    { delay: 500, jobId }
  );
  console.log('Queued for WORKER', job.id, '- waiting on QueueEvents completed/failed...');

  const events = new QueueEvents('payment-expiration', { connection });
  await events.waitUntilReady();
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for worker'));
    }, 20000);
    const onCompleted = ({ jobId: doneId }) => {
      if (String(doneId) === String(job.id)) {
        cleanup();
        resolve();
      }
    };
    const onFailed = ({ jobId: failId, failedReason }) => {
      if (String(failId) === String(job.id)) {
        cleanup();
        reject(new Error(failedReason || 'job failed'));
      }
    };
    const cleanup = () => {
      clearTimeout(timer);
      events.off('completed', onCompleted);
      events.off('failed', onFailed);
    };
    events.on('completed', onCompleted);
    events.on('failed', onFailed);
  });
  await events.close();

  const after = await PaymentRequest.getById(paymentId);
  console.log(JSON.stringify({
    paymentId,
    statusAfter: after?.status,
    waitedOnWorkerEvent: true,
    expired: after?.status === 'EXPIRED',
  }, null, 2));

  await paymentExpirationQueue.close();
  await closePool();
  process.exit(after?.status === 'EXPIRED' ? 0 : 2);
}

main().catch(async (error) => {
  console.error(error);
  try { await paymentExpirationQueue.close(); } catch (_) {}
  try { await closePool(); } catch (_) {}
  process.exit(1);
});
