# PhysioLens

PhysioLens là prototype của Vinmec Hackathon K5, nhóm `K5_OCP12_E08`, đề tài `E08`.

## Phân công

- **Nguyễn Triều Dương — Full-stack Engineer & Product** phụ trách phạm vi MVP, yêu cầu, UI/UX, frontend, backend, API, SQLite, tích hợp AI, QA hệ thống, kiểm thử tích hợp và Playwright E2E, triển khai, tài liệu và trình diễn.
- **Trịnh Gia Huy — AI Engineer** phụ trách pose, landmark, góc khuỷu tay theo thời gian thực, ROM, đếm lần lặp, độ tin cậy, làm mượt, xử lý khung hình lỗi, unit test và đánh giá hiệu năng AI. Huy hỗ trợ tích hợp và xác nhận demo.

Xem [tiến độ và mốc bàn giao](README.md#tiến-độ-và-mốc-mvp) và [hợp đồng đo lường](docs/ai-measurement-contract.md).

## Quy ước dự án

- Đối chiếu mã nguồn và kiểm thử trước khi cập nhật trạng thái tiến độ. Camera hiện ở giai đoạn xem trước. Ghi phiên từ webcam phụ thuộc vào adapter AI.
- Giữ riêng nguồn `mock` (`is_synthetic=true`) và `camera` (`is_synthetic=false`) ở phiên và mẫu đo. Hồ sơ demo là giả lập. Giữ dữ liệu bệnh nhân thật, video nhận dạng và secrets ngoài repository.
- Mọi chỉ số đánh giá AI là kết quả thử nghiệm với điều kiện được mô tả. Ghi riêng kết quả trên dữ liệu giả lập và kết quả webcam.
- Dùng Python 3.13 trong môi trường backend và Node.js 24 cho frontend. Từ `backend/`, chạy `python -m pytest -v` và `python -m ruff check .`. Từ `frontend/`, chạy `npm run lint`, `npm test`, `npm run build` và `npm run test:e2e`. Xem [hướng dẫn chạy](README.md#kiểm-tra) để thiết lập môi trường.
