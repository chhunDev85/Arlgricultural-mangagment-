/**
 * Shared validation, date, and Cambodia dual-currency helpers.
 */

function roundUsd(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function toKhr(usd, exchangeRate) {
  return Math.round(Number(usd) * Number(exchangeRate));
}

function getExchangeRate(db) {
  const row = db.get("SELECT value FROM settings WHERE key = 'exchange_rate'");
  const parsed = Number(row && row.value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 4100;
}

function getAllSettings(db) {
  const rows = db.all('SELECT key, value FROM settings');
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

function todayDateStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysDateStr(days, fromDate = new Date()) {
  const d = new Date(fromDate.getTime());
  d.setDate(d.getDate() + days);
  return todayDateStr(d);
}

function startOfMonthIso(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), 1).toISOString();
}

function startOfDayIso(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).toISOString();
}

function isNonEmptyString(val) {
  return typeof val === 'string' && val.trim().length > 0;
}

function toPositiveNumber(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num;
}

function toNonNegativeNumber(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

function isValidDateStr(str) {
  if (!str) return true;
  return /^\d{4}-\d{2}-\d{2}$/.test(String(str));
}

function sanitizeCsvCell(value) {
  const str = String(value ?? '');
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

/**
 * Strip cost price and profit fields when user is not the owner.
 */
function sanitizeProductForRole(product, role) {
  if (role === 'owner') return product;
  const copy = { ...product };
  delete copy.cost_price_usd;
  return copy;
}

module.exports = {
  roundUsd,
  toKhr,
  getExchangeRate,
  getAllSettings,
  todayDateStr,
  addDaysDateStr,
  startOfMonthIso,
  startOfDayIso,
  isNonEmptyString,
  toPositiveNumber,
  toNonNegativeNumber,
  isValidDateStr,
  sanitizeCsvCell,
  sanitizeProductForRole,
};
