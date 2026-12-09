import { C, HORIZON, BOTTOM, PLAYER_COLORS, Game, Player, assignHands, DriftTester } from './game.js';

const W = C.W, H = C.H;
const $ = id => document.getElementById(id);
const canvas = $('c'), ctx = canvas.getContext('2d'), video = $('v');

const MP_VER = '0.10.14';
const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}`;
// Thu lan luot: file dat canh index.html (nhanh nhat, khong lo CORS) -> link chinh thuc cua Google -> link cu.
const MODEL_URLS = [
  './hand_landmarker.task',
  'https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full/resolve/main/hand_landmarker.task',
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
];
const HAND_CONN = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];

const game = new Game();
const players = [new Player(0), new Player(1)];
const tester = new DriftTester();
const ui = { test: false, debug: false, fps: 0, cam: false };   // cam: hien hinh camera lam nen (mac dinh tat cho do roi)
let landmarker = null, dets = [], plan = [['lost', null], ['lost', null]];
let lastVT = -1, prev = performance.now() / 1000;

// ============================== AM THANH (tao bang Web Audio, khong can file) ==============================
const sfx = {
  ac: null, muted: false, noise: null,
  init() {
    if (!this.ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ac = new AC();
      const n = this.ac.sampleRate;                     // 1 giay tieng on trang dung chung
      this.noise = this.ac.createBuffer(1, n, n);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ac.state === 'suspended') this.ac.resume();
  },
  _out(vol, t, dur) {
    const g = this.ac.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    g.connect(this.ac.destination);
    return g;
  },
  _noise(t, dur, vol, type, f0, f1) {
    const src = this.ac.createBufferSource(); src.buffer = this.noise;
    const f = this.ac.createBiquadFilter(); f.type = type;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    src.connect(f).connect(this._out(vol, t, dur));
    src.start(t); src.stop(t + dur);
  },
  _tone(t, dur, vol, type, f0, f1) {
    const o = this.ac.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    o.connect(this._out(vol, t, dur));
    o.start(t); o.stop(t + dur);
  },
  play(kind, player = 0) {
    if (this.muted || !this.ac || this.ac.state !== 'running') return;
    const t = this.ac.currentTime + 0.005;
    switch (kind) {
      case 'shot':                                      // tieng sung: no + trau thap; P2 hoi khac de phan biet
        this._noise(t, 0.18, 0.9, 'lowpass', player ? 3000 : 2400, 300);
        this._tone(t, 0.12, 0.6, 'sine', player ? 180 : 150, 45);
        break;
      case 'miss':                                      // dan veo qua: tieng rit ngan di len
        this._noise(t + 0.06, 0.16, 0.25, 'bandpass', 2500, 6000);
        break;
      case 'hit':                                       // trung than: tieng "phap" tram
        this._noise(t + 0.03, 0.09, 0.6, 'lowpass', 900, 200);
        this._tone(t + 0.03, 0.08, 0.35, 'square', 220, 110);
        break;
      case 'head':                                      // trung dau: them tieng "ting" kim loai
        this._noise(t + 0.03, 0.08, 0.5, 'lowpass', 1200, 300);
        this._tone(t + 0.03, 0.18, 0.25, 'triangle', 1400, 1000);
        break;
      case 'kill':                                      // ha guc: hit + tieng ren tut xuong
        this._noise(t + 0.03, 0.09, 0.6, 'lowpass', 900, 200);
        this._tone(t + 0.08, 0.35, 0.35, 'sawtooth', 260, 60);
        break;
      case 'dino':                                      // ha khung long: tieng gam dai
        this._tone(t + 0.05, 0.9, 0.45, 'sawtooth', 200, 40);
        this._noise(t + 0.05, 0.9, 0.4, 'lowpass', 700, 80);
        break;
      case 'hurt':                                      // mat mau: 2 tieng bip tram
        this._tone(t, 0.15, 0.4, 'square', 160, 120);
        this._tone(t + 0.18, 0.2, 0.4, 'square', 120, 80);
        break;
    }
  },
};

// ============================== KHOI DONG ==============================
const setMsg = (t, err) => { const m = $('msg'); m.textContent = t; m.className = err ? 'err' : ''; };

async function fetchModel() {
  for (const url of MODEL_URLS) {
    try {
      const r = await fetch(url);
      if (r.ok) return new Uint8Array(await r.arrayBuffer());
    } catch (e) { /* thu link tiep theo */ }
  }
  throw new Error('Không tải được mô hình bàn tay (kiểm tra mạng, hoặc đặt file hand_landmarker.task cạnh index.html).');
}

async function loadLandmarker() {
  if (window.__fakeLandmarker) return window.__fakeLandmarker;      // dung cho kiem thu tu dong
  setMsg('Đang tải thư viện nhận diện tay…');
  const { FilesetResolver, HandLandmarker } = await import(`${MP_BASE}/vision_bundle.mjs`);
  const fileset = await FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`);
  setMsg('Đang tải mô hình bàn tay (~8 MB)…');
  const modelAssetBuffer = await fetchModel();
  let lastErr;
  for (const delegate of ['GPU', 'CPU']) {                          // GPU nhanh hon, loi thi chuyen CPU
    try {
      return await HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetBuffer, delegate },
        runningMode: 'VIDEO', numHands: 2,
        minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.6, minTrackingConfidence: 0.6,
      });
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

async function start() {
  sfx.init();                                           // phai tao trong luc bam nut thi dien thoai moi cho phat tieng
  $('go').disabled = true; $('goDino').disabled = true;
  try { await document.documentElement.requestFullscreen?.(); } catch (e) { /* khong bat buoc */ }
  try { await screen.orientation?.lock?.('landscape'); } catch (e) { /* khong bat buoc */ }
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Cần mở bằng HTTPS (hoặc localhost) để dùng camera.');
    setMsg('Đang xin quyền camera…');
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    video.srcObject = stream;
    await video.play();
    landmarker = await loadLandmarker();
  } catch (e) {
    console.error(e);
    setMsg(e && e.message ? e.message : String(e), true);
    $('go').disabled = false; $('goDino').disabled = false;
    return;
  }
  try { await navigator.wakeLock?.request('screen'); } catch (e) { /* khong bat buoc */ }
  $('menu').hidden = true;
  $('bar').hidden = false;
  prev = performance.now() / 1000;
  requestAnimationFrame(loop);
}

// ============================== VONG LAP ==============================
function loop() {
  requestAnimationFrame(loop);
  const now = performance.now() / 1000;
  const dt = Math.min(now - prev, 0.1);                 // ke lag khong lam zombie nhay qua day
  prev = now;
  ui.fps = 0.9 * ui.fps + 0.1 / Math.max(dt, 1e-3);

  if (video.readyState >= 2 && video.currentTime !== lastVT) {   // chi xu ly khi co khung camera MOI
    lastVT = video.currentTime;
    let res;
    try { res = landmarker.detectForVideo(video, performance.now()); } catch (e) { res = { landmarks: [] }; }
    dets = (res.landmarks || []).map(h => h.map(p => ({ x: 1 - p.x, y: p.y })));   // lat guong
    plan = assignHands(players, dets.map(d => [d[0].x, d[0].y]), now);
    const shots = [];
    for (const p of players) {
      const [st, di] = plan[p.idx];
      const s = st === 'ok' ? p.step('ok', dets[di], now) : p.step(st === 'ambig' ? 'ambig' : 'lost', null, now);
      if (s) shots.push(s);
    }
    if (shots.length) {
      try { navigator.vibrate?.(20); } catch (e) { /* khong bat buoc */ }
      shots.forEach(s => sfx.play('shot', s.player));
      if (ui.test) shots.forEach(s => tester.add(s));
      else game.applyShots(shots, now);                 // 1) xu ly ban truoc
    }
  }
  if (!ui.test) game.update(dt, now);                   // 2) roi moi cap nhat / cham day
  for (const k of new Set(game.sounds)) sfx.play(k);  // moi loai tieng 1 lan / khung
  game.sounds.length = 0;
  render(now);
}

// ============================== VE ==============================
function txt(s, x, y, size, color, align = 'left') {
  ctx.font = `bold ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

function drawDino(zb) {
  const [x, y, hw, bh, hr, hc] = zb.geom();
  const dying = zb.state === 'dying';
  const skin = dying ? '#5a5a5a' : '#3f7d3a', belly = dying ? '#777' : '#a9c46a', dark = dying ? '#444' : '#2a5526';
  ctx.fillStyle = dark;                                 // duoi
  ctx.beginPath(); ctx.moveTo(x - hw * 0.6, y - bh * 0.45); ctx.lineTo(x - hw * 2.1, y - bh * 0.15);
  ctx.lineTo(x - hw * 0.5, y - bh * 0.2); ctx.fill();
  ctx.fillRect(x - hw * 0.7, y - bh * 0.3, hw * 0.45, bh * 0.3);   // 2 chan
  ctx.fillRect(x + hw * 0.25, y - bh * 0.3, hw * 0.45, bh * 0.3);
  ctx.fillStyle = skin;                                 // than
  ctx.beginPath(); ctx.ellipse(x, y - bh * 0.55, hw, bh * 0.42, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = belly;
  ctx.beginPath(); ctx.ellipse(x + hw * 0.15, y - bh * 0.5, hw * 0.55, bh * 0.3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = skin;                                 // co
  ctx.fillRect(x - hr * 0.45, hc, hr * 0.9, (y - bh * 0.85) - hc);
  ctx.fillStyle = dark;                                 // gai lung
  for (let i = 0; i < 4; i++) {
    const sx = x - hw * 0.7 + i * hw * 0.35, sy = y - bh * 0.92 + Math.abs(i - 1.5) * bh * 0.04;
    ctx.beginPath(); ctx.moveTo(sx - hr * 0.2, sy + hr * 0.15); ctx.lineTo(sx, sy - hr * 0.35); ctx.lineTo(sx + hr * 0.2, sy + hr * 0.15); ctx.fill();
  }
  ctx.fillStyle = skin;                                 // dau + ham
  ctx.beginPath(); ctx.arc(x, hc, hr, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#7a1f1f';
  ctx.beginPath(); ctx.ellipse(x, hc + hr * 0.45, hr * 0.6, hr * 0.28, 0, 0, Math.PI); ctx.fill();
  ctx.fillStyle = '#fff';
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath(); ctx.moveTo(x + i * hr * 0.22 - hr * 0.07, hc + hr * 0.45); ctx.lineTo(x + i * hr * 0.22, hc + hr * 0.62);
    ctx.lineTo(x + i * hr * 0.22 + hr * 0.07, hc + hr * 0.45); ctx.fill();
  }
  ctx.fillStyle = '#ffd400';
  const e = Math.max(2, hr / 5);
  ctx.beginPath(); ctx.arc(x - hr / 2.6, hc - hr / 4, e, 0, Math.PI * 2); ctx.arc(x + hr / 2.6, hc - hr / 4, e, 0, Math.PI * 2); ctx.fill();
  if (!dying) {                                         // thanh mau tren dau
    const bw = Math.max(80, hw * 2), bx = x - bw / 2, by = hc - hr - 18;
    ctx.fillStyle = '#300'; ctx.fillRect(bx, by, bw, 9);
    ctx.fillStyle = '#e33'; ctx.fillRect(bx, by, bw * zb.hp / zb.maxHp, 9);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.strokeRect(bx, by, bw, 9);
  }
}

function drawZombie(zb) {
  if (zb.isDino) return drawDino(zb);
  const [x, y, hw, bh, hr, hc] = zb.geom();
  const dying = zb.state === 'dying';
  const body = dying ? '#5a5a5a' : (zb.maxHp === 1 ? '#963232' : '#692323');
  const head = dying ? '#6e6e6e' : '#46a046';
  ctx.fillStyle = body;
  ctx.fillRect(x - hw, y - bh, hw * 2, bh);
  ctx.strokeStyle = head; ctx.lineWidth = Math.max(2, hr / 3); ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - hw, y - bh * 0.85); ctx.lineTo(x - hw - hr * 0.9, y - bh * 0.95);
  ctx.moveTo(x + hw, y - bh * 0.85); ctx.lineTo(x + hw + hr * 0.9, y - bh * 0.95);
  ctx.stroke();
  ctx.fillStyle = head;
  ctx.beginPath(); ctx.arc(x, hc, hr, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f00';
  const e = Math.max(1.5, hr / 5);
  ctx.beginPath(); ctx.arc(x - hr / 3, hc - hr / 8, e, 0, Math.PI * 2); ctx.arc(x + hr / 3, hc - hr / 8, e, 0, Math.PI * 2); ctx.fill();
  if (zb.hp > 1 && !dying) {                            // mu sat: zombie 2 mau, ngam dau de ha 1 phat
    ctx.fillStyle = '#bebebe';
    ctx.beginPath(); ctx.arc(x, hc, hr, Math.PI, Math.PI * 2); ctx.fill();
  }
}

function drawCrosshair(p, now) {
  const live = p.status === 'ok' && p.armed;
  const col = live ? p.color : '#969696';
  const t = now - p.lastFireT;
  const kick = t < 0.25 ? -22 * (1 - t / 0.25) : 0;     // chi la hieu ung giat: diem ban da chot san
  const ax = p.aim[0], ay = p.aim[1] + kick;
  ctx.strokeStyle = col; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(ax, ay, 22, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(ax - 32, ay); ctx.lineTo(ax + 32, ay); ctx.moveTo(ax, ay - 32); ctx.lineTo(ax, ay + 32); ctx.stroke();
  if (p.aimFrozen) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(ax, ay, 4, 0, Math.PI * 2); ctx.fill(); }
  if (now < p.flashUntil) { ctx.fillStyle = '#ff0'; ctx.beginPath(); ctx.arc(ax, ay, 36, 0, Math.PI * 2); ctx.fill(); }
  txt(`P${p.idx + 1}` + (live ? '' : ' KHÓA'), ax + 26, ay - 26, 13, col);
}

function render(now) {
  if (ui.cam && video.readyState >= 2) {
    ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, W, H);
    ctx.restore();
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, W, H);
  } else {                                              // nen toi don gian: troi dem + mat dat
    const sky = ctx.createLinearGradient(0, 0, 0, HORIZON);
    sky.addColorStop(0, '#0b0f1e'); sky.addColorStop(1, '#1d2338');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, HORIZON);
    const gr = ctx.createLinearGradient(0, HORIZON, 0, H);
    gr.addColorStop(0, '#1c2418'); gr.addColorStop(1, '#2e3a26');
    ctx.fillStyle = gr; ctx.fillRect(0, HORIZON, W, H - HORIZON);
  }

  ctx.strokeStyle = '#505050'; ctx.lineWidth = 1;       // duong chan troi + vung dem giua
  ctx.beginPath(); ctx.moveTo(0, HORIZON); ctx.lineTo(W, HORIZON); ctx.stroke();
  for (const f of [0.5 - C.BUF, 0.5 + C.BUF]) { ctx.beginPath(); ctx.moveTo(f * W, HORIZON); ctx.lineTo(f * W, H); ctx.stroke(); }
  txt('P1', 10, H - 12, 18, PLAYER_COLORS[0]); txt('P2', W - 10, H - 12, 18, PLAYER_COLORS[1], 'right');

  if (!ui.test) [...game.zombies].sort((a, b) => b.z - a.z).forEach(drawZombie);       // xa ve truoc
  else {
    ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(W / 2, H / 2, 14, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(W / 2, H / 2, 2, 0, Math.PI * 2); ctx.fill();
  }

  const owner = {};
  plan.forEach(([st, di], i) => { if (st === 'ok') owner[di] = i; });
  dets.forEach((lm, i) => {
    ctx.strokeStyle = ctx.fillStyle = i in owner ? players[owner[i]].color : '#8c8c8c';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const [a, b] of HAND_CONN) { ctx.moveTo(lm[a].x * W, lm[a].y * H); ctx.lineTo(lm[b].x * W, lm[b].y * H); }
    ctx.stroke();
    for (const p of lm) { ctx.beginPath(); ctx.arc(p.x * W, p.y * H, 2, 0, Math.PI * 2); ctx.fill(); }
  });

  for (const p of players) if (p.status === 'ok' || (p.status === 'ambig' && p.anchor)) drawCrosshair(p, now);

  game.effects = game.effects.filter(e => now - e.t < 0.8);
  for (const e of game.effects) txt(e.text, e.x, e.y - (now - e.t) * 60, 15, e.color, 'center');

  // HUD
  for (let i = 0; i < C.TEAM_LIVES; i++) {
    ctx.fillStyle = i < game.lives ? '#e63c3c' : '#464646';
    ctx.beginPath(); ctx.arc(W / 2 - 60 + i * 20, 22, 7, 0, Math.PI * 2); ctx.fill();
  }
  if (game.mode === 'dino') {
    const d = game.zombies.find(z => z.isDino && z.state === 'alive');
    txt(`KHỦNG LONG ${d ? `${d.hp}/${d.maxHp} máu` : 'sắp tới…'}   đã hạ ${game.dinoKills}`, W / 2, 56, 16, '#fff', 'center');
  } else {
    txt(`Cấp ${game.level}   hạ ${game.teamKills % C.KILLS_PER_LEVEL}/${C.KILLS_PER_LEVEL}`, W / 2, 56, 16, '#fff', 'center');
  }
  const [s1, s2] = game.stats;
  txt(`P1 ${s1.score}  (${s1.kills} hạ)`, 12, 30, 20, PLAYER_COLORS[0]);
  txt(`P2 ${s2.score}  (${s2.kills} hạ)`, W - 12, 30, 20, PLAYER_COLORS[1], 'right');

  for (const p of players) {                            // huong dan / trang thai tung nguoi
    let msg = null;
    if (p.status === 'ambig') msg = 'tay chồng nhau - hãy tách ra';
    else if (p.status !== 'ok') msg = p.anchor ? `P${p.idx + 1}: mất tay` : `P${p.idx + 1}: đưa tay vào nửa ${p.idx ? 'PHẢI' : 'TRÁI'}`;
    else if (!p.armed) msg = `P${p.idx + 1}: giữ yên tay để mở khóa`;
    if (msg) txt(msg, p.idx ? W / 2 + 40 : 12, H - 40, 16, '#ffc800');
  }

  if (ui.test) {
    txt('TEST LỆCH TÂM: giữ yên ngón trỏ ở điểm trắng rồi giật tay lên, lặp lại nhiều lần', 12, 84, 15, '#ff0');
    for (let i = 0; i < 2; i++) txt(`P${i + 1} ${tester.summary(i)}`, 12, 108 + 22 * i, 14, PLAYER_COLORS[i]);
  }
  if (ui.debug) {
    txt(`FPS ${ui.fps.toFixed(0)}  số tay ${dets.length}`, 12, 160, 14, '#0ff');
    for (const p of players) {
      txt(`P${p.idx + 1} ${p.status} armed=${+p.armed} ${p.state}  biên độ dọc 0.4s=${p.dbgRange.toFixed(2)} hs (ngưỡng giật ${C.KICK_RISE}–${C.KICK_MAX})`,
        12, 182 + 20 * p.idx, 14, p.color);
    }
  }
  if (game.over) {
    txt('HẾT MÁU - bấm "Chơi lại"', W / 2, H / 2 - 30, 40, '#f33', 'center');
    game.stats.forEach((st, i) => {
      const acc = st.shots ? Math.round(100 * st.hits / st.shots) : 0;
      txt(`P${i + 1}: ${st.score} điểm, ${st.kills} hạ, chính xác ${acc}%`, W / 2, H / 2 + 10 + 30 * i, 22, PLAYER_COLORS[i], 'center');
    });
  }
}

// ============================== DIEU KHIEN ==============================
const doReset = () => game.reset();
const modeLabel = () => { $('bMode').textContent = game.mode === 'dino' ? 'Chơi zombie' : 'Khủng long'; };
const doMode = () => { game.setMode(game.mode === 'dino' ? 'zombie' : 'dino'); modeLabel(); };
const doTest = () => { ui.test = !ui.test; tester.rows = [[], []]; };
const doDebug = () => { ui.debug = !ui.debug; };
const doSound = () => { sfx.init(); sfx.muted = !sfx.muted; $('bSound').textContent = sfx.muted ? 'Bật tiếng' : 'Tắt tiếng'; };
const doCam = () => { ui.cam = !ui.cam; $('bCam').textContent = ui.cam ? 'Ẩn camera' : 'Hiện camera'; };
$('go').addEventListener('click', () => { game.setMode('zombie'); modeLabel(); start(); });
$('goDino').addEventListener('click', () => { game.setMode('dino'); modeLabel(); start(); });
$('bMode').addEventListener('click', doMode);
$('bReset').addEventListener('click', doReset);
$('bTest').addEventListener('click', doTest);
$('bDebug').addEventListener('click', doDebug);
$('bCam').addEventListener('click', doCam);
$('bSound').addEventListener('click', doSound);
addEventListener('keydown', e => {
  if (e.key === 'r') doReset(); else if (e.key === 't') doTest(); else if (e.key === 'd') doDebug(); else if (e.key === 'c') doCam(); else if (e.key === 'm') doSound();
});
window.__zc = { game, players, ui, sfx };                     // de kiem thu / debug tren console

// Man hinh "Xoay ngang": nut "Choi luon" thu ep ngang (toan man hinh), neu khong duoc thi cho choi man doc.
document.getElementById('bRotate')?.addEventListener('click', async () => {
  try { await document.documentElement.requestFullscreen?.(); } catch (e) { /* khong bat buoc */ }
  try { await screen.orientation?.lock?.('landscape'); } catch (e) { /* khong bat buoc */ }
  document.body.classList.add('cho-doc');
  sfx.init();
});
