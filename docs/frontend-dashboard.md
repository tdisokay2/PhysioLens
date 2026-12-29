# Dashboard PhysioLens giai đoạn 4

- Next.js App Router giữ phần vỏ và route ở phía máy chủ. Các phần tương tác trong `frontend/features` lấy dữ liệu qua client có kiểu dữ liệu dùng chung trong `frontend/lib`. TanStack Query quản lý truy vấn và làm mới tổng quan, phiên và phép đo sau khi ghi.
- Tailwind CSS và các token trong `frontend/app/globals.css` định nghĩa nền, chữ, biên, trạng thái, biểu đồ và chuyển động. Deep Forest `#123933`, Clinical Teal `#247E63`, Motion Lime `#C9F862` và Sterile White `#F5F7F5` tạo hệ màu. Be Vietnam Pro và Geist Mono được đóng gói cục bộ với ứng dụng.
- Các thành phần Button, Input và Dialog dựa trên shadcn New York và Radix MIT, được điều chỉnh theo hệ màu. TanStack Table v8 quản lý sắp xếp, phân trang, Recharts hiển thị lịch sử, và Lucide cung cấp biểu tượng. [shadcn/ui](https://ui.shadcn.com) · [Radix UI](https://www.radix-ui.com) · [Recharts](https://recharts.org).
- Motion dùng cho chỉ báo điều hướng, chuyển tab, quỹ đạo khuỷu tay và tổng kết. CSS xử lý hiệu ứng vào trang và hover. Magic UI Number Ticker (MIT) được điều chỉnh cho định dạng tiếng Việt và dùng cho chỉ số tổng quan, ROM và số lần lặp trong tổng kết. Trình đọc màn hình nhận giá trị cuối ngay. Ứng dụng tôn trọng `prefers-reduced-motion` và cập nhật trực tiếp các số liệu đang đo. [Magic UI Number Ticker](https://magicui.design/docs/components/number-ticker) · [Motion](https://motion.dev/docs/react-accessibility).
- Ảnh `frontend/public/motion-study.webp` là tác phẩm minh họa tạo riêng cho trang tổng quan bằng ImageGen.

Yêu cầu ảnh gốc dùng công cụ ImageGen tích hợp.

```text
Create one wide editorial photographic bitmap for the right half of a premium Vietnamese rehabilitation tracking dashboard hero. Photorealistic studio close-up of a single adult Southeast Asian person's bent arm from shoulder to fingertips, wearing an unbranded muted forest-green sports T-shirt, no face or identifiable personal details. Person at right, fist and forearm angled up toward the middle, naturally shaped elbow anchored at lower right. Deep forest green monochrome surroundings (#123933), soft muted teal grazing light with realistic warm skin, subtle film grain. Faint lime instrumentation rings and three tiny landmark dots as an elegant editorial overlay around the elbow, no labels. Keep left 40% a smooth very dark green negative-space blend for overlaid web text. Restrained product photography, sharp interesting framing, horizontal layout. No text, no numerals, no logo, no watermark, no UI boxes.
```

## Ghi phiên mô phỏng

Client lấy sự kiện từ mock adapter Python rồi tạo phiên qua API. Đồng hồ đơn điệu `performance.now()` điều phối mẫu theo `timestamp_ms`. Các yêu cầu ghi mẫu chạy nối tiếp. Màn hình chỉ hiển thị mẫu được API xác nhận. Dừng phiên hủy lịch phát, chờ mẫu đang gửi và yêu cầu API tính tổng kết tại giờ máy chủ. Mẫu mô phỏng mất theo dõi tạo khoảng trống trên đồ thị và làm mờ góc cuối của hình minh họa.

Nếu không biết kết quả một lần ghi, client dừng phát. Người dùng kiểm tra bản ghi trên máy chủ trước khi hoàn tất phần đã lưu. Lịch sử cho phép mở lại một phiên đang diễn ra kể cả sau khi đóng trang. Nếu lỗi xảy ra ngay khi tạo phiên và chưa nhận được ID, client dẫn người dùng sang lịch sử để xác nhận.

## Bàn giao cho giai đoạn 5

Adapter camera có thể cung cấp sự kiện theo hợp đồng `MeasurementCreate` tại cùng đường vào ghi mẫu, chọn `measurement_source=camera` và đặt `is_synthetic=false`. `JointDisplay` nhận tùy chọn `pose` gồm tọa độ vai, khuỷu và cổ tay trong hệ tọa độ hiển thị 380 × 264. Lớp tích hợp camera cần chuẩn hóa tọa độ và giữ trạng thái hợp lệ của mẫu. Lịch sử, biểu đồ và tổng kết vẫn dùng dữ liệu API. [Hợp đồng AI hiện có](ai-measurement-contract.md).
