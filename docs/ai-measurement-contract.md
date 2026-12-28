# Hợp đồng đo lường với AI Engine

**Bản dự thảo để trao đổi với Huy.** Giai đoạn 1 ghi lại cấu trúc sự kiện cho adapter trong giai đoạn tích hợp.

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
