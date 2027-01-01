# PhysioLens

PhysioLens là prototype của Vinmec Hackathon K5, nhóm `K5_OCP12_E08`, đề tài E08 – Đo góc khớp qua camera.

## Phân công

- **Nguyễn Triều Dương — Thành viên chính, Full-stack Engineer & Product** phụ trách kiến trúc ứng dụng, quản lý dự án và phạm vi MVP, yêu cầu, UI/UX, frontend, backend, API, SQLite, tích hợp AI, QA hệ thống, kiểm thử tích hợp và Playwright E2E, triển khai, tài liệu, slide và demo.
- **Trịnh Gia Huy — Thành viên chính, AI Engineer** phụ trách thị giác máy tính, pose, landmark, góc khuỷu tay theo thời gian thực, ROM, đếm lần lặp, độ tin cậy, làm mượt, xử lý khung hình lỗi và mất tracking, unit test, đánh giá hiệu năng AI và giao diện tích hợp. Huy hỗ trợ tích hợp và xác nhận demo.
- **Nguyễn Quốc Việt — Thành viên phụ, Product / UI/UX / QA Support** hỗ trợ rà soát sản phẩm và luồng sử dụng, góp ý UI/UX, kiểm thử thủ công và QA khi cần, chuẩn bị slide, phần trình bày và demo.

Dương và Huy chịu trách nhiệm chính cho MVP. Mọi công việc trên đường găng và đầu ra bắt buộc đều có Dương hoặc Huy phụ trách.

Xem [tiến độ và mốc bàn giao](README.md#tiến-độ-và-mốc-mvp) và [hợp đồng đo lường](docs/ai-measurement-contract.md).

## Quy ước dự án

- Đối chiếu mã nguồn và kiểm thử trước khi cập nhật trạng thái tiến độ. Camera ghi mẫu qua adapter MediaPipe khi bộ nhận diện sẵn sàng. Theo dõi riêng kết quả nghiệm thu webcam thật.
- Giữ riêng nguồn `mock` (`is_synthetic=true`) và `camera` (`is_synthetic=false`) ở phiên và mẫu đo. Hồ sơ demo là giả lập. Giữ dữ liệu bệnh nhân thật, video nhận dạng và secrets ngoài repository.
- Mọi chỉ số đánh giá AI là kết quả thử nghiệm với điều kiện được mô tả. Ghi riêng kết quả trên dữ liệu giả lập và kết quả webcam.
- Dùng Python 3.13 trong môi trường backend và Node.js 24 cho frontend. Từ `backend/`, chạy `python -m pytest -v` và `python -m ruff check .`. Từ `frontend/`, chạy `npm run lint`, `npm test`, `npm run build` và `npm run test:e2e`. Xem [hướng dẫn chạy](README.md#kiểm-tra) để thiết lập môi trường.
