const { PaymentRequest, TransactionHistory, Callback } = require('../db/models');
const { axiosInstance, DEBIT_STATUS, PASSWORD,
  MERCHANT_CODE,
  MERCHANT_TILL_NUMBER,
  } = require('../utils/config');
const { generateRequestId, generateSignature } = require('../utils/signature');

// ─── Pagination helper ───────────────────────────────────────────────────────

function parsePage(query) {
  const page   = Math.max(1, parseInt(query.page)  || 1);
  const limit  = Math.max(1, parseInt(query.limit) || 10);
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}

function paginationMeta(page, limit, total) {
  return { page, limit, total, pages: Math.ceil(total / limit) };
}

// ─── Check debit status ──────────────────────────────────────────────────────

async function checkStatus({ externalReference }) {
  const paymentRecord = await PaymentRequest.getByExternalReference(externalReference);
  if (!paymentRecord) {
    const err = new Error('Reference not found');
    err.statusCode = 404;
    throw err;
  }

  const requestId = generateRequestId();

  const statusBody = {
    authorization: {
      merchantCode:      MERCHANT_CODE ,
      merchantTillNumber: MERCHANT_TILL_NUMBER,
      requestId,
      requestSignature:   generateSignature(PASSWORD, requestId),
    },
    paymentRequest: { externalReference },
  };

  let response;
  try {
    response = await axiosInstance.post(DEBIT_STATUS, statusBody);
  } catch (axiosError) {
    const err = new Error('Status check failed');
    err.details    = axiosError.message;
    err.statusCode = 500;
    err.data       = axiosError.response?.data ?? {};
    throw err;
  }

  return response.data;
}
async function getLocalStatus({ externalReference }) {
  const paymentRecord = await PaymentRequest.getByExternalReference(externalReference);
  if (!paymentRecord) {
    const err = new Error('Reference not found');
    err.statusCode = 404;
    throw err;
  }

  const status =await PaymentRequest.getStatusByReference(externalReference);

  return status;
}

// ─── Callbacks ───────────────────────────────────────────────────────────────

async function listCallbacks(query) {
  const { page, limit, offset } = parsePage(query);
  const [callbacks, total] = await Promise.all([
    Callback.getAll(limit, offset),
    Callback.getCount(),
  ]);
  return { callbacks, pagination: paginationMeta(page, limit, total) };
}

// ─── Payment requests ─────────────────────────────────────────────────────────

async function listPaymentRequests(query) {
  const { page, limit, offset } = parsePage(query);
  const { status } = query;

  const [paymentRequests, total] = await Promise.all([
    status
      ? PaymentRequest.getByStatus(status, limit, offset)
      : PaymentRequest.getAll(limit, offset),
    status
      ? PaymentRequest.getCountByStatus(status)
      : PaymentRequest.getCount(),
  ]);

  return { paymentRequests, pagination: paginationMeta(page, limit, total) };
}

async function getPaymentRequestDetail(id) {
  const paymentRequest = await PaymentRequest.getById(id);
  if (!paymentRequest) {
    const err = new Error('Payment request not found');
    err.statusCode = 404;
    throw err;
  }

  const [transactions, callbacks] = await Promise.all([
    TransactionHistory.getByPaymentRequestId(id),
    Callback.getByPaymentRequestId(id),
  ]);

  return { paymentRequest, transactions, callbacks };
}

// ─── Transaction history ──────────────────────────────────────────────────────

async function listTransactions(query) {
  const { page, limit, offset } = parsePage(query);
  const { status } = query;

  // Use status-aware model methods when status is provided
  const [transactions, total] = await Promise.all([
    status
      ? TransactionHistory.getByStatus(status, limit, offset)
      : TransactionHistory.getAll(limit, offset),
    status
      ? TransactionHistory.getCountByStatus(status)
      : TransactionHistory.getCount(),
  ]);

  return { transactions, pagination: paginationMeta(page, limit, total) };
}

async function getStatistics(query) {
  const { startDate, endDate } = query;
  return TransactionHistory.getStatistics(startDate, endDate);
}

// ─── Dashboard ────────────────────────────────────────────────────────────────

async function getDashboardStats() {
  const [
    totalPaymentRequests,
    pendingRequests,
    validatedRequests,
    approvedRequests,
    expiredRequests,
    failedRequests,
    totalCallbacks,
    unprocessedCallbacks,
    transactionStats,
  ] = await Promise.all([
    PaymentRequest.getCount(),
    PaymentRequest.getCountByStatus('PENDING'),
    PaymentRequest.getCountByStatus('VALIDATED'),
    PaymentRequest.getCountByStatus('APPROVED'),
    PaymentRequest.getCountByStatus('EXPIRED'),
    PaymentRequest.getCountByStatus('FAILED'),
    Callback.getCount(),
    Callback.getUnprocessedCount(),
    TransactionHistory.getStatistics(),
  ]);

  return {
    paymentRequests: {
      total:     totalPaymentRequests,
      pending:   pendingRequests,
      validated: validatedRequests,
      approved:  approvedRequests,
      expired:   expiredRequests,
      failed:    failedRequests,
    },
    callbacks: {
      total:       totalCallbacks,
      unprocessed: unprocessedCallbacks,
    },
    transactions: transactionStats,
  };
}

module.exports = {
  checkStatus,
  listCallbacks,
  listPaymentRequests,
  getPaymentRequestDetail,
  listTransactions,
  getStatistics,
  getDashboardStats,
  getLocalStatus
};