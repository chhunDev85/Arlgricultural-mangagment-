const express = require('express');
const { verifyPassword, signAuthToken, requireAuth } = require('../utils/auth');
const { isNonEmptyString } = require('../utils/helpers');

function createAuthRouter(db) {
  const router = express.Router();

  router.post('/login', (req, res) => {
    const { username, password } = req.body || {};
    if (!isNonEmptyString(username) || !isNonEmptyString(password)) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    const user = db.get(
      'SELECT id, username, full_name, role, password_hash, is_active FROM users WHERE username = ?',
      [username.trim()]
    );

    if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const token = signAuthToken(user);
    res.cookie('agri_pos_token', token, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 1000 * 60 * 60 * 12,
    });

    const safeUser = {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
    };

    return res.json({ token, user: safeUser });
  });

  router.post('/logout', (req, res) => {
    res.clearCookie('agri_pos_token');
    return res.json({ ok: true });
  });

  router.get('/me', requireAuth(db), (req, res) => {
    return res.json({ user: req.user });
  });

  return router;
}

module.exports = createAuthRouter;
