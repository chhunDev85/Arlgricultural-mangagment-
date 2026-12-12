const crypto = require('node:crypto');

const TOKEN_SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256')
  .update(process.cwd() + '_agri_pos_cambodia_secret_v1')
  .digest('hex');

const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

/**
 * Hash a plain-text password using scrypt with a random 16-byte salt.
 */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Constant-time verification of a password against a stored scrypt hash.
 */
function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

/**
 * Sign a stateless HMAC token containing user id, username, role, and expiry.
 */
function signAuthToken(user) {
  const payload = {
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

/**
 * Verify and decode an auth token. Returns null if invalid or expired.
 */
function verifyAuthToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  const expectedSig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload || !payload.id || !payload.role || Date.now() > payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

/**
 * Parse cookies from an HTTP request header.
 */
function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    cookies[key] = val;
  }
  return cookies;
}

/**
 * Express middleware factory: requires a valid authenticated user present in DB.
 */
function requireAuth(db) {
  return (req, res, next) => {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const cookies = parseCookies(req.headers.cookie);
    const token = bearer || cookies.agri_pos_token;
    const payload = verifyAuthToken(token);
    if (!payload) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const user = db.get(
      'SELECT id, username, full_name, role, is_active FROM users WHERE id = ?',
      [payload.id]
    );
    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'User account is inactive or missing' });
    }
    req.user = user;
    next();
  };
}

/**
 * Express middleware: restricts route to specific roles (e.g. 'owner').
 */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Permission denied: owner access required' });
    }
    next();
  };
}

module.exports = {
  hashPassword,
  verifyPassword,
  signAuthToken,
  verifyAuthToken,
  requireAuth,
  requireRole,
};
