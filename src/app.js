const path = require('node:path');
const express = require('express');
const { requireAuth } = require('./utils/auth');
const createAuthRouter = require('./routes/auth');
const createProductsRouter = require('./routes/products');
const createStockRouter = require('./routes/stock');
const createPurchasesRouter = require('./routes/purchases');
const createSalesRouter = require('./routes/sales');
const createCustomersRouter = require('./routes/customers');
const createReportsRouter = require('./routes/reports');
const createSettingsRouter = require('./routes/settings');

function createApp({ db, backupDir }) {
  const app = express();

  app.use(express.json({ limit: '5mb' }));
  app.use(express.static(path.join(__dirname, '..', 'public'), {
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'no-cache');
    },
  }));

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  app.use('/api/auth', createAuthRouter(db));

  // All routes below require authentication
  const auth = requireAuth(db);
  app.use('/api', auth, createProductsRouter(db));
  app.use('/api/stock', auth, createStockRouter(db));
  app.use('/api/purchases', auth, createPurchasesRouter(db));
  app.use('/api/sales', auth, createSalesRouter(db));
  app.use('/api/customers', auth, createCustomersRouter(db));
  app.use('/api', auth, createReportsRouter(db));
  app.use('/api', auth, createSettingsRouter(db, backupDir));

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  app.use((err, req, res, next) => {
    const status = err.status || 500;
    res.status(status).json({
      error: err.message || 'Internal server error',
      code: err.code || undefined,
    });
  });

  return app;
}

module.exports = { createApp };
