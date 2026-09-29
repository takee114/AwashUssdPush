const { Router } = require('express');
const { sendPayment, cancelPayment, handleCallback } = require('../services/paymentService');
const {
  checkStatus,
  listCallbacks,
  listPaymentRequests,
  getPaymentRequestDetail,
  listTransactions,
  getStatistics,
  getDashboardStats,
getLocalStatus
} = require('../services/queryService');

const router = Router();

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Wraps an async handler; passes service errors with statusCode to the client. */
function handle(fn) {
  return async (req, res) => {
    try {
      const result = await fn(req, res);
      if (result !== undefined) res.json(result);
    } catch (err) {
      console.error(`[${req.method} ${req.path}]`, err.message);
      res.status(err.statusCode ?? 500).json({
        success:  false,
        error:    err.message,
        details:  err.details,
        response: err.data,
      });
    }
  };
}

// ─── Mutation routes ──────────────────────────────────────────────────────────

router.post('/send-payment', handle(async (req, res) => {
  const { amount, payerPhone } = req.body;
  if (!amount || !payerPhone) {
    res.status(400).json({ error: 'amount and payerPhone are required' });
    return;
  }
  const { externalReference, data } = await sendPayment({ amount, payerPhone });
  return { success: true, externalReference, response: data };
}));


router.post('/cancel-payment', handle(async (req, res) => {
  const { externalReference } = req.body;
  if (!externalReference) {
    res.status(400).json({ error: 'Reference required' });
    return;
  }
  const { success, data } = await cancelPayment({ externalReference });
  return { success, response: data };
}));

router.post('/callback', handle(async (req, res) => {
  try {
    const callbackData = req.body;
    console.log('[callback] received:', JSON.stringify(callbackData, null, 2));
    const callbackId = await handleCallback(callbackData);
    console.log('[callback] stored with id:', callbackId);
    return { success: true, message: 'Callback received successfully' };
  } catch (error) {
    if (error.message.includes('Status regression detected')) {
      res.status(400); // or 422
      return { success: false, message: 'Status regression detected' };
    }
    throw error;
  }
}));

// ─── Query routes ─────────────────────────────────────────────────────────────

router.get('/check-status', handle(async (req, res) => {
  const { externalReference } = req.query;
  if (!externalReference) {
    res.status(400).json({ error: 'externalReference is required' });
    return;
  }
  const data = await checkStatus({ externalReference });
  return { success: true, response: data };
}));
router.get('/local-status', handle(async (req, res) => {
  const { externalReference } = req.query;
  if (!externalReference) {
    res.status(400).json({ error: 'externalReference is required' });
    return;
  }
  const data = await getLocalStatus({ externalReference });
  return { success: true, response: data };
}));

router.get('/callbacks', handle(async (req) => {
  return listCallbacks(req.query);
}));

router.get('/payment-requests', handle(async (req) => {
  return listPaymentRequests(req.query);
}));

router.get('/payment-requests/:id', handle(async (req) => {
  return getPaymentRequestDetail(req.params.id);
}));

router.get('/transaction-history', handle(async (req) => {
  return listTransactions(req.query);
}));

router.get('/transaction-statistics', handle(async (req) => {
  const statistics = await getStatistics(req.query);
  return { statistics };
}));

router.get('/dashboard-stats', handle(async () => {
  return getDashboardStats();
}));

module.exports = router;
