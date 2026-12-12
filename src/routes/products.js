const express = require('express');
const { requireRole } = require('../utils/auth');
const {
  isNonEmptyString,
  toNonNegativeNumber,
  isValidDateStr,
  todayDateStr,
  sanitizeProductForRole,
} = require('../utils/helpers');

const VALID_UNITS = ['bottle', 'bag', 'kg', 'litre', 'box'];

function createProductsRouter(db) {
  const router = express.Router();

  router.get('/categories', (req, res) => {
    const rows = db.all('SELECT * FROM categories ORDER BY id ASC');
    res.json({ categories: rows });
  });

  router.get('/suppliers', (req, res) => {
    const rows = db.all('SELECT * FROM suppliers ORDER BY name ASC');
    res.json({ suppliers: rows });
  });

  router.post('/suppliers', requireRole('owner'), (req, res) => {
    const { name, phone = '', address = '', notes = '' } = req.body || {};
    if (!isNonEmptyString(name)) {
      return res.status(400).json({ error: 'Supplier name is required' });
    }
    const now = new Date().toISOString();
    const info = db.run(
      `INSERT INTO suppliers (name, phone, address, notes, is_sample, created_at)
       VALUES (?, ?, ?, ?, 0, ?)`,
      [name.trim(), String(phone).trim(), String(address).trim(), String(notes).trim(), now]
    );
    const supplier = db.get('SELECT * FROM suppliers WHERE id = ?', [info.lastInsertRowid]);
    res.status(201).json({ supplier });
  });

  router.get('/products', (req, res) => {
    const { search = '', category_id, include_inactive } = req.query;
    const today = todayDateStr();
    const params = [today, today];
    let where = 'WHERE 1=1';

    if (include_inactive !== '1') {
      where += ' AND p.is_active = 1';
    }
    if (category_id) {
      where += ' AND p.category_id = ?';
      params.push(Number(category_id));
    }
    if (isNonEmptyString(search)) {
      const term = `%${search.trim()}%`;
      where += ' AND (p.name_en LIKE ? OR p.name_km LIKE ? OR p.barcode LIKE ? OR p.active_ingredient LIKE ?)';
      params.push(term, term, term, term);
    }

    const rows = db.all(
      `SELECT
        p.*,
        c.name_en AS category_name_en,
        c.name_km AS category_name_km,
        s.name AS supplier_name,
        COALESCE(SUM(CASE WHEN sb.expiry_date IS NULL OR sb.expiry_date >= ? THEN sb.quantity_remaining ELSE 0 END), 0) AS sellable_stock,
        COALESCE(SUM(CASE WHEN sb.expiry_date IS NOT NULL AND sb.expiry_date < ? THEN sb.quantity_remaining ELSE 0 END), 0) AS expired_stock,
        COALESCE(SUM(sb.quantity_remaining), 0) AS total_stock,
        MIN(CASE WHEN sb.quantity_remaining > 0 AND (sb.expiry_date IS NULL OR sb.expiry_date >= ?) THEN sb.expiry_date ELSE NULL END) AS nearest_expiry
      FROM products p
      JOIN categories c ON c.id = p.category_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      LEFT JOIN stock_batches sb ON sb.product_id = p.id
      ${where}
      GROUP BY p.id
      ORDER BY p.name_en ASC`,
      [today, today, ...params.slice(2), today].length ? (() => {
        // Build exact parameter order matching ? placeholders in SELECT then WHERE
        return [today, today, today, ...params.slice(2)];
      })() : [today, today, today]
    );

    const products = rows.map((p) => sanitizeProductForRole(p, req.user.role));
    res.json({ products });
  });

  router.get('/products/:id', (req, res) => {
    const id = Number(req.params.id);
    const product = db.get(
      `SELECT p.*, c.name_en AS category_name_en, c.name_km AS category_name_km, s.name AS supplier_name
       FROM products p
       JOIN categories c ON c.id = p.category_id
       LEFT JOIN suppliers s ON s.id = p.supplier_id
       WHERE p.id = ?`,
      [id]
    );
    if (!product) return res.status(404).json({ error: 'Product not found' });

    const batches = db.all(
      `SELECT * FROM stock_batches WHERE product_id = ? ORDER BY
       CASE WHEN expiry_date IS NULL THEN 1 ELSE 0 END, expiry_date ASC, id ASC`,
      [id]
    );
    const movements = db.all(
      `SELECT sm.*, u.username, u.full_name
       FROM stock_movements sm
       JOIN users u ON u.id = sm.user_id
       WHERE sm.product_id = ?
       ORDER BY sm.created_at DESC, sm.id DESC
       LIMIT 30`,
      [id]
    );

    res.json({
      product: sanitizeProductForRole(product, req.user.role),
      batches: req.user.role === 'owner'
        ? batches
        : batches.map(({ cost_price_usd, ...rest }) => rest),
      movements,
    });
  });

  router.post('/products', requireRole('owner'), (req, res) => {
    const body = req.body || {};
    const {
      name_en,
      name_km,
      category_id,
      supplier_id = null,
      unit,
      cost_price_usd,
      selling_price_usd,
      barcode = null,
      reorder_level = 5,
      is_restricted = 0,
      warning_label_en = 'Poisonous: keep away from children and food',
      warning_label_km = 'សារធាតុពុល៖ ទុកឱ្យឆ្ងាយពីកុមារ និងអាហារ',
      active_ingredient = '',
      registration_number = '',
      safe_use_notes_en = '',
      safe_use_notes_km = '',
      initial_stock = 0,
      initial_batch_number = '',
      initial_expiry_date = null,
    } = body;

    if (!isNonEmptyString(name_en) || !isNonEmptyString(name_km)) {
      return res.status(400).json({ error: 'Both English and Khmer product names are required' });
    }
    if (!VALID_UNITS.includes(unit)) {
      return res.status(400).json({ error: `Unit must be one of: ${VALID_UNITS.join(', ')}` });
    }
    const cost = toNonNegativeNumber(cost_price_usd);
    const price = toNonNegativeNumber(selling_price_usd);
    const reorder = toNonNegativeNumber(reorder_level);
    const initQty = toNonNegativeNumber(initial_stock);
    if (cost === null || price === null || reorder === null || initQty === null) {
      return res.status(400).json({ error: 'Prices, reorder level, and initial stock must be valid non-negative numbers' });
    }
    if (!isValidDateStr(initial_expiry_date)) {
      return res.status(400).json({ error: 'Expiry date must be YYYY-MM-DD' });
    }

    const cat = db.get('SELECT id FROM categories WHERE id = ?', [Number(category_id)]);
    if (!cat) return res.status(400).json({ error: 'Valid category is required' });

    if (supplier_id) {
      const sup = db.get('SELECT id FROM suppliers WHERE id = ?', [Number(supplier_id)]);
      if (!sup) return res.status(400).json({ error: 'Supplier not found' });
    }

    const cleanBarcode = isNonEmptyString(barcode) ? barcode.trim() : null;
    if (cleanBarcode) {
      const dup = db.get('SELECT id FROM products WHERE barcode = ?', [cleanBarcode]);
      if (dup) return res.status(409).json({ error: 'Barcode already belongs to another product' });
    }

    const now = new Date().toISOString();

    const created = db.transaction(() => {
      const info = db.run(
        `INSERT INTO products (
          name_en, name_km, category_id, supplier_id, unit,
          cost_price_usd, selling_price_usd, barcode, reorder_level,
          is_restricted, warning_label_en, warning_label_km,
          active_ingredient, registration_number, safe_use_notes_en, safe_use_notes_km,
          is_active, is_sample, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
        [
          name_en.trim(),
          name_km.trim(),
          Number(category_id),
          supplier_id ? Number(supplier_id) : null,
          unit,
          cost,
          price,
          cleanBarcode,
          reorder,
          is_restricted ? 1 : 0,
          String(warning_label_en || 'Poisonous: keep away from children and food').trim(),
          String(warning_label_km || 'សារធាតុពុល៖ ទុកឱ្យឆ្ងាយពីកុមារ និងអាហារ').trim(),
          String(active_ingredient || '').trim(),
          String(registration_number || '').trim(),
          String(safe_use_notes_en || '').trim(),
          String(safe_use_notes_km || '').trim(),
          now,
          now,
        ]
      );

      const productId = info.lastInsertRowid;

      if (initQty > 0) {
        const batchNum = isNonEmptyString(initial_batch_number)
          ? initial_batch_number.trim()
          : `INIT-${productId}`;
        const bInfo = db.run(
          `INSERT INTO stock_batches (
            product_id, purchase_item_id, batch_number, expiry_date,
            quantity_received, quantity_remaining, cost_price_usd, received_at, is_sample
          ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, 0)`,
          [productId, batchNum, initial_expiry_date || null, initQty, initQty, cost, now]
        );
        db.run(
          `INSERT INTO stock_movements (
            product_id, batch_id, user_id, movement_type,
            quantity_change, quantity_before, quantity_after,
            reference_type, reference_id, notes, is_sample, created_at
          ) VALUES (?, ?, ?, 'adjustment', ?, 0, ?, 'initial_stock', ?, ?, 0, ?)`,
          [productId, bInfo.lastInsertRowid, req.user.id, initQty, initQty, productId, `Initial stock (${batchNum})`, now]
        );
      }

      return db.get('SELECT * FROM products WHERE id = ?', [productId]);
    });

    res.status(201).json({ product: created });
  });

  router.put('/products/:id', requireRole('owner'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.get('SELECT * FROM products WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Product not found' });

    const body = req.body || {};
    const name_en = body.name_en !== undefined ? body.name_en : existing.name_en;
    const name_km = body.name_km !== undefined ? body.name_km : existing.name_km;
    const category_id = body.category_id !== undefined ? Number(body.category_id) : existing.category_id;
    const supplier_id = body.supplier_id !== undefined ? (body.supplier_id ? Number(body.supplier_id) : null) : existing.supplier_id;
    const unit = body.unit !== undefined ? body.unit : existing.unit;
    const cost_price_usd = body.cost_price_usd !== undefined ? toNonNegativeNumber(body.cost_price_usd) : existing.cost_price_usd;
    const selling_price_usd = body.selling_price_usd !== undefined ? toNonNegativeNumber(body.selling_price_usd) : existing.selling_price_usd;
    const reorder_level = body.reorder_level !== undefined ? toNonNegativeNumber(body.reorder_level) : existing.reorder_level;
    const barcode = body.barcode !== undefined ? (isNonEmptyString(body.barcode) ? body.barcode.trim() : null) : existing.barcode;

    if (!isNonEmptyString(name_en) || !isNonEmptyString(name_km)) {
      return res.status(400).json({ error: 'Both English and Khmer product names are required' });
    }
    if (!VALID_UNITS.includes(unit)) {
      return res.status(400).json({ error: `Unit must be one of: ${VALID_UNITS.join(', ')}` });
    }
    if (cost_price_usd === null || selling_price_usd === null || reorder_level === null) {
      return res.status(400).json({ error: 'Invalid numeric price or reorder level' });
    }
    if (barcode) {
      const dup = db.get('SELECT id FROM products WHERE barcode = ? AND id != ?', [barcode, id]);
      if (dup) return res.status(409).json({ error: 'Barcode already belongs to another product' });
    }

    const now = new Date().toISOString();
    db.run(
      `UPDATE products SET
        name_en = ?, name_km = ?, category_id = ?, supplier_id = ?, unit = ?,
        cost_price_usd = ?, selling_price_usd = ?, barcode = ?, reorder_level = ?,
        is_restricted = ?, warning_label_en = ?, warning_label_km = ?,
        active_ingredient = ?, registration_number = ?, safe_use_notes_en = ?, safe_use_notes_km = ?,
        is_active = ?, updated_at = ?
       WHERE id = ?`,
      [
        name_en.trim(),
        name_km.trim(),
        category_id,
        supplier_id,
        unit,
        cost_price_usd,
        selling_price_usd,
        barcode,
        reorder_level,
        body.is_restricted !== undefined ? (body.is_restricted ? 1 : 0) : existing.is_restricted,
        body.warning_label_en !== undefined ? String(body.warning_label_en).trim() : existing.warning_label_en,
        body.warning_label_km !== undefined ? String(body.warning_label_km).trim() : existing.warning_label_km,
        body.active_ingredient !== undefined ? String(body.active_ingredient).trim() : existing.active_ingredient,
        body.registration_number !== undefined ? String(body.registration_number).trim() : existing.registration_number,
        body.safe_use_notes_en !== undefined ? String(body.safe_use_notes_en).trim() : existing.safe_use_notes_en,
        body.safe_use_notes_km !== undefined ? String(body.safe_use_notes_km).trim() : existing.safe_use_notes_km,
        body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active,
        now,
        id,
      ]
    );

    const updated = db.get('SELECT * FROM products WHERE id = ?', [id]);
    res.json({ product: updated });
  });

  router.delete('/products/:id', requireRole('owner'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.get('SELECT * FROM products WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Product not found' });

    const hasHistory =
      db.get('SELECT COUNT(*) AS c FROM sale_items WHERE product_id = ?', [id]).c > 0 ||
      db.get('SELECT COUNT(*) AS c FROM purchase_items WHERE product_id = ?', [id]).c > 0;

    if (hasHistory) {
      db.run('UPDATE products SET is_active = 0, updated_at = ? WHERE id = ?', [
        new Date().toISOString(),
        id,
      ]);
      return res.json({ deleted: true, soft_deleted: true });
    }

    db.transaction(() => {
      db.run('DELETE FROM stock_movements WHERE product_id = ?', [id]);
      db.run('DELETE FROM stock_batches WHERE product_id = ?', [id]);
      db.run('DELETE FROM products WHERE id = ?', [id]);
    });

    res.json({ deleted: true, soft_deleted: false });
  });

  return router;
}

module.exports = createProductsRouter;
