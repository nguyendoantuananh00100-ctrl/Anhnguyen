"""Can: pip install playwright && playwright install chromium (hoac dat CHROME_PATH).
Chay: python tests/browser_test.py
Chay index.html trong Chrome headless voi camera gia + bo nhan dien tay gia (script hoa),
de kiem tra: tai trang, bam Bat dau, vong lap game, ban trung zombie, khong loi JS."""
import json
import os
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, "..", "web")
PORT = 8765
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1",
                        "--directory", WEB], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)

FAKE = r"""
(() => {
  const ZONES = [[0.03, 0.57], [0.43, 0.97]];
  const st = [{ phase: 'idle', t0: 0, tip: [0.3, 0.5] }, { phase: 'idle', t0: 0, tip: [0.7, 0.5] }];
  const PROF = [[0, 0], [0.05, -0.03], [0.10, -0.075], [0.15, -0.06], [0.20, -0.03], [0.25, -0.01], [0.30, 0]];
  const dyAt = t => { for (let i = 1; i < PROF.length; i++) if (t <= PROF[i][0]) {
      const [a, b] = [PROF[i - 1], PROF[i]]; return a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]); } return 0; };
  window.__shotsPlanned = [0, 0];
  function pick(pidx) {
    const zc = window.__zc; if (!zc) return null;
    const alive = zc.game.zombies.filter(z => z.state === 'alive' && z.z < 6);
    const side = alive.filter(z => (z.geom()[0] < 480) === (pidx === 0));
    const list = (side.length ? side : alive).sort((a, b) => a.z - b.z);
    if (!list.length) return null;
    const [x, y, hw, bh] = list[0].geom();
    const [zlo, zhi] = ZONES[pidx];
    return [zlo + (x / 960) * (zhi - zlo), 0.12 + ((y - bh * 0.5) / 540) * 0.76];
  }
  function hand(pidx, now) {
    const s = st[pidx];
    if (s.phase === 'idle') { const t = pick(pidx); if (t) { s.tip = t; s.phase = 'rest'; s.t0 = now; } }
    else if (s.phase === 'rest' && now - s.t0 > 0.7) { s.phase = 'flick'; s.t0 = now; window.__shotsPlanned[pidx]++; }
    else if (s.phase === 'flick' && now - s.t0 > 0.3) { s.phase = 'cool'; s.t0 = now; }
    else if (s.phase === 'cool' && now - s.t0 > 0.6) { s.phase = 'idle'; }
    const dy = s.phase === 'flick' ? dyAt(now - s.t0) : 0;
    const tip = [s.tip[0], s.tip[1] + dy];
    const wx = pidx === 0 ? Math.min(s.tip[0], 0.38) : Math.max(s.tip[0], 0.62);
    const wy = 0.72;
    const pts = [];
    for (let i = 0; i < 21; i++) { const f = i / 21; pts.push({ x: wx + (tip[0] - wx) * f, y: wy + (tip[1] - wy) * f, z: 0 }); }
    pts[0] = { x: wx, y: wy, z: 0 }; pts[9] = { x: wx, y: wy - 0.10, z: 0 };
    pts[6] = { x: tip[0], y: tip[1], z: 0 }; pts[8] = { x: tip[0], y: tip[1], z: 0 };
    return pts.map(p => ({ x: 1 - p.x, y: p.y, z: 0 }));       // anh goc chua lat guong
  }
  window.__fakeLandmarker = { detectForVideo(video, ts) {
    const now = ts / 1000;
    return { landmarks: [hand(0, now), hand(1, now)] };
  } };
})();
"""

errors, logs = [], []
result = {}
try:
    with sync_playwright() as p:
        br = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH") or None, headless=True,
                               args=["--no-sandbox", "--use-fake-device-for-media-stream",
                                     "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"])
        ctx = br.new_context(viewport={"width": 960, "height": 540}, permissions=["camera"])
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: logs.append(f"{m.type}: {m.text}") if m.type in ("error", "warning") else None)
        page.add_init_script(FAKE)
        page.goto(f"http://127.0.0.1:{PORT}/index.html")
        assert page.is_visible("#menu"), "menu phai hien luc dau"
        page.screenshot(path=os.path.join(HERE, "shot_menu.png"))
        page.click("#go")
        page.wait_for_selector("#menu", state="hidden", timeout=15000)
        deadline = time.time() + 40
        while time.time() < deadline:
            s = page.evaluate("(() => { const z = window.__zc; return {shots: z.game.stats.map(s=>s.shots), hits: z.game.stats.map(s=>s.hits),"
                              " kills: z.game.stats.map(s=>s.kills), score: z.game.stats.map(s=>s.score), lives: z.game.lives,"
                              " st: z.players.map(p=>p.status+'/'+p.state+'/'+(p.armed?1:0)), fps: z.ui.fps, nz: z.game.zombies.length}; })()")
            if sum(s["hits"]) >= 3 and sum(s["shots"]) >= 4:
                break
            time.sleep(0.5)
        page.screenshot(path=os.path.join(HERE, "shot_game.png"))
        planned = page.evaluate("window.__shotsPlanned")
        result = dict(final=s, planned=planned)
        page.click("#bTest"); time.sleep(0.5)
        page.click("#bDebug"); time.sleep(0.6)
        page.screenshot(path=os.path.join(HERE, "shot_test_debug.png"))
        br.close()
finally:
    srv.terminate()

print(json.dumps(result, indent=1))
print("pageerrors:", errors)
print("console err/warn:", logs[:8])
assert not errors, "co loi JS"
assert result["final"]["shots"][0] >= 1 and result["final"]["shots"][1] >= 1, "ca 2 nguoi deu phai ban duoc"
assert sum(result["final"]["hits"]) >= 1, "phai ban trung it nhat 1 phat"
print("BROWSER TEST OK")
