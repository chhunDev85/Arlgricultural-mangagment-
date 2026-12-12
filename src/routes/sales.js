const express = require('express');
const { requireRole } = require('../utils/auth');
const {
  getExchangeRate,
  getAllSettings,
  roundUsd,
  toKhr,
  todayDateStr,
  addDaysDateStr,
  toPositiveNumber,
  toNonNegativeNumber,
  isNonEmptyString,
} = require('../utils/helpers');

const VALID_PAYMENTS = ['cash', 'aba_qr', 'credit'];

function createSalesRouter(db) {
  const router = express.Router();

  router.get('/', (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const rows = db.all(
      `SELECT
        s.*,
        c.name AS customer_name,
        c.phone AS customer_phone,
        u.full_name AS cashier_name
      FROM sales s
      LEFT JOIN customers c ON c.id = s.customer_id
      JOIN users u ON u.id = s.user_id
      ORDER BY s.created_at DESC, s.id DESC
      LIMIT ?`,
      [limit]
    );
    res.json({ sales: rows });
  });

  router.get('/restricted-log', (req, res) => {
    const rows = db.all(
      `SELECT
        s.id AS sale_id,
        s.receipt_number,
        s.created_at,
        s.buyer_name,
        s.buyer_phone,
        s.status,
        c.name AS customer_name,
        c.phone AS customer_phone,
        c.village AS customer_village,
        si.product_id,
        si.product_name_en,
        si.product_name_km,
        si.unit,
        si.quantity,
        si.active_ingredient,
        si.registration_number,
        u.full_name AS cashier_name
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id
      LEFT JOIN customers c ON c.id = s.customer_id
      JOIN users u ON u.id = s.user_id
      WHERE si.is_restricted = 1
      ORDER BY s.created_at DESC, s.id DESC
      LIMIT 200`
    );
    res.json({ records: rows });
  });

  router.get('/:id', (req, res) => {
    const id = Number(req.params.id);
    const sale = db.get(
      `SELECT
        s.*,
        c.name AS customer_name,
        c.phone AS customer_phone,
        c.village AS customer_village,
        u.full_name AS cashier_name
      FROM sales s
      LEFT JOIN customers c ON c.id = s.customer_id
      JOIN users u ON u.id = s.user_id
      WHERE s.id = ?`,
      [id]
    );
    if (!sale) return res.status(404).json({ error: 'Sale not found' });

    const items = db.all(
      `SELECT
        si.*,
        sb.batch_number,
        sb.expiry_date,
        p.warning_label_en,
        p.warning_label_km
      FROM sale_items si
      JOIN stock_batches sb ON sb.id = si.batch_id
      JOIN products p ON p.id = si.product_id
      WHERE si.sale_id = ?`,
      [id]
    );

    const safeItems = req.user.role === 'owner'
      ? items
      : items.map(({ cost_price_usd, ...rest }) => rest);

    const settings = getAllSettings(db);
    res.json({ sale, items: safeItems, settings });
  });

  router.post('/', (req, res) => {
    const {
      items,
      customer_id = null,
      buyer_name = '',
      buyer_phone = '',
      discount_usd = 0,
      payment_method,
      paid_usd,
      notes = '',
      due_days = 30,
    } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Cart must contain at least one item' });
    }
    if (!VALID_PAYMENTS.includes(payment_method)) {
      return res.status(400).json({ error: `payment_method must be one of: ${VALID_PAYMENTS.join(', ')}` });
    }

    const discount = toNonNegativeNumber(discount_usd);
    if (discount === null) {
      return res.status(400).json({ error: 'discount_usd must be a non-negative number' });
    }

    // Aggregate quantities by product_id in case same product appears multiple times
    const qtyByProduct = new Map();
    for (const item of items) {
      const pid = Number(item.product_id);
      const qty = toPositiveNumber(item.quantity);
      if (!pid || !qty) {
        return res.status(400).json({ error: 'Each item requires a valid product_id and positive quantity' });
      }
      qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + qty);
    }

    let customer = null;
    if (customer_id) {
      customer = db.get('SELECT * FROM customers WHERE id = ?', [Number(customer_id)]);
      if (!customer) return res.status(404).json({ error: 'Customer not found' });
    }
    if (payment_method === 'credit' && !customer) {
      return res.status(400).json({ error: 'A customer must be selected for credit sales' });
    }

    const today = todayDateStr();
    const now = new Date();
    const nowIso = now.toISOString();
    const exchangeRate = getExchangeRate(db);

    const result = db.transaction(() => {
      const preparedAllocations = [];
      let subtotalUsd = 0;
      let hasRestricted = false;

      for (const [productId, requestedQty] of qtyByProduct.entries()) {
        const product = db.get(
          'SELECT * FROM products WHERE id = ? AND is_active = 1',
          [productId]
        );
        if (!product) {
          const err = new Error(`Product ID ${productId} not found or inactive`);
          err.status = 404;
          throw err;
        }

        if (product.is_restricted) hasRestricted = true;

        // Fetch batches ordered by earliest expiry date first (FEFO), non-expiring last
        const batches = db.all(
          `SELECT * FROM stock_batches
           WHERE product_id = ? AND quantity_remaining > 0
           ORDER BY CASE WHEN expiry_date IS NULL THEN 1 ELSE 0 END, expiry_date ASC, id ASC`,
          [productId]
        );

        const sellableBatches = [];
        let sellableTotal = 0;
        let expiredTotal = 0;

        for (const b of batches) {
          if (b.expiry_date && b.expiry_date < today) {
            expiredTotal += b.quantity_remaining;
          } else {
            sellableBatches.push(b);
            sellableTotal += b.quantity_remaining;
          }
        }

        if (sellableTotal < requestedQty) {
          if (expiredTotal > 0) {
            const err = new Error(
              `Blocked: "${product.name_en}" has expired batch stock (${expiredTotal} ${product.unit}) and only ${sellableTotal} valid stock remaining.`
            );
            err.status = 400;
            err.code = 'EXPIRED_STOCK_BLOCKED';
            throw err;
          }
          const err = new Error(
            `Insufficient stock for "${product.name_en}". Available: ${sellableTotal}, Requested: ${requestedQty}`
          );
          err.status = 400;
          err.code = 'INSUFFICIENT_STOCK';
          throw err;
        }

        // Allocate across oldest-expiry batches first
        let remainingToPick = requestedQty;
        let productTotalBefore = db.get(
          'SELECT COALESCE(SUM(quantity_remaining), 0) AS total FROM stock_batches WHERE product_id = ?',
          [productId]
        ).total;

        for (const batch of sellableBatches) {
          if (remainingToPick <= 0) break;
          const takeQty = Math.min(batch.quantity_remaining, remainingToPick);
          const lineTotal = roundUsd(takeQty * product.selling_price_usd);
          subtotalUsd = roundUsd(subtotalUsd + lineTotal);

          preparedAllocations.push({
            product,
            batch,
            takeQty,
            lineTotal,
            totalBefore: productTotalBefore,
            totalAfter: productTotalBefore - takeQty,
          });

          productTotalBefore -= takeQty;
          remainingToPick -= takeQty;
        }
      }

      const resolvedBuyerName = customer
        ? (isNonEmptyString(buyer_name) ? buyer_name.trim() : customer.name)
        : String(buyer_name || '').trim();
      const resolvedBuyerPhone = customer
        ? (isNonEmptyString(buyer_phone) ? buyer_phone.trim() : customer.phone)
        : String(buyer_phone || '').trim();

      if (hasRestricted && !customer && !isNonEmptyString(resolvedBuyerName)) {
        const err = new Error(
          'Buyer name is required when selling restricted agricultural chemicals (pesticides/herbicides/fungicides).'
        );
        err.status = 400;
        err.code = 'BUYER_REQUIRED_FOR_RESTRICTED';
        throw err;
      }

      if (discount > subtotalUsd) {
        const err = new Error('Discount cannot exceed subtotal');
        err.status = 400;
        throw err;
      }

      const totalUsd = roundUsd(subtotalUsd - discount);
      const totalKhr = toKhr(totalUsd, exchangeRate);

      let actualPaidUsd = 0;
      let changeUsd = 0;
      if (payment_method === 'cash') {
        const paidNum = paid_usd !== undefined && paid_usd !== null && paid_usd !== ''
          ? toNonNegativeNumber(paid_usd)
          : totalUsd;
        if (paidNum === null || paidNum < totalUsd) {
          const err = new Error('Paid amount cannot be less than total for cash sales');
          err.status = 400;
          throw err;
        }
        actualPaidUsd = roundUsd(paidNum);
        changeUsd = roundUsd(actualPaidUsd - totalUsd);
      } else if (payment_method === 'aba_qr') {
        actualPaidUsd = totalUsd;
        changeUsd = 0;
      }

      const tempReceipt = `TMP-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const sInfo = db.run(
        `INSERT INTO sales (
          receipt_number, customer_id, user_id, buyer_name, buyer_phone, has_restricted_items,
          subtotal_usd, discount_usd, total_usd, exchange_rate, total_khr,
          payment_method, paid_usd, change_usd, status, notes, is_sample, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, 0, ?)`,
        [
          tempReceipt,
          customer ? customer.id : null,
          req.user.id,
          resolvedBuyerName,
          resolvedBuyerPhone,
          hasRestricted ? 1 : 0,
          subtotalUsd,
          discount,
          totalUsd,
          exchangeRate,
          totalKhr,
          payment_method,
          actualPaidUsd,
          changeUsd,
          String(notes || '').trim(),
          nowIso,
        ]
      );
      const saleId = sInfo.lastInsertRowid;
      const receiptNumber = `RCP-${today.replace(/-/g, '')}-${String(saleId).padStart(4, '0')}`;
      db.run('UPDATE sales SET receipt_number = ? WHERE id = ?', [receiptNumber, saleId]);

      for (const alloc of preparedAllocations) {
        const { product, batch, takeQty, lineTotal, totalBefore, totalAfter } = alloc;

        db.run(
          'UPDATE stock_batches SET quantity_remaining = quantity_remaining - ? WHERE id = ?',
          [takeQty, batch.id]
        );

        db.run(
          `INSERT INTO sale_items (
            sale_id, product_id, batch_id, product_name_en, product_name_km, unit,
            quantity, unit_price_usd, cost_price_usd, line_total_usd,
            is_restricted, active_ingredient, registration_number, safe_use_notes_en, safe_use_notes_km
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            saleId,
            product.id,
            batch.id,
            product.name_en,
            product.name_km,
            product.unit,
            takeQty,
            product.selling_price_usd,
            batch.cost_price_usd ?? product.cost_price_usd,
            lineTotal,
            product.is_restricted,
            product.active_ingredient,
            product.registration_number,
            product.safe_use_notes_en,
            product.safe_use_notes_km,
          ]
        );

        db.run(
          `INSERT INTO stock_movements (
            product_id, batch_id, user_id, movement_type,
            quantity_change, quantity_before, quantity_after,
            reference_type, reference_id, notes, is_sample, created_at
          ) VALUES (?, ?, ?, 'sale', ?, ?, ?, 'sale', ?, ?, 0, ?)`,
          [
            product.id,
            batch.id,
            req.user.id,
            -takeQty,
            totalBefore,
            totalAfter,
            saleId,
            `Sale ${receiptNumber} (Batch ${batch.batch_number})`,
            nowIso,
          ]
        );
      }

      if (payment_method === 'credit') {
        db.run(
          `INSERT INTO debts (
            sale_id, customer_id, original_amount_usd, paid_amount_usd, balance_usd,
            status, due_date, is_sample, created_at, updated_at
          ) VALUES (?, ?, ?, 0, ?, 'unpaid', ?, 0, ?, ?)`,
          [
            saleId,
            customer.id,
            totalUsd,
            totalUsd,
            addDaysDateStr(Number(due_days) || 30, now),
            nowIso,
            nowIso,
          ]
        );
      } else {
        db.run(
          `INSERT INTO payments (
            sale_id, customer_id, debt_id, user_id, amount_usd, exchange_rate, amount_khr,
            payment_method, payment_type, notes, is_sample, created_at
          ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 'sale', ?, 0, ?)`,
          [
            saleId,
            customer ? customer.id : null,
            req.user.id,
            totalUsd,
            exchangeRate,
            totalKhr,
            payment_method,
            `Payment for ${receiptNumber}`,
            nowIso,
          ]
        );
      }

      const sale = db.get(
        `SELECT s.*, c.name AS customer_name, c.phone AS customer_phone, c.village AS customer_village, u.full_name AS cashier_name
         FROM sales s
         LEFT JOIN customers c ON c.id = s.customer_id
         JOIN users u ON u.id = s.user_id
         WHERE s.id = ?`,
        [saleId]
      );
      const saleItems = db.all(
        `SELECT si.*, sb.batch_number, sb.expiry_date, p.warning_label_en, p.warning_label_km
         FROM sale_items si
         JOIN stock_batches sb ON sb.id = si.batch_id
         JOIN products p ON p.id = si.product_id
         WHERE si.sale_id = ?`,
        [saleId]
      );

      return {
        sale,
        items: req.user.role === 'owner'
          ? saleItems
          : saleItems.map(({ cost_price_usd, ...rest }) => rest),
        settings: getAllSettings(db),
      };
    });

    res.status(201).json(result);
  });

  router.post('/:id/refund', requireRole('owner'), (req, res) => {
    const saleId = Number(req.params.id);
    const { reason = 'Customer return' } = req.body || {};
    const nowIso = new Date().toISOString();

    const refunded = db.transaction(() => {
      const sale = db.get('SELECT * FROM sales WHERE id = ?', [saleId]);
      if (!sale) {
        const err = new Error('Sale not found');
        err.status = 404;
        throw err;
      }
      if (sale.status === 'refunded') {
        const err = new Error('Sale has already been refunded');
        err.status = 400;
        throw err;
      }

      const items = db.all('SELECT * FROM sale_items WHERE sale_id = ?', [saleId]);
      for (const item of items) {
        const totalBefore = db.get(
          'SELECT COALESCE(SUM(quantity_remaining), 0) AS total FROM stock_batches WHERE product_id = ?',
          [item.product_id]
        ).total;

        db.run(
          'UPDATE stock_batches SET quantity_remaining = quantity_remaining + ? WHERE id = ?',
          [item.quantity, item.batch_id]
        );

        db.run(
          `INSERT INTO stock_movements (
            product_id, batch_id, user_id, movement_type,
            quantity_change, quantity_before, quantity_after,
            reference_type, reference_id, notes, is_sample, created_at
          ) VALUES (?, ?, ?, 'refund', ?, ?, ?, 'sale_refund', ?, ?, 0, ?)`,
          [
            item.product_id,
            item.batch_id,
            req.user.id,
            item.quantity,
            totalBefore,
            totalBefore + item.quantity,
            saleId,
            `Refund ${sale.receipt_number}: ${String(reason).trim()}`,
            nowIso,
          ]
        );
      }

      db.run(
        `UPDATE sales
         SET status = 'refunded', refunded_at = ?, refunded_by = ?, refund_reason = ?
         WHERE id = ?`,
        [nowIso, req.user.id, String(reason).trim(), saleId]
      );

      if (sale.payment_method === 'credit') {
        db.run(
          `UPDATE debts
           SET status = 'cancelled', balance_usd = 0, updated_at = ?
           WHERE sale_id = ?`,
          [nowIso, saleId]
        );
      } else {
        db.run(
          `INSERT INTO payments (
            sale_id, customer_id, debt_id, user_id, amount_usd, exchange_rate, amount_khr,
            payment_method, payment_type, notes, is_sample, created_at
          ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 'refund', ?, 0, ?)`,
          [
            saleId,
            sale.customer_id,
            req.user.id,
            -sale.total_usd,
            sale.exchange_rate,
            -sale.total_khr,
            sale.payment_method,
            `Refund for ${sale.receipt_number}`,
            nowIso,
          ]
        );
      }

      return db.get('SELECT * FROM sales WHERE id = ?', [saleId]);
    });

    res.json({ sale: refunded });
  });

  return router;
}

module.exports = createSalesRouter;
