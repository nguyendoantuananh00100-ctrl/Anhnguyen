// Test logic bang tay gia lap (khong can camera):  node selftest.mjs
import assert from 'node:assert/strict';
import { C, Game, Player, Zombie, Dino, assignHands, makeRng, dist } from './game.js';

const { W, H } = C;
let ok = 0;
const pass = name => { ok += 1; console.log('OK  ', name); };

function hand(wrist, tip) {
  const [wx, wy] = wrist;
  const lm = Array.from({ length: 21 }, () => ({ x: wx, y: wy }));
  lm[9] = { x: wx, y: wy - 0.10 };               // do dai ban tay hs = 0.10
  lm[6] = { x: tip[0], y: tip[1] };
  lm[8] = { x: tip[0], y: tip[1] };
  return lm;
}

class Sim {
  constructor() { this.players = [new Player(0), new Player(1)]; this.t = 0; this.plan = null; }
  frame(...hands) {                               // moi hand: {w:[x,y], tip:[x,y]}
    this.t += 1 / 30;
    const dets = hands.map(h => hand(h.w, h.tip));
    this.plan = assignHands(this.players, dets.map(d => [d[0].x, d[0].y]), this.t);
    const shots = [];
    for (const p of this.players) {
      const [st, di] = this.plan[p.idx];
      const s = st === 'ok' ? p.step('ok', dets[di], this.t) : p.step(st === 'ambig' ? 'ambig' : 'lost', null, this.t);
      if (s) shots.push(s);
    }
    return shots;
  }
  run(n, ...hands) { let out = []; for (let i = 0; i < n; i++) out = out.concat(this.frame(...hands)); return out; }
  // mk(dy) -> danh sach hand cho 1 khung; profile = do dich theo y (am = len)
  seq(mk, profile) { let out = []; for (const dy of profile) out = out.concat(this.frame(...mk(dy))); return out; }
}

const FLICK = [-0.02, -0.05, -0.075, -0.07, -0.04, -0.02, 0, 0];   // dinh 0.75 hs, ha xuong lai nhanh
const one = (w, tip) => dy => [{ w, tip: [tip[0], tip[1] + dy] }];

// ---- 1. giat tay -> ban 1 phat, tai diem ngam TRUOC cu giat ----
{
  const s = new Sim();
  const mk = one([0.25, 0.7], [0.30, 0.50]);
  s.run(15, ...mk(0));
  assert.ok(s.players[0].armed, 'giu yen du lau phai mo khoa');
  const rest = [...s.players[0].aim];
  const shots = s.seq(mk, FLICK);
  assert.equal(shots.length, 1);
  const sh = shots[0];
  assert.ok(dist([sh.x, sh.y], rest) < 1, `tam ban lech ${dist([sh.x, sh.y], rest).toFixed(1)}px`);
  assert.ok(sh.kickPx > 40, 'kich ban phai co cu giat keo dau ngon di xa de test co y nghia');
  assert.deepEqual([sh.x, sh.y], s.players[0].aim, 'toa do ban phai bang tam dang hien thi');
  // giat lien tuc ngay sau do: dang giat / chua yen -> bo qua
  assert.equal(s.seq(mk, FLICK).length, 0, 'giat ngay sau khi ban phai bi bo');
  // yen lai roi giat tiep: ban duoc
  s.run(15, ...mk(0));
  assert.equal(s.seq(mk, FLICK).length, 1);
  pass(`1. giat tay -> ban 1 phat dung diem ngam (cu giat keo ngon ${sh.kickPx.toFixed(0)}px, tam ban lech 0px)`);
}

// ---- 2. khong ban nham: keo ngam, di ngang, nhac qua manh, rung nhe, giu tay ----
{
  const mkTip = (dx, dy) => [{ w: [0.25, 0.7], tip: [0.30 + dx, 0.50 + dy] }];
  let s = new Sim(); s.run(15, ...mkTip(0, 0));
  let n = 0;
  for (let i = 1; i <= 20; i++) n += s.frame(...mkTip(0, -0.015 * i)).length;     // keo ngam len lien tuc
  n += s.run(25, ...mkTip(0, -0.30)).length;                                       // roi dung tren do
  assert.equal(n, 0, 'keo ngam len khong duoc ban');

  s = new Sim(); s.run(15, ...mkTip(0, 0)); n = 0;
  for (let i = 1; i <= 12; i++) n += s.frame(...mkTip(0.02 * i, 0)).length;       // di ngang
  assert.equal(n, 0, 'di ngang khong duoc ban');

  s = new Sim(); s.run(15, ...mkTip(0, 0));
  n = s.seq(dy => mkTip(0, dy), [-0.05, -0.12, -0.2, -0.2, -0.12, -0.05, 0, 0]).length;   // nhac 2 hs: qua lon
  assert.equal(n, 0, 'nhac qua manh la keo ngam, khong phai giat');

  s = new Sim(); s.run(15, ...mkTip(0, 0));
  n = s.seq(dy => mkTip(0, dy), [-0.01, 0.01, -0.01, 0.01, -0.015, 0.01, -0.01, 0.01, -0.01, 0.01]).length;   // rung tay
  assert.equal(n, 0, 'rung nhe khong duoc ban');

  s = new Sim(); s.run(15, ...mkTip(0, 0));
  n = s.seq(dy => mkTip(0, dy), [-0.02, -0.05, -0.075, -0.075, -0.075, -0.075, -0.075, -0.075, -0.075, -0.075, -0.075, -0.075]).length;
  assert.equal(n, 0, 'nhac len roi giu nguyen (khong ha xuong) khong phai giat');
  // giat CHEO (ngang nhieu hon doc): la di chuyen ngam, khong phai giat
  s = new Sim(); s.run(15, ...mkTip(0, 0)); n = 0;
  FLICK.forEach((dy, i) => { n += s.frame(...mkTip(0.02 * Math.min(i, 5) * 3, dy)).length; });
  s.run(10, ...mkTip(0.30, 0));
  assert.equal(n, 0, 'giat cheo (chu yeu ngang) khong duoc ban');

  // giat ngay khi tay con dang troi (chua giu yen): khong ban
  s = new Sim(); s.run(15, ...mkTip(0, 0)); n = 0;
  for (let i = 1; i <= 15; i++) n += s.frame(...mkTip(0.01 * i, 0)).length;
  FLICK.forEach((dy, i) => { n += s.frame(...mkTip(0.15 + 0.01 * (i + 1), dy)).length; });
  assert.equal(n, 0, 'tay dang troi ma giat: chua giu yen nen khong duoc ban');
  pass('2. khong ban nham: keo ngam / di ngang / cheo / nhac qua manh / rung / giu nguyen / dang troi');
}

// ---- 3. mat dau -> tim lai: phai yen lai roi moi giat ----
{
  const s = new Sim();
  const mk = one([0.25, 0.7], [0.30, 0.50]);
  s.run(15, ...mk(0));
  s.run(5);                                        // khong thay tay
  assert.equal(s.players[0].status, 'lost');
  assert.ok(!s.players[0].armed);
  assert.equal(s.seq(mk, FLICK).length, 0, 'vua tim lai tay ma giat ngay: khong duoc ban');
  s.run(15, ...mk(0));
  assert.equal(s.seq(mk, FLICK).length, 1, 'yen lai roi giat moi ban');
  pass('3. mat dau -> tim lai: phai yen lai roi moi giat');
}

// ---- 4. KICH BAN CHINH: 2 nguoi sat giua khung, 1 nguoi mat dau roi dua tay lai ----
{
  const s = new Sim();
  const [p1, p2] = s.players;
  const hp1 = (dy = 0, w = [0.40, 0.7], x = 0.42) => ({ w, tip: [x, 0.5 + dy] });
  const hp2 = (dy = 0, w = [0.60, 0.7], x = 0.58) => ({ w, tip: [x, 0.5 + dy] });
  s.run(15, hp1(), hp2());
  assert.ok(p1.status === 'ok' && p2.status === 'ok' && p1.armed && p2.armed);
  const p2aim = [...p2.aim];
  // 4a. P2 mat tay; P1 tiep tuc choi va giat
  s.run(3, hp1(0, [0.45, 0.7]));
  let got = s.seq(dy => [hp1(dy, [0.45, 0.7])], FLICK);
  assert.equal(p2.status, 'lost');
  assert.deepEqual(p2.aim, p2aim, 'tam P2 khong duoc nhuc nhich theo tay P1');
  assert.equal(got.length, 1); assert.equal(got[0].player, 0);
  // 4b. P2 dua tay lai VA giat ngay (thu tu dets dao nguoc): khong duoc no
  s.run(12, hp1(0, [0.45, 0.7]));                  // P1 yen lai
  got = s.seq(dy => [hp2(dy), hp1(0, [0.45, 0.7])], FLICK);
  assert.equal(p2.status, 'ok'); assert.ok(!got.length, 'tim lai tay + giat ngay: khong duoc ban');
  assert.deepEqual(s.plan[0], ['ok', 1]); assert.deepEqual(s.plan[1], ['ok', 0]);   // khong doi chu tay
  s.run(15, hp2(), hp1(0, [0.45, 0.7]));
  got = s.seq(dy => [hp2(dy), hp1(0, [0.45, 0.7])], FLICK);
  assert.equal(got.length, 1); assert.equal(got[0].player, 1);
  assert.ok(Math.abs(got[0].x - (0.58 - 0.43) / 0.54 * W) < 1 && Math.abs(got[0].y - 0.5 * H) < 1);
  // 4c. hai tay sat giua nhung chua chong (cach 0.10): van phan biet, ca 2 choi binh thuong
  s.run(8, hp1(0, [0.45, 0.7]), hp2(0, [0.55, 0.7]));
  assert.equal(s.plan[0][0], 'ok'); assert.equal(s.plan[1][0], 'ok');
  // 4d. chong tay: khoa ca hai, dang giat cung khong ban, tam khong doi
  s.run(8, hp1(0, [0.47, 0.7]), hp2(0, [0.55, 0.7]));
  const aims = [[...p1.aim], [...p2.aim]];
  got = s.seq(dy => [hp1(dy, [0.50, 0.7]), hp2(dy, [0.53, 0.7])], FLICK);
  assert.ok(!got.length && s.plan[0][0] === 'ambig' && s.plan[1][0] === 'ambig');
  assert.deepEqual([p1.aim, p2.aim], aims);
  // 4e. tach ra va giat ngay: khong ban; yen lai roi giat dong thoi: dung nguoi, dung diem
  got = s.seq(dy => [hp2(dy, [0.58, 0.7]), hp1(dy, [0.42, 0.7])], FLICK);
  assert.ok(!got.length); assert.deepEqual(s.plan[0], ['ok', 1]); assert.deepEqual(s.plan[1], ['ok', 0]);
  s.run(15, hp1(0, [0.42, 0.7]), hp2(0, [0.58, 0.7]));
  got = s.seq(dy => [hp1(dy, [0.42, 0.7]), hp2(dy, [0.58, 0.7])], FLICK);
  assert.deepEqual(got.map(g => g.player).sort(), [0, 1]);
  // 4f. P2 mat tay lau: o vung dem chua duoc nhan, ra dung ben moi nhan, nhan roi van phai yen lai
  s.run(35, hp1(0, [0.42, 0.7]));
  assert.equal(p2.anchor, null);
  s.run(6, hp1(0, [0.42, 0.7]), hp2(0, [0.52, 0.7]));
  assert.ok(p2.status !== 'ok' && p1.status === 'ok', 'tay o vung dem chua duoc nhan');
  s.run(2, hp1(0, [0.42, 0.7]), hp2());
  assert.ok(p2.status !== 'ok', 'can du CLAIM_FRAMES khung lien tiep');
  s.run(1, hp1(0, [0.42, 0.7]), hp2());
  assert.ok(p2.status === 'ok' && !p2.armed, 'vua nhan tay: van khoa ban');
  got = s.seq(dy => [hp1(0, [0.42, 0.7]), hp2(dy)], FLICK);
  assert.ok(!got.length, 'vua nhan tay ma giat ngay: khong ban');
  pass('4. KICH BAN CHINH: khong doi chu tam, khong no nham, nguoi kia van choi binh thuong');
}

// ---- game helpers ----
const rng = seed => makeRng(seed);
function spawn(game, xw, z, hp) {
  const zb = new Zombie(1, game.rng);
  Object.assign(zb, { xw, z, hp, maxHp: hp, phase: 0, vz: 0.5 });
  game.zombies.push(zb);
  return zb;
}
const shot = (player, x, y) => ({ player, x, y, t: 0, rawX: x, rawY: y, rise: 0.7, kickPx: 0 });
const bodyCenter = zb => { const [x, y, , bh] = zb.geom(); return [x, y - bh / 2]; };
const headCenter = zb => { const g = zb.geom(); return [g[0], g[5]]; };

// ---- 5. tranh muc tieu: luan phien theo lan tranh; phat sau khong sang con phia sau ----
{
  const g = new Game(1);
  const a = spawn(g, 0, 3.0, 1);
  const behind = spawn(g, 0, 3.4, 1);
  const [x, y] = bodyCenter(a);
  assert.equal(g.pickTarget(x, y)[0], a);
  g.applyShots([shot(0, x, y), shot(1, x, y)], 1.0);                  // lan tranh 1: P1 truoc
  assert.equal(a.state, 'dying'); assert.equal(g.stats[0].kills, 1); assert.equal(g.stats[1].kills, 0);
  assert.equal(g.stats[1].score, 0); assert.equal(behind.hp, 1); assert.equal(behind.state, 'alive');
  assert.equal(g.stats[1].shots, 1);
  const c = spawn(g, -0.5, 3.0, 1), d = spawn(g, 0.5, 3.0, 1);
  g.applyShots([shot(0, ...bodyCenter(c)), shot(1, ...bodyCenter(d))], 2.0);   // khong tranh: khong dao luot
  assert.equal(c.state, 'dying'); assert.equal(d.state, 'dying'); assert.equal(g.contestFirst, 1);
  const e = spawn(g, 0, 2.0, 1);
  g.applyShots([shot(0, ...bodyCenter(e)), shot(1, ...bodyCenter(e))], 3.0);    // lan tranh 2: P2 truoc
  assert.equal(g.stats[1].kills, 2); assert.equal(g.stats[0].kills, 2); assert.equal(e.state, 'dying');
  pass('5. tranh muc tieu luan phien, phat tre khong sang con sau');
}

// ---- 6. diem theo sat thuong thuc gay; mang ha cho nguoi ket lieu; 8 mang len level ----
{
  const g = new Game(2);
  const z2 = spawn(g, 0, 3.0, 2);
  const [bx, by] = bodyCenter(z2);
  g.applyShots([shot(0, bx, by)], 1.0);
  g.applyShots([shot(1, bx, by)], 1.1);
  assert.deepEqual([g.stats[0].score, g.stats[0].kills], [50, 0]);   // nguoi mo sat thuong van duoc diem
  assert.deepEqual([g.stats[1].score, g.stats[1].kills], [50, 1]);
  const z2b = spawn(g, 0.3, 3.0, 2);
  g.applyShots([shot(0, ...headCenter(z2b))], 1.2);
  assert.equal(g.stats[0].score, 150); assert.equal(g.stats[0].kills, 1);   // dau 1 phat = 100
  const z1 = spawn(g, -0.3, 3.0, 1);
  g.applyShots([shot(1, ...headCenter(z1))], 1.3);
  assert.equal(g.stats[1].score, 100);                                      // 1 mau: dau hay than deu 50
  assert.equal(g.teamKills, 3); assert.equal(g.level, 1);
  for (let i = 0; i < 5; i++) { const zz = spawn(g, 0, 3.0, 1); g.applyShots([shot(0, ...bodyCenter(zz))], 2 + i); }
  assert.equal(g.teamKills, 8); assert.equal(g.level, 2);
  pass('6. diem theo sat thuong thuc, mang ha rieng, 8 mang len level');
}

// ---- 7. ha truoc roi moi tinh cham day; lot qua day tru dung 1 lan ----
{
  const g = new Game(3);
  g.spawnTimer = 99;
  const zb = spawn(g, 0, C.Z_NEAR + 0.001, 1); zb.vz = 5;
  g.applyShots([shot(0, ...bodyCenter(zb))], 1.0);
  g.update(0.1, 1.0);
  assert.equal(g.lives, C.TEAM_LIVES); assert.equal(g.stats[0].kills, 1);
  const zb2 = spawn(g, 0, C.Z_NEAR + 0.001, 1); zb2.vz = 5;
  g.update(0.1, 1.2); g.update(0.1, 1.3);
  assert.equal(g.lives, C.TEAM_LIVES - 1);
  pass('7. ha truoc roi moi tinh cham day; cham day chi tru 1 lan');
}

// ---- 8. toc do / nhip sinh tinh theo thoi gian, khong theo FPS ----
{
  const sim = fps => {
    const g = new Game(5); g.lives = 1e9; let now = 0;
    for (let i = 0; i < 20 * fps; i++) { now += 1 / fps; g.update(1 / fps, now); }
    return g;
  };
  const g30 = sim(30), g60 = sim(60);
  assert.ok(Math.abs(g30.spawned - g60.spawned) <= 1, `${g30.spawned} vs ${g60.spawned}`);
  const za = new Zombie(1, rng(9)), zb = new Zombie(1, rng(9));
  for (let i = 0; i < 30; i++) za.z -= za.vz / 30;
  for (let i = 0; i < 60; i++) zb.z -= zb.vz / 60;
  assert.ok(Math.abs(za.z - zb.z) < 1e-9);
  pass(`8. dt-doc-lap: spawn ${g30.spawned} (30fps) vs ${g60.spawned} (60fps)`);
}

// ---- 9. che do khung long: 1 con, nhieu mau, ha xong moi sinh con moi ----
{
  const g = new Game(11, 'dino');
  let now = 0;
  for (let i = 0; i < 60; i++) { now += 1 / 30; g.update(1 / 30, now); }
  const alive = g.zombies.filter(z => z.state === 'alive');
  assert.equal(alive.length, 1); assert.ok(alive[0].isDino);
  const d = alive[0];
  assert.equal(d.hp, C.DINO_HP);
  assert.ok(d.geom()[4] > new Zombie(1, rng(1)).geom()[4]);              // to hon zombie
  let shots = 0;
  while (d.state === 'alive') { g.applyShots([shot(shots % 2, ...bodyCenter(d))], now); shots += 1; }
  assert.equal(shots, C.DINO_HP);                                         // ban than: 1 phat 1 mau
  assert.equal(g.dinoKills, 1);
  for (let i = 0; i < 30; i++) { now += 1 / 30; g.update(1 / 30, now); }
  assert.equal(g.zombies.filter(z => z.state === 'alive').length, 0);     // dang nghi
  for (let i = 0; i < 60; i++) { now += 1 / 30; g.update(1 / 30, now); }
  assert.equal(g.zombies.filter(z => z.state === 'alive' && z.isDino).length, 1);
  assert.ok(g.sounds.includes('hit') && g.sounds.includes('dino'));
  g.sounds.length = 0;
  g.applyShots([shot(0, 5, 5)], now);
  assert.deepEqual(g.sounds, ['miss']);
  pass('9. khung long: 1 con, ' + C.DINO_HP + ' mau, ha xong nghi roi sinh con moi');
}

console.log(`\n${ok}/9 test dat`);
