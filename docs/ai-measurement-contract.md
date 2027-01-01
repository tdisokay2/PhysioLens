# Hợp đồng đo lường với AI Engine

**Bản dự thảo cho Trịnh Gia Huy và Nguyễn Triều Dương.** Giai đoạn 1 ghi lại cấu trúc sự kiện cho adapter trong giai đoạn tích hợp.

```json
{
  "session_id": "SES-001",
  "timestamp_ms": 1500,
  "exercise": "elbow_flexion",
  "side": "right",
  "angle_deg": 92.5,
  "rom_deg": 80.0,
  "repetitions": 3,
  "measurement_valid": true,
  "invalid_reason": null,
  "is_synthetic": true
}
```

- `timestamp_ms` dự kiến là thời gian tính từ lúc bắt đầu phiên, theo mili giây.
- `angle_deg` là `null` khi phép đo thiếu hoặc không hợp lệ. `invalid_reason` mô tả lỗi khi `measurement_valid=false`.
- ROM dựa trên các góc hợp lệ theo quy ước động tác. Cần thống nhất chiều đo góc, cách cập nhật ROM, số lần lặp và mã lỗi trước khi tích hợp.
- Sự kiện mock mang cờ `is_synthetic=true` và phải có nhãn mô phỏng trên giao diện, kể cả khi webcam đang mở.

## Ánh xạ vào API giai đoạn 2

Adapter có thể giữ sự kiện AI ở định dạng dự thảo phía trên. Khi lưu, tạo phiên với bệnh nhân, động tác, bên đo và nguồn đo, rồi liên kết mã phiên của Engine (ví dụ `SES-001`) với ID số nguyên do API trả về. Gửi `POST /api/v1/sessions/{session_id}/measurements` với `timestamp_ms`, `angle_deg`, `rom_deg`, `repetitions`, `measurement_valid`, `invalid_reason` và `is_synthetic`. ID phiên nằm trong URL. `exercise` và `side` thuộc dữ liệu của phiên.

Quy ước để Huy rà soát khi tích hợp:

- `repetitions` là số đếm tích lũy trong một phiên. Backend lấy số đếm lớn nhất trên các phép đo hợp lệ và tính ROM phiên từ góc hợp lệ lớn nhất trừ góc hợp lệ nhỏ nhất.
- Phép đo hợp lệ cần `angle_deg` từ 0 đến 180 và `invalid_reason=null`. Với `measurement_valid=false`, adapter gửi `angle_deg=null` (hoặc bỏ trường này) và một `invalid_reason` có nội dung. API trả HTTP 422 nếu phép đo lỗi có góc dạng số. Khi đọc bản ghi cũ, API trả `angle_deg=null` cho phép đo lỗi. Tổng kết phiên bỏ qua các phép đo lỗi.
- Khi hoàn tất phiên, `timestamp_ms` lớn nhất của mọi phép đo, kể cả phép đo lỗi, phải nhỏ hơn hoặc bằng thời lượng từ `started_at` đến `ended_at`. Nếu vượt thời lượng, API trả HTTP 422 và phiên vẫn đang chạy.
- Chọn `measurement_source=mock` cho dữ liệu mô phỏng và `measurement_source=camera` cho số liệu webcam. Cờ `is_synthetic` của từng phép đo phải khớp nguồn của phiên, độc lập với hồ sơ bệnh nhân giả lập.

## Bàn giao nguồn đo giai đoạn 3

`app.services.mock_measurements.mock_measurements(config)` trả về iterator của `MeasurementCreate`. Client tạo phiên, chuyển từng mẫu thành JSON bằng `model_dump(mode="json")`, rồi hoàn tất phiên qua API. Phần seed cũng dùng iterator này và cùng logic tổng kết với API.

Khi tích hợp nguồn của Huy, adapter thay iterator mock bằng các phép đo camera đã chuẩn hóa theo `MeasurementCreate`. Bắt đầu phiên mới với `measurement_source=camera`, gửi `is_synthetic=false` cùng thời gian nguyên tính từ đầu phiên, số đếm tích lũy, góc hữu hạn cho mẫu hợp lệ và lý do cho mẫu lỗi. Giữ ID phiên API trong URL khi gửi và bảo đảm `ended_at` bao trùm mẫu cuối. Khi đang hiển thị mock, adapter luôn dùng nguồn `mock` và `is_synthetic=true`, kể cả khi webcam đang mở. Số liệu mock không dùng để đánh giá độ chính xác camera.

## Tích hợp camera giai đoạn 5B

`frontend/lib/pose-adapter.ts` là giao diện của engine. `frontend/lib/mediapipe-adapter.ts` cài đặt giao diện này bằng MediaPipe Pose Landmarker Full, chạy trong Web Worker (`pose-worker.ts`). Có thể thay engine bằng một adapter khác mà không sửa phần ghi phiên.

<<<<<<< HEAD
Huy chủ trì bàn giao thuật toán và thống nhất ba mục đầu với Dương. Dương chủ trì tích hợp và nghiệm thu luồng phiên ở mục cuối.

1. Cách khởi tạo engine, định dạng khung hình, yêu cầu runtime và cơ chế hủy xử lý, đặc biệt khi đổi camera hoặc rời trang. Thống nhất nguồn đồng hồ đơn điệu, mốc bắt đầu phiên và chiến lược bỏ khung khi engine xử lý chậm.
2. Quy ước góc và bên đo cho từng động tác, hệ tọa độ landmark và cách ánh xạ lên video, ý nghĩa độ tin cậy, các trạng thái theo dõi và mã lý do mất theo dõi.
3. Cách giữ hoặc đặt lại bộ đếm khi mất theo dõi, tính ROM từ mẫu hợp lệ, và dữ liệu kiểm thử để đối chiếu kết quả. Chốt cách chuyển đầu ra engine sang schema API, vốn yêu cầu số lần lặp tích lũy trên mỗi mẫu.
4. Điều kiện tạo phiên camera sau khi engine sẵn sàng, cách xử lý lỗi giữa phiên và tiêu chí hoàn tất dựa trên dữ liệu đo thật. Xác thực API với `measurement_source=camera`, `is_synthetic=false`, độc lập với provenance của hồ sơ bệnh nhân.

Huy kiểm tra góc, ROM, số lần lặp và khung hình lỗi bằng unit test có nhãn, đồng thời báo cáo độ trễ, FPS và tỷ lệ khung hợp lệ với điều kiện thử nghiệm. Dương kiểm thử ánh xạ thời gian, nhãn nguồn, hoàn tất phiên, lịch sử và xử lý lỗi bằng kiểm thử tích hợp và Playwright. Bản tích hợp là đầu vào để Huy xác nhận thuật toán và hiệu năng trên luồng webcam dùng trong demo.
=======
| Nội dung | Quy ước |
|---|---|
| Góc khuỷu | 180° − góc trong tại khuỷu. 0° là tay duỗi thẳng. Tính theo pixel của khung hình gốc |
| Góc vai | Góc giữa trục thân và cánh tay. 0° là tay xuôi theo thân. Gấp vai quay từ bên cạnh, dạng vai quay từ phía trước |
| Bên đo | Tay trái hoặc phải của người tập. Vai, khuỷu, cổ tay, hông: landmark 11/13/15/23 (trái) và 12/14/16/24 (phải) |
| Tọa độ landmark | Chuẩn hóa [0, 1] trên khung hình chưa lật |
| Độ tin cậy | `visibility` của MediaPipe. Lấy giá trị thấp nhất trong các điểm cần dùng. Mẫu hợp lệ khi đạt từ 0,5 |
| Lệch mặt phẳng camera | Góc đoạn chi hướng về phía camera, tính từ world landmarks. Trên 25° thì từ chối mẫu. Cẳng tay chỉ bị xét khi trên 50°, vì độ sâu cổ tay của MediaPipe nhiễu |
| Bù trừ | `trunk_lean`, `back_arch` khi thân lệch trên 12°. `shoulder_hike` khi đường vai nghiêng trên 15°. `none` là đã kiểm tra và không thấy, `null` là không kiểm tra |
| Lý do mất theo dõi | `missing_landmark`, `low_confidence`, `camera_plane`, `degenerate_geometry` |
| Lọc nhiễu | Trung bình lũy thừa, hằng số thời gian 100 ms |
| Đếm lần lặp | Duỗi ≤ 40°, gập ≥ 80°. Đếm khi đi đủ một chu kỳ và trở về tư thế đầu |
| Mất theo dõi quá 500 ms | Đặt lại bộ lọc và hủy chu kỳ đang dở. Số lần đã đếm được giữ |
| Mốc thời gian | `performance.now()`, tính từ lúc API trả về ID phiên |
| Engine chậm | Xử lý từng khung một, luôn lấy khung mới nhất và bỏ các khung ở giữa |

Các ngưỡng nằm trong `TRACKER` của `frontend/lib/joint-tracker.ts`. Đây là giá trị đề xuất, chưa được hiệu chỉnh trên dữ liệu có ground truth. Khi thay đổi, cập nhật cả `evaluation/metrics.py`.

`frontend/lib/camera-recording.ts` lưu một mẫu mỗi 200 ms. Các khung có góc nhỏ nhất hoặc lớn nhất mới, lần lặp mới hoặc thay đổi trạng thái theo dõi được lưu ngay, để tổng kết của máy chủ khớp với màn hình. Các mẫu được gửi nối tiếp. Khi hàng đợi quá 150 mẫu, phiên dừng nhận mẫu mới và lưu nốt phần đã nhận. Nếu một lần ghi lỗi, phiên dừng và người dùng kiểm tra lại dữ liệu trên máy chủ, vì API chưa có khóa chống ghi trùng.

Chỉ bắt đầu được phiên khi engine đã sẵn sàng. Khi camera hoặc engine dừng giữa phiên, các mẫu trước đó được giữ và người dùng có thể hoàn tất phiên.
>>>>>>> 63ab114 (feat: measure joints by camera and apply the clinical ROM rules)
