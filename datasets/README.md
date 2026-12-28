# Dữ liệu

`python -m app.seed_demo` ghi dữ liệu demo vào SQLite theo `PHYSIOLENS_SQLITE_PATH`. Tệp SQLite được tạo cục bộ hoặc trên volume Docker. Lệnh và tùy chọn có trong [README](../README.md).

- Mã hồ sơ có tiền tố `DEMO-P3-V1-` và tên hiển thị dạng `Demo Improving 001`. Tuổi và bên đo là giá trị giả lập. Dữ liệu không được dùng làm bằng chứng lâm sàng hay dữ liệu đánh giá mô hình.
- Phiên lịch sử phân bố trong 28 ngày trước ngày tham chiếu UTC. Mặc định dùng mốc cố định `2026-12-28` để giữ cùng mã lô khi chạy vào các ngày khác nhau. Seed từ chối ngày tham chiếu sau ngày UTC hiện tại trước khi ghi SQLite. Các lô tạo theo mặc định cũ `2027-01-04` vẫn được giữ nguyên. Ba kịch bản dùng biên độ tăng dần, gần ổn định hoặc dao động theo lượt tập. Phiên dài 12, 16 hoặc 20 giây và lấy mẫu mỗi 200 ms, bao gồm cả hai đầu mút.
- Góc theo chu kỳ mô phỏng 4 giây, với hướng ban đầu đảo nhau giữa gập và duỗi. Số lần lặp là số chu kỳ mô phỏng đã trôi qua tại mẫu hợp lệ gần nhất. Mẫu lỗi giữ số đếm trước đó và mang góc null, ROM null cùng lý do lỗi. ROM tức thời chỉ cập nhật theo cực trị của góc hợp lệ.
- Seed ghi cả lô trong một giao dịch SQLite. Cấu hình giống nhau nhận cùng mã lô và dùng lại bản ghi. Seed kiểm tra khóa phiên và số mẫu khi gặp lô đã có. Nếu lô thiếu hoặc mã động tác xung đột, seed báo lỗi để người dùng kiểm tra. Seed không có lệnh reset và giữ cả các phiên được thêm riêng vào hồ sơ demo.
- ID số nguyên phụ thuộc vào dữ liệu sẵn có trong SQLite. So sánh các lần sinh theo mã hồ sơ, động tác, thời gian và số liệu mô phỏng.
