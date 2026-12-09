"""
Zombie Hand Shooter - CO-OP 2 nguoi, 1 webcam.

Cai dat:  pip install opencv-python numpy mediapipe==0.10.14
Chay:     python zombie_coop.py
Test logic (khong can webcam):  python zombie_coop.py --selftest

Dieu khien (moi nguoi 1 tay):
  - Ngon tro = ngam.  Ngon cai khep xuong cham ngon giua = bop co.
  - P1 dung nua TRAI anh preview, P2 dung nua PHAI (anh da lat guong).
  - Phim: T = che do test lech tam, D = debug, R = choi lai, Q = thoat.

Moi so "moc thu" nam o phan CONFIG, chua phai muc can bang cuoi cung.
"""
import csv
import math
import random
import sys
import time
from collections import deque, namedtuple

# ============================== CONFIG ==============================
W, H = 960, 540
HORIZON = int(H * 0.38)
BOTTOM = int(H * 0.95)

# --- Game (moc thu) ---
TEAM_LIVES = 7
SPAWN_MULT = 1.6              # nhip sinh zombie nhan voi he so nay (2 nguoi)
KILLS_PER_LEVEL = 8           # tinh theo tong ha guc cua ca doi
POINTS_PER_DAMAGE = 50        # diem = 50 x sat thuong THUC GAY (phan thua khong tinh)
Z_FAR, Z_NEAR = 10.0, 1.2     # zombie di theo truc sau z, chieu phoi canh
R_NEAR = 48.0                 # ban kinh dau khi sat nguoi choi
HIT_SLACK = 6.0               # dung sai px khi tinh trung (webcam rung)

# --- Tay / co sung (ratio = khoang cach ngon cai-ngon giua / do dai ban tay) ---
SMOOTH = 0.55
FREEZE_T = 0.70               # ratio < nguong nay: dong bang tam ngam
FIRE_T = 0.32                 # ratio < nguong nay: bop co
RELEASE_T = 0.80              # ratio > nguong nay: da nha (cung la dieu kien mo khoa)
FIRE_COOLDOWN = 0.18
REARM_FRAMES = 2              # so khung lien tiep phai thay ngon da nha moi mo khoa
FREEZE_BACKTRACK = 2          # khi dong bang, lay lai tam cua N khung truoc do
FREEZE_ESCAPE_PX = 120        # tay di chuyen manh hon nguong nay -> huy dong bang
AIM_TIP_W = 0.7               # trong so dau ngon tro (8); phan con lai la khop giua (6)
HIST_SECONDS = 0.6
LOOKBACK_S = 0.15             # moc thoi gian do do lech trong che do test

# --- Gan tay cho nguoi choi ---
BUF = 0.06                    # vung dem giua khung: gan lan dau khong tinh vung nay
CLAIM_FRAMES = 3              # so khung lien tiep o dung ben moi duoc gan
MATCH_GATE = 0.30             # co tay dich toi da giua 2 khung (chuan hoa)
OVERLAP = 0.06                # 2 co tay gan hon nguong nay = chong tay
AMBIG_MARGIN = 0.06           # 2 cach ghep chenh nhau it hon nguong nay = khong chac
LOST_RESET_S = 0.7            # mat/khong chac qua lau -> xoa neo, gan lai theo ben
ZONES = ((0.03, 0.57), (0.43, 0.97))   # vung webcam moi nguoi -> keo gian ra toan man hinh
Y_ZONE = (0.12, 0.88)

PLAYER_COLORS = ((80, 230, 80), (255, 170, 60))     # BGR: P1 xanh la, P2 xanh duong
Shot = namedtuple("Shot", "player x y t raw_x raw_y ratio drift_raw drift_shot")


def clamp(v, lo, hi):
    return lo if v < lo else hi if v > hi else v


def dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def lm_dist(lm, a, b):
    return math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y)


# ============================== ZOMBIE / GAME ==============================
S_FAR, S_NEAR = 1.0 / Z_FAR, 1.0 / Z_NEAR


class Zombie:
    def __init__(self, level, rng):
        self.xw = rng.uniform(-0.8, 0.8)
        self.z = Z_FAR
        cross = max(6.0, 11.0 - 0.7 * (level - 1)) * rng.uniform(0.85, 1.15)
        self.vz = (Z_FAR - Z_NEAR) / cross          # toc do z HANG SO (giay), khong theo FPS
        self.hp = 2 if rng.random() < min(0.12 * (level - 1), 0.5) else 1
        self.max_hp = self.hp
        self.phase = rng.uniform(0, 6.28)
        self.age = 0.0
        self.state = "alive"                        # alive | dying | gone
        self.dead_at = None

    def geom(self):
        """(x, y_chan, nua_rong_than, cao_than, ban_kinh_dau, y_tam_dau)."""
        s = 1.0 / self.z
        k = s / S_NEAR                              # 0.12 (xa) .. 1 (sat)
        t = (s - S_FAR) / (S_NEAR - S_FAR)
        y = HORIZON + (BOTTOM - HORIZON) * t
        x = W / 2 + (self.xw + 0.06 * math.sin(self.age * 1.7 + self.phase)) * W * 0.55 * k
        r = R_NEAR * k
        hr, hw, bh = max(r, 8.0), max(0.9 * r, 9.0), max(2.0 * r, 20.0)
        return x, y, hw, bh, hr, y - bh - 0.6 * hr

    def hit_test(self, px, py):
        x, y, hw, bh, hr, hc = self.geom()
        if math.hypot(px - x, py - hc) <= hr + HIT_SLACK:
            return "head"
        if (x - hw - HIT_SLACK <= px <= x + hw + HIT_SLACK
                and y - bh - HIT_SLACK <= py <= y + HIT_SLACK):
            return "body"
        return None


class Game:
    def __init__(self, seed=None):
        self.rng = random.Random(seed)
        self.reset()

    def reset(self):
        self.zombies = []
        self.lives = TEAM_LIVES
        self.team_kills = 0
        self.level = 1
        self.spawn_timer = 1.0
        self.spawned = 0
        self.effects = []                           # (x, y, t, mau, text)
        self.over = False
        self.contest_first = 0                      # nguoi duoc uu tien o lan tranh muc tieu tiep theo
        self.stats = [dict(score=0, kills=0, shots=0, hits=0) for _ in range(2)]

    def spawn_interval(self):
        base = max(1.2, 3.2 - 0.25 * (self.level - 1))
        return base / SPAWN_MULT

    # ---- ban ----
    def pick_target(self, x, y):
        """Zombie sat nhat bi trung tai (x, y), tinh theo vi tri dang hien thi."""
        for z in sorted((z for z in self.zombies if z.state == "alive"), key=lambda z: z.z):
            part = z.hit_test(x, y)
            if part:
                return z, part
        return None, None

    def apply_shots(self, shots, now):
        if self.over or not shots:
            return
        # Muc tieu + bo phan trung chot TRUOC khi ap dung bat ky phat nao:
        # phat sau khong tu chuyen sang con phia sau neu muc tieu da chet.
        targets = [self.pick_target(s.x, s.y) for s in shots]
        order = list(range(len(shots)))
        if len(shots) == 2 and targets[0][0] is not None and targets[0][0] is targets[1][0]:
            first = self.contest_first              # luan phien theo LAN TRANH, khong theo khung
            self.contest_first ^= 1
            order.sort(key=lambda i: 0 if shots[i].player == first else 1)
        for i in order:
            self._resolve(shots[i], targets[i], now)

    def _resolve(self, shot, target, now):
        st = self.stats[shot.player]
        st["shots"] += 1
        color = PLAYER_COLORS[shot.player]
        zb, part = target
        if zb is None:
            self.effects.append((shot.x, shot.y, now, (170, 170, 170), "miss"))
            return
        if zb.state != "alive":
            self.effects.append((shot.x, shot.y, now, (170, 170, 170), "tre"))
            return
        dealt = min(zb.hp, 2 if part == "head" else 1)
        zb.hp -= dealt
        pts = POINTS_PER_DAMAGE * dealt
        st["score"] += pts                          # diem trung: cho nguoi ban trung
        st["hits"] += 1
        label = f"+{pts}" + (" HEAD" if part == "head" else "")
        if zb.hp <= 0:
            zb.state, zb.dead_at = "dying", now
            st["kills"] += 1                        # mang ha: ghi rieng cho nguoi ket lieu
            self.team_kills += 1
            self.level = 1 + self.team_kills // KILLS_PER_LEVEL
            label += " KILL"
        self.effects.append((shot.x, shot.y, now, color, label))

    # ---- cap nhat (luon sau khi da xu ly ban) ----
    def update(self, dt, now):
        if self.over:
            return
        self.spawn_timer -= dt
        while self.spawn_timer <= 0:
            self.zombies.append(Zombie(self.level, self.rng))
            self.spawned += 1
            self.spawn_timer += self.spawn_interval()
        for zb in self.zombies:
            if zb.state != "alive":                 # zombie da ha khong tru mau
                continue
            zb.age += dt
            zb.z -= zb.vz * dt
            if zb.z <= Z_NEAR:                      # lot qua day: tru mau dung 1 lan
                zb.state = "gone"
                self.lives -= 1
                self.effects.append((zb.geom()[0], BOTTOM - 20, now, (60, 60, 255), "-1 HP"))
        self.zombies = [zb for zb in self.zombies
                        if zb.state == "alive" or (zb.state == "dying" and now - zb.dead_at < 0.35)]
        if self.lives <= 0:
            self.lives = 0
            self.over = True


# ============================== PLAYER (cam bien + co sung) ==============================
class Player:
    def __init__(self, idx):
        self.idx = idx
        self.color = PLAYER_COLORS[idx]
        self.anchor = None                  # vi tri co tay (chuan hoa) cua LAN CUOI thay ro
        self.status = "lost"                # ok | lost | ambig
        self.unsure_since = None
        self.claim_count = 0
        self.aim = [W / 2.0, H / 2.0]       # tam ngam dang HIEN THI
        self.raw = (W / 2.0, H / 2.0)
        self.need_snap = True
        self.armed = False                  # chi ban duoc khi armed
        self.release_frames = 0
        self.state = "open"                 # open | freeze | closed
        self.aim_frozen = False
        self.last_fire = -1e9
        self.flash_until = 0.0
        self.ratio = 9.9
        self.hist = deque()                 # (t, raw, aim)

    def _to_screen(self, x, y):
        zlo, zhi = ZONES[self.idx]
        nx = clamp((x - zlo) / (zhi - zlo), 0.0, 1.0)
        ny = clamp((y - Y_ZONE[0]) / (Y_ZONE[1] - Y_ZONE[0]), 0.0, 1.0)
        return nx * W, ny * H

    def _lose(self, status, now):
        self.status = status
        self.armed = False
        self.release_frames = 0
        self.state = "open"
        self.aim_frozen = False
        self.need_snap = True
        if self.unsure_since is None:
            self.unsure_since = now

    def _begin_freeze(self):
        if len(self.hist) > FREEZE_BACKTRACK:
            a = self.hist[-1 - FREEZE_BACKTRACK][2]
        elif self.hist:
            a = self.hist[0][2]
        else:
            a = tuple(self.aim)
        self.aim = [a[0], a[1]]
        self.aim_frozen = True
        self.state = "freeze"

    def _make_shot(self, now, raw, ratio):
        ref = None
        for (t0, raw0, aim0) in reversed(self.hist):
            if t0 <= now - LOOKBACK_S:
                ref = (raw0, aim0)
                break
        if ref is None and self.hist:
            ref = (self.hist[0][1], self.hist[0][2])
        d_raw = dist(raw, ref[0]) if ref else 0.0
        d_shot = dist(self.aim, ref[1]) if ref else 0.0
        return Shot(self.idx, self.aim[0], self.aim[1], now, raw[0], raw[1], ratio, d_raw, d_shot)

    def step(self, status, lm, now):
        """status: 'ok' | 'lost' | 'ambig'. Tra ve Shot hoac None."""
        if status != "ok":
            self._lose(status, now)             # khoa ban, giu nguyen tam ngam
            return None
        if self.status != "ok":
            self.need_snap = True
        self.status = "ok"
        self.unsure_since = None
        self.anchor = (lm[0].x, lm[0].y)
        ratio = lm_dist(lm, 4, 12) / (lm_dist(lm, 0, 9) + 1e-6)
        self.ratio = ratio
        tx = AIM_TIP_W * lm[8].x + (1 - AIM_TIP_W) * lm[6].x
        ty = AIM_TIP_W * lm[8].y + (1 - AIM_TIP_W) * lm[6].y
        raw = self._to_screen(tx, ty)
        self.raw = raw
        if self.need_snap:                      # tim lai tay: nhay thang, khong lam muot tu cho cu
            self.aim = [raw[0], raw[1]]
            self.need_snap = False
            self.aim_frozen = False
            self.hist.clear()

        # mo khoa: phai thay ngon da NHA vai khung lien tiep
        if not self.armed:
            if ratio > RELEASE_T:
                self.release_frames += 1
                if self.release_frames >= REARM_FRAMES:
                    self.armed, self.state = True, "open"
            else:
                self.release_frames = 0

        shot = None
        if self.armed:
            if self.state == "open" and ratio < FREEZE_T:
                self._begin_freeze()            # ngon cai bat dau khep: giu tam lai
            if self.state in ("freeze", "closed"):
                if ratio > RELEASE_T:
                    self.state, self.aim_frozen = "open", False
                elif self.aim_frozen and dist(raw, self.aim) > FREEZE_ESCAPE_PX:
                    self.aim_frozen, self.state = False, "closed"   # tay di chuyen that su
            if self.state == "freeze" and ratio < FIRE_T:
                if now - self.last_fire >= FIRE_COOLDOWN:
                    shot = self._make_shot(now, raw, ratio)     # ban TAI tam dang hien thi
                    self.last_fire = now
                    self.flash_until = now + 0.06
                self.state = "closed"           # cham trong luc nghi: bo qua, khong ban muon

        if not self.aim_frozen:
            self.aim[0] = self.aim[0] * SMOOTH + raw[0] * (1 - SMOOTH)
            self.aim[1] = self.aim[1] * SMOOTH + raw[1] * (1 - SMOOTH)
        self.hist.append((now, raw, (self.aim[0], self.aim[1])))
        while self.hist and now - self.hist[0][0] > HIST_SECONDS:
            self.hist.popleft()
        return shot


# ============================== GAN TAY CHO NGUOI CHOI ==============================
def side_of(x):
    if x < 0.5 - BUF:
        return 0
    if x > 0.5 + BUF:
        return 1
    return None                                 # vung dem


def assign_hands(players, wrists, now):
    """wrists: list (x, y) chuan hoa tren anh da lat guong.
    Tra ve plan[player] = (status, det_index): status 'ok' | 'lost' | 'ambig' | 'claiming'.
    - Lan dau: gan theo ben (ngoai vung dem), can CLAIM_FRAMES khung lien tiep.
    - Sau do: bam theo vi tri co tay qua cac khung, KHONG doi chu vi tay vua qua giua khung.
    - Chong tay / khong chac: khoa ca hai, khong de tam nguoi nay chay theo tay nguoi kia."""
    plan = [("lost", None), ("lost", None)]
    for p in players:                           # qua lau khong ro -> xoa neo, gan lai theo ben
        if p.anchor is not None and p.unsure_since is not None \
                and now - p.unsure_since > LOST_RESET_S:
            p.anchor = None
    tracked = [p for p in players if p.anchor is not None]
    n = len(wrists)
    used = set()
    skip_claims = False

    if len(tracked) == 2 and n >= 1:
        a0, a1 = players[0].anchor, players[1].anchor
        if n == 1:
            c0, c1 = dist(a0, wrists[0]), dist(a1, wrists[0])
            if min(c0, c1) <= MATCH_GATE:
                if dist(a0, a1) < OVERLAP or abs(c0 - c1) < AMBIG_MARGIN:
                    plan = [("ambig", None), ("ambig", None)]
                else:
                    plan[0 if c0 < c1 else 1] = ("ok", 0)
        else:
            w0, w1 = wrists[0], wrists[1]
            cost_a = dist(a0, w0) + dist(a1, w1)
            cost_b = dist(a0, w1) + dist(a1, w0)
            if dist(w0, w1) < OVERLAP or abs(cost_a - cost_b) < AMBIG_MARGIN:
                plan = [("ambig", None), ("ambig", None)]
            else:
                pairs = [(0, 0), (1, 1)] if cost_a < cost_b else [(0, 1), (1, 0)]
                for pi, di in pairs:
                    if dist(players[pi].anchor, wrists[di]) <= MATCH_GATE:
                        plan[pi] = ("ok", di)
    elif len(tracked) == 1 and n >= 1:
        t = tracked[0]
        costs = sorted((dist(t.anchor, w), i) for i, w in enumerate(wrists))
        best_c, best_i = costs[0]
        if best_c <= MATCH_GATE:
            if len(costs) > 1 and costs[1][0] - best_c < AMBIG_MARGIN:
                plan[t.idx] = ("ambig", None)
                skip_claims = True
            else:
                plan[t.idx] = ("ok", best_i)

    used = {di for st, di in plan if st == "ok"}

    for u in players:                           # nguoi chua co tay: thu gan theo ben
        if u.anchor is not None:
            continue
        cand = None
        if not skip_claims:
            center = (0.25, 0.75)[u.idx]
            options = [(abs(w[0] - center), i) for i, w in enumerate(wrists)
                       if i not in used and side_of(w[0]) == u.idx]
            if options:
                cand = min(options)[1]
        if cand is None:
            u.claim_count = 0
            continue
        u.claim_count += 1
        if u.claim_count >= CLAIM_FRAMES:
            plan[u.idx] = ("ok", cand)
            used.add(cand)
        else:
            plan[u.idx] = ("claiming", cand)
    return plan


# ============================== CHE DO TEST LECH TAM ==============================
class DriftTester:
    """Ngam 1 diem co dinh roi bop co nhieu lan; do tam co bi keo lech khong."""
    def __init__(self):
        self.rows = [[], []]
        self.printed = [False, False]

    def add(self, shot):
        self.rows[shot.player].append((shot.drift_raw, shot.drift_shot))
        n = len(self.rows[shot.player])
        if n >= 20 and not self.printed[shot.player]:
            self.printed[shot.player] = True
            print(f"[TEST P{shot.player + 1}] {self.summary(shot.player)}")

    def summary(self, i):
        r = self.rows[i]
        if not r:
            return "chua co phat nao"
        raw = [a for a, _ in r]
        sh = [b for _, b in r]
        return (f"n={len(r)} | tho: TB {sum(raw) / len(raw):.0f}px max {max(raw):.0f}px"
                f" | tam ban: TB {sum(sh) / len(sh):.0f}px max {max(sh):.0f}px")


# ============================== RENDER ==============================
def _put(cv2, img, text, org, scale=0.6, color=(255, 255, 255), thick=2):
    cv2.putText(img, text, org, cv2.FONT_HERSHEY_SIMPLEX, scale, color, thick, cv2.LINE_AA)


def _draw_zombie(cv2, img, zb):
    x, y, hw, bh, hr, hc = zb.geom()
    dying = zb.state == "dying"
    body = (90, 90, 90) if dying else ((50, 50, 150) if zb.max_hp == 1 else (35, 35, 105))
    head = (110, 110, 110) if dying else (70, 160, 70)
    xi, yi, hci, hri = int(x), int(y), int(hc), int(hr)
    cv2.rectangle(img, (int(x - hw), int(y - bh)), (int(x + hw), yi), body, -1)
    cv2.line(img, (int(x - hw), int(y - bh * 0.85)), (int(x - hw - hr * 0.9), int(y - bh * 0.95)), head, max(2, hri // 3))
    cv2.line(img, (int(x + hw), int(y - bh * 0.85)), (int(x + hw + hr * 0.9), int(y - bh * 0.95)), head, max(2, hri // 3))
    cv2.circle(img, (xi, hci), hri, head, -1)
    e = max(1, hri // 5)
    cv2.circle(img, (xi - hri // 3, hci - hri // 8), e, (0, 0, 255), -1)
    cv2.circle(img, (xi + hri // 3, hci - hri // 8), e, (0, 0, 255), -1)
    if zb.hp > 1 and not dying:                 # mu sat: zombie 2 mau, ngam dau de ha 1 phat
        cv2.ellipse(img, (xi, hci), (hri, hri), 0, 180, 360, (190, 190, 190), -1)


def render(frame, game, players, plan, dets, now, ui):
    """frame: BGR (H, W, 3) da lat guong. dets: list landmark de ve tay.
    ui: dict(test, debug, fps, tester, conns)."""
    import cv2
    canvas = cv2.convertScaleAbs(frame, alpha=0.45)
    # vung dem giua + nhan nua trai/phai
    for xb in (int((0.5 - BUF) * W), int((0.5 + BUF) * W)):
        cv2.line(canvas, (xb, HORIZON), (xb, H), (80, 80, 80), 1)
    _put(cv2, canvas, "P1", (10, H - 12), 0.6, PLAYER_COLORS[0])
    _put(cv2, canvas, "P2", (W - 40, H - 12), 0.6, PLAYER_COLORS[1])
    cv2.line(canvas, (0, HORIZON), (W, HORIZON), (90, 90, 90), 1)

    if not ui.get("test"):
        for zb in sorted(game.zombies, key=lambda z: -z.z):    # xa ve truoc
            _draw_zombie(cv2, canvas, zb)
    else:
        c = (W // 2, H // 2)
        cv2.circle(canvas, c, 14, (255, 255, 255), 1)
        cv2.circle(canvas, c, 2, (255, 255, 255), -1)

    owner = {di: i for i, (st, di) in enumerate(plan) if st == "ok"}
    for i, lm in enumerate(dets):
        col = players[owner[i]].color if i in owner else (140, 140, 140)
        pts = [(int(l.x * W), int(l.y * H)) for l in lm]
        for a, b in ui.get("conns", ()):
            cv2.line(canvas, pts[a], pts[b], col, 1)
        for p in pts:
            cv2.circle(canvas, p, 2, col, -1)

    for p in players:
        if p.status == "ok" or (p.status == "ambig" and p.anchor is not None):
            ax, ay = int(p.aim[0]), int(p.aim[1])
            live = p.status == "ok" and p.armed
            col = p.color if live else (150, 150, 150)
            cv2.circle(canvas, (ax, ay), 22, col, 2)
            cv2.line(canvas, (ax - 32, ay), (ax + 32, ay), col, 2)
            cv2.line(canvas, (ax, ay - 32), (ax, ay + 32), col, 2)
            if p.aim_frozen:
                cv2.circle(canvas, (ax, ay), 4, col, -1)
            if p.status == "ok":                # vong tien do: ngon cai khep den dau
                frac = clamp((FREEZE_T - p.ratio) / (FREEZE_T - FIRE_T), 0.0, 1.0)
                if frac > 0:
                    cv2.ellipse(canvas, (ax, ay), (29, 29), -90, 0, int(360 * frac), col, 4)
            if now < p.flash_until:
                cv2.circle(canvas, (ax, ay), 36, (0, 255, 255), -1)
            _put(cv2, canvas, f"P{p.idx + 1}" + ("" if live else " LOCK"), (ax + 26, ay - 26), 0.5, col, 1)

    game.effects = [e for e in game.effects if now - e[2] < 0.8]
    for x, y, t, c, text in game.effects:
        _put(cv2, canvas, text, (int(x) - 30, int(y - (now - t) * 60)), 0.55, c, 2)

    # HUD
    for i in range(TEAM_LIVES):
        c = (60, 60, 230) if i < game.lives else (70, 70, 70)
        cv2.circle(canvas, (W // 2 - 60 + i * 20, 22), 7, c, -1)
    _put(cv2, canvas, f"LV {game.level}   kills {game.team_kills % KILLS_PER_LEVEL}/{KILLS_PER_LEVEL}",
         (W // 2 - 90, 52), 0.6)
    s1, s2 = game.stats
    _put(cv2, canvas, f"P1 {s1['score']}  ({s1['kills']} kill)", (12, 30), 0.7, PLAYER_COLORS[0])
    txt2 = f"P2 {s2['score']}  ({s2['kills']} kill)"
    tw = cv2.getTextSize(txt2, cv2.FONT_HERSHEY_SIMPLEX, 0.7, 2)[0][0]
    _put(cv2, canvas, txt2, (W - tw - 12, 30), 0.7, PLAYER_COLORS[1])

    for p in players:                           # huong dan / trang thai moi nguoi
        side = "TRAI" if p.idx == 0 else "PHAI"
        msg = None
        if p.status == "ambig":
            msg = "tay chong nhau - tach ra"
        elif p.status != "ok":
            msg = f"P{p.idx + 1}: dua tay vao nua {side}" if p.anchor is None else f"P{p.idx + 1}: mat tay"
        elif not p.armed:
            msg = f"P{p.idx + 1}: nha ngon cai de mo khoa"
        if msg:
            x0 = 12 if p.idx == 0 else W // 2 + 40
            _put(cv2, canvas, msg, (x0, H - 40), 0.55, (0, 200, 255), 2)

    if ui.get("test"):
        _put(cv2, canvas, "TEST LECH TAM (T de thoat): ngam diem trang, bop co nhieu lan", (12, 80), 0.55, (0, 255, 255))
        for i in range(2):
            _put(cv2, canvas, f"P{i + 1} {ui['tester'].summary(i)}", (12, 105 + 24 * i), 0.5, PLAYER_COLORS[i], 1)
    if ui.get("debug"):
        _put(cv2, canvas, f"FPS {ui.get('fps', 0):.0f}  hands {len(dets)}", (12, 160), 0.5, (255, 255, 0), 1)
        for p in players:
            _put(cv2, canvas, f"P{p.idx + 1} {p.status} armed={int(p.armed)} {p.state} ratio={p.ratio:.2f}",
                 (12, 182 + 20 * p.idx), 0.5, p.color, 1)
    if game.over:
        _put(cv2, canvas, "GAME OVER  (R: choi lai)", (W // 2 - 190, H // 2 - 30), 1.0, (0, 0, 255), 3)
        for i, st in enumerate(game.stats):
            acc = 100 * st["hits"] / st["shots"] if st["shots"] else 0
            _put(cv2, canvas, f"P{i + 1}: {st['score']} diem, {st['kills']} kill, chinh xac {acc:.0f}%",
                 (W // 2 - 190, H // 2 + 10 + 30 * i), 0.7, PLAYER_COLORS[i], 2)
    return canvas


# ============================== MAIN ==============================
def main():
    import cv2
    import mediapipe as mp

    cap = cv2.VideoCapture(0)
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
    cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)         # giam tre: khong tich khung cu
    hands = mp.solutions.hands.Hands(max_num_hands=2, model_complexity=0,
                                     min_detection_confidence=0.6, min_tracking_confidence=0.6)
    conns = mp.solutions.hands.HAND_CONNECTIONS

    game = Game()
    players = [Player(0), Player(1)]
    tester = DriftTester()
    ui = dict(test=False, debug=False, fps=0.0, tester=tester, conns=conns)
    prev = time.perf_counter()

    with open("shots_log.csv", "w", newline="") as fh:
        log = csv.writer(fh)
        log.writerow(["t", "mode", "player", "shot_x", "shot_y", "raw_x", "raw_y",
                      "ratio", "drift_raw_px", "drift_shot_px"])
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            now = time.perf_counter()
            dt = min(now - prev, 0.1)           # ke lag khong lam zombie nhay qua day
            prev = now
            ui["fps"] = 0.9 * ui["fps"] + 0.1 * (1.0 / max(dt, 1e-3))

            frame = cv2.resize(cv2.flip(frame, 1), (W, H))
            small = cv2.resize(frame, (640, 360))
            res = hands.process(cv2.cvtColor(small, cv2.COLOR_BGR2RGB))
            dets = [h.landmark for h in (res.multi_hand_landmarks or [])]
            wrists = [(d[0].x, d[0].y) for d in dets]

            plan = assign_hands(players, wrists, now)
            shots = []
            for p in players:
                status, di = plan[p.idx]
                if status == "ok":
                    s = p.step("ok", dets[di], now)
                else:
                    s = p.step("ambig" if status == "ambig" else "lost", None, now)
                if s:
                    shots.append(s)
                    log.writerow([f"{s.t:.3f}", "test" if ui["test"] else "game", s.player + 1,
                                  f"{s.x:.1f}", f"{s.y:.1f}", f"{s.raw_x:.1f}", f"{s.raw_y:.1f}",
                                  f"{s.ratio:.3f}", f"{s.drift_raw:.1f}", f"{s.drift_shot:.1f}"])
                    fh.flush()

            if ui["test"]:
                for s in shots:
                    tester.add(s)
            else:
                game.apply_shots(shots, now)    # 1) xu ly ban truoc
                game.update(dt, now)            # 2) roi moi cap nhat / cham day

            cv2.imshow("Zombie Co-op", render(frame, game, players, plan, dets, now, ui))
            key = cv2.waitKey(1) & 0xFF
            if key == ord("q"):
                break
            if key == ord("r"):
                game.reset()
            if key == ord("t"):
                ui["test"] = not ui["test"]
                tester.__init__()
            if key == ord("d"):
                ui["debug"] = not ui["debug"]
    cap.release()
    cv2.destroyAllWindows()


# ============================== SELFTEST (khong can webcam) ==============================
class _LM:
    __slots__ = ("x", "y")

    def __init__(self, x, y):
        self.x, self.y = x, y


def _hand(wrist, tip, ratio):
    """Ban tay gia: do dai ban tay 0.10, ratio dieu khien khoang cach ngon cai-ngon giua."""
    wx, wy = wrist
    lm = [_LM(wx, wy) for _ in range(21)]
    lm[9] = _LM(wx, wy - 0.10)
    lm[6] = _LM(*tip)
    lm[8] = _LM(*tip)
    lm[12] = _LM(wx + 0.02, wy - 0.05)
    lm[4] = _LM(wx + 0.02 + ratio * 0.10, wy - 0.05)
    return lm


class _Sim:
    def __init__(self):
        self.players = [Player(0), Player(1)]
        self.t = 0.0
        self.plan = None

    def frame(self, *hands):
        self.t += 1 / 30
        dets = [_hand(*h) for h in hands]
        self.plan = assign_hands(self.players, [(d[0].x, d[0].y) for d in dets], self.t)
        shots = []
        for p in self.players:
            st, di = self.plan[p.idx]
            s = p.step("ok", dets[di], self.t) if st == "ok" else \
                p.step("ambig" if st == "ambig" else "lost", None, self.t)
            if s:
                shots.append(s)
        return shots

    def run(self, n, *hands):
        out = []
        for _ in range(n):
            out += self.frame(*hands)
        return out

    def pinch(self, hand_fn, ratios=(0.9, 0.6, 0.4, 0.25)):
        out = []
        for r in ratios:
            out += self.frame(*hand_fn(r))
        return out


def _spawn(game, xw, z, hp):
    zb = Zombie(1, game.rng)
    zb.xw, zb.z, zb.hp, zb.max_hp, zb.phase = xw, z, hp, hp, 0.0
    zb.vz = 0.5
    game.zombies.append(zb)
    return zb


def _shot(player, x, y, t=0.0):
    return Shot(player, x, y, t, x, y, 0.2, 0.0, 0.0)


def _body_center(zb):
    x, y, hw, bh, hr, hc = zb.geom()
    return x, y - bh / 2


def _head_center(zb):
    g = zb.geom()
    return g[0], g[5]


def run_selftests():
    ok_count = 0

    def passed(name):
        nonlocal ok_count
        ok_count += 1
        print("OK  ", name)

    # ---- 1. ban co ban: ban dung 1 lan, giu co khong ban lai, nha roi ban tiep ----
    s = _Sim()
    hand = lambda r=1.2: [((0.25, 0.7), (0.30, 0.5), r)]
    s.run(10, *hand())
    assert s.players[0].armed
    shots = s.pinch(hand)
    assert len(shots) == 1 and shots[0].player == 0
    assert len(s.run(20, *hand(0.25))) == 0, "giu co khong duoc ban lai"
    s.run(10, *hand(1.2))
    assert len(s.pinch(hand)) == 1
    passed("1. ban 1 lan / giu co khong ban lai / nha roi ban tiep")

    # ---- 2. tam khong bi keo lech luc bop co (diem lo ngai nhat) ----
    s = _Sim()
    s.run(20, ((0.25, 0.7), (0.30, 0.5), 1.2))
    settled = tuple(s.players[0].aim)
    drift_seq = [(0.9, 0.305), (0.6, 0.315), (0.4, 0.325), (0.25, 0.335)]   # tay xoay khi ngon cai khep
    shots = []
    for r, tx in drift_seq:
        shots += s.frame(((0.25, 0.7), (tx, 0.5 + (tx - 0.30)), r))
    assert len(shots) == 1
    sh = shots[0]
    assert dist((sh.x, sh.y), settled) < 1.0, f"tam ban bi lech {dist((sh.x, sh.y), settled):.1f}px"
    assert dist((sh.raw_x, sh.raw_y), settled) > 40, "kich ban phai co lech tho de test co y nghia"
    assert (sh.x, sh.y) == tuple(s.players[0].aim), "toa do ban phai bang tam dang hien thi"
    passed(f"2. tam ban khong lech (tho lech {sh.drift_raw:.0f}px, tam ban lech {sh.drift_shot:.0f}px)")

    # ---- 3. cham trong luc nghi giua 2 phat: bo qua, khong no muon ----
    s = _Sim()
    s.run(10, *hand())
    assert len(s.pinch(hand)) == 1
    s.run(1, *hand(1.2))                          # nha qua ngan
    s.run(1, *hand(1.2))
    assert len(s.pinch(hand, (0.5, 0.25))) == 0, "dang nghi, phat nay phai bi bo"
    assert len(s.run(30, *hand(0.25))) == 0, "khong duoc no muon sau khi het nghi"
    passed("3. cham luc dang nghi bi bo, khong no muon")

    # ---- 4. mat dau tay khi dang bop: tim lai van bop thi khong ban ----
    s = _Sim()
    s.run(10, *hand())
    s.pinch(hand)
    s.run(5)                                      # khong thay tay
    assert s.players[0].status == "lost" and not s.players[0].armed
    assert len(s.run(20, *hand(0.25))) == 0, "tim lai tay dang bop: khong duoc ban"
    s.run(3, *hand(1.2))
    assert len(s.pinch(hand)) == 1, "nha roi cham moi ban"
    passed("4. mat dau -> tim lai: phai nha roi cham moi ban")

    # ---- 5. KICH BAN CHINH: 2 nguoi sat giua khung, 1 nguoi mat dau roi dua tay lai ----
    s = _Sim()
    p1, p2 = s.players
    P1 = lambda r=1.2, tip=(0.42, 0.5), w=(0.40, 0.7): (w, tip, r)
    P2 = lambda r=1.2, tip=(0.58, 0.5), w=(0.60, 0.7): (w, tip, r)
    s.run(10, P1(), P2())
    assert p1.status == "ok" and p2.status == "ok" and p1.armed and p2.armed
    p2_aim = tuple(p2.aim)
    # 5a. P2 mat tay; P1 tiep tuc choi va bop co
    got = []
    for k in range(12):
        r = (1.2, 1.2, 1.2, 1.2, 0.9, 0.6, 0.4, 0.25, 0.25, 0.25, 1.2, 1.2)[k]
        got += s.frame(P1(r, tip=(0.42 + 0.01 * k, 0.5), w=(0.45, 0.7)))
    assert p2.status == "lost" and tuple(p2.aim) == p2_aim, "tam P2 khong duoc nhuc nhich theo tay P1"
    assert len(got) == 1 and got[0].player == 0, "chi P1 ban, dung 1 phat"
    # 5b. P2 dua tay lai khi con dang bop (thu tu dets dao nguoc)
    got = []
    for _ in range(15):
        got += s.frame(P2(0.25), P1(1.2, tip=(0.54, 0.5), w=(0.45, 0.7)))
    assert p2.status == "ok" and not p2.armed and not got, "tim lai tay dang bop: khong duoc no"
    assert s.plan[0] == ("ok", 1) and s.plan[1] == ("ok", 0), "khong duoc doi chu tay"
    s.run(3, P2(1.2), P1(1.2, tip=(0.54, 0.5), w=(0.45, 0.7)))
    got = s.pinch(lambda r: (P2(r), P1(1.2, tip=(0.54, 0.5), w=(0.45, 0.7))))
    assert len(got) == 1 and got[0].player == 1
    assert abs(got[0].x - (0.58 - 0.43) / 0.54 * W) < 1.0 and abs(got[0].y - 0.5 * H) < 1.0
    # 5c. hai tay sat giua nhung chua chong (cach 0.10): van phan biet duoc, ca 2 choi binh thuong
    s.run(5, P1(w=(0.45, 0.7)), P2(w=(0.55, 0.7)))
    assert s.plan[0][0] == "ok" and s.plan[1][0] == "ok"
    # 5d. chong tay: khoa ca hai, dang bop cung khong ban, tam khong doi
    aims = [tuple(p1.aim), tuple(p2.aim)]
    got = []
    for _ in range(10):
        got += s.frame(P1(0.2, w=(0.50, 0.7)), P2(0.2, w=(0.53, 0.7)))
    assert not got and s.plan[0][0] == "ambig" and s.plan[1][0] == "ambig"
    assert [tuple(p1.aim), tuple(p2.aim)] == aims
    # 5e. tach ra van dang bop: khong ban; nha roi moi ban dung nguoi
    got = []
    for _ in range(5):
        got += s.frame(P2(0.2, w=(0.58, 0.7)), P1(0.2, w=(0.42, 0.7)))
    assert not got and s.plan[0] == ("ok", 1) and s.plan[1] == ("ok", 0)
    s.run(3, P1(1.2, w=(0.42, 0.7)), P2(1.2, w=(0.58, 0.7)))
    got = s.pinch(lambda r: (P1(r, w=(0.42, 0.7)), P2(r, w=(0.58, 0.7))))
    assert sorted(g.player for g in got) == [0, 1]
    # 5f. P2 mat tay lau (> LOST_RESET_S): quay lai vung dem thi chua duoc nhan, ra dung ben moi nhan
    s.run(35, P1(w=(0.42, 0.7)))
    assert p2.anchor is None
    s.run(6, P1(w=(0.42, 0.7)), P2(w=(0.52, 0.7)))
    assert p2.status != "ok" and p1.status == "ok", "tay o vung dem chua duoc nhan"
    s.run(2, P1(w=(0.42, 0.7)), P2(w=(0.60, 0.7)))
    assert p2.status != "ok", "can du CLAIM_FRAMES khung lien tiep moi duoc nhan"
    s.run(1, P1(w=(0.42, 0.7)), P2(w=(0.60, 0.7)))
    assert p2.status == "ok" and p1.status == "ok" and not p2.armed, "vua nhan tay: van khoa ban"
    s.run(REARM_FRAMES, P1(w=(0.42, 0.7)), P2(w=(0.60, 0.7)))
    assert p2.armed
    passed("5. KICH BAN CHINH: khong doi chu tam, khong no nham, nguoi kia van choi binh thuong")

    # ---- 6. tranh muc tieu: luan phien theo lan tranh; phat sau khong sang con phia sau ----
    g = Game(seed=1)
    a = _spawn(g, 0.0, 3.0, 1)
    behind = _spawn(g, 0.0, 3.4, 1)               # ngay phia sau, cung vi tri man hinh
    x, y = _body_center(a)
    assert g.pick_target(x, y)[0] is a
    g.apply_shots([_shot(0, x, y), _shot(1, x, y)], 1.0)          # lan tranh 1: P1 truoc
    assert a.state == "dying" and g.stats[0]["kills"] == 1 and g.stats[1]["kills"] == 0
    assert g.stats[1]["score"] == 0 and behind.hp == 1 and behind.state == "alive"
    assert g.stats[1]["shots"] == 1
    c = _spawn(g, -0.5, 3.0, 1)
    d = _spawn(g, 0.5, 3.0, 1)
    (cx, cy), (dx, dy) = _body_center(c), _body_center(d)
    g.apply_shots([_shot(0, cx, cy), _shot(1, dx, dy)], 2.0)      # khong tranh: khong dao luot
    assert c.state == "dying" and d.state == "dying" and g.contest_first == 1
    e = _spawn(g, 0.0, 2.0, 1)
    ex, ey = _body_center(e)
    g.apply_shots([_shot(0, ex, ey), _shot(1, ex, ey)], 3.0)      # lan tranh 2: P2 truoc
    assert g.stats[1]["kills"] == 2 and g.stats[0]["kills"] == 2 and e.state == "dying"
    passed("6. tranh muc tieu luan phien, phat tre khong sang con sau")

    # ---- 7. diem theo sat thuong thuc gay; mang ha cho nguoi ket lieu; 8 mang len level ----
    g = Game(seed=2)
    z2 = _spawn(g, 0.0, 3.0, 2)
    bx, by = _body_center(z2)
    g.apply_shots([_shot(0, bx, by)], 1.0)
    g.apply_shots([_shot(1, bx, by)], 1.1)
    assert (g.stats[0]["score"], g.stats[0]["kills"]) == (50, 0), "nguoi mo sat thuong van duoc diem"
    assert (g.stats[1]["score"], g.stats[1]["kills"]) == (50, 1)
    z2b = _spawn(g, 0.3, 3.0, 2)
    hx, hy = _head_center(z2b)
    g.apply_shots([_shot(0, hx, hy)], 1.2)
    assert g.stats[0]["score"] == 150 and g.stats[0]["kills"] == 1, "2 mau: dau 1 phat = 100, bang tong 2 than"
    z1 = _spawn(g, -0.3, 3.0, 1)
    hx, hy = _head_center(z1)
    g.apply_shots([_shot(1, hx, hy)], 1.3)
    assert g.stats[1]["score"] == 100, "1 mau: dau hay than deu 50 (khong cong them)"
    assert g.team_kills == 3 and g.level == 1
    for i in range(5):
        zz = _spawn(g, 0.0, 3.0, 1)
        g.apply_shots([_shot(0, *_body_center(zz))], 2.0 + i)
    assert g.team_kills == 8 and g.level == 2
    passed("7. diem theo sat thuong thuc, mang ha rieng, 8 mang len level")

    # ---- 8. cung khung: ha zombie roi moi chạm day -> khong tru mau; lot qua day tru dung 1 lan ----
    g = Game(seed=3)
    g.spawn_timer = 99
    zb = _spawn(g, 0.0, Z_NEAR + 0.001, 1)
    zb.vz = 5.0
    g.apply_shots([_shot(0, *_body_center(zb))], 1.0)
    g.update(0.1, 1.0)
    assert g.lives == TEAM_LIVES and g.stats[0]["kills"] == 1
    zb2 = _spawn(g, 0.0, Z_NEAR + 0.001, 1)
    zb2.vz = 5.0
    g.update(0.1, 1.2)
    g.update(0.1, 1.3)
    assert g.lives == TEAM_LIVES - 1, "lot qua day chi tru mau 1 lan"
    passed("8. ha truoc roi moi tinh chạm day; chạm day chi tru 1 lan")

    # ---- 9. toc do / nhip sinh tinh theo thoi gian, khong theo FPS ----
    def sim(fps, secs=20):
        g = Game(seed=5)
        g.lives = 10 ** 6
        now = 0.0
        for _ in range(int(secs * fps)):
            now += 1 / fps
            g.update(1 / fps, now)
        return g
    g30, g60 = sim(30), sim(60)
    assert abs(g30.spawned - g60.spawned) <= 1, (g30.spawned, g60.spawned)
    za, zb = Zombie(1, random.Random(9)), Zombie(1, random.Random(9))
    for _ in range(30):
        za.z -= za.vz / 30
    for _ in range(60):
        zb.z -= zb.vz / 60
    assert abs(za.z - zb.z) < 1e-9
    passed(f"9. dt-doc-lap: spawn {g30.spawned} (30fps) vs {g60.spawned} (60fps)")

    print(f"\n{ok_count}/9 test dat")


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        run_selftests()
    else:
        main()
