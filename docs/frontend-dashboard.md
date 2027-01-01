# Dashboard PhysioLens

- Next.js App Router giữ phần vỏ và route ở phía máy chủ. Các phần tương tác trong `frontend/features` lấy dữ liệu qua client có kiểu dữ liệu dùng chung trong `frontend/lib`. TanStack Query quản lý truy vấn và làm mới tổng quan, phiên và phép đo sau khi ghi.
- Tailwind CSS và các token trong `frontend/app/globals.css` định nghĩa nền, chữ, biên, trạng thái, biểu đồ và chuyển động. Deep Forest `#123933`, Clinical Teal `#247E63`, Motion Lime `#C9F862` và Sterile White `#F5F7F5` tạo hệ màu. Be Vietnam Pro và Geist Mono được đóng gói cục bộ với ứng dụng.
- Các thành phần Button, Input và Dialog dựa trên shadcn New York và Radix MIT, được điều chỉnh theo hệ màu. TanStack Table v8 quản lý sắp xếp, phân trang, Recharts hiển thị lịch sử, và Lucide cung cấp biểu tượng. [shadcn/ui](https://ui.shadcn.com) · [Radix UI](https://www.radix-ui.com) · [Recharts](https://recharts.org).
- Motion dùng cho chỉ báo điều hướng, chuyển tab, quỹ đạo khuỷu tay và hiệu ứng hiện tổng kết. CSS xử lý hiệu ứng vào trang và hover. Magic UI Number Ticker (MIT) chỉ dùng cho số lượng tổng quan. Các giá trị đo trong tổng kết hiện ngay từ API với tối đa một chữ số thập phân. Ứng dụng tôn trọng `prefers-reduced-motion`. [Magic UI Number Ticker](https://magicui.design/docs/components/number-ticker) · [Motion](https://motion.dev/docs/react-accessibility).
- Ảnh `frontend/public/motion-study.webp` là tác phẩm minh họa tạo riêng cho trang tổng quan bằng ImageGen.

Yêu cầu ảnh gốc dùng công cụ ImageGen tích hợp.

```text
Create one wide editorial photographic bitmap for the right half of a premium Vietnamese rehabilitation tracking dashboard hero. Photorealistic studio close-up of a single adult Southeast Asian person's bent arm from shoulder to fingertips, wearing an unbranded muted forest-green sports T-shirt, no face or identifiable personal details. Person at right, fist and forearm angled up toward the middle, naturally shaped elbow anchored at lower right. Deep forest green monochrome surroundings (#123933), soft muted teal grazing light with realistic warm skin, subtle film grain. Faint lime instrumentation rings and three tiny landmark dots as an elegant editorial overlay around the elbow, no labels. Keep left 40% a smooth very dark green negative-space blend for overlaid web text. Restrained product photography, sharp interesting framing, horizontal layout. No text, no numerals, no logo, no watermark, no UI boxes.
```

## Camera và bộ nhận diện

- `Live` giữ lựa chọn nguồn đo và khóa lựa chọn khi phiên mô phỏng đang khởi tạo, ghi, hoàn tất hoặc chờ xử lý. Màn hình dùng chung bố cục monitor, chế độ mở rộng và thành phần điều khiển. Camera có khung căn tay và lớp phủ dành cho landmark.
- `useCamera` quản lý danh sách thiết bị và vòng đời `MediaStream`. Quyền chỉ được yêu cầu từ thao tác bật hoặc đổi thiết bị khi đang kết nối. Hook làm mới danh sách sau khi cấp quyền và khi nhận `devicechange`. Thiết bị đã chọn được yêu cầu bằng ID chính xác.
- Khi đổi nguồn, đổi thiết bị, tắt camera hoặc rời trang, hook vô hiệu hóa yêu cầu trước đó và dừng các track. Nếu trình duyệt cấp quyền cho yêu cầu cũ sau đó, hook dừng ngay các track trả về. Sự kiện `ended` chuyển trạng thái sang gián đoạn. `pagehide` giải phóng camera khi rời tài liệu.
- `CameraWorkspace` gắn stream vào `HTMLVideoElement.srcObject` và xóa liên kết khi stream đổi hoặc màn hình bị tháo. Luồng video chỉ tồn tại trong trình duyệt. Hook camera và workspace không gọi API phiên hoặc phép đo.
- `usePoseEngine` chuyển từng khung hình cho adapter và vẽ landmark lên canvas. Suy luận chạy trong Web Worker, vì `detectForVideo` chặn luồng gọi nó và có thể làm treo giao diện trên máy chậm.
- `useLiveSession` nhận khung hình qua `record`, tạo phiên `measurement_source=camera` và ghi mẫu qua `recordMeasurements`. Dữ liệu lưu chỉ gồm số đo, không có hình ảnh hay landmark.

## Ghi phiên mô phỏng

Client lấy sự kiện từ mock adapter Python rồi tạo phiên qua API. Đồng hồ đơn điệu `performance.now()` điều phối mẫu theo `timestamp_ms`. Các yêu cầu ghi mẫu chạy nối tiếp. Màn hình chỉ hiển thị mẫu được API xác nhận. Dừng phiên hủy lịch phát, chờ mẫu đang gửi và yêu cầu API tính tổng kết tại giờ máy chủ. Mẫu mô phỏng mất theo dõi tạo khoảng trống trên đồ thị và làm mờ góc cuối của hình minh họa.

Nếu không biết kết quả một lần ghi, client dừng phát. Người dùng kiểm tra bản ghi trên máy chủ trước khi hoàn tất phần đã lưu. Lịch sử cho phép mở lại một phiên đang diễn ra kể cả sau khi đóng trang. Nếu lỗi xảy ra ngay khi tạo phiên và chưa nhận được ID, client dẫn người dùng sang lịch sử để xác nhận.

ROM quan sát là chênh lệch cực đại và cực tiểu của các góc hợp lệ đã được máy chủ xác nhận. Tổng kết hiển thị ROM từ API. Giá trị chỉ được làm tròn khi định dạng hiển thị. Các lô seed mới giữ độ chính xác đầy đủ của mẫu mô phỏng. Lô đã tạo vẫn giữ giá trị đã lưu khi chạy lại seed. Mất theo dõi làm mờ tư thế hợp lệ gần nhất và hiện chú thích. Cung góc và cổ tay cùng dùng một giá trị góc trong chuyển động minh họa.

Thời lượng đo là `max(timestamp_ms)` từ đầu phiên, gồm cả mẫu không hợp lệ, và trống nếu chưa có mẫu. Thời lượng phiên hoàn tất là `ended_at - started_at`. Trong lúc ghi, đồng hồ phiên hiển thị thời gian đã qua. Bảng lịch sử hiển thị thời lượng phiên từ dữ liệu phiên. Màn hình chi tiết và tổng kết hiển thị cả hai.

Ngày hiển thị, bộ lọc và biểu đồ tổng quan dùng `Asia/Ho_Chi_Minh`. Biểu đồ nhóm theo ngày bắt đầu phiên ở Việt Nam. UTC tiếp tục là định dạng lưu trữ và trao đổi API.

<<<<<<< HEAD
## Bàn giao cho giai đoạn 5B

Adapter camera có thể cung cấp sự kiện theo hợp đồng `MeasurementCreate` tại cùng đường vào ghi mẫu, chọn `measurement_source=camera` và đặt `is_synthetic=false`. `JointDisplay` nhận tùy chọn `pose` gồm tọa độ vai, khuỷu và cổ tay trong hệ tọa độ hiển thị 380 × 264. Lớp tích hợp camera cần chuẩn hóa tọa độ và giữ trạng thái hợp lệ của mẫu. Lịch sử, biểu đồ và tổng kết vẫn dùng dữ liệu API. [Hợp đồng AI hiện có](ai-measurement-contract.md).

Nguyễn Triều Dương phụ trách UX, tích hợp adapter và kiểm thử hệ thống cho luồng camera, lưu phiên, lịch sử và CSV. Trịnh Gia Huy bàn giao runtime, tọa độ và trạng thái tracking, kiểm thử thuật toán và xác nhận kết quả trên bản tích hợp. QA hệ thống kiểm tra cả chế độ mô phỏng và camera, gồm nhãn nguồn đo, thao tác đổi hoặc tắt camera và tình huống mất quyền hay gián đoạn.

Nguyễn Quốc Việt, thành viên phụ, góp ý luồng sử dụng và UI/UX, đồng thời hỗ trợ kiểm thử thủ công khi cần. Dương phụ trách nghiệm thu hệ thống, còn Huy xác nhận kết quả AI.
=======
Quy ước góc, đếm lần lặp và lấy mẫu của camera nằm trong [hợp đồng đo lường](ai-measurement-contract.md).
>>>>>>> 63ab114 (feat: measure joints by camera and apply the clinical ROM rules)
