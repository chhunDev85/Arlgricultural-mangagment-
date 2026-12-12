const express = require('express');
const { requireRole } = require('../utils/auth');
const {
  getExchangeRate,
  roundUsd,
  toPositiveNumber,
  toNonNegativeNumber,
  isNonEmptyString,
  isValidDateStr,
  todayDateStr,
} = require('../utils/helpers');

function createPurchasesRouter(db) {
  const router = express.Router();

  router.get('/', requireRole('owner'), (req, res) => {
    const rows = db.all(
      `SELECT
        pu.*,
        s.name AS supplier_name,
        u.full_name AS received_by_name,
        COUNT(pi.id) AS item_count
      FROM purchases pu
      LEFT JOIN suppliers s ON s.id = pu.supplier_id
      JOIN users u ON u.id = pu.user_id
      LEFT JOIN purchase_items pi ON pi.purchase_id = pu.id
      GROUP BY pu.id
      ORDER BY pu.created_at DESC, pu.id DESC
      LIMIT 100`
    );
    res.json({ purchases: rows });
  });

  router.get('/:id', requireRole('owner'), (req, res) => {
    const id = Number(req.params.id);
    const purchase = db.get(
      `SELECT pu.*, s.name AS supplier_name, u.full_name AS received_by_name
       FROM purchases pu
       LEFT JOIN suppliers s ON s.id = pu.supplier_id
       JOIN users u ON u.id = pu.user_id
       WHERE pu.id = ?`,
      [id]
    );
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });

    const items = db.all(
      `SELECT pi.*, p.name_en, p.name_km, p.unit
       FROM purchase_items pi
       JOIN products p ON p.id = pi.product_id
       WHERE pi.purchase_id = ?`,
      [id]
    );

    res.json({ purchase, items });
  });

  router.post('/', requireRole('owner'), (req, res) => {
    const {
      supplier_id = null,
      invoice_number = '',
      purchase_date = todayDateStr(),
      notes = '',
      items,
    } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'At least one purchase item is required' });
    }
    if (!isValidDateStr(purchase_date)) {
      return res.status(400).json({ error: 'Invalid purchase_date format (YYYY-MM-DD)' });
    }
    if (supplier_id) {
      const sup = db.get('SELECT id FROM suppliers WHERE id = ?', [Number(supplier_id)]);
      if (!sup) return res.status(400).json({ error: 'Supplier not found' });
    }

    const validatedItems = [];
    for (const item of items) {
      const productId = Number(item.product_id);
      const qty = toPositiveNumber(item.quantity);
      const unitCost = toNonNegativeNumber(item.unit_cost_usd);
      const batchNum = isNonEmptyString(item.batch_number) ? item.batch_number.trim() : '';
      const expiryDate = item.expiry_date ? String(item.expiry_date).trim() : null;

      if (!productId || !qty || unitCost === null || !batchNum) {
        return res.status(400).json({
          error: 'Each item requires product_id, positive quantity, non-negative unit_cost_usd, and batch_number',
        });
      }
      if (!isValidDateStr(expiryDate)) {
        return res.status(400).json({ error: 'Item expiry_date must be YYYY-MM-DD' });
      }
      const product = db.get('SELECT id, name_en FROM products WHERE id = ?', [productId]);
      if (!product) {
        return res.status(404).json({ error: `Product ID ${productId} not found` });
      }
      validatedItems.push({
        product_id: productId,
        batch_number: batchNum,
        expiry_date: expiryDate,
        quantity: qty,
        unit_cost_usd: unitCost,
        line_total_usd: roundUsd(qty * unitCost),
      });
    }

    const exchangeRate = getExchangeRate(db);
    const totalCostUsd = roundUsd(
      validatedItems.reduce((sum, item) => sum + item.line_total_usd, 0)
    );
    const now = new Date().toISOString();

    const created = db.transaction(() => {
      const pInfo = db.run(
        `INSERT INTO purchases (
          supplier_id, user_id, invoice_number, purchase_date,
          total_cost_usd, exchange_rate, notes, is_sample, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        [
          supplier_id ? Number(supplier_id) : null,
          req.user.id,
          String(invoice_number).trim(),
          purchase_date,
          totalCostUsd,
          exchangeRate,
          String(notes).trim(),
          now,
        ]
      );
      const purchaseId = pInfo.lastInsertRowid;

      for (const item of validatedItems) {
        const piInfo = db.run(
          `INSERT INTO purchase_items (
            purchase_id, product_id, batch_number, expiry_date,
            quantity, unit_cost_usd, line_total_usd
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            purchaseId,
            item.product_id,
            item.batch_number,
            item.expiry_date,
            item.quantity,
            item.unit_cost_usd,
            item.line_total_usd,
          ]
        );

        const totalBefore = db.get(
          'SELECT COALESCE(SUM(quantity_remaining), 0) AS total FROM stock_batches WHERE product_id = ?',
          [item.product_id]
        ).total;

        const bInfo = db.run(
          `INSERT INTO stock_batches (
            product_id, purchase_item_id, batch_number, expiry_date,
            quantity_received, quantity_remaining, cost_price_usd, received_at, is_sample
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
          [
            item.product_id,
            piInfo.lastInsertRowid,
            item.batch_number,
            item.expiry_date,
            item.quantity,
            item.quantity,
            item.unit_cost_usd,
            now,
          ]
        );

        // Update product's latest cost price
        db.run(
          'UPDATE products SET cost_price_usd = ?, updated_at = ? WHERE id = ?',
          [item.unit_cost_usd, now, item.product_id]
        );

        db.run(
          `INSERT INTO stock_movements (
            product_id, batch_id, user_id, movement_type,
            quantity_change, quantity_before, quantity_after,
            reference_type, reference_id, notes, is_sample, created_at
          ) VALUES (?, ?, ?, 'purchase', ?, ?, ?, 'purchase', ?, ?, 0, ?)`,
          [
            item.product_id,
            bInfo.lastInsertRowid,
            req.user.id,
            item.quantity,
            totalBefore,
            totalBefore + item.quantity,
            purchaseId,
            `Received batch ${item.batch_number}${invoice_number ? ` (Inv ${invoice_number})` : ''}`,
            now,
          ]
        );
      }

      return db.get('SELECT * FROM purchases WHERE id = ?', [purchaseId]);
    });

    res.status(201).json({ purchase: created });
  });

  return router;
}

module.exports = createPurchasesRouter;
