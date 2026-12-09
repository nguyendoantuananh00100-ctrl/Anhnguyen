// game.js - logic thuan (khong DOM, khong camera) cua Zombie Co-op.
// Chay duoc trong trinh duyet va trong Node (de test).

export const C = {
  W: 960, H: 540,

  // --- Game (moc thu, chua can bang) ---
  TEAM_LIVES: 7,
  SPAWN_MULT: 1.6,          // nhip sinh zombie nhan he so nay (2 nguoi)
  KILLS_PER_LEVEL: 8,       // tinh theo tong ha guc cua ca doi
  POINTS_PER_DAMAGE: 50,    // diem = 50 x sat thuong THUC GAY
  Z_FAR: 10, Z_NEAR: 1.2,   // zombie di theo truc sau z, chieu phoi canh
  R_NEAR: 48,
  HIT_SLACK: 6,             // dung sai px khi tinh trung

  // --- Che do Khung long: 1 con to, nhieu mau, di cham (de tap ban) ---
  DINO_HP: 30,
  DINO_CROSS_S: 45,         // so giay di tu xa toi sat
  DINO_SIZE: 2.2,           // to gap chung nay lan zombie
  DINO_RESPAWN_S: 2.5,

  // --- Ngam ---
  SMOOTH: 0.55,
  AIM_TIP_W: 0.7,           // trong so dau ngon tro (8); phan con lai la khop giua (6)
  HS_SMOOTH: 0.8,           // lam muot do dai ban tay

  // --- Dong tac BAN = GIAT TAY LEN nhu sung giat ---
  // Mau: giu yen -> nhac len nhanh -> ha xuong lai. Do bang "do dai ban tay" (hs) nen
  // khong phu thuoc tay gan hay xa camera.
  STILL_WIN: 0.25,          // phai giu yen ngam it nhat chung nay giay truoc khi giat
  STILL_PATH: 0.40,         // tong quang duong dau ngon (don vi hs) trong luc "giu yen"
  KICK_RISE: 0.40,          // do nhac len toi thieu (hs)
  KICK_MAX: 1.50,           // nhac len qua nhieu = keo ngam, khong phai giat
  KICK_HORIZ: 0.90,         // lech ngang toi da so voi do nhac len
  UP_MAX: 0.25,             // nhac len phai xong trong chung nay giay
  RETURN_FRAC: 0.35,        // ha xuong lai it nhat ti le nay cua do nhac thi moi tinh la ban
  PEAK_WIN: 0.35,           // dinh -> luc ha xuong lai toi da chung nay giay
  RECOIL_MIN: 0.25,         // sau khi ban, khoa it nhat chung nay giay
  RECOIL_MAX: 0.80,
  SETTLE_WIN: 0.12, SETTLE_PATH: 0.30,   // het giat khi tay da yen lai
  FRAME_TOL: 0.05,
  HIST_SECONDS: 1.0,

  // --- Gan tay cho nguoi choi ---
  BUF: 0.06,                // vung dem giua khung: gan lan dau khong tinh vung nay
  CLAIM_FRAMES: 3,
  MATCH_GATE: 0.30,
  OVERLAP: 0.06,            // 2 co tay gan hon nguong nay = chong tay
  AMBIG_MARGIN: 0.06,
  LOST_RESET_S: 0.7,
  ZONES: [[0.03, 0.57], [0.43, 0.97]],   // vung webcam moi nguoi -> keo gian ra toan man hinh
  Y_ZONE: [0.12, 0.88],
};

export const HORIZON = Math.floor(C.H * 0.38);
export const BOTTOM = Math.floor(C.H * 0.95);
export const PLAYER_COLORS = ['#50e650', '#3caaff'];
const S_FAR = 1 / C.Z_FAR, S_NEAR = 1 / C.Z_NEAR;

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lmDist = (lm, a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y);

export function makeRng(seed) {
  let s = (seed == null ? Date.now() % 2147483647 : seed) >>> 0;
  const random = () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { random, uniform: (a, b) => a + (b - a) * random() };
}

// ============================== ZOMBIE / GAME ==============================
export class Zombie {
  constructor(level, rng) {
    this.xw = rng.uniform(-0.8, 0.8);
    this.z = C.Z_FAR;
    const cross = Math.max(6, 11 - 0.7 * (level - 1)) * rng.uniform(0.85, 1.15);
    this.vz = (C.Z_FAR - C.Z_NEAR) / cross;          // toc do z HANG SO theo giay, khong theo FPS
    this.hp = rng.random() < Math.min(0.12 * (level - 1), 0.5) ? 2 : 1;
    this.maxHp = this.hp;
    this.phase = rng.uniform(0, 6.28);
    this.age = 0;
    this.state = 'alive';                            // alive | dying | gone
    this.deadAt = null;
  }

  /** [x, y_chan, nua_rong_than, cao_than, ban_kinh_dau, y_tam_dau] */
  geom() {
    const size = this.size || 1;
    const s = 1 / this.z;
    const k = s / S_NEAR;                            // 0.12 (xa) .. 1 (sat)
    const t = (s - S_FAR) / (S_NEAR - S_FAR);
    const y = HORIZON + (BOTTOM - HORIZON) * t;
    const x = C.W / 2 + (this.xw + 0.06 * Math.sin(this.age * 1.7 + this.phase)) * C.W * 0.55 * k;
    const r = C.R_NEAR * k * size;
    const hr = Math.max(r, 8 * size), hw = Math.max(0.9 * r, 9 * size), bh = Math.max(2 * r, 20 * size);
    return [x, y, hw, bh, hr, y - bh - 0.6 * hr];
  }

  hitTest(px, py) {
    const [x, y, hw, bh, hr, hc] = this.geom();
    if (Math.hypot(px - x, py - hc) <= hr + C.HIT_SLACK) return 'head';
    if (px >= x - hw - C.HIT_SLACK && px <= x + hw + C.HIT_SLACK &&
        py >= y - bh - C.HIT_SLACK && py <= y + C.HIT_SLACK) return 'body';
    return null;
  }
}

/** Khung long: 1 con to, nhieu mau, di thang giua man hinh va cham. */
export class Dino extends Zombie {
  constructor(rng) {
    super(1, rng);
    this.isDino = true;
    this.size = C.DINO_SIZE;
    this.xw = rng.uniform(-0.3, 0.3);
    this.vz = (C.Z_FAR - C.Z_NEAR) / C.DINO_CROSS_S;
    this.hp = this.maxHp = C.DINO_HP;
  }
}

export class Game {
  constructor(seed, mode = 'zombie') {
    this.rng = makeRng(seed);
    this.mode = mode;                                // 'zombie' | 'dino'
    this.reset();
  }

  setMode(mode) { this.mode = mode; this.reset(); }

  reset() {
    this.dinoKills = 0;
    this.zombies = [];
    this.lives = C.TEAM_LIVES;
    this.teamKills = 0;
    this.level = 1;
    this.spawnTimer = 1.0;
    this.spawned = 0;
    this.effects = [];                               // {x, y, t, color, text}
    this.sounds = [];                                // su kien am thanh cho app.js phat: miss | hit | head | kill | dino | hurt
    this.over = false;
    this.contestFirst = 0;                           // nguoi duoc uu tien o lan tranh muc tieu tiep theo
    this.stats = [0, 1].map(() => ({ score: 0, kills: 0, shots: 0, hits: 0 }));
  }

  spawnInterval() {
    const base = Math.max(1.2, 3.2 - 0.25 * (this.level - 1));
    return base / C.SPAWN_MULT;
  }

  /** Zombie sat nhat bi trung tai (x, y), theo vi tri dang hien thi. */
  pickTarget(x, y) {
    const alive = this.zombies.filter(z => z.state === 'alive').sort((a, b) => a.z - b.z);
    for (const z of alive) {
      const part = z.hitTest(x, y);
      if (part) return [z, part];
    }
    return [null, null];
  }

  applyShots(shots, now) {
    if (this.over || !shots.length) return;
    // Muc tieu + bo phan trung chot TRUOC khi ap dung bat ky phat nao:
    // phat sau khong tu chuyen sang con phia sau neu muc tieu da chet.
    const targets = shots.map(s => this.pickTarget(s.x, s.y));
    const order = shots.map((_, i) => i);
    if (shots.length === 2 && targets[0][0] && targets[0][0] === targets[1][0]) {
      const first = this.contestFirst;               // luan phien theo LAN TRANH, khong theo khung
      this.contestFirst ^= 1;
      order.sort((a, b) => (shots[a].player === first ? 0 : 1) - (shots[b].player === first ? 0 : 1));
    }
    for (const i of order) this._resolve(shots[i], targets[i], now);
  }

  _resolve(shot, [zb, part], now) {
    const st = this.stats[shot.player];
    st.shots += 1;
    const color = PLAYER_COLORS[shot.player];
    if (!zb) { this.effects.push({ x: shot.x, y: shot.y, t: now, color: '#aaa', text: 'trượt' }); this.sounds.push('miss'); return; }
    if (zb.state !== 'alive') { this.effects.push({ x: shot.x, y: shot.y, t: now, color: '#aaa', text: 'trễ' }); this.sounds.push('miss'); return; }
    const dealt = Math.min(zb.hp, part === 'head' ? 2 : 1);
    zb.hp -= dealt;
    const pts = C.POINTS_PER_DAMAGE * dealt;
    st.score += pts;                                 // diem trung: cho nguoi ban trung
    st.hits += 1;
    let label = `+${pts}` + (part === 'head' ? ' ĐẦU' : '');
    if (zb.hp <= 0 && zb.isDino) {
      zb.state = 'dying'; zb.deadAt = now;
      st.kills += 1;
      this.dinoKills += 1;
      this.spawnTimer = C.DINO_RESPAWN_S;            // nghi mot chut roi khung long moi xuat hien
      label += ' HẠ KHỦNG LONG!';
    } else if (zb.hp <= 0) {
      zb.state = 'dying'; zb.deadAt = now;
      st.kills += 1;                                 // mang ha: ghi rieng cho nguoi ket lieu
      this.teamKills += 1;
      this.level = 1 + Math.floor(this.teamKills / C.KILLS_PER_LEVEL);
      label += ' HẠ';
    }
    this.sounds.push(zb.hp <= 0 ? (zb.isDino ? 'dino' : 'kill') : (part === 'head' ? 'head' : 'hit'));
    this.effects.push({ x: shot.x, y: shot.y, t: now, color, text: label });
  }

  /** Luon goi SAU applyShots trong cung khung. */
  update(dt, now) {
    if (this.over) return;
    this.spawnTimer -= dt;
    if (this.mode === 'dino') {
      if (this.spawnTimer <= 0 && !this.zombies.some(z => z.isDino && z.state === 'alive')) {
        this.zombies.push(new Dino(this.rng));
        this.spawned += 1;
      }
      if (this.spawnTimer <= 0) this.spawnTimer = 1e9;   // chi sinh lai khi con cu bi ha
    }
    while (this.mode === 'zombie' && this.spawnTimer <= 0) {
      this.zombies.push(new Zombie(this.level, this.rng));
      this.spawned += 1;
      this.spawnTimer += this.spawnInterval();
    }
    for (const zb of this.zombies) {
      if (zb.state !== 'alive') continue;            // zombie da ha khong tru mau
      zb.age += dt;
      zb.z -= zb.vz * dt;
      if (zb.z <= C.Z_NEAR) {                        // lot qua day: tru mau dung 1 lan
        zb.state = 'gone';
        const loss = zb.isDino ? 3 : 1;
        this.lives -= loss;
        this.sounds.push('hurt');
        this.effects.push({ x: zb.geom()[0], y: BOTTOM - 20, t: now, color: '#f55', text: `-${loss} máu` });
        if (zb.isDino) this.spawnTimer = C.DINO_RESPAWN_S;
      }
    }
    this.zombies = this.zombies.filter(z => z.state === 'alive' || (z.state === 'dying' && now - z.deadAt < (z.isDino ? 1.2 : 0.35)));
    if (this.lives <= 0) { this.lives = 0; this.over = true; }
  }
}

// ============================== PLAYER (cam bien + dong tac giat) ==============================
export class Player {
  constructor(idx) {
    this.idx = idx;
    this.color = PLAYER_COLORS[idx];
    this.anchor = null;               // vi tri co tay (chuan hoa) cua LAN CUOI thay ro
    this.status = 'lost';             // ok | lost | ambig
    this.unsureSince = null;
    this.claimCount = 0;
    this.aim = [C.W / 2, C.H / 2];    // tam ngam dang HIEN THI
    this.raw = [C.W / 2, C.H / 2];
    this.needSnap = true;
    this.armed = false;               // false sau khi mat tay, cho den khi tay yen lai
    this.state = 'ready';             // ready | recoil
    this.recoilStart = 0;
    this.aimFrozen = false;
    this.flashUntil = 0;
    this.lastFireT = -1e9;
    this.hs = null;                   // do dai ban tay (da lam muot)
    this.hist = [];                   // {t, nx, ny, hs, raw, aim}
    this.dbgRange = 0;                // bien do doc 0.4s gan nhat (hs) - de chinh nguong
  }

  _toScreen(x, y) {
    const [zlo, zhi] = C.ZONES[this.idx];
    const nx = clamp((x - zlo) / (zhi - zlo), 0, 1);
    const ny = clamp((y - C.Y_ZONE[0]) / (C.Y_ZONE[1] - C.Y_ZONE[0]), 0, 1);
    return [nx * C.W, ny * C.H];
  }

  _lose(status, now) {
    this.status = status;
    this.armed = false;               // khoa ban, giu nguyen tam ngam
    this.state = 'ready';
    this.aimFrozen = false;
    this.needSnap = true;
    if (this.unsureSince == null) this.unsureSince = now;
  }

  _pathLen(t0, t1) {
    let s = 0, prev = null;
    for (const p of this.hist) {
      if (p.t < t0 - 1e-9 || p.t > t1 + 1e-9) continue;
      if (prev) s += Math.hypot(p.nx - prev.nx, p.ny - prev.ny);
      prev = p;
    }
    return s;
  }

  _stillBefore(t, hs) {
    // du lich su va tay gan nhu dung yen trong STILL_WIN truoc thoi diem t
    if (!this.hist.length || this.hist[0].t > t - C.STILL_WIN + C.FRAME_TOL) return false;
    return this._pathLen(t - C.STILL_WIN, t) / hs <= C.STILL_PATH;
  }

  /** Tim cu giat: giu yen -> nhac len -> ha xuong lai. Tra ve {s0, rise} hoac null. */
  _detectKick(now) {
    const h = this.hist, n = h.length;
    if (!this.armed || n < 6) return null;
    const cur = h[n - 1], hs = cur.hs;
    let best = null;
    for (let p = n - 2; p >= 1; p--) {                // p = dinh cua cu giat
      const sp = h[p];
      if (now - sp.t > C.PEAK_WIN) break;
      let isPeak = true;                              // dinh that: sau do khong co mau nao cao hon
      for (let i = p + 1; i < n; i++) if (h[i].ny < sp.ny - 1e-9) { isPeak = false; break; }
      if (!isPeak) continue;
      let i0 = -1, lowest = -Infinity;                // diem nghi = mau thap nhat trong UP_MAX truoc dinh
      for (let i = p - 1; i >= 0; i--) {
        if (sp.t - h[i].t > C.UP_MAX) break;
        if (h[i].ny > lowest) { lowest = h[i].ny; i0 = i; }
      }
      if (i0 < 0) continue;
      const s0 = h[i0];
      let trueTop = true;                             // va la diem cao nhat ke tu luc bat dau nhac
      for (let i = i0 + 1; i < p; i++) if (h[i].ny < sp.ny - 1e-9) { trueTop = false; break; }
      if (!trueTop) continue;
      const rise = (s0.ny - sp.ny) / hs;
      if (rise < C.KICK_RISE || rise > C.KICK_MAX) continue;
      if (Math.abs(sp.nx - s0.nx) / hs > C.KICK_HORIZ * rise) continue;     // phai chu yeu theo chieu doc
      if ((cur.ny - sp.ny) / hs < C.RETURN_FRAC * rise) continue;           // chua ha xuong lai
      if (!this._stillBefore(s0.t, hs)) continue;                           // keo ngam / tay vua vao khung
      if (!best || rise > best.rise) best = { s0, sp, rise };
    }
    return best;
  }

  /** status: 'ok' | 'lost' | 'ambig'. Tra ve Shot hoac null. */
  step(status, lm, now) {
    if (status !== 'ok') { this._lose(status, now); return null; }
    if (this.status !== 'ok') this.needSnap = true;
    this.status = 'ok';
    this.unsureSince = null;
    this.anchor = [lm[0].x, lm[0].y];
    const hsRaw = lmDist(lm, 0, 9) + 1e-6;
    this.hs = (this.hs == null || this.needSnap) ? hsRaw : C.HS_SMOOTH * this.hs + (1 - C.HS_SMOOTH) * hsRaw;
    const tx = C.AIM_TIP_W * lm[8].x + (1 - C.AIM_TIP_W) * lm[6].x;
    const ty = C.AIM_TIP_W * lm[8].y + (1 - C.AIM_TIP_W) * lm[6].y;
    const raw = this._toScreen(tx, ty);
    this.raw = raw;
    if (this.needSnap) {                              // tim lai tay: nhay thang, khong lam muot tu cho cu
      this.aim = [raw[0], raw[1]];
      this.needSnap = false;
      this.aimFrozen = false;
      this.state = 'ready';
      this.hist = [];
    }
    if (!this.aimFrozen) {
      this.aim[0] = this.aim[0] * C.SMOOTH + raw[0] * (1 - C.SMOOTH);
      this.aim[1] = this.aim[1] * C.SMOOTH + raw[1] * (1 - C.SMOOTH);
    }
    this.hist.push({ t: now, nx: tx, ny: ty, hs: this.hs, raw: [raw[0], raw[1]], aim: [this.aim[0], this.aim[1]] });
    while (this.hist.length && now - this.hist[0].t > C.HIST_SECONDS) this.hist.shift();

    let lo = Infinity, hi = -Infinity;
    for (const p of this.hist) if (now - p.t <= 0.4) { lo = Math.min(lo, p.ny); hi = Math.max(hi, p.ny); }
    this.dbgRange = hi > lo ? (hi - lo) / this.hs : 0;

    let shot = null;
    if (this.state === 'ready') {
      if (!this.armed && this._stillBefore(now, this.hs)) this.armed = true;   // mo khoa khi tay da yen
      const k = this._detectKick(now);
      if (k) {
        // Ban TAI diem ngam truoc cu giat (tam dang hien thi o luc do), khong phai vi tri dau ngon luc giat.
        this.aim = [k.s0.aim[0], k.s0.aim[1]];
        this.aimFrozen = true;
        shot = {
          player: this.idx, x: this.aim[0], y: this.aim[1], t: now,
          rawX: raw[0], rawY: raw[1], rise: k.rise,
          kickPx: dist(k.sp.raw, k.s0.raw),            // cu giat da keo dau ngon di xa nhat bao nhieu
        };
        this.state = 'recoil';
        this.recoilStart = now;
        this.lastFireT = now;
        this.flashUntil = now + 0.06;
      }
    } else {                                          // recoil: bo qua moi cu giat cho den khi tay yen lai
      const el = now - this.recoilStart;
      const settled = el >= C.RECOIL_MIN && this._pathLen(now - C.SETTLE_WIN, now) / this.hs <= C.SETTLE_PATH;
      if (settled || el >= C.RECOIL_MAX) {
        this.state = 'ready';
        this.aimFrozen = false;
        this.aim = [raw[0], raw[1]];
      }
    }
    return shot;
  }
}

// ============================== GAN TAY CHO NGUOI CHOI ==============================
const sideOf = x => (x < 0.5 - C.BUF ? 0 : x > 0.5 + C.BUF ? 1 : null);

/**
 * wrists: [[x, y], ...] chuan hoa tren anh da lat guong.
 * Tra ve plan[player] = [status, detIndex]: 'ok' | 'lost' | 'ambig' | 'claiming'.
 * - Lan dau: gan theo ben (ngoai vung dem), can CLAIM_FRAMES khung lien tiep.
 * - Sau do: bam theo vi tri co tay qua cac khung, KHONG doi chu vi tay vua qua giua khung.
 * - Chong tay / khong chac: khoa ca hai, khong de tam nguoi nay chay theo tay nguoi kia.
 */
export function assignHands(players, wrists, now) {
  let plan = [['lost', null], ['lost', null]];
  for (const p of players) {                          // qua lau khong ro -> xoa neo, gan lai theo ben
    if (p.anchor && p.unsureSince != null && now - p.unsureSince > C.LOST_RESET_S) p.anchor = null;
  }
  const tracked = players.filter(p => p.anchor);
  const n = wrists.length;
  let skipClaims = false;

  if (tracked.length === 2 && n >= 1) {
    const a0 = players[0].anchor, a1 = players[1].anchor;
    if (n === 1) {
      const c0 = dist(a0, wrists[0]), c1 = dist(a1, wrists[0]);
      if (Math.min(c0, c1) <= C.MATCH_GATE) {
        if (dist(a0, a1) < C.OVERLAP || Math.abs(c0 - c1) < C.AMBIG_MARGIN) plan = [['ambig', null], ['ambig', null]];
        else plan[c0 < c1 ? 0 : 1] = ['ok', 0];
      }
    } else {
      const [w0, w1] = wrists;
      const costA = dist(a0, w0) + dist(a1, w1);
      const costB = dist(a0, w1) + dist(a1, w0);
      if (dist(w0, w1) < C.OVERLAP || Math.abs(costA - costB) < C.AMBIG_MARGIN) {
        plan = [['ambig', null], ['ambig', null]];
      } else {
        const pairs = costA < costB ? [[0, 0], [1, 1]] : [[0, 1], [1, 0]];
        for (const [pi, di] of pairs) {
          if (dist(players[pi].anchor, wrists[di]) <= C.MATCH_GATE) plan[pi] = ['ok', di];
        }
      }
    }
  } else if (tracked.length === 1 && n >= 1) {
    const t = tracked[0];
    const costs = wrists.map((w, i) => [dist(t.anchor, w), i]).sort((a, b) => a[0] - b[0]);
    const [bestC, bestI] = costs[0];
    if (bestC <= C.MATCH_GATE) {
      if (costs.length > 1 && costs[1][0] - bestC < C.AMBIG_MARGIN) { plan[t.idx] = ['ambig', null]; skipClaims = true; }
      else plan[t.idx] = ['ok', bestI];
    }
  }

  const used = new Set(plan.filter(([s]) => s === 'ok').map(([, d]) => d));
  for (const u of players) {                          // nguoi chua co tay: thu gan theo ben
    if (u.anchor) continue;
    let cand = null;
    if (!skipClaims) {
      const center = [0.25, 0.75][u.idx];
      const opts = wrists.map((w, i) => [Math.abs(w[0] - center), i])
        .filter(([, i]) => !used.has(i) && sideOf(wrists[i][0]) === u.idx)
        .sort((a, b) => a[0] - b[0]);
      if (opts.length) cand = opts[0][1];
    }
    if (cand == null) { u.claimCount = 0; continue; }
    u.claimCount += 1;
    if (u.claimCount >= C.CLAIM_FRAMES) { plan[u.idx] = ['ok', cand]; used.add(cand); }
    else plan[u.idx] = ['claiming', cand];
  }
  return plan;
}

// ============================== CHE DO TEST LECH TAM ==============================
/** Giu yen ngon tro tai diem trang roi giat tay nhieu lan. Do: phat ban cach diem trang bao nhieu,
 *  va cu giat da keo dau ngon tay di bao nhieu (neu khong chot truoc thi tam bi lech chung do). */
export class DriftTester {
  constructor() { this.rows = [[], []]; }
  add(shot) {
    const err = Math.hypot(shot.x - C.W / 2, shot.y - C.H / 2);
    this.rows[shot.player].push([err, shot.kickPx]);
  }
  summary(i) {
    const r = this.rows[i];
    if (!r.length) return 'chưa có phát nào';
    const mean = k => r.reduce((a, x) => a + x[k], 0) / r.length;
    const max = k => Math.max(...r.map(x => x[k]));
    return `n=${r.length} | cách điểm trắng: TB ${mean(0).toFixed(0)}px, max ${max(0).toFixed(0)}px | cú giật kéo ngón: TB ${mean(1).toFixed(0)}px`;
  }
}
