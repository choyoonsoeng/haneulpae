// 게임 규칙. 서버와 화면이 같은 파일을 함께 씁니다.
// 타일 번호 = 숫자 * 4 + 문양 (문양: 0 구름, 1 별, 2 달, 3 해)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Rules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SUITS = ['구름', '별', '달', '해'];
  const MAX_NUMBER = { 3: 9, 4: 13, 5: 15 };
  const CLOUD_3 = 3 * 4;

  const num = (t) => t >> 2;
  const suit = (t) => t & 3;
  // 숫자 서열: 3 < 4 < ... < 15 < 1 < 2
  const rank = (n) => (n === 1 ? 16 : n === 2 ? 17 : n);
  const power = (t) => rank(num(t)) * 4 + suit(t);

  function deck(players) {
    const out = [];
    for (let n = 1; n <= MAX_NUMBER[players]; n++) for (let s = 0; s < 4; s++) out.push(n * 4 + s);
    return out;
  }

  // 스트레이트는 끝숫자 다음 1, 2, 3...으로 계속 이어집니다. (4명이면 11-12-13-1-2도 가능)
  // 서열: 12345 > 23456 > 13-1234 > 12-13-123 > 11-12-13-12 > 10-11-12-13-1 > 나머지는 큰 숫자 순
  function straight(tiles, max) {
    const ns = tiles.map(num);
    if (new Set(ns).size !== 5) return null;
    const suitOf = (n) => suit(tiles[ns.indexOf(n)]);
    const start = ns.find((s) => [1, 2, 3, 4].every((d) => ns.includes(((s - 1 + d) % max) + 1)));
    if (!start) return null;
    if (start === 1) return [106, suitOf(2)];
    if (start === 2) return [105, suitOf(2)];
    const over = start + 4 - max; // 끝숫자를 넘어간 개수
    if (over <= 0) return [start + 4, suitOf(start + 4)];
    return [100 + over, suitOf(over === 1 ? 1 : 2)];
  }

  // 올바른 조합이면 { size, cat, key, name }, 아니면 null
  function evaluate(tiles, max) {
    const size = tiles.length;
    if (new Set(tiles).size !== size) return null;
    const same = tiles.every((t) => num(t) === num(tiles[0]));
    const top = () => Math.max(...tiles.map(power));
    if (size === 1) return { size, cat: 0, key: [top()], name: '싱글' };
    if (size === 2 && same) return { size, cat: 0, key: [top()], name: '페어' };
    if (size === 3 && same) return { size, cat: 0, key: [rank(num(tiles[0]))], name: '트리플' };
    if (size !== 5) return null;

    const flush = tiles.every((t) => suit(t) === suit(tiles[0]));
    const st = straight(tiles, max);
    if (flush && st) return { size, cat: 5, key: st, name: '스트레이트 플러시' };
    const count = {};
    tiles.forEach((t) => (count[num(t)] = (count[num(t)] || 0) + 1));
    const groups = Object.entries(count).sort((a, b) => b[1] - a[1]);
    if (groups[0][1] === 4) return { size, cat: 4, key: [rank(+groups[0][0])], name: '포카드' };
    if (groups[0][1] === 3 && groups[1][1] === 2) return { size, cat: 3, key: [rank(+groups[0][0])], name: '풀하우스' };
    if (flush) return { size, cat: 2, key: [top()], name: '플러시' };
    if (st) return { size, cat: 1, key: st, name: '스트레이트' };
    return null;
  }

  function beats(a, b) {
    if (!b) return true;
    if (a.size !== b.size) return false;
    if (a.cat !== b.cat) return a.cat > b.cat;
    for (let i = 0; i < a.key.length; i++) if (a.key[i] !== b.key[i]) return a.key[i] > b.key[i];
    return false;
  }

  function subsets(arr, k) {
    const out = [];
    const walk = (start, cur) => {
      if (cur.length === k) return void out.push(cur);
      for (let i = start; i <= arr.length - (k - cur.length); i++) walk(i + 1, cur.concat(arr[i]));
    };
    walk(0, []);
    return out;
  }

  function moves(hand, table, max) {
    const out = [];
    for (const k of table ? [table.size] : [1, 2, 3, 5]) {
      for (const tiles of subsets(hand, k)) {
        const combo = evaluate(tiles, max);
        if (combo && beats(combo, table)) out.push({ tiles, combo });
      }
    }
    return out;
  }

  // 컴퓨터 플레이어: 약한 조합부터 내고, 2는 되도록 아낍니다. 낼 게 없으면 null
  function botMove(hand, table, max) {
    const all = moves(hand, table, max);
    if (!all.length) return null;
    const finish = all.find((m) => m.tiles.length === hand.length);
    if (finish) return finish.tiles;
    const has2 = (m) => m.tiles.some((t) => num(t) === 2);
    let pool = all.filter((m) => !has2(m));
    if (!pool.length) {
      if (table && hand.length > 7) return null;
      pool = all;
    }
    const byStrength = (a, b) => (beats(a.combo, b.combo) ? 1 : -1);
    if (table) return pool.sort(byStrength)[0].tiles;
    const fives = pool.filter((m) => m.tiles.length === 5);
    if (fives.length) return fives.sort(byStrength)[0].tiles;
    const low = Math.min(...pool.map((m) => Math.min(...m.tiles.map((t) => rank(num(t))))));
    return pool
      .filter((m) => m.tiles.length < 5 && rank(num(m.tiles[0])) === low)
      .sort((a, b) => b.tiles.length - a.tiles.length)[0].tiles;
  }

  // 남은 타일 수. 2가 한 개 남을 때마다 2배
  function penalty(hand) {
    return hand.length * 2 ** hand.filter((t) => num(t) === 2).length;
  }

  // 서로 남은 타일 수의 차이만큼 주고받습니다. 합은 항상 0
  function settle(hands) {
    const p = hands.map(penalty);
    const sum = p.reduce((a, b) => a + b, 0);
    return p.map((x) => sum - p.length * x);
  }

  return { SUITS, MAX_NUMBER, CLOUD_3, num, suit, rank, power, deck, evaluate, beats, moves, botMove, penalty, settle };
});
