const fs = require('node:fs');
const express = require('express');
const { requireRole, hashPassword } = require('../utils/auth');
const { getAllSettings, isNonEmptyString, toPositiveNumber } = require('../utils/helpers');
const { runBackup, DEFAULT_BACKUP_DIR } = require('../utils/backup');
const { seedSampleData, deleteSampleData } = require('../db/seed');

function createSettingsRouter(db, backupDir = DEFAULT_BACKUP_DIR) {
  const router = express.Router();

  router.get('/settings', (req, res) => {
    const settings = getAllSettings(db);
    const sampleCount = db.get('SELECT COUNT(*) AS cnt FROM products WHERE is_sample = 1').cnt;

    let backups = [];
    if (req.user.role === 'owner' && fs.existsSync(backupDir)) {
      backups = fs
        .readdirSync(backupDir)
        .filter((f) => f.endsWith('.db'))
        .sort()
        .reverse()
        .slice(0, 10);
    }

    res.json({
      settings,
      sample_product_count: sampleCount,
      backups,
    });
  });

  router.put('/settings', requireRole('owner'), (req, res) => {
    const body = req.body || {};
    const allowedKeys = [
      'shop_name_en',
      'shop_name_km',
      'shop_phone',
      'shop_address_en',
      'shop_address_km',
      'exchange_rate',
      'receipt_footer_en',
      'receipt_footer_km',
      'aba_qr_image',
    ];

    if (body.exchange_rate !== undefined) {
      const rate = toPositiveNumber(body.exchange_rate);
      if (!rate) {
        return res.status(400).json({ error: 'Exchange rate must be a positive number' });
      }
    }

    const now = new Date().toISOString();
    db.transaction(() => {
      for (const key of allowedKeys) {
        if (body[key] !== undefined) {
          db.run(
            `INSERT INTO settings (key, value, updated_at)
             VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
            [key, String(body[key]).trim(), now]
          );
        }
      }
    });

    res.json({ settings: getAllSettings(db) });
  });

  router.get('/users', requireRole('owner'), (req, res) => {
    const users = db.all(
      'SELECT id, username, full_name, role, is_active, created_at FROM users ORDER BY id ASC'
    );
    res.json({ users });
  });

  router.post('/users', requireRole('owner'), (req, res) => {
    const { username, full_name, role = 'cashier', password } = req.body || {};
    if (!isNonEmptyString(username) || !isNonEmptyString(full_name) || !isNonEmptyString(password)) {
      return res.status(400).json({ error: 'username, full_name, and password are required' });
    }
    if (!['owner', 'cashier'].includes(role)) {
      return res.status(400).json({ error: 'Role must be owner or cashier' });
    }
    if (password.length < 4) {
      return res.status(400).json({ error: 'Password must be at least 4 characters' });
    }

    const cleanUsername = username.trim().toLowerCase();
    const dup = db.get('SELECT id FROM users WHERE username = ?', [cleanUsername]);
    if (dup) return res.status(409).json({ error: 'Username already exists' });

    const now = new Date().toISOString();
    const info = db.run(
      `INSERT INTO users (username, full_name, role, password_hash, is_active, created_at)
       VALUES (?, ?, ?, ?, 1, ?)`,
      [cleanUsername, full_name.trim(), role, hashPassword(password), now]
    );

    const user = db.get(
      'SELECT id, username, full_name, role, is_active, created_at FROM users WHERE id = ?',
      [info.lastInsertRowid]
    );
    res.status(201).json({ user });
  });

  router.put('/users/:id', requireRole('owner'), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.get('SELECT * FROM users WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'User not found' });

    const { full_name, role, is_active, password } = req.body || {};
    if (role !== undefined && !['owner', 'cashier'].includes(role)) {
      return res.status(400).json({ error: 'Role must be owner or cashier' });
    }
    if (id === req.user.id && is_active === false) {
      return res.status(400).json({ error: 'You cannot deactivate your own account' });
    }
    if (password !== undefined && password !== '' && String(password).length < 4) {
      return res.status(400).json({ error: 'Password must be at least 4 characters' });
    }

    const nextHash = password && String(password).length >= 4
      ? hashPassword(password)
      : existing.password_hash;

    db.run(
      `UPDATE users SET full_name = ?, role = ?, is_active = ?, password_hash = ? WHERE id = ?`,
      [
        isNonEmptyString(full_name) ? full_name.trim() : existing.full_name,
        role || existing.role,
        is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
        nextHash,
        id,
      ]
    );

    const user = db.get(
      'SELECT id, username, full_name, role, is_active, created_at FROM users WHERE id = ?',
      [id]
    );
    res.json({ user });
  });

  router.post('/settings/backup', requireRole('owner'), (req, res) => {
    try {
      const dest = runBackup(db, backupDir);
      res.json({ ok: true, backup_file: dest });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/settings/delete-sample', requireRole('owner'), (req, res) => {
    deleteSampleData(db);
    res.json({ ok: true, message: 'Sample data deleted' });
  });

  router.post('/settings/seed-sample', requireRole('owner'), (req, res) => {
    const result = seedSampleData(db);
    res.json({ ok: true, ...result });
  });

  return router;
}

module.exports = createSettingsRouter;
