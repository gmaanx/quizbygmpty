# Web ôn thi trắc nghiệm

## Mở ngay trên máy

Giải nén cả thư mục rồi nhấp đúp vào **TracNghiem.html** để mở bằng Chrome, Edge hoặc Firefox. Bạn có thể làm bài ngay cả khi không có mạng.

Bấm **Nhập đề** để chọn tệp **Mau-de.csv**, nhập tệp của bạn hoặc dán bảng từ Excel. Để đổi đề, bấm tên đề ở góc trên bên trái.

Mỗi câu tương ứng với một hàng. Dùng các cột theo mẫu sau.

| Câu hỏi | A | B | C | D | Đáp án đúng | Giải thích | Hình ảnh |
|---|---|---|---|---|---|---|---|
| 2 + 3 = ? | 3 | 4 | 5 | 6 | C | Cộng 2 với 3 được 5. | |

Lưu bảng ở dạng CSV UTF-8 để giữ dấu tiếng Việt. Cột đáp án đúng nhận A, B, C hoặc D. Có thể để trống phần giải thích và hình ảnh (nhận URL ảnh, data URI hoặc đường dẫn tệp ảnh cục bộ).

Dùng phím A, B, C, D để chọn đáp án. Dùng phím mũi tên trái và phải để chuyển câu.

Đề đã nhập và tiến độ được lưu trong **IndexedDB** của trình duyệt (tự chuyển dữ liệu từ `localStorage` cũ). Bản tải về và trang trực tuyến lưu riêng. Hãy giữ bản CSV gốc.

## Chia sẻ qua mã ID & QR (Mobile / Web)

Khi chạy trên web (Vercel hoặc máy chủ phát triển cục bộ), mỗi bộ đề có thể bấm **Chia sẻ** để tạo:

- **Mã ID 6 ký tự** (tự bỏ các ký tự dễ nhầm `0, O, 1, I`)
- **Mã QR** (tải được ảnh PNG 512×512) và liên kết `/?id=XXXXXX` tự mở khóa
- **Thời hạn tự xóa**: mặc định **7 ngày**, tùy chọn **1 / 3 / 7 / 14 / 30 ngày** (tự hết hạn trên Redis bằng TTL, có thể bấm **Hủy mã ngay** bất cứ lúc nào)

**Lưu ý về hình ảnh khi chia sẻ từ máy tính sang điện thoại:** Trình duyệt web không đọc được đường dẫn ổ đĩa (`D:\...`). Khi nhập CSV (hoặc ngay trong hộp thoại **Chia sẻ**), chọn kèm **tệp ảnh** hoặc **thư mục `images`** — web sẽ tự khớp theo tên tệp, nén WebP/JPEG và khử trùng lặp những câu dùng chung một hình (giới hạn tổng 3,8 MB mỗi mã).

Trên điện thoại, bạn có thể bấm **Mở bằng mã ID**, quét QR, vuốt ngang trái/phải để chuyển câu, và dùng tính năng **Thêm vào màn hình chính** của trình duyệt (PWA).

## Chạy cục bộ đầy đủ (gồm API chia sẻ)

Yêu cầu Node.js 22 trở lên:

```sh
npm install
npm run dev
```

Mở [trang chạy trên máy](http://127.0.0.1:8000/). Nếu chưa có tệp `.env.local`, server tự dùng bộ nhớ tạm trong RAM để thử tạo/mở/hủy mã (mã sẽ mất khi tắt server). Nếu muốn test với Upstash Redis thật, sao chép `.env.example` thành `.env.local` và điền thông tin kết nối.

## Deploy lên Vercel (kèm Upstash Redis)

1. Import repository lên **Vercel** (cấu hình trong `vercel.json` đã trỏ sẵn `outputDirectory: "dist"` và thư mục `api/`).
2. Trong tab **Storage** (hoặc **Marketplace**) của project Vercel, gắn **Upstash Redis** (gói miễn phí) — Vercel sẽ tự nạp `UPSTASH_REDIS_REST_URL` và `UPSTASH_REDIS_REST_TOKEN` (cũng tương thích `KV_REST_API_URL` / `KV_REST_API_TOKEN`).
3. Bấm **Redeploy** để kích hoạt API chia sẻ có TTL tự hết hạn.

## Chỉnh mã nguồn

Các tệp giao diện nằm trong thư mục **dist**, còn API serverless nằm trong **api**.

| Tệp | Nội dung |
|---|---|
| `dist/index.html` | Cấu trúc trang và thẻ meta PWA |
| `dist/style.css` | Màu sắc, kích thước, bố cục mobile/desktop và hiệu ứng |
| `dist/app.js` | Giao diện, quản lý đề, đính kèm ảnh, chia sẻ QR và mở khóa ID |
| `dist/quiz.js` | Câu hỏi mẫu, đọc CSV và chấm điểm |
| `dist/storage.js` | Lưu trữ IndexedDB kèm chuyển dữ liệu từ `localStorage` |
| `dist/icons.js` | Biểu tượng SVG cho các nút |
| `dist/manifest.webmanifest` | Cấu hình ứng dụng web (PWA) |
| `dist/sw.js` | Service worker lưu cache tài nguyên tĩnh (network-first) |
| `api/decks/index.js` | API kiểm tra cấu hình và tạo mã ID + QR có TTL |
| `api/decks/[id].js` | API mở khóa đề theo mã ID và hủy mã bằng `x-manage-token` |
| `api/_lib/store.js` | Validate dữ liệu, tạo QR matrix, Upstash Redis & memory store |

## Tạo lại bản dùng ngoại tuyến

Sau khi sửa mã nguồn, chạy tại thư mục chứa **package.json**:

```sh
npm test
npm run offline
```

Lệnh `npm run offline` tạo lại **TracNghiem.html** và **Mau-de.csv** (gộp sẵn HTML/CSS/JS/font thành 1 tệp, vẫn chạy ngoại tuyến hoàn toàn và đọc được đường dẫn ảnh `D:\...`).
