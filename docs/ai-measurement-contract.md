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
