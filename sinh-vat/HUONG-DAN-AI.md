# Gắn Gemini miễn phí cho Tranh Sống

Game chạy được ngay mà không cần bước nào ở đây: AI trên máy đã đoán được bức vẽ là con gì (345 loại). Gemini chỉ thêm phần "linh hồn": tên riêng, tính cách, chỉ số và lời thoại hợp với từng bức vẽ.

Có hai cách. Cách 1 nhanh nhất (5 phút) khi chỉ mình bạn chơi. Cách 2 dùng khi muốn gửi link cho bạn bè mà không lộ khóa.

## Cách 1: dán khóa thẳng vào game (chỉ lưu trên máy bạn)

1. Mở https://aistudio.google.com/apikey bằng tài khoản Google.
2. Bấm **Create API key** (Tạo khóa API). Nếu được hỏi chọn dự án, chọn dự án có sẵn hoặc để Google tạo mới.
3. Bấm biểu tượng sao chép để chép khóa (bắt đầu bằng `AIza...`).
4. Mở game, bấm **⚙️ AI & cài đặt**, dán khóa vào ô "Cách 1", bấm **Lưu và kiểm tra**. Thấy ✅ là xong.

Khóa chỉ nằm trong bộ nhớ trình duyệt trên điện thoại của bạn, không nằm trong mã nguồn. Đừng dán khóa lên máy của người khác.

## Cách 2: Cloudflare Worker (để chia sẻ link cho bạn bè)

Worker là một máy chủ nhỏ miễn phí, giữ khóa giúp bạn. Người chơi chỉ cần dán địa chỉ Worker, không thấy khóa.

1. Lấy khóa Gemini như bước 1–3 ở trên.
2. Đăng ký miễn phí tại https://dash.cloudflare.com/sign-up.
3. Vào **Workers & Pages** → **Create** → **Create Worker** → đặt tên, ví dụ `tranh-song` → **Deploy**.
4. Bấm **Edit code**, xóa hết mã mẫu, dán toàn bộ nội dung file [`worker.js`](worker.js) → **Deploy**.
5. Quay lại trang Worker → **Settings** → **Variables and Secrets** → **Add**: chọn loại **Secret**, tên `GEMINI_KEY`, giá trị là khóa của bạn → **Deploy**.
6. Chép địa chỉ Worker (dạng `https://tranh-song.ten-ban.workers.dev`), dán vào ô "Cách 2" trong cài đặt game, bấm **Lưu và kiểm tra**.

## Giới hạn và lưu ý

- Gói miễn phí của Gemini có giới hạn số lượt mỗi phút và mỗi ngày. Khi hết lượt, game báo "Hết lượt miễn phí tạm thời" và vẫn chơi tiếp bằng AI trên máy.
- Ở gói miễn phí, Google có thể dùng dữ liệu gửi lên để cải thiện dịch vụ. Game chỉ gửi hình sinh vật đã cắt ra, không gửi ảnh phòng.
- Game tự chọn bản Gemini Flash mới nhất còn dùng được. Khi máy chủ Gemini quá tải (lỗi 503), game tự thử lại rồi chuyển sang bản Flash khác. Muốn ép một bản cụ thể thì điền ô "Tên mô hình Gemini" trong cài đặt (với Worker: thêm biến `MODEL`).

## Trò chuyện bằng giọng nói và chiêu đặc biệt

- **Chiêu đặc biệt:** khi Gemini xem tranh, nó đặt thêm cho sinh vật một chiêu riêng (tên, biểu tượng, câu hô). Chiêu có một trong bốn hiệu ứng: đòn cực mạnh, gây choáng (đối thủ mất lượt), hồi nhiều máu, hoặc lá chắn chặn trọn đòn kế tiếp. Mỗi trận dùng được 1 lần. Không có Gemini thì game tự đặt chiêu theo chỉ số mạnh nhất. Sinh vật cũ: mở nó ra và bấm ✨ Hỏi Gemini để có chiêu riêng.
- **Nói chuyện:** trong phòng, giữ nút 🎤 rồi nói, thả ra để gửi (hoặc chạm nhanh một lần để nói rảnh tay, chạm lần nữa để gửi). Sinh vật gần giữa màn hình nhất (hoặc con bạn vừa chạm) sẽ trả lời bằng giọng đọc và bong bóng thoại, và có thể làm theo lời bạn: nhảy múa, ngủ, xoay vòng, ngồi, lại đây, ăn bánh…
- Không có Gemini: sinh vật vẫn hiểu các lệnh đơn giản ("nhảy đi", "ngủ đi", "lại đây"…) nếu trình duyệt có nhận giọng nói (Chrome trên Android). Nút ⌨️ để gõ chữ thay cho nói.
- Có Gemini: trên máy không có nhận giọng nói sẵn, game ghi âm ngắn (tối đa 15 giây) và gửi cho Gemini nghe. Mỗi câu nói dùng 1 lượt Gemini miễn phí.
- Nếu dùng Worker: hãy cập nhật lại mã `worker.js` mới để Worker hiểu phần trò chuyện.

## 🎨 Gemini vẽ lại tranh thành nhân vật kiểu 3D

Trong màn hình sinh vật vừa ra đời, bấm **🎨 Gemini vẽ lại kiểu 3D**. Gemini biến bức vẽ thành nhân vật kiểu đồ chơi 3D, giữ nguyên thiết kế. Game tự xoá nền trắng, rồi dùng hình mới trong phòng, đấu trường và làm quái tiến tới trong **Đêm Thạch Ma**. Bấm **🖍️ Dùng tranh gốc** để đổi lại bất cứ lúc nào.

Có hai cách:

- **Miễn phí (nên dùng):** bấm *Lưu tranh* (trên Android sẽ hiện bảng chia sẻ, chọn thẳng app Gemini được), *Chép câu lệnh*, dán vào app Gemini và gửi. Tải ảnh Gemini vẽ về máy rồi bấm *Chọn ảnh Gemini đã vẽ*. Dấu sao Gemini ở góc ảnh được game tự bỏ.
- **Tự động trong game (có tính phí):** cần khóa Gemini đã **bật thanh toán** (Cách 1) hoặc Worker (Cách 2). Vẽ ảnh qua API không có lượt miễn phí: khóa miễn phí sẽ báo "chưa bật thanh toán". Game tự chọn mô hình vẽ ảnh rẻ nhất (Nano Banana 2.1 hoặc Flash-Lite Image, khoảng 0,034 USD, gần 900 đồng mỗi lần vẽ, giá Google công bố tháng 10/2026). Muốn ép một mô hình thì điền ô "Mô hình vẽ ảnh" trong cài đặt (với Worker: biến `IMAGE_MODEL`).
- Nếu dùng Worker: dán lại mã `worker.js` mới để Worker hiểu lệnh vẽ lại.
- Đêm Thạch Ma: bật/tắt "Quái từ tranh vẽ của bạn" trong ⏸ Cài đặt. Chỉ áp dụng khi chơi một mình (bạn chơi cùng qua mạng không có tranh của bạn).
