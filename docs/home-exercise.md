# Tập tại nhà

Giải quyết điểm nghẽn `PH-BN05` trong gói khảo sát: giữa hai lần khám, bác sĩ không biết người bệnh có tập đều, đúng góc và an toàn không. Bác sĩ kê đơn trong hồ sơ bệnh nhân, gửi link cho người bệnh và theo dõi tiến độ ngay trên đơn.

## Đơn bài tập

- Gồm động tác, bên tập, góc đích, giới hạn an toàn, số lần mỗi buổi, số buổi mỗi tuần và tổng số buổi. Hệ thống không gợi ý giá trị nào.
- Giới hạn an toàn là bắt buộc, trừ động tác duỗi khuỷu. Góc đích không được vượt giới hạn.
- Đơn đã kê không sửa được. Muốn đổi thì dừng đơn và kê đơn mới. Mỗi động tác và bên chỉ có một đơn đang áp dụng.
- Khi người bệnh bắt đầu tập, server lấy mọi thiết lập từ đơn. Trang tập không gửi giới hạn lên.
- Bộ chọn kê đơn và API chỉ nhận mã động tác chuẩn của bộ đo AI. Đơn và phiên cũ giữ nguyên để tra cứu.

## Link của người bệnh

- Link chứa token ngẫu nhiên 192 bit và không cần mật khẩu website. Token chỉ dùng được với đơn đó và các phiên của nó. Trang tập không hiện tên hay mã hồ sơ.
- Hạn link tính từ ngày tạo đơn, cộng số tuần theo lịch và 14 ngày. Hạn này áp dụng cho cả trang, API phiên, mẫu, cảnh báo và hoàn tất. Khi đã đủ số buổi, link còn hạn xem được tiến độ và kết quả, còn bắt đầu buổi mới bị chặn.
- **Đổi link** thu hồi token cũ và chốt các phiên đang mở từ dữ liệu đã lưu. **Dừng đơn** chặn xem đơn, bắt đầu và gửi mẫu mới. Trong 15 phút đầu kể từ khi dừng, một phiên đã mở vẫn có thể được đọc để khôi phục, gửi cảnh báo và hoàn tất, trong giới hạn thời hạn của token.
- `frontend/proxy.ts` chỉ cho qua đúng các đường dẫn trong `backend/app/routers/home.py`. Khi thêm route, sửa cả hai nơi.
- Phản hồi phiên công khai chỉ gồm ID phiên, trạng thái, giới hạn đã kê, số lần lặp, góc đánh giá và cờ chờ duyệt. ID hồ sơ, ID đơn, lý do duyệt và nhật ký bác sĩ chỉ thuộc API quản trị. Trang và API link có `private, no-store`, `no-referrer` và `noindex`. Log truy cập Next.js và Uvicorn bỏ đường dẫn Home. Cần cấu hình che token trong log của nền tảng hosting, tunnel và các lớp proxy bên ngoài.

## An toàn

- Người bệnh báo đau, kể cả khi trả lời lúc kết thúc, hoặc vượt giới hạn: đơn tạm dừng cho tới khi bác sĩ duyệt phiên đó trong `/reviews`.
- Mỗi đơn chỉ có một phiên đang ghi. Nếu tab khác bấm bắt đầu, server trả xung đột và giữ phiên đang chạy. Cùng tab có thể mở lại phiên đã nhận ID. Một lượt bắt đầu mới sau 30 phút không có hoạt động sẽ chốt phiên bỏ dở từ mẫu đã lưu, hoặc hủy nếu phiên không có mẫu lẫn cảnh báo.
- Người bệnh phải trả lời có đau hay không mới hoàn tất được buổi tập.

## Tiến độ

| Chỉ số | Cách tính |
|---|---|
| Đã tập | Phiên hoàn tất có ít nhất một lần lặp |
| Buổi đủ số lần | Phiên đã tập có số lần lặp không ít hơn số được kê |
| Theo lịch đến nay | Số ngày từ lúc kê × số buổi mỗi tuần ÷ 7, làm tròn xuống |
| Góc tốt nhất | Góc đánh giá tốt nhất trong các phiên đã tập, không tính mẫu bù trừ |

## Cần khoa xác nhận

- Quy tắc tạm dừng đơn, thời hạn link, cửa sổ 15 phút khi dừng, mốc phiên bỏ dở 30 phút và các câu trên trang tập cần khoa xác nhận. Hai mốc phút là quyết định vận hành của prototype.
- Cảnh báo chỉ hiện trong ứng dụng. Chưa rõ ai nhận cảnh báo ngoài giờ.
- Chưa có lệnh thoại "dừng" và chưa có đăng nhập theo vai trò, nên đơn chưa ghi người kê.
