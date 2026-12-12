const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_BACKUP_DIR = process.env.BACKUP_DIR
  || (process.env.DB_PATH
    ? path.join(path.dirname(process.env.DB_PATH), 'backups')
    : path.join(__dirname, '..', '..', 'backups'));

/**
 * Create a timestamped SQLite backup in backups/ and prune backups older than keepCount.
 */
function runBackup(db, backupDir = DEFAULT_BACKUP_DIR, keepCount = 30) {
  if (!db || db.path === ':memory:') return null;
  fs.mkdirSync(backupDir, { recursive: true });
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '_',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('');
  const dest = path.join(backupDir, `agri_pos_${stamp}.db`);
  db.backupTo(dest);

  db.run(
    `INSERT INTO settings (key, value, updated_at)
     VALUES ('last_backup_at', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [now.toISOString(), now.toISOString()]
  );

  // Prune older backup files beyond keepCount
  const files = fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith('agri_pos_') && f.endsWith('.db'))
    .sort()
    .reverse();

  for (const oldFile of files.slice(keepCount)) {
    try {
      fs.unlinkSync(path.join(backupDir, oldFile));
    } catch {
      // Ignore cleanup errors
    }
  }

  return dest;
}

/**
 * Schedule automatic daily backup. Runs once if no backup happened in the last 24h,
 * then repeats every 24 hours.
 */
function startDailyBackupScheduler(db, backupDir = DEFAULT_BACKUP_DIR) {
  if (!db || db.path === ':memory:') return null;

  const checkAndRun = () => {
    try {
      const row = db.get("SELECT value FROM settings WHERE key = 'last_backup_at'");
      const lastMs = row && row.value ? Date.parse(row.value) : 0;
      const oneDayMs = 24 * 60 * 60 * 1000;
      if (!lastMs || Date.now() - lastMs >= oneDayMs) {
        const file = runBackup(db, backupDir);
        console.log(`[Backup] Daily database backup saved: ${file}`);
      }
    } catch (err) {
      console.error('[Backup] Failed automatic backup:', err.message);
    }
  };

  checkAndRun();
  const timer = setInterval(checkAndRun, 60 * 60 * 1000); // Check hourly if 24h elapsed
  if (timer.unref) timer.unref();
  return timer;
}

if (require.main === module) {
  const { createDatabase } = require('../db');
  const db = createDatabase();
  const dest = runBackup(db);
  console.log('Manual backup created:', dest);
  db.close();
}

module.exports = {
  DEFAULT_BACKUP_DIR,
  runBackup,
  startDailyBackupScheduler,
};
