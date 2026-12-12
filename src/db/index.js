const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DEFAULT_DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', '..', 'data', 'agri_pos.db');
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

/**
 * Creates a database wrapper around SQLite (designed so a PostgreSQL adapter
 * exposing the same query/transaction interface can replace it later).
 */
function createDatabase(dbPath = DEFAULT_DB_PATH) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const conn = new DatabaseSync(dbPath);
  conn.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    conn.exec('PRAGMA journal_mode = WAL;');
  }

  let txDepth = 0;

  const db = {
    path: dbPath,
    raw: conn,

    initSchema() {
      const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
      conn.exec(schemaSql);
    },

    all(sql, params = []) {
      const stmt = conn.prepare(sql);
      return stmt.all(...params);
    },

    get(sql, params = []) {
      const stmt = conn.prepare(sql);
      return stmt.get(...params) || null;
    },

    run(sql, params = []) {
      const stmt = conn.prepare(sql);
      const info = stmt.run(...params);
      return {
        changes: Number(info.changes || 0),
        lastInsertRowid: Number(info.lastInsertRowid || 0),
      };
    },

    exec(sql) {
      conn.exec(sql);
    },

    transaction(fn) {
      const isOuter = txDepth === 0;
      const savepointName = `sp_${txDepth}`;
      if (isOuter) {
        conn.exec('BEGIN IMMEDIATE;');
      } else {
        conn.exec(`SAVEPOINT ${savepointName};`);
      }
      txDepth += 1;
      try {
        const result = fn();
        txDepth -= 1;
        if (isOuter) {
          conn.exec('COMMIT;');
        } else {
          conn.exec(`RELEASE SAVEPOINT ${savepointName};`);
        }
        return result;
      } catch (err) {
        txDepth -= 1;
        try {
          if (isOuter) {
            conn.exec('ROLLBACK;');
          } else {
            conn.exec(`ROLLBACK TO SAVEPOINT ${savepointName};`);
            conn.exec(`RELEASE SAVEPOINT ${savepointName};`);
          }
        } catch (_) {
          // Ignore rollback errors if connection already rolled back
        }
        throw err;
      }
    },

    backupTo(destFilePath) {
      if (dbPath === ':memory:') {
        throw new Error('Cannot backup an in-memory database to disk.');
      }
      fs.mkdirSync(path.dirname(destFilePath), { recursive: true });
      const escaped = destFilePath.replace(/'/g, "''");
      conn.exec(`VACUUM INTO '${escaped}';`);
      return destFilePath;
    },

    close() {
      conn.close();
    },
  };

  db.initSchema();
  return db;
}

module.exports = {
  createDatabase,
  DEFAULT_DB_PATH,
};
