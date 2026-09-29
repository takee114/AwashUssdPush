const crypto = require('crypto');
const { PaymentRequest, TransactionHistory, Callback } = require('../db/models');
const { axiosInstance, PAYMENT, CANCEL_DEBIT, CALLBACK_URL, MERCHANT_CODE, MERCHANT_TILL_NUMBER, PASSWORD } = require('../utils/config');
const { generateRequestId, generateSignature } = require('../utils/signature');
const { schedulePaymentExpiration } = require('./paymentExpirationQueue');

// ─── Helpers ────────────────────────────────────────────────────────────────

function buildExternalReference() {
  const timestamp = Date.now().toString(36);
  const random    = Math.random().toString(36).substring(2, 6);
  return `SOV-${timestamp}${random}`.toUpperCase();
}

function buildAuthorization(requestId) {
  return {
    merchantCode:       MERCHANT_CODE,
    merchantTillNumber: MERCHANT_TILL_NUMBER,
    requestId,
    requestSignature:   generateSignature(PASSWORD, requestId),
  };
}

// ─── Send Payment ────────────────────────────────────────────────────────────

async function sendPayment({ amount, payerPhone }) {
  const requestId         = generateRequestId();
  const requestSignature  = generateSignature(PASSWORD, requestId);
  const externalReference = buildExternalReference();
 
  const paymentBody = {
    authorization: buildAuthorization(requestId),
    paymentRequest: {
      amount,
      callbackUrl:       CALLBACK_URL,
      externalReference,
      payerPhone,
      reason:            'HOSPITAL SERVICE',
    },
  };
 
  // Persist the request before calling the external API
  const paymentRecord = await PaymentRequest.create({
    request_id:          requestId,
    amount,
    payer_phone:         payerPhone,
    external_reference:  externalReference,
    request_signature:   requestSignature,
    status:              PaymentRequest.STATUS.PENDING,
  });
 
  let response;
  try {
    response = await axiosInstance.post(PAYMENT, paymentBody);
  } catch (axiosError) {
    // External call failed — record it, but do NOT guard status here since
    // FAILED is outside the normal lifecycle (network / gateway error)
    await PaymentRequest.updateStatus(paymentRecord.id, 'FAILED');
 
    await TransactionHistory.create({
      payment_request_id: paymentRecord.id,
      external_reference: externalReference,
      transaction_id:     null,
      status:             'FAILED',
      return_code:        axiosError.response?.status ?? null,
      return_message:     axiosError.message,
      response_data:      axiosError.response?.data ?? {},
      amount,
      payer_phone:        payerPhone,
    });
 
    const err = new Error('Failed to send payment request');
    err.details        = axiosError.message;
    err.paymentRecordId = paymentRecord.id;
    err.statusCode     = 500;
    throw err;
  }
 
  // Awash returns returnMessage:'Validated' when the request is accepted —
  // advance the status immediately so the DB reflects the gateway's confirmed state.
  const returnMessage = response.data?.returnMessage;
  const derivedStatus = returnMessage === 'VALIDATED'
    ? PaymentRequest.STATUS.VALIDATED
    : PaymentRequest.STATUS.PENDING;
 
  if (derivedStatus !== PaymentRequest.STATUS.PENDING) {
    await PaymentRequest.updateStatusGuarded(paymentRecord.id, derivedStatus);
  }
 
  await TransactionHistory.create({
    payment_request_id: paymentRecord.id,
    external_reference: externalReference,
    transaction_id:      null,
    status:             derivedStatus,
    return_code:        response.data?.returnCode,
    return_message:     returnMessage,
    response_data:      response.data,
    amount:             response.data?.amount ?? amount,
    payer_phone:        payerPhone,
    transaction_date:   new Date(),
  });
  // Schedule expiration in Redis so it survives API process restarts.
  await schedulePaymentExpiration(paymentRecord.id);
  return { externalReference, status: derivedStatus, data: response.data };
}

// ─── Cancel Payment ──────────────────────────────────────────────────────────

async function cancelPayment({ externalReference }) {
  const paymentRecord = await PaymentRequest.getByExternalReference(externalReference);
  if (!paymentRecord) {
    const err = new Error('Reference not found');
    err.statusCode = 404;
    throw err;
  }

  const requestId = crypto.randomUUID();

  const cancelBody = {
    authorization: buildAuthorization(requestId),
    paymentRequest: {
      reason:            'requested to cancel',
      externalReference,
    },
  };

  let response;
  try {
    response = await axiosInstance.post(CANCEL_DEBIT, cancelBody);
  } catch (axiosError) {
    const err = new Error('Failed to cancel payment');
    err.details    = axiosError.message;
    err.statusCode = 500;
    err.data       = axiosError.response?.data ?? {};
    throw err;
  }

  await TransactionHistory.create({
    payment_request_id: paymentRecord.id,
    external_reference: paymentRecord.external_reference,
    transaction_id:     null,
    status:             'CANCELLED',
    return_code:        response.data?.returnCode,
    return_message:     response.data?.returnMessage,
    response_data:      response.data,
    amount:             paymentRecord.amount,
    payer_phone:        paymentRecord.payer_phone,
  });

  return {
    success: response.data?.returnCode === 0,
    data:    response.data,
  };
}

// ─── Handle Callback ─────────────────────────────────────────────────────────

async function handleCallback(callbackData) {
  const {
    externalReference,
    transactionId,
    status,
    amount,
    payerPhone,
    returnCode,
    returnMessage,
    statusMessage,
    dateRequested,
    dateApproved,
  } = callbackData;

  const resolvedReturnMessage = returnMessage || statusMessage;
  const parsedDateRequested   = dateRequested ? new Date(dateRequested) : null;
  const parsedDateApproved    = dateApproved  ? new Date(dateApproved)  : null;

  // Update payment request status — guarded against regressions
  let paymentRequestId = null;
  if (externalReference) {
    const paymentRecord = await PaymentRequest.getByExternalReference(externalReference);
    if (paymentRecord) {
      paymentRequestId = paymentRecord.id;
      try {
        await PaymentRequest.updateStatusGuarded(paymentRecord.id, status);
      } catch (guardError) {
       throw new Error(`Status regression detected: ${guardError.message}`);   }
    }
  }

  // Persist the raw callback
const callbackRecord = await Callback.create({
  external_reference: externalReference,
  status,
  transaction_id: transactionId,
  return_code: returnCode,
  return_message: resolvedReturnMessage,
  amount,
  payer_phone: payerPhone,
  date_requested: parsedDateRequested,
  date_approved: parsedDateApproved,
  processed: true
});

  // Record transaction history
  if (paymentRequestId) {
    await TransactionHistory.create({
      payment_request_id: paymentRequestId,
      external_reference: externalReference,
      transaction_id:     transactionId,
      status,
      return_code:        returnCode,
      return_message:     resolvedReturnMessage,
      response_data:      callbackData,
      amount,
      payer_phone:        payerPhone,
    });
  }

  return callbackRecord.id;
}

module.exports = { sendPayment, cancelPayment, handleCallback };
