# Tập tại nhà

Giải quyết điểm nghẽn `PH-BN05` trong gói khảo sát: giữa hai lần khám, bác sĩ không biết người bệnh có tập đều, đúng góc và an toàn không. Bác sĩ kê đơn trong hồ sơ bệnh nhân, gửi link cho người bệnh và theo dõi tiến độ ngay trên đơn.

## Đơn bài tập

- Gồm động tác, bên tập, góc đích, giới hạn an toàn, số lần mỗi buổi, số buổi mỗi tuần và tổng số buổi. Hệ thống không gợi ý giá trị nào.
- Giới hạn an toàn là bắt buộc, trừ động tác duỗi khuỷu. Góc đích không được vượt giới hạn.
- Đơn đã kê không sửa được. Muốn đổi thì dừng đơn và kê đơn mới. Mỗi động tác và bên chỉ có một đơn đang áp dụng.
- Khi người bệnh bắt đầu tập, server lấy mọi thiết lập từ đơn. Trang tập không gửi giới hạn lên.

## Link của người bệnh

- Link chứa token ngẫu nhiên 192 bit và không cần mật khẩu website. Token chỉ dùng được với đơn đó và các phiên của nó. Trang tập không hiện tên hay mã hồ sơ.
- Link hết hạn 14 ngày sau khi hết lịch tập. **Đổi link** hủy link cũ ngay. **Dừng đơn** hủy luôn link. Buổi đang tập vẫn gửi được cảnh báo và hoàn tất.
- `frontend/proxy.ts` chỉ cho qua đúng các đường dẫn trong `backend/app/routers/home.py`. Khi thêm route, sửa cả hai nơi.

## An toàn

- Người bệnh báo đau, kể cả khi trả lời lúc kết thúc, hoặc vượt giới hạn: đơn tạm dừng cho tới khi bác sĩ duyệt phiên đó trong `/reviews`.
- Nếu trình duyệt bị đóng giữa chừng, lần bắt đầu sau sẽ đóng phiên cũ và đưa cảnh báo vào danh sách chờ.
- Người bệnh phải trả lời có đau hay không mới hoàn tất được buổi tập.

## Tiến độ

| Chỉ số | Cách tính |
|---|---|
| Đã tập | Phiên hoàn tất có ít nhất một lần lặp |
| Buổi đủ số lần | Phiên đã tập có số lần lặp không ít hơn số được kê |
| Theo lịch đến nay | Số ngày từ lúc kê × số buổi mỗi tuần ÷ 7, làm tròn xuống |
| Góc tốt nhất | Góc đánh giá tốt nhất trong các phiên đã tập, không tính mẫu bù trừ |

## Cần khoa xác nhận

- Quy tắc tạm dừng đơn, thời gian chờ 14 ngày và các câu trên trang tập do nhóm đề xuất.
- Cảnh báo chỉ hiện trong ứng dụng. Chưa rõ ai nhận cảnh báo ngoài giờ.
- Chưa có lệnh thoại "dừng" và chưa có đăng nhập theo vai trò, nên đơn chưa ghi người kê.
