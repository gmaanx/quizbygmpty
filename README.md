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

Đề đã nhập và tiến độ nằm trong trình duyệt. Bản tải về và trang trực tuyến lưu riêng. Khi mở trực tiếp tệp HTML, khả năng lưu phụ thuộc vào trình duyệt và đường dẫn tệp. Hãy giữ bản CSV gốc.

## Chỉnh mã nguồn

Mở thư mục vừa giải nén bằng VS Code. Các tệp nằm trong thư mục **dist**.

| Tệp | Nội dung |
|---|---|
| index.html | Cấu trúc trang |
| style.css | Màu sắc, kích thước, bố cục và hiệu ứng |
| app.js | Giao diện, chọn đáp án, tự đổi số cột, quản lý đề và tiến độ |
| quiz.js | Câu hỏi mẫu, đọc CSV và chấm điểm |
| icons.js | Biểu tượng cho các nút |
| fonts | Phông chữ Manrope và giấy phép |

Để xem thay đổi, mở **dist/index.html** bằng Live Server trong VS Code. Bạn cũng có thể chạy lệnh sau trong thư mục gốc nếu đã cài Python trên Windows.

```powershell
py -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Mở [trang chạy trên máy](http://127.0.0.1:8000/) trong trình duyệt. Mã nguồn chia thành các mô-đun JavaScript nên cần máy chủ cục bộ khi xem tệp **dist/index.html**.

## Tạo lại bản dùng ngoại tuyến

Sau khi sửa mã nguồn, dùng Node.js 22 trở lên và chạy các lệnh sau tại thư mục chứa **package.json**. Không cần cài gói phụ thuộc.

```sh
node --test tests/quiz.test.mjs
node build-offline.mjs
```

Lệnh thứ hai tạo lại **TracNghiem.html** và **Mau-de.csv**. Hãy lưu đề tự soạn dưới tên khác để tránh ghi đè.

Để tự đưa web lên dịch vụ lưu trữ trang tĩnh, dùng toàn bộ nội dung thư mục **dist**. Thay đổi trên máy sẽ không tự cập nhật trang trực tuyến.
