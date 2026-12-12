const { createDatabase } = require('./db');
const { ensureDefaults, seedSampleData } = require('./db/seed');
const { startDailyBackupScheduler, DEFAULT_BACKUP_DIR } = require('./utils/backup');
const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 3000;

function startServer() {
  const db = createDatabase();
  ensureDefaults(db);

  // Seed sample products once on first-ever run
  const seededFlag = db.get("SELECT value FROM settings WHERE key = 'initial_sample_seeded'");
  if (!seededFlag) {
    seedSampleData(db);
    db.run(
      `INSERT INTO settings (key, value, updated_at) VALUES ('initial_sample_seeded', '1', ?)
       ON CONFLICT(key) DO UPDATE SET value = '1'`,
      [new Date().toISOString()]
    );
  }

  startDailyBackupScheduler(db, DEFAULT_BACKUP_DIR);

  const app = createApp({ db, backupDir: DEFAULT_BACKUP_DIR });
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Agri-POS server running on http://localhost:${PORT}`);
    console.log(`Default logins -> Owner: owner / owner123 | Cashier: cashier / cashier123`);
  });

  const shutdown = () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer();
