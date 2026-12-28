// 가입, 로그인, 내 기록
const crypto = require('crypto');
const { promisify } = require('util');
const store = require('./store.js');

const scrypt = promisify(crypto.scrypt);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const keyOf = (name) => name.normalize('NFC').toLowerCase().replace(/\s/g, '');

async function hash(password) {
  const salt = crypto.randomBytes(16);
  return salt.toString('hex') + ':' + (await scrypt(password, salt, 32)).toString('hex');
}
async function matches(password, saved) {
  const [salt, key] = saved.split(':').map((h) => Buffer.from(h, 'hex'));
  return crypto.timingSafeEqual(await scrypt(password, salt, 32), key);
}

// 같은 이름이나 같은 곳에서 너무 많이 시도하면 잠시 막기
const tries = new Map();
function limited(key, max) {
  const now = Date.now();
  const t = tries.get(key);
  if (!t || now > t.until) { tries.set(key, { n: 1, until: now + 10 * 60000 }); return false; }
  return ++t.n > max;
}
setInterval(() => { for (const [k, t] of tries) if (Date.now() > t.until) tries.delete(k); }, 60000).unref();

async function open(user) {
  const token = crypto.randomBytes(24).toString('hex');
  await store.addSession(sha(token), user.id);
  return { auth: token, name: user.name };
}

module.exports = {
  durable: store.durable,
  init: store.init,
  async signup(name, password, ip, need) {
    need(name.length >= 2, '닉네임은 2글자 이상이어야 해요.');
    need(!/^컴퓨터\d*$/.test(name), '쓸 수 없는 닉네임이에요.');
    need(password.length >= 6 && password.length <= 100, '비밀번호는 6글자 이상이어야 해요.');
    need(!limited('up:' + ip, 20), '가입을 너무 많이 시도했어요. 10분 뒤에 다시 해주세요.');
    const user = await store.addUser(keyOf(name), name, await hash(password));
    need(user, '이미 있는 닉네임이에요. 다른 이름을 적어주세요.');
    return open(user);
  },
  async login(name, password, ip, need) {
    const key = keyOf(name);
    need(password.length <= 100 && !limited('in:' + ip + key, 10) && !limited('ip:' + ip, 60), '너무 많이 틀렸어요. 10분 뒤에 다시 해주세요.');
    const user = await store.userByKey(key);
    const ok = user && (await matches(password, user.pass));
    need(ok, '닉네임이나 비밀번호가 맞지 않아요.');
    tries.delete('in:' + ip + key);
    return open(user);
  },
  user: async (token) => (typeof token === 'string' && token ? store.userBySession(sha(token)) : null),
  taken: async (name) => { try { return !!(await store.userByKey(keyOf(name))); } catch { return false; } }, // 저장소가 끊겨도 손님은 게임 가능
  logout: (token) => store.removeSession(sha(String(token || ''))),
  record: (id) => store.record(id),
  save: (kind, rows) => { if (rows.length) store[kind](rows).catch((e) => console.error('기록 저장 실패:', e.message)); },
};
