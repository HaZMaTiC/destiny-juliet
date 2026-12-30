/** SQLite store for the standalone sampler. Keeps one row per sampled weapon; players are stored only as short hashes. */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { addWeapons, weaponReport } from './popularity.js';
import { aggregateRuns } from './effectiveness.js';

export function openSampleDb(file) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS players (key TEXT PRIMARY KEY, activity TEXT, seen_at INTEGER);
    CREATE TABLE IF NOT EXISTS weapons (player TEXT, activity TEXT, slot TEXT, item_hash INTEGER, name TEXT, perks TEXT, traits TEXT);
    CREATE INDEX IF NOT EXISTS weapons_name ON weapons (name);
    CREATE TABLE IF NOT EXISTS kills (report TEXT, position INTEGER, item_hash INTEGER, activity TEXT, name TEXT, kills INTEGER, precision INTEGER, completed INTEGER,
      PRIMARY KEY (report, position, item_hash)) WITHOUT ROWID;`);
  // Added after the first kills were collected; earlier rows keep NULL.
  if (!db.prepare('PRAGMA table_info(kills)').all().some((c) => c.name === 'seconds')) db.exec('ALTER TABLE kills ADD COLUMN seconds INTEGER');
  // Links added later, so perks can be joined to kills; earlier rows keep NULL.
  if (!db.prepare('PRAGMA table_info(weapons)').all().some((c) => c.name === 'report'))
    db.exec(`ALTER TABLE weapons ADD COLUMN report TEXT; ALTER TABLE weapons ADD COLUMN position INTEGER;
      ALTER TABLE weapons ADD COLUMN report_time INTEGER; ALTER TABLE weapons ADD COLUMN looked_at INTEGER;`);
  db.exec(`CREATE INDEX IF NOT EXISTS weapons_player ON weapons (player);
    CREATE INDEX IF NOT EXISTS weapons_run ON weapons (report, position);`);
  const dropUnlinked = db.prepare('DELETE FROM weapons WHERE player = ? AND report IS NULL');
  const addPlayer = db.prepare('INSERT OR IGNORE INTO players VALUES (?, ?, ?)');
  const addRow = db.prepare('INSERT INTO weapons (player, activity, slot, item_hash, name, perks, traits, report, position, report_time, looked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const setMeta = db.prepare('INSERT OR REPLACE INTO meta VALUES (?, ?)');
  const addKill = db.prepare('INSERT OR IGNORE INTO kills (report, position, item_hash, activity, name, kills, precision, completed, seconds) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const killTotals = () => {
    const out = {};
    for (const r of db.prepare('SELECT activity, name AS weapon, COUNT(*) AS uses, SUM(kills) AS kills, SUM(precision) AS precision FROM kills GROUP BY activity, name').all()) {
      const { activity, ...row } = r;
      (out[activity] ??= []).push(row);
    }
    return out;
  };
  const now = () => Math.floor(Date.now() / 1000);

  return {
    // Players stored without a link may be sampled again, so the most active ones are not left out.
    keys: () => db.prepare('SELECT key FROM players WHERE key NOT IN (SELECT player FROM weapons WHERE report IS NULL)').all().map((r) => r.key),
    loadState() {
      const row = db.prepare("SELECT value FROM meta WHERE key = 'state'").get();
      return row ? JSON.parse(row.value) : null;
    },
    saveState(state) {
      const { seen, weapons, ...counters } = state;
      setMeta.run('state', JSON.stringify(counters));
    },
    /** One player and all their weapons are written together or not at all. */
    record(key, activity, weapons, link = {}) {
      db.exec('BEGIN');
      try {
        addPlayer.run(key, activity, now());
        dropUnlinked.run(key);
        for (const w of weapons) addRow.run(key, activity, w.slot, w.itemHash, w.weapon, JSON.stringify(w.perks), JSON.stringify(w.traits),
          link.report ?? null, link.position ?? null, link.reportTime ?? null, link.lookedAt ?? null);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    /** Rows are keyed by report, so reading a report again after a restart adds nothing. */
    recordKills(report, activity, rows) {
      db.exec('BEGIN');
      try {
        for (const r of rows) addKill.run(report, r.position, r.itemHash, activity, r.weapon, r.kills, r.precision, r.completed, r.seconds);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    killTotals,
    effectiveness: () => aggregateRuns(db.prepare('SELECT report, position, item_hash, activity, name, kills, completed, seconds FROM kills ORDER BY report, position').iterate()),
    hidden: (key, activity) => addPlayer.run(key, activity, now()),
    report(query, top) {
      const state = { weapons: {} };
      const rows = db.prepare('SELECT activity, name, perks, traits FROM weapons WHERE instr(lower(name), lower(?)) > 0').iterate(query);
      for (const r of rows) addWeapons(state, r.activity, [{ weapon: r.name, perks: JSON.parse(r.perks), traits: JSON.parse(r.traits) }]);
      return weaponReport(state, query, top);
    },
    mostUsed: (limit = 25) =>
      db.prepare('SELECT activity, name, COUNT(DISTINCT player) AS players FROM weapons GROUP BY activity, name ORDER BY players DESC LIMIT ?').all(limit).map((r) => ({ ...r })),
    /**
     * How well lookups match runs, by whole hours between the run ending and the lookup:
     * the share of each player's weapon kills made with a weapon still equipped.
     */
    linkCheck: () =>
      db.prepare(`WITH p AS (SELECT DISTINCT report, position, CAST((looked_at - report_time) / 3600 AS INTEGER) AS hours FROM weapons WHERE report IS NOT NULL)
        SELECT p.hours, COUNT(DISTINCT p.report || ':' || p.position) AS players, SUM(k.kills) AS kills,
          SUM(CASE WHEN w.item_hash IS NULL THEN 0 ELSE k.kills END) AS matched
        FROM p JOIN kills k ON k.report = p.report AND k.position = p.position
        LEFT JOIN weapons w ON w.report = k.report AND w.position = k.position AND w.item_hash = k.item_hash
        GROUP BY p.hours ORDER BY p.hours`).all()
        .map((r) => ({ hoursAfterRun: r.hours, players: r.players, killsStillEquipped: r.kills ? `${((100 * r.matched) / r.kills).toFixed(1)}%` : null })),
    /** Writes counts only (no player keys) for another machine to read. */
    publish(dest) {
      const summary = { generatedAt: new Date().toISOString(), players: db.prepare('SELECT COUNT(DISTINCT player) AS n FROM weapons').get().n, weapons: {}, kills: killTotals(), effectiveness: this.effectiveness() };
      for (const r of db.prepare('SELECT activity, name, perks, traits FROM weapons').iterate())
        addWeapons(summary, r.activity, [{ weapon: r.name, perks: JSON.parse(r.perks), traits: JSON.parse(r.traits) }]);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(`${dest}.tmp`, JSON.stringify(summary));
      fs.renameSync(`${dest}.tmp`, dest);
    },
    backup: (dest) => db.prepare('VACUUM INTO ?').run(dest),
    /** One dated copy per day, keeping the newest few. Returns false if today's copy already exists. */
    dailyBackup(dir, keep = 3, day = new Date().toISOString().slice(0, 10)) {
      fs.mkdirSync(dir, { recursive: true });
      const dest = path.join(dir, `samples-${day}.db`);
      if (fs.existsSync(dest)) return false;
      // Written under a temporary name so a half-finished copy is never mistaken for a backup.
      fs.rmSync(`${dest}.tmp`, { force: true });
      this.backup(`${dest}.tmp`);
      fs.renameSync(`${dest}.tmp`, dest);
      const old = fs.readdirSync(dir).filter((f) => /^samples-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -keep);
      for (const f of old) fs.rmSync(path.join(dir, f));
      return true;
    },
    /** Copies finished backups to a second folder (for example a synced one), keeping the same few. */
    mirrorBackups(dir, mirror) {
      const names = fs.readdirSync(dir).filter((f) => /^samples-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
      fs.mkdirSync(mirror, { recursive: true });
      for (const f of names) {
        const dest = path.join(mirror, f);
        if (fs.existsSync(dest)) continue;
        fs.copyFileSync(path.join(dir, f), `${dest}.tmp`);
        fs.renameSync(`${dest}.tmp`, dest);
      }
      const extra = fs.readdirSync(mirror).filter((f) => /^samples-\d{4}-\d{2}-\d{2}\.db$/.test(f) && !names.includes(f));
      for (const f of extra) fs.rmSync(path.join(mirror, f));
    },
    close: () => db.close(),
  };
}
