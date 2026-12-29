// Postgres when DATABASE_URL is set. Without it, memory only, and the page says so.
module.exports = async url => {
  if (!url) {
    let centers = new Map(), info = null, id = 0; const st = new Map(), cp = x => structuredClone(x);
    return { durable: false, putCenters: async (l, i) => { centers = new Map(l.map(c => [c.id, c])); info = i; }, info: async () => info, center: async i => cp(centers.get(i) || null),
      search: async (s, q) => [...centers.values()].filter(c => (!s || c.state === s) && c.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 60),
      add: async d => { const s = { ...cp(d), id: ++id, rev: 1 }; st.set(id, s); return cp(s); }, get: async i => cp(st.get(i) || null),
      save: async s => { if (st.get(s.id)?.rev !== s.rev) return null; const n = { ...cp(s), rev: s.rev + 1 }; st.set(s.id, n); return cp(n); }, remove: async s => st.get(s.id)?.rev === s.rev && st.delete(s.id), list: async () => [...st.values()].reverse().slice(0, 100).map(cp), ping: async () => {}, close: async () => {} };
  }
  const { Pool } = require('pg'), db = new Pool({ connectionString: url, max: 5 });
  db.on('error', e => console.error('database connection lost:', e.message));
  await db.query(`CREATE TABLE IF NOT EXISTS centers(id text PRIMARY KEY, name text NOT NULL, state text NOT NULL, as_of text NOT NULL, flags jsonb NOT NULL);
    CREATE TABLE IF NOT EXISTS stories(id serial PRIMARY KEY, rev int NOT NULL DEFAULT 1, data jsonb NOT NULL);
    CREATE TABLE IF NOT EXISTS settings(k text PRIMARY KEY, v jsonb NOT NULL);`);
  const C = r => r && { id: r.id, name: r.name, state: r.state, as_of: r.as_of, on: r.flags }, S = r => r ? { ...r.data, id: r.id, rev: r.rev } : null;
  const bare = ({ id, rev, ...d }) => JSON.stringify(d);
  return { durable: true,
    putCenters: async (l, info) => { const c = await db.connect(); try { await c.query('BEGIN'); await c.query('DELETE FROM centers');
      await c.query(`INSERT INTO centers SELECT x->>'id', x->>'name', x->>'state', x->>'as_of', x->'on' FROM jsonb_array_elements($1::jsonb) x`, [JSON.stringify(l)]);
      await c.query(`INSERT INTO settings VALUES('centers',$1) ON CONFLICT(k) DO UPDATE SET v=$1`, [JSON.stringify(info)]); await c.query('COMMIT'); } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); } },
    info: async () => (await db.query(`SELECT v FROM settings WHERE k='centers'`)).rows[0]?.v || null,
    center: async i => C((await db.query('SELECT * FROM centers WHERE id=$1', [i])).rows[0]) || null,
    search: async (s, q) => (await db.query(`SELECT * FROM centers WHERE ($1='' OR state=$1) AND strpos(lower(name),lower($2))>0 ORDER BY name, state LIMIT 60`, [s, q])).rows.map(C),
    add: async d => S((await db.query('INSERT INTO stories(data) VALUES($1) RETURNING *', [bare(d)])).rows[0]),
    get: async i => S((await db.query('SELECT * FROM stories WHERE id=$1', [i])).rows[0]),
    save: async s => S((await db.query('UPDATE stories SET data=$1, rev=rev+1 WHERE id=$2 AND rev=$3 RETURNING *', [bare(s), s.id, s.rev])).rows[0]),
    remove: async s => (await db.query('DELETE FROM stories WHERE id=$1 AND rev=$2', [s.id, s.rev])).rowCount === 1,
    list: async () => (await db.query('SELECT * FROM stories ORDER BY id DESC LIMIT 100')).rows.map(S), ping: () => db.query('SELECT 1'), close: () => db.end() };
};
