# QA Phase 6 · Bài tập tại nhà

Nhánh `feature/phase-6-home-exercise-integration` bắt đầu từ `d4e998aa8c2679ed0b90e508cc1d018bd6e50aaf` trên `origin/main`. Commit Phase 5B `9fd5429` đã có trong main. Nhánh Home của Huy ở `aaec26211fd35cd545630b1de997c8c1c986f4e9`, với tổ tiên chung `592fbe3a7f664d1a2489d7cd3b63ccfcbe2f8de7`. Kết quả tích hợp được chuẩn bị cục bộ với hai nhánh lịch sử để Dương duyệt commit.

## Xử lý xung đột

- `README.md` giữ hướng dẫn xác thực và giới hạn demo của Phase 5B, thêm link Home và hướng dẫn migration v2.
- `backend/tests/test_rehabilitation_api.py` giữ các ca concurrency, CSV và catalog của Phase 5B. Kiểm tra OpenAPI tính cả nhóm route đơn và Home.
- `frontend/features/use-live-session.ts` dùng client theo phạm vi workspace hoặc Home. Giữ gửi lại lô camera, danh sách cảnh báo chờ gửi, invalidation của hàng duyệt và cơ chế mở lại phiên.
- `frontend/proxy.ts` giữ Basic Auth workspace, kiểm tra cấu hình triển khai, chuyển tiếp khóa API và `no-store`. Chỉ các đường dẫn Home đúng phạm vi được miễn mật khẩu workspace. Đường xuất CSV và API quản lý đơn vẫn nằm sau mật khẩu workspace khi bật xác thực.

## Kết quả tích hợp và giới hạn

- Hệ thống dùng lại luồng tạo/dừng đơn, bên đo, đích đo, giới hạn, số lần/buổi và lịch từ Huy. Bộ chọn và API kê đơn sử dụng danh mục AI chuẩn. Bản ghi động tác cũ giữ nguyên cho lịch sử. Phiên Home lấy thiết lập từ đơn và gửi mẫu nguồn camera.
- Quyền sở hữu và hạn token được kiểm tra trong cùng giao dịch với thao tác phiên. Hai tab chỉ tạo được một phiên mở trên cùng đơn. Thử lại đúng lô camera trả các mẫu cũ. Sau khi đơn hoàn tất, link còn hạn có thể xem tiến độ và kết quả; API chặn tạo thêm phiên. Sau khi hết hạn, link đóng trên toàn bộ API Home.
- Đổi link thu hồi token cũ và chốt phiên cũ từ dữ liệu đã lưu. Dừng đơn có cửa sổ phục hồi và gửi cảnh báo/hoàn tất cho phiên đã mở tối đa 15 phút, trong hạn của token. Một phiên không hoạt động 30 phút có thể được chốt khi có lượt bắt đầu tiếp theo. Hai mốc này là quyết định vận hành prototype cần khoa xác nhận. Khi mất phản hồi ngay lúc tạo phiên và trình duyệt chưa có ID, lần bấm lại bị chặn nếu phiên đã được tạo. Giải quyết qua workspace hoặc sau mốc không hoạt động.
- Home API loại ID hồ sơ, ID đơn và nhật ký duyệt khỏi phản hồi phiên. Mẫu công khai bỏ ID bản ghi, ID phiên và thời gian ghi tuyệt đối. Backend và proxy đặt chính sách chống cache, không gửi referrer và không lập chỉ mục Home. Log truy cập của Next.js/Uvicorn bỏ đường dẫn Home. Hosting/tunnel bên ngoài cần kiểm tra cấu hình log riêng. Demo vẫn dùng hồ sơ giả lập và quyền workspace hiện là mật khẩu dùng chung.
- Luồng giả lập trình duyệt kiểm tra kê đơn, sao chép link, camera, mẫu lưu, nút đau, giữ đơn, bác sĩ duyệt, mở lại và thu hồi bằng dừng đơn. Bộ test backend sắp xếp lô theo timestamp để xác nhận dữ liệu hợp lệ, tiến độ, trùng lô, quyền sở hữu và xử lý phiên cũ. Giữ quy tắc ROM, chuyển duyệt và tiến độ của nhánh gốc.

## SQLite và phục hồi

Đã kiểm tra tạo mới v2, nâng tệp thử từ v0/v1, giữ bệnh nhân, phiên và mẫu, khóa ngoại, seed và từ chối schema mới hơn. Trước khi chạy Docker, lưu bản sao v1 bằng SQLite Backup API, phục hồi vào tệp riêng và đối chiếu từng cột cũ sau khi nâng lên v2. Kết quả đối chiếu gồm 16 hồ sơ, 5 động tác, 247 phiên và 19.947 mẫu. Docker Windows khởi động với volume đã nâng schema v2, `quick_check=ok`, 0 vi phạm khóa ngoại, giữ nguyên số bản ghi. Health, dashboard trực tiếp/qua proxy và frontend trả kết quả.

## Kiểm thử tự động

| Kiểm tra | Kết quả |
|---|---|
| Backend `python -m pytest -v` và `python -m ruff check .` | 112 ca qua, Ruff qua |
| `python -m pytest -q evaluation/tests` | 12 ca qua với dữ liệu tự tạo |
| Frontend `npm ci`, `npm run lint`, `npm test` và `npm run build` | Qua, gồm 23 ca unit test |
| Frontend `npm run test:e2e` | 24 ca qua, 0 lỗi, 2 ca video thật bỏ qua vì chưa đặt `PHYSIOLENS_POSE_VIDEO` |
| Docker `config -q`, `up --build -d --force-recreate --wait`, `ps` | Qua, backend khỏe và frontend hoạt động |
| Smoke test xác thực bằng Docker tạm | Workspace và CSV yêu cầu đăng nhập. Link Home mở không cần mật khẩu workspace và nhận đúng header riêng tư. Phiên công khai không lộ trường quản trị. Đổi link vô hiệu hóa token cũ. Hai log ứng dụng được kiểm tra không in token |

## Checklist nghiệm thu webcam Phase 6

- [ ] Dương mở hồ sơ giả lập, kê một động tác chuẩn với bên và lịch thử, sao chép link qua trình duyệt thứ hai và kiểm tra thời hạn hiển thị/trạng thái của đơn. Quan sát chỉ báo camera và thử từ chối rồi cấp lại quyền.
- [ ] Dương và Huy thực hiện một buổi webcam hợp lệ, kiểm tra đo theo đúng bên, góc, ROM, số lần, mất landmark rồi phục hồi. Hoàn tất, tải lại và đối chiếu lịch sử/CSV ở workspace với tiến độ Home.
- [ ] Mở cùng link ở hai tab, thao tác đồng thời và xác nhận chỉ một phiên được tạo. Tải lại tab đã ghi và mở lại phần đã lưu. Thử mất mạng lúc lưu mẫu và lúc hoàn tất.
- [ ] Thử nút đau và vượt giới hạn đã cấu hình với tình huống giả lập hoặc người tình nguyện được phép. Mở hàng chờ từ workspace, rà lý do, xác nhận giữ đơn và duyệt để mở lại.
- [ ] Kiểm tra link sai, hết hạn, đổi link, dừng đơn đang mở và thử đọc/ghi khác đơn. Kiểm tra màn hình hẹp, bàn phím, reduced motion và hệ thống log của môi trường triển khai.

Huy tiếp tục đối chiếu góc, ROM, số lần lặp, mất tracking, độ tin cậy và bù trừ với dữ liệu tham chiếu được phép dùng. Benchmark MediaPipe, RTMPose, ViTPose và xác nhận ngưỡng/câu hướng dẫn thuộc đợt xác nhận chuyên môn. Phase 6 chưa có điểm benchmark mới hoặc kết quả nghiệm thu webcam vật lý riêng cho Home.

**Kết luận · PASS cho tích hợp tự động trong phạm vi prototype.** Đề xuất duyệt merge commit cục bộ sau khi review. Checklist webcam Phase 6 và xác nhận chuyên môn còn mở.

## Hồi quy khôi phục phiên sau khi dừng đơn

Khi người tập tải lại trang Home trong cùng tab, API đơn có thể trả 410 trong khi phiên đang mở vẫn được phép kết thúc. Trang dùng ID phiên lưu trong tab để hỏi API phiên hiện có. Chỉ khi API xác nhận phiên đang mở mới hiện nút khôi phục. Người tập có thể đọc lại mẫu và hoàn tất từ phần đã lưu, không cần bật camera. Trang dừng đơn không hiện thông tin đơn, tùy chọn bắt đầu phiên hay điều khiển ghi mẫu. Khi kiểm tra phiên bị từ chối, trang hiển thị link không còn hiệu lực.

Các route và quy tắc quyền của backend giữ nguyên. Phiên chỉ khôi phục được trước mốc sớm hơn giữa hạn token và thời điểm dừng cộng 15 phút, với token còn hiệu lực và đúng quyền sở hữu. Kiểm thử backend đặt đồng hồ đúng trước và tại cả hai mốc. Playwright chạy luồng dừng đơn, tải lại, khôi phục mẫu, hoàn tất và tải lại lần nữa. Ca UI hết hạn mô phỏng phản hồi 410 của API phiên, còn mốc hết hạn thật được kiểm tra ở backend.

| Lệnh | Kết quả sau bản sửa |
|---|---|
| `python -m pytest -v` và `python -m ruff check .` | 114 ca qua, Ruff qua |
| `npm run lint`, `npm test`, `npm run build` | Qua, gồm 23 ca unit test |
| `npm run test:e2e` | 26 ca qua, 0 lỗi, 2 ca video thật bỏ qua vì chưa đặt `PHYSIOLENS_POSE_VIDEO` |
