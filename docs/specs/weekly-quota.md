# Spec: Hạn mức giờ đặt phòng theo tuần

## Vấn đề
Trên ứng dụng Đặt phòng họp (`starter-booking-app`), một số người đặt giữ phòng quá nhiều giờ trong cùng một tuần khiến người khác khó tìm được phòng họp trống. Chị Linh yêu cầu giới hạn tổng số giờ đặt phòng mỗi tuần cho từng người.

## Phạm vi
- **Làm**:
  - Áp dụng hạn mức tối đa **5 giờ/tuần** (`300 phút/tuần`) cho mỗi người đặt (`owner`), tính gộp trên **tất cả các phòng họp**.
  - Kiểm tra hạn mức ở cả hai luồng: **đặt phòng mới** (`POST /api/bookings`, màn "Đặt phòng") và **đổi giờ làm lịch dài thêm** (`PATCH /api/bookings/:id/reschedule`, màn "Lịch của tôi").
  - Tính tuần lịch từ **Thứ Hai đến hết Chủ Nhật**; tính thời lượng chính xác theo phút (`HH:MM`).
  - Không tính lịch đã hủy (`cancelled_at` khác `null`) vào tổng giờ tuần.
  - Từ chối thao tác khi vượt hạn mức, giữ nguyên dữ liệu cũ và hiển thị thông báo lỗi tiếng Việt nêu rõ: **số giờ đã dùng trong tuần**, **hạn mức tuần (`5 giờ`)** và **số giờ còn lại**.
- **Không làm** (ở phiên bản đầu):
  - Màn hình quản trị để tự thay đổi con số hạn mức (tạm cố định `5 giờ/tuần` trong hằng số cấu hình).
  - Miễn trừ hạn mức hoặc phân quyền riêng cho lễ tân đặt hộ, trưởng nhóm hay quản lý.
  - Luồng xin duyệt ngoại lệ cho cuộc họp gấp.
  - Thanh hiển thị tiến độ/số giờ còn lại cố định trên màn "Đặt phòng" trước khi bấm đặt.
  - Tự động hủy các lịch đã đặt từ trước của người đang vượt hạn mức.

## Hành vi
1. **Xác định tuần của một ngày `date` (`YYYY-MM-DD`)**:
   - Tuần bắt đầu từ **Thứ Hai (`00:00`)** và kết thúc hết **Chủ Nhật (`23:59`)** chứa ngày `date`.
   - Ví dụ: mọi ngày từ `2026-12-14` (Thứ Hai) đến `2026-12-20` (Chủ Nhật) thuộc cùng tuần `14/12`; ngày `2026-12-21` (Thứ Hai) sang tuần kế tiếp (`21/12–27/12`).
2. **Tính tổng thời lượng đã đặt trong tuần (`usedMinutes`) của `owner`**:
   - Lấy tất cả bản ghi trong bảng `bookings` thỏa: cùng `owner`, `cancelled_at IS NULL`, và `date` nằm trong khoảng `[mondayOfWeek, sundayOfWeek]` (tính gộp mọi `room_id`).
   - Thời lượng mỗi lịch tính chính xác theo phút: `duration = toMinutes(end_time) - toMinutes(start_time)` (ví dụ `14:00–15:30` = `90 phút` = `1,5 giờ`).
   - Hạn mức tối đa: `WEEKLY_QUOTA_MINUTES = 300` (`5 giờ`).
3. **Khi đặt phòng mới (`POST /api/bookings`)**:
   - Sau khi kiểm tra thông tin đầu vào hợp lệ (`endTime > startTime`) và không trùng phòng, tính `projectedMinutes = usedMinutes + newDuration`.
   - Nếu `projectedMinutes <= 300`: cho phép đặt phòng bình thường (`HTTP 201`).
   - Nếu `projectedMinutes > 300`: từ chối (`HTTP 400`), không thêm dòng vào CSDL, và trả về lời báo lỗi tiếng Việt nêu rõ đã dùng, hạn mức và số giờ còn lại (với `remaining = max(0, 300 - usedMinutes)`), ví dụ:
     `"Vượt hạn mức 5 giờ/tuần (đã dùng 2,5 giờ, còn lại 2,5 giờ)."`
4. **Khi đổi giờ lịch (`PATCH /api/bookings/:id/reschedule`)**:
   - Tính `oldDuration` của lịch đang đổi và `newDuration` của khung giờ mới (cùng ngày nên thuộc cùng tuần).
   - Tính `projectedMinutes = usedMinutes - oldDuration + newDuration`.
   - Cho phép đổi giờ (hủy dòng cũ bằng `cancelled_at` và thêm dòng mới theo `AGENTS.md`) nếu **một trong hai điều kiện sau đúng**:
     - `newDuration <= oldDuration` (rút ngắn hoặc giữ nguyên thời lượng — không làm tăng tổng giờ tuần), **HOẶC**
     - `projectedMinutes <= 300` (có kéo dài thêm nhưng tổng tuần vẫn trong hạn mức `5 giờ`).
   - Ngược lại (`newDuration > oldDuration` **VÀ** `projectedMinutes > 300`): từ chối (`HTTP 400`), giữ nguyên lịch cũ trong giao diện và CSDL, và báo rõ số giờ đã dùng, hạn mức `5 giờ/tuần` và số giờ còn lại.
5. **Khi hủy lịch (`PATCH /api/bookings/:id/cancel`)**:
   - Đánh dấu `cancelled_at` như hiện tại; số giờ của lịch vừa hủy lập tức không còn được cộng vào `usedMinutes` của tuần đó.

## Trường hợp biên
1. **Chạm đúng biên trên (`5,0 giờ` = `300 phút`)**: đặt mới hoặc đổi giờ kéo dài làm tổng tuần vừa tròn `300 phút` → **cho phép** (chỉ chặn khi lớn hơn hẳn `300 phút`).
2. **Vượt quá biên dù chỉ ít phút (ví dụ `305 phút` hoặc `330 phút` = `5,5 giờ`)**: tính chính xác theo phút nên vẫn bị **chặn** và báo lỗi rõ.
3. **Lịch có giờ lẻ (phút không tròn giờ)**: ví dụ `14:00–15:30` tính đúng `90 phút` (`1,5 giờ`), không làm tròn lên `2 giờ` hay xuống `1 giờ`.
4. **Ranh giới giữa hai tuần (Chủ Nhật → Thứ Hai)**: đặt thêm lịch vào `Thứ Hai, 21/12` thuộc tuần mới `21/12–27/12`, không cộng dồn với các lịch trong tuần `14/12–20/12`; lịch ngày `Chủ Nhật, 20/12` vẫn tính vào tuần `14/12–20/12`.
5. **Lịch đã hủy (`cancelled_at IS NOT NULL`)**: người đã dùng đủ `5 giờ` trong tuần, sau đó hủy 1 lịch `1 giờ` → tổng tuần giảm còn `4 giờ`, được phép đặt thêm tối đa `1 giờ` trong tuần đó.
6. **Đổi giờ làm lịch dài thêm**: không tính trùng lịch cũ (trừ `oldDuration` trước khi cộng `newDuration`); nếu vượt `5 giờ` thì chặn đổi giờ và giữ nguyên lịch cũ.
7. **Người đã vượt hạn mức từ trước (ví dụ dữ liệu sẵn có tổng `6,0 giờ` trong tuần `14/12`)**:
   - Các lịch đã có được **giữ nguyên**, không tự động hủy.
   - **Đặt mới** thêm lịch trong tuần `14/12` → bị **chặn** (báo đã dùng `6 giờ`, còn lại `0 giờ`).
   - **Đổi giờ làm dài thêm** (ví dụ từ `1,0 giờ` thành `1,5 giờ`, tổng thành `6,5 giờ`) → bị **chặn**, giữ nguyên lịch cũ.
   - **Đổi giờ rút ngắn lại** (ví dụ từ `2,0 giờ` thành `1,5 giờ`, tổng giảm từ `6,0 giờ` xuống `5,5 giờ` tuy vẫn `> 5 giờ` nhưng `newDuration <= oldDuration`) hoặc **dời sang khung giờ khác cùng thời lượng** → **cho phép**, tuân thủ hủy dòng cũ + thêm dòng mới.
   - **Hủy lịch** → **cho phép**, giúp giảm tổng giờ về `<= 5 giờ`.
8. **Nhiều người dùng và nhiều phòng họp**:
   - Lịch của người khác (ví dụ `Hà`, `'Phỏng vấn'`, `14/12`, `13:30–14:30`) **không** cộng vào tổng giờ của `Nam`.
   - Các lịch của cùng `Nam` ở nhiều phòng khác nhau (`Phòng Sen`, `Phòng Trúc`, `Phòng Mai`) được **cộng gộp** chung vào hạn mức `5 giờ/tuần`.
9. **Kiểm tra đồng nhất ở phía máy chủ**: cả hai endpoint `POST /api/bookings` và `PATCH /api/bookings/:id/reschedule` phải tự kiểm tra hạn mức trên CSDL (không chỉ kiểm tra ở giao diện).

## Tiêu chí nghiệm thu

*(Dữ liệu mẫu ban đầu của `starter-booking-app`: trong tuần `14/12–20/12`, `Nam` đang có 2 lịch chưa hủy: `"Họp nhóm tuần"` `14/12` `09:00–10:00` = `1,0 giờ` ở Phòng Sen và `"Demo cho khách"` `15/12` `14:00–15:30` = `1,5 giờ` ở Phòng Mai → tổng `2,5 giờ`; `Hà` có 1 lịch `"Phỏng vấn"` `14/12` `13:30–14:30` = `1,0 giờ` ở Phòng Trúc.)*

| STT | Cho trước | Khi | Thì |
|---|---|---|---|
| 1 | Dữ liệu mẫu ban đầu (`Nam` đang có `2,5 giờ` trong tuần `14/12–20/12`; lịch của `Hà` không tính cho `Nam`) | Ở màn "Đặt phòng", `Nam` đặt `"Workshop thiết kế"` ở Phòng Sen, ngày `2026-12-16` (Thứ Tư), `09:00–11:30` (`2,5 giờ`) | Đặt thành công (tổng vừa đúng `5,0 giờ`), hiện `"Đã đặt phòng"`; `npm run show:bookings` có thêm dòng mới của `Nam` với `cancelled_at` là `null` |
| 2 | `Nam` đã có đủ `5,0 giờ` chưa hủy trong tuần `14/12–20/12` (tiếp sau TC1) | Ở màn "Đặt phòng", `Nam` đặt `"Họp nhanh"` ở Phòng Trúc, ngày `2026-12-17` (Thứ Năm), `10:00–10:30` (`0,5 giờ`) | Bị chặn (tổng sẽ thành `5,5 giờ > 5,0 giờ`), hiện thông báo lỗi tiếng Việt nêu rõ hạn mức `5 giờ/tuần`, đã dùng `5 giờ`, còn lại `0 giờ`; `npm run show:bookings` không có thêm dòng `"Họp nhanh"` |
| 3 | `Nam` đang có đủ `5,0 giờ` trong tuần `14/12–20/12` | Ở màn "Đặt phòng", `Nam` đặt `"Họp đầu tuần mới"` ở Phòng Sen, ngày `2026-12-21` (Thứ Hai tuần kế tiếp), `09:00–11:00` (`2,0 giờ`) | Đặt thành công vì `2026-12-21` thuộc tuần `21/12–27/12` (tuần mới tính từ Thứ Hai), không cộng dồn với tuần `14/12–20/12` |
| 4 | `Nam` đang có đủ `5,0 giờ` trong tuần `14/12–20/12` (gồm `"Họp nhóm tuần"` `1,0 giờ`) | Ở màn "Lịch của tôi", `Nam` hủy `"Họp nhóm tuần"`, rồi sang màn "Đặt phòng" đặt `"Họp bổ sung"` ở Phòng Trúc, ngày `2026-12-18` (Thứ Sáu), `09:00–10:00` (`1,0 giờ`) | Hủy xong tổng tuần còn `4,0 giờ`; đặt `"Họp bổ sung"` thành công (tổng thành `5,0 giờ`), chứng minh lịch đã hủy không tính vào hạn mức |
| 5 | `Nam` đang có `4,5 giờ` trong tuần `14/12–20/12` (`Họp nhóm tuần` `14/12` `09:00–10:00` + `Demo cho khách` `15/12` `14:00–15:30` + `"Đào tạo nội bộ"` `16/12` `13:00–15:00` ở Phòng Trúc) | Ở màn "Lịch của tôi", đổi giờ `"Họp nhóm tuần"` (Phòng Sen, `14/12`) từ `09:00–10:00` (`1,0 giờ`) thành `09:00–11:00` (`2,0 giờ`) | Bị chặn (tổng mới `4,5 − 1,0 + 2,0 = 5,5 giờ > 5,0 giờ`), hiện báo lỗi rõ đã dùng `4,5 giờ` / hạn mức `5 giờ` / còn lại `0,5 giờ`; `"Họp nhóm tuần"` giữ nguyên `09:00–10:00` trên web và trong `npm run show:bookings` |
| 6 | Tiếp trạng thái TC5 (`Nam` đang có `4,5 giờ` trong tuần `14/12–20/12`) | Ở màn "Lịch của tôi", đổi giờ `"Họp nhóm tuần"` từ `09:00–10:00` (`1,0 giờ`) thành `09:00–10:30` (`1,5 giờ`) | Thành công (tổng mới `4,5 − 1,0 + 1,5 = 5,0 giờ <= 5,0 giờ`); thẻ hiện `09:00–10:30`; `npm run show:bookings` còn dòng cũ `09:00–10:00` có `cancelled_at` và có dòng mới `09:00–10:30` |
| 7 | Dữ liệu có sẵn trước khi bật tính năng: `Nam` đã có tổng `6,0 giờ` chưa hủy trong tuần `14/12–20/12` (gồm 1 lịch `2,0 giờ` ở Phòng Sen ngày `16/12` `09:00–11:00`) | (a) Đặt thêm lịch mới `0,5 giờ` trong tuần `14/12`; (b) Đổi lịch `2,0 giờ` thành `2,5 giờ`; (c) Đổi lịch `2,0 giờ` rút ngắn thành `1,5 giờ` (`09:00–10:30`) | Các lịch cũ giữ nguyên không bị tự động hủy; (a) và (b) đều bị chặn và báo rõ đã dùng `6 giờ` / còn lại `0 giờ`; (c) thành công vì rút ngắn thời lượng (`1,5 <= 2,0`), tổng tuần giảm từ `6,0 giờ` còn `5,5 giờ` |
| 8 | Dữ liệu mẫu ban đầu (`Nam` đang có `2,5 giờ` ở Phòng Sen + Phòng Mai; `Hà` có `1,0 giờ` ở Phòng Trúc) | Đặt thêm cho `Nam` lịch `"Tổng kết"` ở Phòng Trúc (`2026-12-20`, Chủ Nhật, `09:00–12:00` = `3,0 giờ`) | Bị chặn (tổng gộp cả 3 phòng của `Nam` là `2,5 + 3,0 = 5,5 giờ > 5,0 giờ`, đồng thời Chủ Nhật `20/12` vẫn thuộc tuần `14/12–20/12`); CSDL giữ nguyên |

