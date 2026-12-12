const express = require('express');
const { requireRole } = require('../utils/auth');
const { todayDateStr, addDaysDateStr } = require('../utils/helpers');

function createStockRouter(db) {
  const router = express.Router();

  router.get('/batches', (req, res) => {
    const { status = 'all', product_id } = req.query;
    const today = todayDateStr();
    const nearLimit = addDaysDateStr(60);

    const params = [];
    let where = 'WHERE p.is_active = 1';
    if (product_id) {
      where += ' AND sb.product_id = ?';
      params.push(Number(product_id));
    }

    const rows = db.all(
      `SELECT
        sb.*,
        p.name_en,
        p.name_km,
        p.unit,
        p.barcode,
        p.reorder_level,
        p.is_restricted,
        c.name_en AS category_name_en,
        c.name_km AS category_name_km
      FROM stock_batches sb
      JOIN products p ON p.id = sb.product_id
      JOIN categories c ON c.id = p.category_id
      ${where}
      ORDER BY
        CASE WHEN sb.expiry_date IS NULL THEN 1 ELSE 0 END,
        sb.expiry_date ASC,
        sb.id ASC`,
      params
    );

    const batches = rows
      .map((b) => {
        let expiry_status = 'ok';
        if (b.quantity_remaining <= 0) {
          expiry_status = 'empty';
        } else if (b.expiry_date && b.expiry_date < today) {
          expiry_status = 'expired';
        } else if (b.expiry_date && b.expiry_date <= nearLimit) {
          expiry_status = 'near_expiry';
        }
        const safeBatch = req.user.role === 'owner'
          ? b
          : (() => { const { cost_price_usd, ...rest } = b; return rest; })();
        return { ...safeBatch, expiry_status };
      })
      .filter((b) => {
        if (status === 'all') return true;
        if (status === 'active') return b.quantity_remaining > 0;
        return b.expiry_status === status;
      });

    res.json({ batches });
  });

  router.post('/adjust', requireRole('owner'), (req, res) => {
    const { batch_id, quantity_change, notes = '' } = req.body || {};
    const batchId = Number(batch_id);
    const delta = Number(quantity_change);
    if (!Number.isInteger(batchId) || !Number.isFinite(delta) || delta === 0) {
      return res.status(400).json({ error: 'Valid batch_id and non-zero quantity_change are required' });
    }

    const updated = db.transaction(() => {
      const batch = db.get('SELECT * FROM stock_batches WHERE id = ?', [batchId]);
      if (!batch) {
        const err = new Error('Stock batch not found');
        err.status = 404;
        throw err;
      }
      const nextBatchQty = batch.quantity_remaining + delta;
      if (nextBatchQty < 0) {
        const err = new Error('Adjustment cannot reduce batch quantity below 0');
        err.status = 400;
        throw err;
      }

      const totalBefore = db.get(
        'SELECT COALESCE(SUM(quantity_remaining), 0) AS total FROM stock_batches WHERE product_id = ?',
        [batch.product_id]
      ).total;

      db.run('UPDATE stock_batches SET quantity_remaining = ? WHERE id = ?', [nextBatchQty, batchId]);

      const now = new Date().toISOString();
      db.run(
        `INSERT INTO stock_movements (
          product_id, batch_id, user_id, movement_type,
          quantity_change, quantity_before, quantity_after,
          reference_type, reference_id, notes, is_sample, created_at
        ) VALUES (?, ?, ?, 'adjustment', ?, ?, ?, 'manual_adjustment', ?, ?, 0, ?)`,
        [
          batch.product_id,
          batchId,
          req.user.id,
          delta,
          totalBefore,
          totalBefore + delta,
          batchId,
          String(notes || 'Manual stock adjustment').trim(),
          now,
        ]
      );

      return db.get('SELECT * FROM stock_batches WHERE id = ?', [batchId]);
    });

    res.json({ batch: updated });
  });

  router.get('/movements', (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 100, 300);
    const productId = req.query.product_id ? Number(req.query.product_id) : null;
    const params = [];
    let where = '';
    if (productId) {
      where = 'WHERE sm.product_id = ?';
      params.push(productId);
    }
    params.push(limit);

    const rows = db.all(
      `SELECT
        sm.*,
        p.name_en AS product_name_en,
        p.name_km AS product_name_km,
        p.unit,
        sb.batch_number,
        u.username,
        u.full_name
      FROM stock_movements sm
      JOIN products p ON p.id = sm.product_id
      LEFT JOIN stock_batches sb ON sb.id = sm.batch_id
      JOIN users u ON u.id = sm.user_id
      ${where}
      ORDER BY sm.created_at DESC, sm.id DESC
      LIMIT ?`,
      params
    );

    res.json({ movements: rows });
  });

  return router;
}

module.exports = createStockRouter;
