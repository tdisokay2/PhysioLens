# PhysioLens (E08)

Prototype hỗ trợ theo dõi tầm vận động khớp bằng camera – Vinmec Hackathon K5.

PhysioLens là prototype nghiên cứu. Phạm vi sử dụng loại trừ chẩn đoán, kê bài tập và ra quyết định lâm sàng.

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

## Cấu trúc

```text
frontend/    # Next.js App Router, TypeScript, Tailwind CSS
backend/     # FastAPI, SQLAlchemy, SQLite và kiểm thử backend
ai_engine/   # Điểm tích hợp AI Engine của Huy
datasets/    # Dữ liệu giả lập, có nhãn
scripts/     # Công cụ sinh dữ liệu
evaluation/  # Benchmark
tests/       # Dành cho kiểm thử tích hợp
docs/        # Tài liệu, gồm hợp đồng đo lường dự kiến
```

## Chạy trên máy local

Cần Node.js 24 để chạy frontend và Python 3.13 để chạy backend. Các lệnh dưới đây dành cho Bash và bắt đầu từ thư mục gốc của repo.

**Backend**

```bash
cp .env.example .env
cd backend
python3.13 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
python -m uvicorn app.main:app --reload
```

Kiểm tra API tại `http://localhost:8000/docs` hoặc chạy `curl -fsS http://localhost:8000/health`. Kết quả mong đợi là HTTP 200 và `{"status":"ok"}`.

Backend tạo tệp SQLite lúc khởi động. `PHYSIOLENS_SQLITE_PATH` trong `.env` mặc định trỏ đến `backend/data/physiolens.sqlite3`. Đường dẫn tương đối tính từ `backend/`. Biến môi trường của tiến trình được ưu tiên. `/health` kiểm tra API đang phản hồi. Kết nối SQLite được kiểm tra khi API khởi động.

**Frontend** (terminal thứ hai, từ thư mục gốc)

```bash
cd frontend
npm ci
npm run dev
```

Mở `http://localhost:3000`.

## Chạy bằng Docker Compose

Cần Docker Engine hoặc Docker Desktop có Compose. Từ thư mục gốc của repo, chạy:

```bash
docker compose up --build
```

Frontend và API dùng cùng địa chỉ như khi chạy local. Thêm `--watch` vào lệnh `docker compose up --build` để đồng bộ thay đổi trong `frontend/app/` và `backend/app/` khi phát triển. SQLite dùng volume `sqlite-data`. Dừng bằng `docker compose down` để giữ tệp SQLite cho lần chạy sau.

## Kiểm tra

Từ `frontend/`, sau khi chạy `npm ci`:

```bash
npm run lint
npm run build
```

Từ `backend/`, sau khi kích hoạt `.venv` đã cài `requirements-dev.txt`:

```bash
python -m pytest
python -m ruff check .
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

**Trạng thái giai đoạn 1:** Trang khởi tạo, API `/health` và cấu hình SQLite. Schema dữ liệu, camera, đo lường, chế độ mock và bộ tạo dữ liệu thuộc các giai đoạn sau.
