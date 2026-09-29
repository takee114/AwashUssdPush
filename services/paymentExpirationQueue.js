const { Queue } = require('bullmq');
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

const paymentExpirationQueue = new Queue('payment-expiration', {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: true,
    removeOnFail: 100,
  },
});

async function schedulePaymentExpiration(paymentRecordId) {
  return paymentExpirationQueue.add(
    'expire-payment',
    { paymentRecordId },
    {
      delay: 60 * 1000,
      jobId: `payment-expiration-${paymentRecordId}`,
    }
  );
}

module.exports = { paymentExpirationQueue, schedulePaymentExpiration };
