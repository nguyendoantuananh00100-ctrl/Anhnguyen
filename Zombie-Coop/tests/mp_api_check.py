"""Giai nen goi: npm pack @mediapipe/tasks-vision@0.10.14 && tar xzf *.tgz  (thu muc package/)
Chay: python mp_api_check.py <duong-dan-toi-thu-muc-package>"""
import os, subprocess, sys, time
PKG = sys.argv[1] if len(sys.argv) > 1 else "package"
from playwright.sync_api import sync_playwright
handler = r'''
import sys; PKG = sys.argv[1]
import http.server, socketserver, functools
class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*"); super().end_headers()
socketserver.TCPServer.allow_reuse_address = True
socketserver.TCPServer(("127.0.0.1", 8766), functools.partial(H, directory=PKG)).serve_forever()
'''
srv = subprocess.Popen([sys.executable, "-c", handler, os.path.abspath(PKG)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
try:
    with sync_playwright() as p:
        br = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH") or None, headless=True, args=["--no-sandbox"])
        page = br.new_page(); page.goto("http://127.0.0.1:8766/vision_bundle.mjs")
        out = page.evaluate("""async () => {
          const base = 'http://127.0.0.1:8766';
          const m = await import(base + '/vision_bundle.mjs');
          const r = {exports: ['FilesetResolver','HandLandmarker'].map(k => k + ':' + typeof m[k]),
                     hasCreate: typeof m.HandLandmarker.createFromOptions};
          const fs = await m.FilesetResolver.forVisionTasks(base + '/wasm');
          r.fileset = Object.keys(fs);
          try {
            await m.HandLandmarker.createFromOptions(fs, {baseOptions:{modelAssetBuffer:new Uint8Array(64), delegate:'CPU'},
              runningMode:'VIDEO', numHands:2, minHandDetectionConfidence:0.6, minHandPresenceConfidence:0.6, minTrackingConfidence:0.6});
            r.create = 'ok?!';
          } catch (e) { r.create = String(e.message || e).slice(0, 160); }
          return r;
        }""")
        print(out); br.close()
finally:
    srv.terminate()
