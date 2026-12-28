// 하늘패 서버. 내 PC에서는 Node.js만 있으면 됩니다: node server.js
// 회원 기록을 오래 보관하려면 DATABASE_URL에 Postgres 주소를 넣습니다.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const R = require('./rules.js');
const accounts = require('./accounts.js');

const PORT = process.env.PORT || 3000;
const BOT_DELAY = +process.env.BOT_DELAY || 1100; // 컴퓨터가 생각하는 시간
const OFFLINE_AFTER = +process.env.OFFLINE_AFTER || 30000; // 연결 끊김으로 보는 시간
const LIMITS = [15, 30, 60, 0]; // 한 차례 제한 시간(초). 0은 제한 없음
const START_SCORE = 50; // 시작 점수. 0점이 되면 파산하고 게임 끝
const POLL_HOLD = 20000;
const ROOM_TTL = 3 * 60 * 60 * 1000;

const rooms = new Map();
const FILES = {
  '/': ['index.html', 'text/html'],
  '/rules.js': ['rules.js', 'text/javascript'],
};

class Bad extends Error {}
const need = (ok, msg) => { if (!ok) throw new Bad(msg); };

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function newCode() {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let c;
  do c = Array.from({ length: 5 }, () => abc[crypto.randomInt(abc.length)]).join('');
  while (rooms.has(c));
  return c;
}

function makePlayer(name, bot, user) {
  return {
    user: user ? user.id : null,
    id: crypto.randomBytes(4).toString('hex'),
    token: crypto.randomBytes(16).toString('hex'),
    name, bot: !!bot, hand: [], score: START_SCORE, passed: false, polls: 0, seen: Date.now(),
  };
}

const cleanName = (n) => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 10);
const online = (p) => p.bot || p.polls > 0 || Date.now() - p.seen < OFFLINE_AFTER;
const humans = (r) => r.players.filter((p) => !p.bot);

function uniqueName(room, name) {
  let out = name;
  for (let i = 2; room.players.some((p) => p.name === out); i++) out = name + i;
  return out;
}

function fixHost(room) {
  const cur = room.players.find((p) => p.id === room.host);
  if (cur && !cur.bot && online(cur)) return;
  const next = humans(room).find(online) || humans(room)[0];
  if (next) room.host = next.id;
}

function view(room, me) {
  const open = room.phase === 'result';
  return {
    v: room.v, code: room.code, phase: room.phase, round: room.round, max: room.max,
    host: room.host, me: me.id, hand: me.hand, table: room.table,
    turn: room.phase === 'play' ? room.players[room.turn].id : null,
    result: room.result, over: room.over, ranked: ranked(room),
    history: room.history.slice(-30), tally: room.tally, limit: room.limit,
    left: room.phase === 'play' && room.deadline ? Math.max(0, room.deadline - Date.now()) : null,
    log: room.log.slice(-6),
    players: room.players.map((p) => ({
      id: p.id, name: p.name, bot: p.bot, count: p.hand.length, score: p.score,
      passed: p.passed, online: online(p), hand: open ? p.hand : undefined,
    })),
  };
}

function changed(room) {
  room.v++;
  room.touched = Date.now();
  fixHost(room);
  const waiting = room.waiting;
  room.waiting = [];
  waiting.forEach((fn) => fn());
  schedule(room);
}

const say = (room, text) => room.log.push(text);

function startRound(room) {
  const n = room.players.length;
  need(n >= 3 && n <= 5, '3명에서 5명이 모여야 시작할 수 있어요.');
  if (room.over) resetGame(room);
  room.max = R.MAX_NUMBER[n];
  const tiles = shuffle(R.deck(n));
  const each = tiles.length / n;
  room.players.forEach((p, i) => {
    p.hand = tiles.slice(i * each, (i + 1) * each);
    p.passed = false;
  });
  room.turn = room.players.findIndex((p) => p.hand.includes(R.CLOUD_3));
  room.table = null;
  room.result = null;
  room.round++;
  room.phase = 'play';
  room.log = [];
  startClock(room);
  say(room, `${room.round}라운드 시작! 구름 3을 가진 ${room.players[room.turn].name}님이 선이에요.`);
}

const startClock = (room) => { room.deadline = room.limit ? Date.now() + room.limit * 1000 : 0; };
const advance = (room) => { room.turn = (room.turn + 1) % room.players.length; startClock(room); };

// 사람이 두 명 이상 함께한 판만 기록
const ranked = (room) => room.players.filter((p) => !p.bot || p.quit).length >= 2;

function saveRecords(room, winner) {
  if (!ranked(room)) return;
  const members = room.players.filter((p) => p.user);
  accounts.save('addRound', members.map((p) => ({ user: p.user, won: p === winner && !p.quit })));
  if (!room.over) return;
  const place = (p) => 1 + room.players.filter((q) => q.score > p.score).length;
  accounts.save('addGame', members.map((p) => ({
    user: p.user, place: p.quit ? room.players.length : place(p), players: room.players.length, score: p.score, rounds: room.round,
    others: room.players.filter((q) => q !== p).map((q) => q.name).join(', '),
  })));
}

// 방 기록: 방이 없어질 때까지 게임이 바뀌어도 계속 쌓임
function keepHistory(room) {
  const add = (kind, first, last) => {
    room.history.push({ kind, game: room.game, round: room.round, first: first.map((p) => p.name), last: last.map((p) => p.name) });
    for (const [key, list] of [[kind + 'First', first], [kind + 'Last', last]]) for (const p of list) {
      const t = (room.tally[p.name] = room.tally[p.name] || { roundFirst: 0, roundLast: 0, gameFirst: 0, gameLast: 0 });
      t[key]++;
    }
  };
  const pick = (value, best) => { const v = best(...room.players.map(value)); return room.players.filter((p) => value(p) === v); };
  const left = (p) => R.penalty(p.hand), score = (p) => p.score;
  add('round', pick(left, Math.min), pick(left, Math.max));
  if (room.over) add('game', pick(score, Math.max), pick(score, Math.min));
  room.history = room.history.slice(-200);
}

function resetGame(room) {
  room.game++;
  room.over = false;
  room.round = 0;
  room.players.forEach((p) => (p.score = START_SCORE));
}

// 시간이 다 되면 패스. 패스할 수 없는 차례면 가장 낮은 타일 한 장
function timeUp(room, p) {
  say(room, `${p.name}님 시간 초과`);
  if (room.table) pass(room, p);
  else play(room, p, [p.hand.slice().sort((a, b) => R.power(a) - R.power(b))[0]]);
}

function play(room, p, tiles) {
  need(room.phase === 'play', '지금은 낼 수 없어요.');
  need(room.players[room.turn] === p, '아직 내 차례가 아니에요.');
  need(Array.isArray(tiles) && tiles.length && tiles.every((t) => p.hand.includes(t)), '가지고 있지 않은 타일이에요.');
  const combo = R.evaluate(tiles, room.max);
  need(combo, '낼 수 있는 조합이 아니에요.');
  need(!room.table || combo.size === room.table.combo.size, room.table ? `${room.table.combo.size}장으로 내야 해요.` : '');
  need(R.beats(combo, room.table && room.table.combo), '바닥에 있는 조합보다 높아야 해요.');
  p.hand = p.hand.filter((t) => !tiles.includes(t));
  room.players.forEach((q) => (q.passed = false));
  room.table = { tiles: tiles.slice().sort((a, b) => R.power(a) - R.power(b)), combo, by: p.id };
  say(room, `${p.name}: ${combo.name}`);
  if (p.hand.length) return advance(room);

  const gains = R.settle(room.players.map((q) => q.hand));
  room.result = {
    winner: p.id,
    rows: room.players.map((q, i) => {
      q.score = Math.max(0, q.score + gains[i]);
      return { id: q.id, left: q.hand.length, twos: q.hand.filter((t) => R.num(t) === 2).length, counted: R.penalty(q.hand), gain: gains[i] };
    }),
  };
  room.phase = 'result';
  room.over = room.players.some((q) => q.score === 0);
  say(room, `${p.name}님이 타일을 모두 털었어요!`);
  keepHistory(room);
  saveRecords(room, p);
}

function pass(room, p) {
  need(room.phase === 'play', '지금은 패스할 수 없어요.');
  need(room.players[room.turn] === p, '아직 내 차례가 아니에요.');
  need(room.table, '선은 패스할 수 없어요. 아무 조합이나 내주세요.');
  p.passed = true;
  say(room, `${p.name}: 패스`);
  advance(room);
  // 한 바퀴를 돌아 마지막으로 낸 사람에게 오면 바닥을 비우고 새로 시작
  if (room.players[room.turn].id === room.table.by) {
    room.table = null;
    room.players.forEach((q) => (q.passed = false));
    say(room, `모두 패스! ${room.players[room.turn].name}님이 새로 시작해요.`);
  }
}

// 컴퓨터이거나 연결이 끊긴 사람의 차례는 자동으로 진행
function schedule(room) {
  clearTimeout(room.timer);
  if (room.phase !== 'play' || !rooms.has(room.code)) return;
  const p = room.players[room.turn];
  room.timer = setTimeout(() => {
    if (!humans(room).some(online)) return; // 아무도 없으면 멈추고, 누가 돌아오면 다시 시작
    if (!p.bot && room.deadline && Date.now() >= room.deadline) {
      timeUp(room, p);
      return changed(room);
    }
    if (!p.bot && online(p)) return schedule(room);
    const tiles = R.botMove(p.hand, room.table && room.table.combo, room.max);
    if (tiles) play(room, p, tiles); else pass(room, p);
    changed(room);
  }, p.bot ? BOT_DELAY : room.deadline ? Math.min(3000, Math.max(50, room.deadline + 400 - Date.now())) : 3000);
  room.timer.unref();
}

function removePlayer(room, p) {
  if (room.phase === 'play') {
    p.bot = p.quit = true; // 게임 중에 나가면 컴퓨터가 이어받음
    p.token = '';
    say(room, `${p.name}님이 나가서 컴퓨터가 대신해요.`);
  } else {
    room.players = room.players.filter((q) => q !== p);
  }
  if (!humans(room).length) {
    clearTimeout(room.timer);
    rooms.delete(room.code);
  }
}

function act(room, me, b) {
  const isHost = room.host === me.id;
  switch (b.type) {
    case 'play': play(room, me, b.tiles); break;
    case 'pass': pass(room, me); break;
    case 'start':
      need(isHost, '방장만 시작할 수 있어요.');
      need(room.phase !== 'play', '이미 게임 중이에요.');
      startRound(room);
      break;
    case 'lobby':
      need(isHost && room.phase === 'result', '지금은 대기실로 갈 수 없어요.');
      room.phase = 'lobby';
      if (room.over) resetGame(room);
      room.players.forEach((p) => (p.hand = []));
      room.table = room.result = null;
      break;
    case 'addBot': {
      need(isHost && room.phase === 'lobby', '대기실에서 방장만 할 수 있어요.');
      need(room.players.length < 5, '최대 5명이에요.');
      room.players.push(makePlayer(uniqueName(room, '컴퓨터'), true));
      break;
    }
    case 'limit':
      need(isHost && room.phase === 'lobby', '대기실에서 방장만 할 수 있어요.');
      need(LIMITS.includes(b.seconds), '고를 수 없는 시간이에요.');
      room.limit = b.seconds;
      break;
    case 'kick': {
      need(isHost && room.phase === 'lobby', '대기실에서 방장만 할 수 있어요.');
      const p = room.players.find((q) => q.id === b.id && q !== me);
      need(p, '이미 나간 사람이에요.');
      removePlayer(room, p);
      break;
    }
    case 'leave': removePlayer(room, me); break;
    default: throw new Bad('알 수 없는 요청이에요.');
  }
  changed(room);
}

function send(res, status, data) {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (d) => {
      s += d;
      if (s.length > 5000) { reject(new Bad('요청이 너무 커요.')); req.destroy(); }
    });
    req.on('end', () => {
      try {
        const b = JSON.parse(s || '{}');
        resolve(b && typeof b === 'object' ? b : {});
      } catch { reject(new Bad('잘못된 요청이에요.')); }
    });
    req.on('error', reject);
  });
}

function find(code, token) {
  const room = rooms.get(String(code || '').toUpperCase());
  const me = room && token && room.players.find((p) => p.token === token);
  return { room, me };
}

function poll(req, res, q) {
  const { room, me } = find(q.get('code'), q.get('token'));
  if (!me) return send(res, 404, { error: '방이 없어졌거나 방에서 나왔어요.' });
  const wasOffline = !online(me);
  me.seen = Date.now();
  if (wasOffline) {
    if (room.deadline && room.deadline < Date.now()) startClock(room);
    changed(room);
  }
  else if (room.phase === 'play' && room.players[room.turn].bot && Date.now() - room.touched > BOT_DELAY * 3) schedule(room);
  if (+q.get('v') !== room.v) return send(res, 200, view(room, me));

  me.polls++;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    me.polls--;
    me.seen = Date.now();
    room.waiting = room.waiting.filter((f) => f !== finish);
    if (room.players.includes(me) && me.token) send(res, 200, view(room, me));
    else send(res, 404, { error: '방에서 나왔어요.' });
  };
  const timer = setTimeout(finish, POLL_HOLD);
  room.waiting.push(finish);
  res.on('close', finish);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && FILES[url.pathname]) {
      const [file, type] = FILES[url.pathname];
      res.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(__dirname, file)));
    }
    if (req.method === 'GET' && url.pathname === '/api/state') return poll(req, res, url.searchParams);
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const b = await readBody(req);
      if (url.pathname === '/api/act') {
        const { room, me } = find(b.code, b.token);
        need(me, '방이 없어졌거나 방에서 나왔어요.');
        me.seen = Date.now();
        act(room, me, b);
        return send(res, 200, { ok: true });
      }
      const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim();
      if (url.pathname === '/api/signup') return send(res, 200, await accounts.signup(cleanName(b.name), String(b.password || ''), ip, need));
      if (url.pathname === '/api/login') return send(res, 200, await accounts.login(cleanName(b.name), String(b.password || ''), ip, need));
      if (url.pathname === '/api/logout') { await accounts.logout(b.auth); return send(res, 200, { ok: true }); }
      const user = await accounts.user(b.auth);
      if (url.pathname === '/api/record') {
        if (!user) return send(res, 401, { error: '다시 로그인해 주세요.' });
        return send(res, 200, { name: user.name, durable: accounts.durable, ...(await accounts.record(user.id)) });
      }
      if (b.auth && !user) return send(res, 401, { error: '다시 로그인해 주세요.' });
      const name = user ? user.name : cleanName(b.name);
      need(name, '닉네임을 적어주세요.');
      need(user || !(await accounts.taken(name)), '회원이 쓰는 닉네임이에요. 로그인하거나 다른 이름을 적어주세요.');
      if (url.pathname === '/api/create') {
        need(rooms.size < 500, '방이 너무 많아요. 잠시 뒤에 다시 해주세요.');
        const p = makePlayer(name, false, user);
        const room = { code: newCode(), v: 1, phase: 'lobby', round: 0, max: 9, host: p.id, players: [p], turn: 0, table: null, result: null, over: false, game: 1, history: [], tally: {}, limit: 30, deadline: 0, log: [], waiting: [], touched: Date.now() };
        rooms.set(room.code, room);
        return send(res, 200, { code: room.code, token: p.token });
      }
      if (url.pathname === '/api/join') {
        const room = rooms.get(String(b.code || '').trim().toUpperCase());
        need(room, '그 코드의 방이 없어요. 코드를 다시 확인해 주세요.');
        const mine = user && room.players.find((q) => q.user === user.id && !q.bot);
        if (mine) return send(res, 200, { code: room.code, token: mine.token }); // 다른 기기에서 다시 들어온 경우
        need(room.phase === 'lobby', '게임이 진행 중이에요. 방장이 대기실로 돌아오면 들어올 수 있어요.');
        need(room.players.length < 5, '방이 꽉 찼어요. (최대 5명)');
        const p = makePlayer(uniqueName(room, name), false, user);
        room.players.push(p);
        changed(room);
        return send(res, 200, { code: room.code, token: p.token });
      }
    }
    send(res, 404, { error: '없는 주소예요.' });
  } catch (e) {
    if (!(e instanceof Bad)) console.error(e);
    send(res, e instanceof Bad ? 400 : 500, { error: e instanceof Bad ? e.message : '서버에 문제가 생겼어요.' });
  }
});

setInterval(() => {
  for (const [code, room] of rooms) {
    if (Date.now() - room.touched > ROOM_TTL && !humans(room).some(online)) {
      clearTimeout(room.timer);
      rooms.delete(code);
    }
  }
}, 60000).unref();

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `이미 게임이 켜져 있어요. http://localhost:${PORT} 로 접속해 보세요.` : e);
  process.exit(1);
});

(async function connect() {
  try { await accounts.init(); if (accounts.durable) console.log('기록 데이터베이스에 연결됐어요.'); } catch (e) {
    console.error('데이터베이스에 연결하지 못했어요. DATABASE_URL을 확인해 주세요:', e.message);
    setTimeout(connect, 15000).unref();
  }
})();

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n하늘패가 켜졌어요. 이 창을 닫으면 게임이 꺼져요.\n');
  console.log(`  이 컴퓨터에서:        http://localhost:${PORT}`);
  if (!process.env.RENDER) {
    for (const list of Object.values(os.networkInterfaces()))
      for (const a of list) if (a.family === 'IPv4' && !a.internal) console.log(`  같은 와이파이에서:    http://${a.address}:${PORT}`);
  }
});
