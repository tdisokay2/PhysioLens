# PhysioLens (E08)

Prototype hỗ trợ theo dõi tầm vận động khớp bằng camera – Vinmec Hackathon K5.

## MVP
- Nhận diện pose và đo góc khớp theo thời gian thực, ưu tiên khuỷu tay.
- Ghi nhận ROM, đếm số lần tập, từ chối đo khi tracking không hợp lệ.
- Lưu phiên tập, lịch sử và xuất CSV.
- Demo bằng webcam; dữ liệu bệnh nhân và lịch sử là giả lập.

## Nhóm
| Thành viên | Vai trò |
|---|---|
| Huy | AI Engineer: pose, góc, ROM, lọc nhiễu, đếm lần, evaluation |
| Dương | Full-stack: frontend, backend, API, database, synthetic data |
| Việt | Product, UI/UX và QA: luồng sử dụng, thiết kế, test, pitching |

## Cấu trúc dự kiến
```text
frontend/    # Next.js + TypeScript
backend/     # FastAPI, SQLite
ai_engine/   # MediaPipe, OpenCV
datasets/    # Dữ liệu giả lập, có nhãn
scripts/     # Công cụ sinh dữ liệu
evaluation/  # Benchmark
tests/       # Kiểm thử
docs/        # Tài liệu
```

## Tiến độ
- 28/12: repository, schema, dữ liệu giả lập và thiết kế MVP.
- 30/12: baseline chạy độc lập.
- 02/01: MVP tích hợp.
- 03/01: khóa tính năng, kiểm thử và video dự phòng.
- 04–05/01: hackathon.

## Quy ước
- Làm việc qua nhánh feature và pull request vào main.
- Không commit .env, secrets, video nhận dạng hay dữ liệu bệnh nhân thật.
- Dữ liệu giả lập được đánh dấu is_synthetic=true; kết quả mô phỏng không phải kiểm định lâm sàng.

**Trạng thái:** Khởi tạo dự án. Các module và hướng dẫn chạy sẽ được bổ sung khi triển khai.
