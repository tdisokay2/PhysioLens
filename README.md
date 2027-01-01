 # PhysioLens (E08)

Prototype hỗ trợ theo dõi tầm vận động khớp bằng camera – Vinmec Hackathon K5.

Mã nhóm: `K5_OCP12_E08` · Đề tài: `E08` – Đo góc khớp qua camera

PhysioLens là prototype nghiên cứu. Phạm vi sử dụng loại trừ chẩn đoán, kê bài tập và ra quyết định lâm sàng.

## MVP
- Nhận diện pose và đo góc khớp theo thời gian thực, ưu tiên khuỷu tay.
- Ghi nhận ROM, đếm số lần tập, từ chối đo khi tracking không hợp lệ.
- Lưu phiên tập, lịch sử và xuất CSV.
- Demo bằng webcam; dữ liệu bệnh nhân và lịch sử là giả lập.

## Nhóm
| Thành viên | Tư cách | Vai trò | Phụ trách |
|---|---|---|---|
| Nguyễn Triều Dương | Thành viên chính | Full-stack Engineer & Product | Kiến trúc ứng dụng, quản lý dự án và phạm vi MVP, yêu cầu sản phẩm và UI/UX, frontend, backend, API, SQLite và dữ liệu giả lập, tích hợp AI, kiểm thử tích hợp, QA hệ thống và Playwright E2E, triển khai, tài liệu, slide, pitching và chuẩn bị demo |
| Trịnh Gia Huy | Thành viên chính | AI Engineer | Thị giác máy tính, pose và landmark, đo góc khuỷu tay theo thời gian thực, ROM và đếm lần lặp, độ tin cậy, làm mượt và xử lý mất tracking, triển khai module AI và giao diện tích hợp, unit test và đánh giá hiệu năng, hỗ trợ tích hợp và xác nhận demo |
| Nguyễn Quốc Việt | Thành viên phụ | Product / UI/UX / QA Support | Hỗ trợ rà soát sản phẩm và luồng sử dụng, góp ý UI/UX, hỗ trợ kiểm thử thủ công và QA khi cần, hỗ trợ chuẩn bị slide, phần trình bày và demo |

Dương và Huy chịu trách nhiệm chính cho MVP và các mốc bàn giao. Việt hỗ trợ theo nhu cầu, với trách nhiệm nghiệm thu và bàn giao vẫn thuộc về Dương và Huy theo phân công.

## Tài liệu khảo sát và nguồn dữ liệu

Nhóm đã nhận tài liệu khảo sát và tài liệu nghiệp vụ từ ban tổ chức. Tài liệu cung cấp bối cảnh quy trình thực tế, ranh giới hệ thống, yêu cầu bảo mật, quy tắc nghiệp vụ và các tình huống giả lập để tham khảo. Việc nhận tài liệu không cấp quyền truy cập số liệu đo của bệnh nhân thật.

[Hồ sơ demo và phép đo mô phỏng](datasets/README.md) là dữ liệu giả lập. Chế độ camera dùng MediaPipe Pose Landmarker Full trong trình duyệt để đo khuỷu và vai, lưu mẫu nguồn `camera` và mở lại phiên đã lưu. Khung hình webcam chỉ được xử lý tại trình duyệt. Phiên hoàn tất có thể xuất CSV.

## Cấu trúc

```text
frontend/    # Next.js App Router, TypeScript, Tailwind CSS
backend/     # FastAPI, SQLAlchemy, SQLite và kiểm thử backend
ai_engine/   # Điểm tích hợp AI Engine của Huy
datasets/    # Dữ liệu giả lập, có nhãn
scripts/     # Công cụ tải và kiểm tra weights, dataset benchmark
weights/     # Weights đã tải, không commit (xem docs/BENCHMARK_DATA.md)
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

Backend tạo các bảng SQLite còn thiếu và nâng SQLite v0 hoặc v1 lên v2 khi khởi động. V2 bổ sung đơn bài tập và liên kết phiên với đơn, giữ lại các bản ghi hiện có. Hãy sao lưu SQLite trước khi đổi phiên bản. Xem [thiết kế và phục hồi cơ sở dữ liệu](docs/database-schema.md#nâng-cấp-sqlite-ở-phase-6).

`PHYSIOLENS_SQLITE_PATH` trong `.env` mặc định trỏ đến `backend/data/physiolens.sqlite3`. Đường dẫn tương đối tính từ `backend/`. Biến môi trường của tiến trình được ưu tiên. SQLite bật khóa ngoại trên từng kết nối và mỗi yêu cầu API dùng một SQLAlchemy session.

**Frontend** (terminal thứ hai, từ thư mục gốc)

```powershell
Set-Location frontend
npm ci
npm run dev
```

Mở `http://localhost:3000`.

Frontend chuyển tiếp `/api/v1/*` cùng origin tới `PHYSIOLENS_BACKEND_URL`. Local mặc định dùng `http://127.0.0.1:8000`. Nếu đổi cổng API, đặt `$env:PHYSIOLENS_BACKEND_URL = 'http://127.0.0.1:8001'` trước khi chạy Next.js. Compose đặt địa chỉ nội bộ `http://backend:8000`. Trình duyệt chỉ gọi frontend và không cần biết hostname Docker.

## Chạy bằng Docker Compose

Cần Docker Engine hoặc Docker Desktop có Compose. Từ thư mục gốc của repo, chạy các lệnh sau.

```powershell
docker compose config -q
docker compose up --build -d
docker compose ps
```

Frontend và API dùng cùng địa chỉ như khi chạy local. Thêm `--watch` vào lệnh `docker compose up --build` để đồng bộ các thư mục mã nguồn, ảnh frontend và backend khi phát triển. SQLite dùng volume `sqlite-data`. Dừng bằng `docker compose down` để giữ tệp SQLite cho lần chạy sau.

## Triển khai trên Vercel

Frontend chạy trên Vercel. API và SQLite chạy trên một máy Linux, nối với Vercel qua Cloudflare quick tunnel vì Vercel không giữ file SQLite giữa các lần chạy. Cần `cloudflared`, `tmux`, Node.js và môi trường `backend/.venv`.

```bash
cd frontend && npx vercel login && npx vercel link && cd ..   # chỉ lần đầu
scripts/deploy.sh deploy   # chạy API, mở tunnel, sao lưu SQLite, deploy production
scripts/deploy.sh status   # kiểm tra API, tunnel và website
```

- Website hỏi tên `physiolens` và mật khẩu chung (`PHYSIOLENS_SITE_PASSWORD`). API chỉ nhận yêu cầu có khóa `PHYSIOLENS_API_KEY`, do `frontend/proxy.ts` gắn ở phía server. Script tạo hai giá trị này trong `~/.local/state/physiolens/`. Không đưa chúng vào repository.
- Website chỉ có dữ liệu khi máy chạy API và tunnel còn hoạt động. Tunnel mở lại sẽ có URL mới, nên cần chạy lại `scripts/deploy.sh deploy`.
- Mọi người dùng chung một mật khẩu. Tài khoản theo vai trò và danh tính người duyệt cần được triển khai trước khi dùng dữ liệu bệnh nhân. Chỉ dùng hồ sơ demo giả lập. `/health` trên API công khai chỉ trả trạng thái. Dữ liệu, CSV và OpenAPI cần khóa khi bật xác thực tại backend. Local và Compose mặc định lắng nghe loopback.
- Người tập mở link `/home/{token}` cho đơn được giao bằng token thay cho mật khẩu chung. Link có hạn và có thể thu hồi. Xem [cách sử dụng và ranh giới truy cập](docs/home-exercise.md) và [kiểm thử Phase 6](docs/phase-6-qa.md).

## API giai đoạn 2

Frontend gọi `/api/v1` trên cùng origin. API trực tiếp ở `http://localhost:8000/api/v1` và Swagger ở `http://localhost:8000/docs`. Các client gọi API trực tiếp từ trình duyệt dùng danh sách origin trong `PHYSIOLENS_CORS_ORIGINS` nếu cần.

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
| POST | `/api/v1/sessions/{session_id}/measurements/batch` (1–100 mẫu, lưu tất cả hoặc không mẫu nào) |
| GET | `/api/v1/sessions/{session_id}/export.csv` (phiên hoàn tất) |
| POST | `/api/v1/sessions/{session_id}/safety-events` (dừng khẩn) |
| POST | `/api/v1/sessions/{session_id}/reviews` (bác sĩ duyệt) |
| GET | `/api/v1/dashboard/counts` (số lượng hồ sơ, động tác, phiên, phiên hoàn tất và mẫu) |
| GET | `/api/v1/patients/{patient_id}/plans` |
| POST | `/api/v1/plans`, `/api/v1/plans/{plan_id}/stop`, `/api/v1/plans/{plan_id}/link` |
| GET, POST, PATCH | `/api/v1/home/{token}…` (trang tập của người bệnh, xem [Tập tại nhà](docs/home-exercise.md)) |
| POST | `/api/v1/mock/measurements` (mẫu mô phỏng, không ghi SQLite) |

Mock adapter nhận JSON `{"exercise_id":1,"duration_ms":12000,"interval_ms":200,"seed":42}`. Thời lượng từ 4.000 đến 60.000 ms, khoảng lấy mẫu từ 100 đến 1.000 ms. ID động tác lấy từ danh mục. Kết quả là danh sách `MeasurementCreate` gồm mẫu đầu và mẫu cuối. Dashboard đếm bản ghi trong SQLite, tránh tải các phép đo riêng lẻ.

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

SQLite lưu hồ sơ, danh mục động tác vai và khuỷu tay, phiên tập và phép đo. Hồ sơ luôn giả lập. Nguồn `mock` hoặc `camera` của phiên xác định cờ giả lập cho phiên và phép đo. Xem quan hệ, công thức ROM và cách ánh xạ sự kiện AI trong [thiết kế cơ sở dữ liệu](docs/database-schema.md) và [hợp đồng đo lường](docs/ai-measurement-contract.md).

Mở chi tiết phiên đã hoàn tất và chọn **Xuất CSV**. Tệp UTF-8 có BOM chứa thời điểm đo theo mili giây từ đầu phiên, thông tin động tác, bên đo, nguồn đo, ROM từng mẫu, số lần lặp tích lũy, độ tin cậy và bù trừ nếu có. Góc lỗi để trống. Số đo giữ độ chính xác đã lưu và tệp có cờ giả lập ở cả cấp phiên lẫn cấp mẫu.

## Dữ liệu giả lập và mock giai đoạn 3

Seed mặc định tạo 15 hồ sơ hư cấu, bốn động tác (hai của khuỷu tay, hai của vai) và 240 phiên khuỷu tay đã hoàn tất trong 28 ngày trước mốc UTC cố định `2026-12-28`. Ngày tham chiếu có thể thay đổi qua `--reference-date` và phải từ ngày UTC hiện tại trở về trước. Mỗi phiên có 61–101 phép đo. JSON đầu ra cho biết số bản ghi, mã lô, lô vừa được tạo hay đã tồn tại và `first_patient_id` để chạy demo. Chạy lại cùng cấu hình sẽ giữ nguyên lô. Đổi cấu hình tạo một lô riêng và giữ các lô đã có.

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

## Trình diễn dashboard giai đoạn 4

Từ thư mục gốc, khởi động dịch vụ và nạp lô demo một lần. Lệnh seed có thể chạy lại an toàn.

```powershell
docker compose up --build -d --wait
docker compose exec -T backend python -m app.seed_demo
```

Mở `http://localhost:3000`. Từ **Tổng quan**, mở **Hồ sơ bệnh nhân** để xem biểu đồ ROM hoặc tạo hồ sơ giả lập. Chọn **Phiên đo mới**, chọn hồ sơ, động tác và bên đo rồi bấm **Bắt đầu đo**. Mẫu phát dần trong khoảng 12 giây. Bấm **Dừng và hoàn tất** để chốt phần đã lưu, hoặc đợi phát hết rồi bấm **Hoàn tất phiên**. Mở dòng thời gian từ tổng kết hoặc tra trong **Lịch sử phiên đo**.

| Đường dẫn | Chức năng |
|---|---|
| `/` | Số liệu tổng quan và các phiên gần đây |
| `/patients` | Tìm, lọc, sắp xếp và tạo hồ sơ |
| `/patients/[id]` | Tiến trình theo động tác, bên đo và nguồn đo |
| `/sessions/new` | Phiên mô phỏng và phiên đo bằng camera |
| `/sessions` | Lịch sử phiên với bộ lọc theo ngày Việt Nam |
| `/sessions/[id]` | Tổng kết đã lưu, bản nháp đánh giá, phần bác sĩ duyệt và dòng thời gian mẫu |
| `/reviews` | Các phiên chờ bác sĩ xác nhận, cảnh báo an toàn đứng trước |

Nếu rời màn hình hoặc mất kết nối, mở phiên đang diễn ra từ lịch sử để kiểm tra trạng thái trên máy chủ rồi hoàn tất phần đã lưu. Phiên camera đã có trong SQLite có thể được xem trong lịch sử. Bộ lọc lịch sử chạy trên dữ liệu phiên đã tải, phù hợp quy mô demo. Các bảng phân trang 10 dòng.

Chọn **Mở rộng màn hình** để trình chiếu. Trình duyệt dùng chế độ toàn màn hình nếu hỗ trợ, hoặc mở rộng trong cửa sổ. Bấm Escape hoặc **Thoát mở rộng** để quay về bố cục thường. Phiên và luồng mẫu giữ nguyên khi đổi chế độ.

**Thời lượng đo** là độ lệch của mẫu đã lưu cuối cùng so với lúc bắt đầu phiên, gồm cả mẫu mất theo dõi. **Thời lượng phiên** tính từ lúc bắt đầu đến khi hoàn tất. Ký hiệu `—` thể hiện chưa có mẫu đo hoặc chưa có thời điểm kết thúc. Giao diện hiển thị theo giờ Việt Nam (UTC+7) và giữ timestamp UTC trong API.

### Bộ dữ liệu trình diễn độc lập

Mở một cửa sổ PowerShell riêng ở thư mục gốc. Dự án Compose `physiolens-demo` tạo volume riêng và dùng các cổng khác với môi trường phát triển. Lần seed đầu trên volume mới tạo 15 hồ sơ, 4 động tác, 240 phiên và 19.480 mẫu giả lập. Các phiên tạo trong buổi demo sẽ tiếp tục nằm trên volume này.

```powershell
$env:PHYSIOLENS_FRONTEND_PORT = '3001'
$env:PHYSIOLENS_BACKEND_PORT = '8001'
# Dùng URL nội bộ của backend thuộc cùng dự án Compose.
$env:PHYSIOLENS_BACKEND_URL = 'http://backend:8000'
docker compose -p physiolens-demo up --build -d --wait
docker compose -p physiolens-demo exec -T backend python -m app.seed_demo
Invoke-RestMethod 'http://localhost:3001/api/v1/dashboard/counts'
```

Mở `http://localhost:3001`. Dừng bằng `docker compose -p physiolens-demo stop` trong cửa sổ đó. Nếu cần một lô trình diễn mới, dùng tên dự án chưa từng chạy và các cổng còn trống.

Xem [thiết kế và luồng dữ liệu dashboard](docs/frontend-dashboard.md).

## Đo bằng camera

Chạy local hoặc Docker Compose như trên và mở `http://localhost:3000/sessions/new`. Tại **Nguồn đo**, chọn **Camera trực tiếp**. Chọn thiết bị hoặc giữ **Camera mặc định**, bấm **Bật camera** và cấp quyền khi trình duyệt hỏi. Danh sách và tên camera có thể đầy đủ hơn sau khi cấp quyền. Việc chọn thiết bị khi đang xem sẽ tắt luồng cũ và mở camera vừa chọn.

Camera cần ngữ cảnh an toàn. Dùng `localhost` khi chạy trên cùng máy hoặc HTTPS khi truy cập từ thiết bị khác. Nếu từ chối quyền, bật lại quyền camera của trang trong trình duyệt rồi bấm **Thử lại camera**. Nếu camera bận hoặc bị ngắt, đóng ứng dụng đang sử dụng thiết bị, kết nối lại hoặc chọn camera khác rồi thử lại.

Khi camera chạy, trang tải bộ nhận diện MediaPipe Pose Landmarker Full (khoảng 23 MB, phục vụ từ chính máy chủ frontend). Chọn bệnh nhân, động tác và bên đo rồi bấm **Bắt đầu đo**. Bên đo là tay trái hoặc phải của người tập. Quay tay đang đo về phía camera và giữ vai, khuỷu, cổ tay trong khung. Khi tay bị che, trang ghi mẫu mất theo dõi và không đoán góc. Bấm **Dừng và hoàn tất** để lưu tổng kết.

Với khuỷu, góc là 0° khi tay duỗi thẳng. Với vai, góc là 0° khi tay xuôi theo thân. Gấp vai cần đứng nghiêng, dạng vai cần đứng đối diện camera. Khi nghiêng thân, nhún vai hoặc ưỡn lưng, góc đó không tính vào ROM. Một lần lặp được tính khi tay đi qua cả hai ngưỡng 40° và 80° rồi trở về. Góc tính trên ảnh 2D nên phụ thuộc hướng đặt camera, chưa được đối chiếu với thiết bị đo chuẩn và không dùng để chẩn đoán.

Video được xử lý trong trình duyệt, không ghi hình và không gửi đi. SQLite chỉ nhận góc, ROM, số lần lặp và trạng thái theo dõi. MediaPipe mặc định gửi số liệu sử dụng thư viện về Google. Header `Content-Security-Policy` trong `frontend/next.config.ts` chặn việc này, nên cần giữ header khi triển khai. **Tắt camera**, đổi về **Mô phỏng** hoặc rời trang sẽ giải phóng luồng.

Có thể đặt giới hạn an toàn trước khi đo. Phiên tự dừng khi góc vượt giới hạn, hoặc khi bấm **Báo đau – dừng ngay**. Kết quả là bản nháp chờ bác sĩ duyệt. Xem [luật nghiệp vụ](docs/clinical-rules.md).

Trang hiển thị tốc độ xử lý và cảnh báo khi dưới 5 khung/giây, vì số lần lặp có thể bị đếm thiếu. Nên bật tăng tốc phần cứng của trình duyệt. Nếu không có GPU, bộ nhận diện chạy bằng CPU.

`npm run dev` và `npm run build` tự chép runtime vào `frontend/public/mediapipe` và lấy model từ `weights/`. Nếu chưa có model, lệnh tải 9 MB từ Google và kiểm tra SHA-256. RTMPose và ViTPose chỉ dùng trong [evaluation](evaluation/README.md), không chạy trong ứng dụng.

Bộ kiểm thử Playwright dùng video giả lập của Chromium. Để kiểm tra góc và số lần lặp với người, xem lệnh ở đầu `frontend/e2e/pose-video.spec.ts`. Xem thêm [luồng xử lý camera](docs/frontend-dashboard.md) và [hợp đồng đo lường](docs/ai-measurement-contract.md).

## Kiểm tra

Từ `frontend/`, chạy các lệnh kiểm tra frontend.

```powershell
npm ci
npm run lint
npm test
npx playwright install chromium
npm run test:e2e
npm run build
```

Playwright khởi động backend ở cổng 8104 và frontend ở 3104 với tệp SQLite tạm riêng. Công cụ dùng `backend/.venv` theo mặc định. Đặt `$env:PHYSIOLENS_TEST_PYTHON` nếu cần trỏ tới Python khác đã cài dependencies backend.

Từ `backend/`, dùng môi trường đã cài `requirements-dev.txt`. Pytest tạo cơ sở dữ liệu SQLite tạm riêng cho mỗi bài kiểm tra.

```powershell
.\.venv\Scripts\python.exe -m pytest -v
.\.venv\Scripts\python.exe -m ruff check .
```

## Tiến độ và mốc MVP

Phase 5B đã có bộ nhận diện chạy trong Worker, ghi phiên camera theo lô, tính tổng kết từ SQLite, hàng đợi duyệt kết quả và xuất CSV. Xem [kết quả QA và checklist webcam](docs/phase-5b-qa.md). Quy tắc đánh giá là [đề xuất cần khoa xác nhận](docs/clinical-rules.md). Huy phụ trách benchmark MediaPipe, RTMPose và ViTPose trên dữ liệu đối chiếu, với điều kiện và kết quả từng mô hình được ghi riêng.

| Mốc mục tiêu | Dương | Huy |
|---|---|---|
| 31/12–01/01 | Chốt yêu cầu, UX và tiêu chí QA hệ thống. Cùng Huy chốt giao diện adapter và chuẩn bị luồng ghi phiên camera. | Hoàn thiện baseline khuỷu tay và unit test. Bàn giao runtime, định dạng khung hình, quy ước góc, landmark, trạng thái tracking và mẫu đối chiếu. |
| 02/01 · MVP tích hợp | Nối adapter với preview và API, hiển thị góc/ROM/lần lặp và trạng thái tracking, ghi và mở lại phiên camera, xuất CSV. Kiểm thử tích hợp và Playwright E2E. | Hỗ trợ tích hợp, kiểm tra tính đúng của góc/ROM/lần lặp và hành vi khi mất tracking. Đo hiệu năng và ghi lại giới hạn thử nghiệm. |
| 03/01 · Khóa tính năng | Chốt nghiệm thu hệ thống, đóng gói bản demo, chuẩn bị slide, pitching, video dự phòng và diễn tập. | Xác nhận kết quả AI trong bản demo, rà soát chỉ số và hỗ trợ sửa lỗi. |
| 04–05/01 · Hackathon | Vận hành demo, pitching và Q&A sản phẩm. | Kiểm tra lần cuối với webcam và hỗ trợ Q&A kỹ thuật. |

Dương và Huy thống nhất hợp đồng trước khi nối runtime vào camera. Dương cần adapter và dữ liệu đối chiếu của Huy để tích hợp và kiểm thử. Huy cần bản tích hợp để xác nhận hành vi thuật toán và hiệu năng với webcam trong luồng thực.

Dương nghiệm thu luồng bật/tắt webcam, đo, hoàn tất, lịch sử và CSV, gồm mất quyền, gián đoạn và phân biệt nguồn đo. Huy nghiệm thu góc, ROM, số lần lặp, khung hình lỗi và hiệu năng theo mục tiêu thử nghiệm nội bộ. Dữ liệu mock giữ nguồn `mock` và `is_synthetic=true`; phép đo từ webcam dùng nguồn `camera` và `is_synthetic=false` trên hồ sơ demo giả lập. Kết quả thử nghiệm không xác lập độ chính xác lâm sàng.

Khi diễn tập, Dương chạy luồng webcam sau khi tích hợp đã được nghiệm thu và chuẩn bị video dự phòng đã ghi cho luồng đó. Nếu luồng AI chưa sẵn sàng, trình bày camera xem trước và luồng mô phỏng với nhãn nguồn tương ứng. Huy xác nhận phần trình bày về thuật toán và giới hạn kết quả. Xem [kế hoạch MVP và kịch bản demo](docs/PhysioLens_E08_MVP.odt) và [hợp đồng tích hợp](docs/ai-measurement-contract.md).

## Quy ước
- Làm việc qua nhánh feature và pull request vào main.
- Không commit .env, secrets, video nhận dạng hay dữ liệu bệnh nhân thật.
- Dữ liệu giả lập được đánh dấu is_synthetic=true; kết quả mô phỏng không phải kiểm định lâm sàng.
