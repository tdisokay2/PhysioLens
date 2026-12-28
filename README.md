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

Cần Node.js 24 cho frontend và Python 3.13 cho backend. Chạy các lệnh PowerShell sau từ thư mục gốc của repo.

**Backend**

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
Set-Location backend
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

Kiểm tra API tại `http://localhost:8000/docs` hoặc chạy `curl.exe -fsS http://localhost:8000/health`. Kết quả mong đợi là HTTP 200 và `{"status":"ok"}`.

Backend tạo các bảng SQLite còn thiếu khi khởi động bằng SQLAlchemy `create_all`. Lệnh chạy Uvicorn ở trên cũng là bước khởi tạo, áp dụng được cho tệp SQLite rỗng từ giai đoạn 1. Không cần chạy lệnh migration riêng. Khi cần đổi cấu trúc bảng đã tồn tại, dự án sẽ bổ sung migration có phiên bản.

`PHYSIOLENS_SQLITE_PATH` trong `.env` mặc định trỏ đến `backend/data/physiolens.sqlite3`. Đường dẫn tương đối tính từ `backend/`. Biến môi trường của tiến trình được ưu tiên. SQLite bật khóa ngoại trên từng kết nối và mỗi yêu cầu API dùng một SQLAlchemy session.

**Frontend** (terminal thứ hai, từ thư mục gốc)

```powershell
Set-Location frontend
npm ci
npm run dev
```

Mở `http://localhost:3000`.

## Chạy bằng Docker Compose

Cần Docker Engine hoặc Docker Desktop có Compose. Từ thư mục gốc của repo, chạy các lệnh sau.

```powershell
docker compose config -q
docker compose up --build -d
docker compose ps
```

Frontend và API dùng cùng địa chỉ như khi chạy local. Thêm `--watch` vào lệnh `docker compose up --build` để đồng bộ thay đổi trong `frontend/app/` và `backend/app/` khi phát triển. SQLite dùng volume `sqlite-data`. Dừng bằng `docker compose down` để giữ tệp SQLite cho lần chạy sau.

## API giai đoạn 2

Base URL cho frontend là `http://localhost:8000/api/v1`. Swagger tại `http://localhost:8000/docs` mô tả request và response. Cấu hình `PHYSIOLENS_CORS_ORIGINS` trong `.env` bằng mảng JSON. Mặc định cho phép `http://localhost:3000` và `http://127.0.0.1:3000`.

| Phương thức | Đường dẫn |
|---|---|
| GET | `/health` |
| GET, POST | `/api/v1/patients` |
| GET | `/api/v1/patients/{patient_id}` |
| GET, POST | `/api/v1/exercises` |
| GET | `/api/v1/exercises/{exercise_id}` |
| GET, POST | `/api/v1/sessions` (GET hỗ trợ `?patient_id=1`) |
| GET | `/api/v1/sessions/{session_id}` |
| PATCH | `/api/v1/sessions/{session_id}/complete` |
| GET, POST | `/api/v1/sessions/{session_id}/measurements` |

Ví dụ tạo hồ sơ giả lập trong PowerShell.

```powershell
$api = 'http://localhost:8000/api/v1'
$patient = Invoke-RestMethod -Method Post -Uri "$api/patients" -ContentType 'application/json' -Body (@{
    patient_code = 'DEMO-001'
    display_name = 'Demo Patient'
    affected_side = 'right'
    is_synthetic = $true
} | ConvertTo-Json)
$patient
```

Ví dụ response HTTP 201.

```json
{
  "id": 1,
  "patient_code": "DEMO-001",
  "display_name": "Demo Patient",
  "age": null,
  "affected_side": "right",
  "is_synthetic": true,
  "created_at": "2026-12-28T03:00:00Z",
  "updated_at": "2026-12-28T03:00:00Z"
}
```

Ví dụ nội dung POST theo thứ tự tạo danh mục động tác, bắt đầu phiên và ghi phép đo. Dùng ID trả về từ hai danh mục và ID phiên trong đường dẫn phép đo.

| Đường dẫn tương đối | Nội dung JSON |
|---|---|
| `/exercises` | `{"exercise_code":"elbow_flexion","name":"Elbow flexion","joint":"elbow","movement_type":"flexion"}` |
| `/sessions` | `{"patient_id":1,"exercise_id":1,"side":"right","measurement_source":"mock"}` |
| `/sessions/1/measurements` | `{"timestamp_ms":1500,"angle_deg":92.5,"rom_deg":0,"repetitions":1,"measurement_valid":true,"is_synthetic":true}` |

Gọi PATCH `/sessions/1/complete` với `{}` hoặc không gửi body để kết thúc phiên và nhận tổng kết. POST trả 201. API dùng 404 khi thiếu bản ghi, 409 khi trùng mã hoặc phiên đã đóng và 422 khi đầu vào không hợp lệ.

Khi nhập phiên giả lập trong quá khứ, gửi `started_at` khi tạo phiên và `ended_at` khi hoàn tất. `timestamp_ms` lớn nhất phải nằm trong thời lượng phiên, kể cả khi phép đo cuối không hợp lệ. Khi gửi phép đo không hợp lệ, đặt `angle_deg` thành `null` hoặc bỏ trường này và gửi `invalid_reason`.

SQLite lưu hồ sơ, danh mục động tác khuỷu tay, phiên tập và phép đo. Hồ sơ luôn giả lập. Nguồn `mock` hoặc `camera` của phiên xác định cờ giả lập cho phiên và phép đo. Xem quan hệ, công thức ROM và cách ánh xạ sự kiện AI trong [thiết kế cơ sở dữ liệu](docs/database-schema.md) và [hợp đồng đo lường](docs/ai-measurement-contract.md).

API và cơ sở dữ liệu được bổ sung dữ liệu demo bằng công cụ giai đoạn 3. Camera, AI Engine, giao diện lịch sử, xuất CSV và xác thực thuộc phạm vi các giai đoạn sau.

## Dữ liệu giả lập và mock giai đoạn 3

Seed mặc định tạo 15 hồ sơ hư cấu, hai động tác khuỷu tay và 240 phiên đã hoàn tất trong 28 ngày trước mốc UTC cố định `2026-12-28`. Ngày tham chiếu có thể thay đổi qua `--reference-date` và phải từ ngày UTC hiện tại trở về trước. Mỗi phiên có 61–101 phép đo. JSON đầu ra cho biết số bản ghi, mã lô, lô vừa được tạo hay đã tồn tại và `first_patient_id` để chạy demo. Chạy lại cùng cấu hình sẽ giữ nguyên lô. Đổi cấu hình tạo một lô riêng và giữ các lô đã có.

**PowerShell local.** Chạy từ `backend/` với môi trường Python đã cài như hướng dẫn ở trên. Seed có thể tự khởi tạo SQLite. Khởi động Uvicorn trong terminal khác trước bước demo, dùng cùng `PHYSIOLENS_SQLITE_PATH`.

```powershell
$seed = .\.venv\Scripts\python.exe -m app.seed_demo --seed 42 --patients 15 --sessions 240 --reference-date 2026-12-28 | ConvertFrom-Json
$seed
.\.venv\Scripts\python.exe -m app.demo_mock --patient-id $seed.first_patient_id --exercise elbow_flexion --seed 42 --duration-ms 12000 --interval-ms 200 --started-at 2026-12-27T12:00:00Z
```

**Docker Compose.** Chạy từ thư mục gốc. Hai lệnh Python chạy trong container backend, sử dụng SQLite trên volume `sqlite-data` và API loopback của container.

```powershell
docker compose up --build -d --wait
$seed = docker compose exec -T backend python -m app.seed_demo --seed 42 --patients 15 --sessions 240 --reference-date 2026-12-28 | ConvertFrom-Json
$seed
docker compose exec -T backend python -m app.demo_mock --patient-id $seed.first_patient_id --exercise elbow_extension --seed 42 --duration-ms 12000 --interval-ms 200
```

Có thể chọn `elbow_flexion` hoặc `elbow_extension`. Demo gửi phép đo ngay. Mặc định phiên kết thúc tại thời điểm UTC khi client chuẩn bị tạo phiên và bắt đầu sớm hơn đúng thời lượng mô phỏng. Với `--started-at`, thời điểm kết thúc tính theo giờ bắt đầu và thời lượng mô phỏng phải từ thời điểm UTC hiện tại trở về trước. Mỗi lần chạy demo tạo một phiên riêng. Nếu kết nối bị gián đoạn sau khi tạo phiên, client báo ID phiên để kiểm tra các mẫu đã lưu. Đặt `--base-url` nếu API dùng địa chỉ khác `http://127.0.0.1:8000/api/v1`.

Các quỹ đạo cải thiện, ổn định và dao động chỉ phục vụ trình diễn. Toàn bộ phép đo mock mang `is_synthetic=true`, kể cả khi webcam đang mở. Xem [giả định dữ liệu demo](datasets/README.md) và [bàn giao tích hợp AI](docs/ai-measurement-contract.md).

## Kiểm tra

Từ `frontend/`, chạy các lệnh kiểm tra frontend.

```powershell
npm ci
npm run lint
npm run build
```

Từ `backend/`, dùng môi trường đã cài `requirements-dev.txt`. Pytest tạo cơ sở dữ liệu SQLite tạm riêng cho mỗi bài kiểm tra.

```powershell
.\.venv\Scripts\python.exe -m pytest -v
.\.venv\Scripts\python.exe -m ruff check .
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
