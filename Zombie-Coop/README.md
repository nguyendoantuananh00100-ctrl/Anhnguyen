# Zombie Co-op: bắn zombie bằng tay qua webcam (tóm tắt toàn bộ)

Cập nhật: 09/12/2026. Thư mục này gom mọi thứ đã làm trong cuộc trò chuyện "Logic bắn zombie tương tác tay".

## 0. Tóm tắt 10 dòng (dán sang tab/chat khác)

- Cảm hứng: video TikTok của "Ryan" (#python #computervision #mediapipe) điều khiển game bằng tay qua webcam.
- Công nghệ: **MediaPipe Hands** lấy 21 điểm mốc mỗi bàn tay; Python dùng OpenCV, bản web dùng MediaPipe Tasks Vision (JavaScript) trong trình duyệt.
- Game: bắn zombie, **2 người chơi hợp tác trên 1 webcam**, mỗi người 1 tay. P1 nửa trái, P2 nửa phải của ảnh đã lật gương.
- Ngắm bằng ngón trỏ. **Bản web bắn bằng cách giật tay lên rồi hạ xuống** (như súng giật). Bản Python cũ bắn bằng cách chạm ngón cái vào ngón giữa.
- Điểm khó nhất là tâm ngắm bị kéo lệch đúng lúc bắn. Cách xử lý (bản web): chỉ bắn khi tay đã giữ yên, và lấy điểm ngắm **trước cú giật**, rồi giữ nguyên tâm trong lúc giật.
- Hợp tác: 7 máu chung, nhịp sinh zombie 1,6 lần, 8 lần hạ của cả đội thì lên cấp. Điểm = 50 x sát thương thực gây. Trúng đầu gây 2 sát thương.
- Mất dấu tay thì khóa súng; tìm lại tay phải giữ yên một lúc mới bắn được. Không đổi chủ tay khi tay vừa qua giữa khung.
- Bản web là **1 file `index.html`**, đưa lên GitHub Pages (repo public) là chơi được trên điện thoại xoay ngang.
- Đã test: 8 test logic (Node), 1 test trình duyệt với camera giả và tay giả, kiểm tra gói MediaPipe 0.10.14. **Chưa thử với webcam thật và mô hình tay thật** (sandbox chặn link tải).
- Việc tiếp theo: chơi thật, bật Debug để chỉnh ngưỡng giật; sau đó mới tính nạp đạn, boss, đối kháng, chơi 2 máy.

## 1. Cấu trúc thư mục

| Đường dẫn | Là gì |
|---|---|
| `web/index.html` | **Bản chơi cuối**: 1 file, đưa thẳng lên GitHub Pages |
| `web/game.js` | Toàn bộ logic thuần (không camera, không giao diện), chạy được trong Node |
| `web/app.js` | Camera, MediaPipe, vẽ canvas, nút bấm |
| `web/index.src.html` | Khung HTML/CSS; `build.py` ghép `game.js` + `app.js` vào đây để ra `index.html` |
| `web/build.py` | Chạy `python3 build.py` sau khi sửa `game.js` hoặc `app.js` |
| `web/selftest.mjs` | 8 test logic: `node selftest.mjs` |
| `tests/browser_test.py` | Test trong Chrome headless (camera giả, tay giả có kịch bản). Cần playwright |
| `tests/mp_api_check.py` | Kiểm tra gói MediaPipe 0.10.14 nạp được và nhận đúng các tùy chọn |
| `python/zombie_coop.py` | Bản Python/OpenCV (động tác bắn cũ: chạm ngón cái, **chưa đổi sang giật tay**). Có `--selftest` |

## 2. Luật chơi và thông số (mốc thử, chưa cân bằng)

- 1 tay mỗi người, 2 người, hợp tác. Máu chung **7**. Nhịp sinh zombie **x1,6**. **8** lần hạ của cả đội thì lên cấp.
- Zombie đi theo trục sâu z với **tốc độ hằng theo thời gian** (không phụ thuộc FPS), chiếu phối cảnh nên tự nhanh dần khi áp sát. Chạm đáy thì trừ 1 máu (đúng 1 lần).
- Từ cấp 2 có zombie **2 máu** (đội mũ sắt xám). Trúng đầu gây 2 sát thương, trúng thân gây 1.
- **Điểm = 50 x sát thương thực gây** (phần thừa không tính), cho người bắn trúng. Zombie 2 máu luôn đủ 100 điểm dù trúng đầu một lần hay thân hai lần: trúng đầu chỉ tiết kiệm một phát. **Lượt hạ ghi riêng cho người kết liễu.**
- Thứ tự trong mỗi khung: xử lý bắn trước, rồi cập nhật chuyển động, rồi xét chạm đáy. Zombie vừa bị hạ trong khung đó không bị trừ máu.
- Hai phát cùng khung trúng một zombie: **luân phiên ưu tiên theo lần tranh** (không theo khung hình). Nếu zombie đã chết vì phát trước, phát sau tính là trễ, không chuyển sang con phía sau.

## 3. Logic then chốt

### 3.1 Gán tay cho người chơi (`assignHands`)
- Lần đầu: theo vị trí cổ tay, nửa trái là P1, nửa phải là P2, có **vùng đệm giữa khung** (không gán ở đó). Cần thấy đúng bên 3 khung liên tiếp.
- Sau khi gán: **bám tay theo vị trí qua các khung**, tay qua giữa khung không đổi chủ.
- Hai tay chồng lên nhau hoặc không chắc tay nào của ai: **khóa cả hai** (tâm đứng yên, không bắn). Khi tách ra rõ ràng thì nhận lại theo vị trí cũ, và phải qua bước mở khóa.
- Mất tay quá 0,7 giây thì xóa neo và gán lại theo bên.
- Giới hạn đã biết: nếu hai tay đổi chỗ hẳn cho nhau lúc chồng, hệ thống không thể biết tay nào của ai; sau 0,7 giây nó gán lại theo bên trái/phải.

### 3.2 Động tác bắn
- **Bản web (hiện hành): giật tay.** Mẫu: giữ yên ngắm ≥ 0,25 s, rồi đầu ngón nhấc lên nhanh (0,4 đến 1,5 độ dài bàn tay) và hạ xuống lại. Nhấc lên quá nhiều, đi ngang, hoặc không hạ xuống lại thì coi là kéo ngắm, không bắn. Phát bắn tính **tại điểm ngắm trước cú giật**, và tâm giữ nguyên trong lúc giật (chỉ rung hình tâm lên để tạo cảm giác giật). Hệ quả: bắn trễ khoảng 0,15 đến 0,2 s (vì phải thấy tay hạ xuống), tốc độ tối đa khoảng 2 phát/giây.
- **Bản Python: chạm ngón.** Ngón cái chạm ngón giữa là bóp cò; tâm đóng băng khi ngón cái bắt đầu khép, lùi lại 2 khung.
- Cả hai: mất dấu hoặc chồng tay thì khóa; tìm lại tay thì phải yên (web) hoặc nhả rồi chạm (Python) mới bắn được. Chạm/giật trong lúc đang nghỉ giữa hai phát thì bỏ qua, không nổ muộn.
- Mọi khoảng cách đo theo **độ dài bàn tay** (cổ tay đến khớp ngón giữa) nên không phụ thuộc đứng gần hay xa camera.

### 3.3 Chế độ Test lệch tâm
Giữ yên ngón trỏ ở điểm trắng, giật tay lên nhiều lần. Màn hình hiện: phát bắn cách điểm trắng bao nhiêu px, và cú giật đã kéo đầu ngón đi bao nhiêu px (đó là mức lệch sẽ xảy ra nếu không chốt điểm ngắm trước).

## 4. Chạy và đưa lên GitHub Pages

1. Tạo repo **public** trên GitHub, upload `web/index.html`.
2. Settings, Pages, chọn nhánh `main`, thư mục gốc, lưu. Sau khoảng 1 phút có link `tenban.github.io/ten-repo`.
3. Mở link trên điện thoại, **xoay ngang**, bấm Bắt đầu, cho phép camera (cần HTTPS; `localhost` cũng được).
4. Nếu báo không tải được mô hình tay: tải `hand_landmarker.task` từ trang MediaPipe và upload cạnh `index.html` (trang thử file này đầu tiên, sau đó mới thử link Hugging Face rồi link Google).

Chạy thử tại máy: `cd web && python3 -m http.server 8000`, mở `http://localhost:8000/index.html`.
Phím: R chơi lại, T test lệch tâm, D debug (hiện trạng thái và **biên độ dọc của tay**, dùng để chỉnh ngưỡng giật).

Không chạy được trong khung xem trang (artifact) của Claude: khung đó chặn camera và chặn tải dữ liệu từ host khác.

## 5. Kết quả kiểm tra

- `node selftest.mjs`: **8/8 đạt**. Gồm: giật thì bắn đúng 1 phát tại điểm ngắm trước cú giật (cú giật kéo ngón 53 px, tâm bắn lệch 0 px); không bắn nhầm khi kéo ngắm, đi ngang hoặc chéo, nhấc quá mạnh, rung tay, nhấc rồi giữ nguyên, tay đang trôi; mất dấu rồi tìm lại; **kịch bản chính** (2 người sát giữa khung, 1 người mất tay rồi đưa lại: không đổi chủ tâm, không nổ nhầm, người kia vẫn chơi bình thường; chồng tay; mất tay lâu rồi nhận lại); tranh mục tiêu luân phiên; điểm; hạ trước rồi mới tính chạm đáy; độc lập với FPS.
- Đã **phá thử có chủ ý** các ngưỡng quan trọng (đổi giá trị rồi xem test có thất bại không). Phát hiện 2 lỗ hổng trong test và 1 lỗi logic thật (đoạn hạ xuống sau cú nhấc quá mạnh bị nhận nhầm là cú giật nhỏ); đã sửa và thêm test.
- Test trình duyệt (Chrome headless, camera giả, tay giả có kịch bản): cả 2 người bắn trúng và hạ zombie, 60 FPS, không lỗi JS. Test này bắt được một lỗi thật: menu bắt đầu không biến mất sau khi bấm (CSS đè thuộc tính `hidden`); đã sửa.
- Gói MediaPipe 0.10.14: nạp được, `FilesetResolver` và `HandLandmarker.createFromOptions` có mặt, nhận đúng tên tùy chọn.

## 6. Chưa kiểm chứng và rủi ro

- **Chưa thử với webcam thật và mô hình tay thật** (sandbox chặn link tải mô hình và CDN). Đây là việc đầu tiên cần xác nhận.
- Các ngưỡng giật (`KICK_RISE` 0,40, `KICK_MAX` 1,50, `STILL_WIN` 0,25 s...) là phỏng đoán. Bật Debug khi chơi thật để xem biên độ dọc của tay rồi chỉnh trong `web/game.js` (sau đó chạy `python3 build.py`).
- Bản Python: ngưỡng ratio `FREEZE_T` 0,70, `FIRE_T` 0,32, `RELEASE_T` 0,80 cũng là phỏng đoán.
- Camera điện thoại/laptop thường có góc hẹp: 2 người phải đứng sát nhau; tay chồng hoặc ở xa thì nhận diện kém. Độ trễ khác so với Python.
- Link tải mô hình: tài liệu Google hiện chỉ ra link Hugging Face; link cũ `storage.googleapis.com` chưa xác minh được từ sandbox. Code thử cả ba nguồn theo thứ tự.
- Bản web dùng MediaPipe 0.10.14 ghim cố định từ jsdelivr. Bản npm mới nhất là 1.3.0 nhưng chưa thử.

## 7. Việc có thể làm tiếp (đã bàn, chưa làm)

- Chơi thử thật, chỉnh ngưỡng. Test trọng tâm: 2 người ngắm sát giữa khung, 1 người mất tay rồi đưa lại.
- Nạp đạn bằng tay còn lại, boss, vật phẩm hồi máu.
- Chế độ đối kháng (mỗi người một thanh máu) chỉ nên làm sau khi hợp tác ổn.
- Chơi từ 2 máy khác nhau cần thêm phần mạng.
- Đồng bộ bản Python sang động tác giật tay (hiện chỉ bản web dùng giật tay).
- Tối ưu cho kính VR điện thoại (chia đôi màn hình kiểu Cardboard): chưa làm, cần xác nhận có muốn không.
