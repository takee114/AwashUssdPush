const axios = require('axios');
const https = require('https');
const dotenv = require('dotenv');

dotenv.config();

// ─── Env helpers ─────────────────────────────────────────────────────────────

function required(key) {
  const value = process.env[key];
  if (!value) throw new Error(`Missing required env variable: ${key}`);
  return value;
}

function optional(key, fallback = '') {
  return process.env[key] ?? fallback;
}

// ─── Constants ───────────────────────────────────────────────────────────────

const PORT               = required('PORT', '5333');
const REDIS_URL          = optional('REDIS_URL', 'redis://redis:6379');
const PASSWORD           = required('PASSWORD');
const BASE_URL           = required('BASE_URL').replace(/;+$/, '').trim();
const MERCHANT_CODE      = required('MERCHANT_CODE', '220450');
const MERCHANT_TILL_NUMBER = required('MERCHANT_TILL_NUMBER');
const CALLBACK_URL           = required('CALLBACK_URL').replace(/;+$/, '').trim();

const PAYMENT      = BASE_URL + required('PAYMENT_URL');
const DEBIT_STATUS = BASE_URL + required('DEBIT_STATUS_URL');
const CANCEL_DEBIT = BASE_URL + required('CANCEL_DEBIT_URL');

// ─── Axios instance ──────────────────────────────────────────────────────────

const axiosInstance = axios.create({
  httpsAgent: new https.Agent({ rejectUnauthorized: false }),
  timeout:    30_000,
});

module.exports = {
  PORT,
  REDIS_URL,
  PASSWORD,
  MERCHANT_CODE,
  MERCHANT_TILL_NUMBER,
  CALLBACK_URL,
  PAYMENT,
  DEBIT_STATUS,
  CANCEL_DEBIT,
  axiosInstance,
};
