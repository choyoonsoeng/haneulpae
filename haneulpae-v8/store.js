// 회원과 기록 저장소.
// DATABASE_URL이 있으면 Postgres에, 없으면 이 폴더의 data.json에 저장합니다.
const fs = require('fs');
const path = require('path');

const RECENT = 20;

function fileStore() {
  const file = process.env.DATA_FILE || path.join(__dirname, 'data.json');
  let d = { nextId: 1, users: [], sessions: {}, games: [] };
  try { d = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const save = () => { fs.writeFileSync(file + '.tmp', JSON.stringify(d)); fs.renameSync(file + '.tmp', file); };
  const byId = (id) => d.users.find((u) => u.id === id) || null;
  return {
    durable: false,
    async init() {},
    async userByKey(key) { return d.users.find((u) => u.key === key) || null; },
    async addUser(key, name, pass) {
      if (d.users.some((u) => u.key === key)) return null;
      const u = { id: d.nextId++, key, name, pass, rounds: 0, round_wins: 0 };
      d.users.push(u); save();
      return u;
    },
    async addSession(hash, userId) { d.sessions[hash] = userId; save(); },
    async userBySession(hash) { return byId(d.sessions[hash]); },
    async removeSession(hash) { delete d.sessions[hash]; save(); },
    async addRound(rows) {
      for (const r of rows) { const u = byId(r.user); if (u) { u.rounds++; if (r.won) u.round_wins++; } }
      save();
    },
    async addGame(rows) {
      for (const r of rows) d.games.push({ ...r, at: new Date().toISOString() });
      save();
    },
    async record(id) {
      const u = byId(id), g = d.games.filter((x) => x.user === id);
      return {
        rounds: u.rounds, roundWins: u.round_wins, games: g.length, gameWins: g.filter((x) => x.place === 1).length,
        best: g.length ? Math.max(...g.map((x) => x.score)) : null,
        recent: g.slice(-RECENT).reverse().map(({ at, place, players, score, rounds, others }) => ({ at, place, players, score, rounds, others })),
      };
    },
  };
}

function pgStore(url) {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url, max: 4, connectionTimeoutMillis: 10000, idleTimeoutMillis: 30000 });
  pool.on('error', (e) => console.error('데이터베이스 연결:', e.message));
  const q = async (sql, args) => (await pool.query(sql, args)).rows;
  return {
    durable: true,
    async init() {
      await q(`create table if not exists users (id serial primary key, key text unique not null, name text not null, pass text not null,
        rounds int not null default 0, round_wins int not null default 0, created timestamptz not null default now())`);
      await q('create table if not exists sessions (hash text primary key, user_id int not null references users(id), created timestamptz not null default now())');
      await q(`create table if not exists games (id serial primary key, user_id int not null references users(id), at timestamptz not null default now(),
        place int not null, players int not null, score int not null, rounds int not null, others text not null)`);
      await q('create index if not exists games_user on games (user_id, id desc)');
    },
    async userByKey(key) { return (await q('select * from users where key = $1', [key]))[0] || null; },
    async addUser(key, name, pass) {
      return (await q('insert into users (key, name, pass) values ($1, $2, $3) on conflict (key) do nothing returning *', [key, name, pass]))[0] || null;
    },
    async addSession(hash, userId) { await q('insert into sessions (hash, user_id) values ($1, $2)', [hash, userId]); },
    async userBySession(hash) { return (await q('select u.* from sessions s join users u on u.id = s.user_id where s.hash = $1', [hash]))[0] || null; },
    async removeSession(hash) { await q('delete from sessions where hash = $1', [hash]); },
    async addRound(rows) {
      for (const r of rows) await q('update users set rounds = rounds + 1, round_wins = round_wins + $2 where id = $1', [r.user, r.won ? 1 : 0]);
    },
    async addGame(rows) {
      for (const r of rows) await q('insert into games (user_id, place, players, score, rounds, others) values ($1, $2, $3, $4, $5, $6)', [r.user, r.place, r.players, r.score, r.rounds, r.others]);
    },
    async record(id) {
      const [u] = await q('select rounds, round_wins from users where id = $1', [id]);
      const [g] = await q('select count(*)::int as n, (count(*) filter (where place = 1))::int as w, max(score) as best from games where user_id = $1', [id]);
      const recent = await q('select at, place, players, score, rounds, others from games where user_id = $1 order by id desc limit ' + RECENT, [id]);
      return { rounds: u.rounds, roundWins: u.round_wins, games: g.n, gameWins: g.w, best: g.best, recent };
    },
  };
}

module.exports = process.env.DATABASE_URL ? pgStore(process.env.DATABASE_URL) : fileStore();
