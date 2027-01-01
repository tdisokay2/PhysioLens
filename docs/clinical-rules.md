# Luật nghiệp vụ đo ROM

Nguồn: gói khảo sát E08 (`BV-02`, `BV-03`, `BV-04`, `BV-07`). Code: `backend/app/services/clinical_rules.py`, `frontend/lib/posture.ts` và `frontend/lib/joint-tracker.ts`. Kết quả là bản nháp để bác sĩ duyệt, không phải chẩn đoán.

## Phân loại

| Động tác | Góc đánh giá | Bình thường | Nghi ngờ | Hạn chế |
|---|---|---|---|---|
| Gập khuỷu | Lớn nhất | ≥ 135° | 113° đến dưới 135° | < 113° |
| Duỗi khuỷu | Nhỏ nhất (phần thiếu duỗi) | < 1° | 1–10° | > 10° |
| Gấp vai, dạng vai | Lớn nhất | ≥ 162° | 135° đến dưới 162° | < 135° |

Góc đánh giá làm tròn một chữ số thập phân. Góc 2D không có dấu nên không đo được quá duỗi khuỷu. Gối và háng chưa được hỗ trợ vì tài liệu chưa có ngưỡng đã xác nhận.

## Khi nào chuyển bác sĩ

| Mã | Điều kiện |
|---|---|
| `pain` | Người bệnh báo đau |
| `limit_exceeded` | Góc vượt giới hạn an toàn của phiên |
| `user_stop` | Người bệnh dừng khẩn cấp |
| `compensation` | Có mẫu nghiêng thân, nhún vai hoặc ưỡn lưng |
| `near_threshold` | Góc cách một ngưỡng không quá 5° |
| `low_confidence` | Độ tin cậy trung bình dưới 0,7 |
| `no_valid_angle` | Không còn góc hợp lệ |

Duỗi khuỷu có hai ngưỡng 1° và 10° sát nhau, nên mọi kết quả từ 0° đến 15° đều được chuyển bác sĩ.

## Dừng khẩn

Trình duyệt kiểm tra giới hạn trên từng khung hình và ngừng lấy mẫu ngay khi vượt giới hạn, bấm dừng hoặc báo đau. Cảnh báo được gửi song song với phần mẫu đang chờ và được giữ lại để gửi lần nữa nếu mất kết nối. Sự kiện đã lưu hiện trong trang `/reviews` kể cả khi phiên còn mở. Nếu báo đau đi kèm góc vượt giới hạn đã đặt, server ghi cả hai sự kiện. Khi hoàn tất, backend tự kiểm tra lại giới hạn trên mẫu đã lưu. Cảnh báo hiện dùng hàng chờ trong ứng dụng.

Chưa có lệnh thoại "dừng": nhận dạng giọng nói của trình duyệt có thể gửi âm thanh ra ngoài, trái với cam kết xử lý tại máy.

## Giá trị cần khoa xác nhận

Gói khảo sát không cho số cụ thể với các giá trị sau. Chúng được đề xuất để khớp các ca mẫu:

- Độ tin cậy tối thiểu 0,5 và mức chuyển bác sĩ 0,7.
- Lệch mặt phẳng camera tối đa 25° (riêng cẳng tay 50°).
- Nhún vai khi đường vai nghiêng trên 15°.
- Ngưỡng ưỡn lưng, hiện dùng chung 12° với nghiêng thân.
- Các câu nhắc tư thế trong `frontend/features/camera-workspace.tsx`.

Ứng dụng chưa có đăng nhập, nên bản ghi duyệt chưa lưu danh tính bác sĩ.
