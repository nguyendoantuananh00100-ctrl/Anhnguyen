# Gói bàn giao: game phòng thủ quái trên điện thoại + "Tranh Sống"

Tài liệu này để một AI khác (ví dụ ChatGPT) đọc và làm tiếp. Chủ dự án nói tiếng Việt, không chuyên lập trình, rất quan tâm chi phí (ưu tiên miễn phí hoặc rẻ). Máy thử chính: Android, Chrome.

## 1. Mục tiêu

Một game trên điện thoại cho người chơi cảm giác căng thẳng khi phòng thủ trước quái kéo tới. Camera sau làm nền, xoay điện thoại để ngắm (con quay hồi chuyển), quái xuất hiện phía trước rồi tiến lại gần. Phong cách: kinh dị hoạt hình vui nhộn cho trẻ em. Quái là thiết kế riêng, không dùng nhân vật của game khác.

Hướng phát triển chủ dự án đang theo: **trẻ vẽ quái lên giấy → chụp lại → AI vẽ lại thành nhân vật kiểu 3D → (sau này) đổi ảnh thành mô hình 3D → quái đó tiến tới trong game.**

## 2. Có gì trong gói

| Đường dẫn | Là gì |
|---|---|
| `index.html` | **Đêm Thạch Ma**: game phòng thủ chính, vẽ bằng Canvas 2D và WebGL 2 cho sinh vật có GLB. Không cần build. |
| `sinh-vat/index.html` | **Tranh Sống**: vẽ/chụp tranh sinh vật, AI nhận dạng, sinh vật sống trong phòng qua camera, đấu trường, nút **🎨 Gemini vẽ lại** và mục **Mô hình 3D cho Đêm Thạch Ma**. |
| `sinh-vat/doodlenet.bin` | Mạng nhận dạng nét vẽ chạy ngay trên máy (DoodleNet, 345 loại, khoảng 2 MB). |
| `sinh-vat/worker.js` | Cloudflare Worker (tuỳ chọn) giữ khoá Gemini bí mật, để chia sẻ link cho người khác mà không lộ khoá. |
| `sinh-vat/HUONG-DAN-AI.md` | Hướng dẫn lấy khoá Gemini, cài Worker, dùng nút 🎨. |
| `anh-mau/` | Tranh gốc Mèo Cốm, ảnh Gemini vẽ lại, mô hình Mèo Cốm `.glb` dựng theo tranh mẫu và ảnh màn hình từ bản 2D. |
| `chung/` | Bộ đọc và hiển thị GLB bằng WebGL 2, cùng kho IndexedDB dùng chung giữa hai game. |

Chạy: đưa thư mục lên một trang HTTPS (đang dùng GitHub Pages). Camera và cảm biến cần HTTPS. Mở `/` để chơi Đêm Thạch Ma, mở `/sinh-vat/` để chơi Tranh Sống. Hai trang cùng một tên miền nên **dùng chung bộ nhớ trình duyệt (localStorage)**. Nhờ vậy Đêm Thạch Ma đọc được bộ sưu tập sinh vật của Tranh Sống (khoá `tranhsong-cre`).

## 3. Đêm Thạch Ma (index.html)

- Phòng thủ cung 120° phía trước. Xoay máy để ngắm. Không có cảm biến thì kéo màn hình.
- 3 "đêm" có cốt truyện và giọng đọc. Mỗi đêm 5 đợt quái, đợt cuối là trùm có điểm yếu. Có chế độ vô tận.
- Quái vẽ bằng mã: Thạch Ma, Tất Nhảy, Hộp Quà Cắn, Mặt Nạ Cười, Bánh Trùng, Trống Lân, Giọt Đường. Trùm: Đại Pudding, Đèn Kéo Quân Ma, Lò Ngưng Trăng.
- Có súng, nạp đạn, vật phẩm, phần thưởng giữa các đợt, đèn pin thật của điện thoại ("Đèn Trăng"), nhiệm vụ dùng màu sắc camera thấy, chơi nhiều người qua mạng (PeerJS), độ khó, nhạc nền tự tổng hợp.
- Khi chơi một mình, khoảng 35% lượt chọn quái thường dùng sinh vật trong bộ sưu tập Tranh Sống, tối đa 6 mẫu và ưu tiên mẫu có GLB. Máu và tốc độ lấy theo chỉ số sinh vật. Mô hình GLB được vẽ theo góc ngắm và khoảng cách thật trong game. Quái dùng hình 2D nếu chưa có mô hình hoặc máy không mở được WebGL 2. Bật hoặc tắt **Quái từ tranh vẽ của bạn** trong Cài đặt. Thay đổi trong trận áp dụng từ đợt quái sau.

## 4. Tranh Sống (sinh-vat/index.html)

Quy trình: chụp hoặc chọn ảnh tranh (hoặc vẽ bằng ngón tay) → tự tách nét khỏi giấy → DoodleNet đoán con gì → sinh vật có tên, tính cách, chỉ số, ngũ hành, chiêu đặc biệt → "bơm phồng" thành khối 3D bằng WebGL → thả vào phòng (thực tế tăng cường qua camera), cho ăn, nói chuyện bằng giọng nói → đấu trường theo lượt (với máy, 2 người cùng máy, qua mạng) → thắng đủ trận thì "tiến hoá" bằng cách vẽ thêm.

Gemini (tuỳ chọn, dán khoá hoặc dùng Worker) đặt tên, tính cách, lời thoại và trò chuyện. **Phần chữ này chạy được bằng khoá miễn phí.**

### Nút 🎨 Gemini vẽ lại (mới)

Ở màn hình sinh vật vừa ra đời có 2 cách:

1. **Miễn phí:** game lưu hoặc chia sẻ tranh kèm câu lệnh sang app Gemini. Người dùng tải ảnh Gemini vẽ về rồi bấm "Chọn ảnh Gemini đã vẽ".
2. **Tự động (trả phí):** game gọi API `generateContent` với mô hình vẽ ảnh. Game tự chọn bản rẻ nhất (Nano Banana 2.1 hoặc Flash-Lite Image), bản Pro để cuối cùng. Nếu một mô hình báo `limit: 0` (không có lượt miễn phí) thì game thử mô hình kế tiếp.

Sau đó game tự xoá nền: loang từ mép ảnh qua vùng gần màu nền và đổi màu từ từ, có tính độ lệch sắc vì nền thường xám trung tính còn thân nhân vật hơi ngả màu. Game cũng bỏ đốm lẻ (như dấu sao Gemini ở góc), cắt sát và lưu WebP ≤ 512 px. Hình mới thay `c.img`, tranh gốc giữ ở `c.imgAlt`, nên đổi qua lại được. Hình Gemini vẽ hiển thị phẳng (`c.flat`), không bơm phồng lần nữa.

Câu lệnh dùng (đã thử trong app Gemini, kết quả giữ đúng nét vẽ):

> Turn this hand-drawn creature into a cute 3D game character, like a stylized Pixar/clay toy figure. Keep the exact same design as the drawing: same body shape and proportions, same colors, same number of eyes, legs, arms, ears, horns, wings and tail, same face expression, and keep the hand-drawn outline strokes as colored lines on the figure. Do not add clothes, accessories or extra body parts. Show the full body in a 3/4 front view, facing the camera, centered and filling most of the frame. Plain pure white background, soft even studio lighting, no shadow on the floor, no text, no other objects.

## 5. Kết luận chi phí đã tìm (tháng 12/2026)

- **Gemini API, phần chữ:** có gói miễn phí (giới hạn lượt mỗi phút, mỗi ngày).
- **Gemini API, vẽ ảnh:** bảng giá chính thức ghi gói miễn phí "Not available" cho mọi mô hình vẽ ảnh. Rẻ nhất khoảng **0,034 USD/ảnh 1K** (Nano Banana 2.1, Flash-Lite Image). Nano Banana 2 khoảng 0,067 USD. Bản Pro khoảng 0,134 USD. Khoá phải bật thanh toán. Imagen 4 Fast khoảng 0,02 USD nhưng chỉ vẽ từ chữ, không nhận tranh mẫu.
- **Vẽ trong app Gemini hoặc AI Studio:** miễn phí (có giới hạn). Đây là lý do game có "cách miễn phí".
- **ChatGPT Plus:** không kèm quyền dùng API. API OpenAI tính tiền riêng.
- **Ảnh → mô hình 3D (bước sau):**
  - TRELLIS trên fal.ai khoảng **0,02 USD/con** (rẻ nhất khi gọi bằng API).
  - Tripo (tripo3d.ai): miễn phí 200 lượt mỗi tháng, tải được 15 file mỗi tháng.
  - Meshy (meshy.ai): miễn phí 100 lượt mỗi tháng, tải được 10 file. Phải chọn **Meshy 6 Lite**, bản mới hơn đòi trả tiền mới cho tải.
  - Hunyuan3D trên Hugging Face: miễn phí vài lượt mỗi ngày nếu có tài khoản, hết lượt thì đòi trả phí.

## 6. Việc còn dở / gợi ý làm tiếp

1. **Tạo GLB từ ảnh.** Bản hiện tại đã nhập và hiển thị tệp GLB trong Đêm Thạch Ma. Bước tạo GLB từ ảnh vẫn thực hiện bằng công cụ bên ngoài. Xem cách thử mẫu Mèo Cốm và nhập mô hình trong README.
2. Đo độ mượt khi có nhiều mô hình trên Chrome Android. Mô hình tĩnh di chuyển và nhún theo game, chưa chạy hoạt ảnh khung xương.
3. Quái từ tranh hiện chỉ có khi chơi một mình. Người chơi qua mạng không có ảnh của chủ phòng (cần gửi ảnh qua PeerJS).
4. Chưa thử nút 🎨 với khoá Gemini thật (mới thử với Gemini giả lập và ảnh mẫu thật).
5. Xoá nền đôi khi giữ lại một ít bóng dưới chân. Có thể cho người dùng chạm để xoá như màn "Tách nét vẽ".
6. Bộ nhớ trình duyệt có giới hạn khoảng 5 MB. Ảnh lưu dạng data URL, nhiều sinh vật sẽ đầy (game tự xoá tranh cũ nhất). Có thể chuyển sang IndexedDB.

## 7. Lưu ý an toàn

- **Không** nhúng khoá API vào mã công khai. Khoá chỉ lưu trong trình duyệt của người dùng, hoặc nằm trong Worker dưới dạng biến bí mật.
- Ở gói miễn phí, Google có thể dùng dữ liệu gửi lên để cải thiện dịch vụ. Game chỉ gửi hình sinh vật đã cắt, không gửi ảnh phòng.
