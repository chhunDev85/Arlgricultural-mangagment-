const express = require('express');
const { requireRole } = require('../utils/auth');
const {
  getExchangeRate,
  roundUsd,
  toKhr,
  toPositiveNumber,
  isNonEmptyString,
} = require('../utils/helpers');

function createCustomersRouter(db) {
  const router = express.Router();

  router.get('/', (req, res) => {
    const search = req.query.search ? `%${req.query.search.trim()}%` : null;
    const params = [];
    let where = '';
    if (search) {
      where = 'WHERE c.name LIKE ? OR c.phone LIKE ? OR c.village LIKE ?';
      params.push(search, search, search);
    }

    const rows = db.all(
      `SELECT
        c.*,
        COALESCE(SUM(CASE WHEN d.status IN ('unpaid', 'partial') THEN d.balance_usd ELSE 0 END), 0) AS credit_balance_usd,
        COUNT(DISTINCT CASE WHEN s.status = 'completed' THEN s.id END) AS total_orders,
        COALESCE((SELECT SUM(s2.total_usd) FROM sales s2 WHERE s2.customer_id = c.id AND s2.status = 'completed'), 0) AS total_spent_usd
      FROM customers c
      LEFT JOIN debts d ON d.customer_id = c.id
      LEFT JOIN sales s ON s.customer_id = c.id
      ${where}
      GROUP BY c.id
      ORDER BY credit_balance_usd DESC, c.name ASC`,
      params
    );
    res.json({ customers: rows });
  });

  router.get('/:id', (req, res) => {
    const id = Number(req.params.id);
    const customer = db.get('SELECT * FROM customers WHERE id = ?', [id]);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    const sales = db.all(
      `SELECT s.*, u.full_name AS cashier_name
       FROM sales s
       JOIN users u ON u.id = s.user_id
       WHERE s.customer_id = ?
       ORDER BY s.created_at DESC`,
      [id]
    );
    const debts = db.all(
      `SELECT d.*, s.receipt_number, s.created_at AS sale_date
       FROM debts d
       JOIN sales s ON s.id = d.sale_id
       WHERE d.customer_id = ?
       ORDER BY d.created_at ASC`,
      [id]
    );
    const payments = db.all(
      `SELECT p.*, u.full_name AS received_by_name
       FROM payments p
       JOIN users u ON u.id = p.user_id
       WHERE p.customer_id = ?
       ORDER BY p.created_at DESC`,
      [id]
    );

    res.json({ customer, sales, debts, payments });
  });

  router.post('/', (req, res) => {
    const { name, phone = '', village = '', farm_size = '', notes = '' } = req.body || {};
    if (!isNonEmptyString(name)) {
      return res.status(400).json({ error: 'Customer name is required' });
    }
    const now = new Date().toISOString();
    const info = db.run(
      `INSERT INTO customers (name, phone, village, farm_size, notes, is_sample, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)`,
      [name.trim(), String(phone).trim(), String(village).trim(), String(farm_size).trim(), String(notes).trim(), now]
    );
    const customer = db.get('SELECT * FROM customers WHERE id = ?', [info.lastInsertRowid]);
    res.status(201).json({ customer });
  });

  router.put('/:id', requireRole('owner'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.get('SELECT * FROM customers WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Customer not found' });

    const {
      name = existing.name,
      phone = existing.phone,
      village = existing.village,
      farm_size = existing.farm_size,
      notes = existing.notes,
    } = req.body || {};

    if (!isNonEmptyString(name)) {
      return res.status(400).json({ error: 'Customer name is required' });
    }

    db.run(
      'UPDATE customers SET name = ?, phone = ?, village = ?, farm_size = ?, notes = ? WHERE id = ?',
      [name.trim(), String(phone).trim(), String(village).trim(), String(farm_size).trim(), String(notes).trim(), id]
    );
    const customer = db.get('SELECT * FROM customers WHERE id = ?', [id]);
    res.json({ customer });
  });

  router.post('/:id/pay-debt', (req, res) => {
    const customerId = Number(req.params.id);
    const {
      amount_usd,
      payment_method = 'cash',
      debt_id = null,
      notes = '',
    } = req.body || {};

    const amount = toPositiveNumber(amount_usd);
    if (!amount) {
      return res.status(400).json({ error: 'Payment amount_usd must be positive' });
    }
    if (!['cash', 'aba_qr'].includes(payment_method)) {
      return res.status(400).json({ error: 'Debt payment method must be cash or aba_qr' });
    }

    const exchangeRate = getExchangeRate(db);
    const nowIso = new Date().toISOString();

    const result = db.transaction(() => {
      const customer = db.get('SELECT * FROM customers WHERE id = ?', [customerId]);
      if (!customer) {
        const err = new Error('Customer not found');
        err.status = 404;
        throw err;
      }

      const openDebts = debt_id
        ? db.all(
            "SELECT * FROM debts WHERE id = ? AND customer_id = ? AND status IN ('unpaid', 'partial')",
            [Number(debt_id), customerId]
          )
        : db.all(
            "SELECT * FROM debts WHERE customer_id = ? AND status IN ('unpaid', 'partial') ORDER BY created_at ASC, id ASC",
            [customerId]
          );

      if (openDebts.length === 0) {
        const err = new Error('No open debts found for this customer');
        err.status = 400;
        throw err;
      }

      const totalBalance = roundUsd(openDebts.reduce((sum, d) => sum + d.balance_usd, 0));
      if (amount > roundUsd(totalBalance + 0.001)) {
        const err = new Error(`Payment ($${amount.toFixed(2)}) exceeds open balance ($${totalBalance.toFixed(2)})`);
        err.status = 400;
        throw err;
      }

      let remainingPayment = roundUsd(amount);
      for (const debt of openDebts) {
        if (remainingPayment <= 0) break;
        const apply = roundUsd(Math.min(debt.balance_usd, remainingPayment));
        const nextPaid = roundUsd(debt.paid_amount_usd + apply);
        const nextBalance = roundUsd(debt.balance_usd - apply);
        const nextStatus = nextBalance <= 0 ? 'paid' : 'partial';

        db.run(
          'UPDATE debts SET paid_amount_usd = ?, balance_usd = ?, status = ?, updated_at = ? WHERE id = ?',
          [nextPaid, Math.max(0, nextBalance), nextStatus, nowIso, debt.id]
        );

        db.run(
          `INSERT INTO payments (
            sale_id, customer_id, debt_id, user_id, amount_usd, exchange_rate, amount_khr,
            payment_method, payment_type, notes, is_sample, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'debt_payment', ?, 0, ?)`,
          [
            debt.sale_id,
            customerId,
            debt.id,
            req.user.id,
            apply,
            exchangeRate,
            toKhr(apply, exchangeRate),
            payment_method,
            String(notes || 'Debt partial payment').trim(),
            nowIso,
          ]
        );

        remainingPayment = roundUsd(remainingPayment - apply);
      }

      const updatedBalance = db.get(
        "SELECT COALESCE(SUM(balance_usd), 0) AS bal FROM debts WHERE customer_id = ? AND status IN ('unpaid', 'partial')",
        [customerId]
      ).bal;

      return {
        paid_usd: roundUsd(amount),
        remaining_balance_usd: roundUsd(updatedBalance),
      };
    });

    res.json(result);
  });

  return router;
}

module.exports = createCustomersRouter;
