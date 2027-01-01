# Thiết kế cơ sở dữ liệu giai đoạn 2

| Bảng | Nội dung và ràng buộc |
|---|---|
| `patients` | Hồ sơ giả lập, mã `patient_code` duy nhất, tên hiển thị, tuổi tùy chọn, bên bị ảnh hưởng và thời điểm tạo/cập nhật. SQLite bắt buộc `is_synthetic=true`. |
| `exercises` | Danh mục động tác với mã `exercise_code` duy nhất, tên, khớp, kiểu chuyển động, mô tả tùy chọn và thời điểm tạo. API nhận gập/duỗi khuỷu và gấp/dạng vai, là các động tác có ngưỡng trong `clinical_rules.py`. |
| `rehabilitation_sessions` | Khóa ngoại có chỉ mục tới bệnh nhân và động tác. Lưu bên đo, nguồn đo, thời điểm bắt đầu/kết thúc, trạng thái, cờ giả lập và số liệu tổng kết. |
| `exercise_plans` | Đơn bài tập tại nhà: bệnh nhân, động tác, bên, góc đích, giới hạn an toàn, số lần mỗi buổi, số buổi mỗi tuần, tổng số buổi, token của link, hạn dùng và thời điểm dừng. Giá trị kê không sửa được. `rehabilitation_sessions.plan_id` trỏ tới đơn và chỉ có ở phiên tập tại nhà (phiên bản schema 2). |
| `measurements` | Khóa ngoại tới phiên. Lưu thời gian tính từ đầu phiên, góc, ROM do nguồn báo cáo, số lần lặp tích lũy, tính hợp lệ, lý do lỗi, cờ giả lập và thời điểm tạo. Chỉ mục theo `(session_id, timestamp_ms)` phục vụ lịch sử. |
| `safety_events` | Sự kiện dừng khẩn: `pain`, `limit_exceeded`, `user_stop`, kèm góc và thời điểm. Mỗi loại tối đa một lần trong một phiên. |
| `doctor_reviews` | Quyết định của bác sĩ, giá trị bản nháp và kết luận. Trigger SQLite chặn sửa và xóa. |

Các bảng dùng khóa chính số nguyên. Một bệnh nhân và một động tác có thể có nhiều phiên. Một phiên có thể có nhiều phép đo. Lịch sử phép đo sắp theo `timestamp_ms` rồi đến ID nếu trùng thời điểm.

## Nguồn dữ liệu

- Hồ sơ bệnh nhân luôn giả lập. Chỉ dùng thông tin demo trong tên hiển thị.
- Mỗi phiên có một nguồn đo. `mock` đặt `is_synthetic=true`, còn `camera` đặt `is_synthetic=false`. API tính cờ phiên từ nguồn đo và kiểm tra mọi phép đo khớp cờ phiên.
- API lưu số liệu đã được tính. Việc lưu video nằm ngoài phạm vi API.

## Vòng đời và tổng kết

- Phiên bắt đầu ở trạng thái `in_progress`. Chỉ phiên đang chạy có thể nhận phép đo và hoàn tất. Schema hỗ trợ đọc trạng thái `cancelled`. Giai đoạn 2 cung cấp endpoint chuyển sang `completed`.
- `started_at` và `ended_at` mặc định dùng giờ máy chủ. Có thể gửi thời gian ISO 8601 có múi giờ, kể cả khi nhập phiên giả lập trong quá khứ. Backend chuẩn hóa trước khi ghi SQLite và API trả UTC với hậu tố `Z`. Khi hoàn tất, thời điểm kết thúc phải từ thời điểm bắt đầu trở đi và `timestamp_ms` lớn nhất của tất cả phép đo phải nằm trong thời lượng phiên.
- Giá trị góc và ROM dạng số phải hữu hạn và từ 0 đến 180 độ. Phép đo hợp lệ cần góc và có `invalid_reason=null`. Khi ghi phép đo lỗi, API yêu cầu lý do và `angle_deg=null` (có thể bỏ trường góc). Khi đọc phép đo lỗi đã lưu trước đây, API trả `angle_deg=null` và giữ nguyên dữ liệu SQLite.
- Khi hoàn tất, tổng kết lấy góc nhỏ nhất, góc lớn nhất và số lần lặp tích lũy lớn nhất trong các phép đo hợp lệ. ROM bằng góc lớn nhất trừ góc nhỏ nhất. Một góc hợp lệ cho ROM bằng 0. Khi không có góc hợp lệ, góc nhỏ nhất, góc lớn nhất và ROM đều là `null`, số lần lặp là 0.
- Backend bỏ qua ROM tức thời của nguồn và mọi phép đo lỗi khi tổng kết. SQLite tuần tự hóa việc ghi phép đo và hoàn tất phiên trong các giao dịch ghi.

## Đánh giá và duyệt

Khi hoàn tất phiên, backend tạo **bản nháp** theo `app/services/clinical_rules.py`. Xem [luật nghiệp vụ](clinical-rules.md). ROM bỏ qua các mẫu có bù trừ. `pain_reported` và `compensation_detected` bằng `null` nghĩa là chưa ghi nhận, không phải "không có". Giá trị bản nháp không đổi khi bác sĩ sửa kết luận.

## Khởi tạo

FastAPI chạy `Base.metadata.create_all()` khi khởi động và bật khóa ngoại trên mỗi kết nối SQLite. Cách khởi tạo này bổ sung bảng còn thiếu và giữ dữ liệu hiện có. `app/database/schema.py` nâng cấp tệp cũ theo `PRAGMA user_version`. Phiên bản 1 thêm các cột đánh giá và tính bản nháp cho những phiên đã hoàn tất, không đổi số đo đã lưu. Docker lưu tệp tại `/data/physiolens.sqlite3` trên volume `sqlite-data`.

## Nâng cấp SQLite ở Phase 6

Schema v2 bổ sung `exercise_plans` và khóa ngoại nullable `rehabilitation_sessions.plan_id`, có chỉ mục tra cứu. Phiên của Phase 5B và dữ liệu cũ giữ `plan_id=null`. Backend và seed dùng chung bước khởi tạo dưới khóa SQLite. Từ v0, hệ thống bổ sung cột chất lượng và đánh giá phiên đã hoàn tất từ mẫu đã lưu, rồi nâng lên v2. Từ v1, hệ thống chỉ bổ sung cấu trúc phục vụ đơn. File có `user_version` mới hơn phiên bản hỗ trợ bị từ chối trước khi có thay đổi schema.

Sao lưu bằng SQLite Backup API khi hệ thống hoạt động. Thử phục hồi vào một tệp riêng, chạy `PRAGMA quick_check` và `PRAGMA foreign_key_check`, rồi xác minh số hồ sơ, phiên và mẫu trước khi chuyển đường dẫn ứng dụng. Giữ bản sao cục bộ trong nơi có quyền phù hợp. Khi quay về bản chỉ hiểu v1, dùng bản sao v1 để tránh mở nhầm tệp đã nâng cấp.
