# Nhật ký bản 0.1

Link chạy: *(điền link `https://<ten-dich-vu>.onrender.com` ngay sau khi bấm Deploy trên Render theo `docs/deploy.md`)*
Dịch vụ dùng: Render (Free Web Service, Node 22)
Commit gắn tag v0.1: `v0.1` (xem `git rev-parse --short v0.1`, chứa bản build chạy thật từ commit `4805bdd` và nhật ký phát hành này)

## Từng task trong plan

| Task | Lời giao (tóm tắt) | Bạn kiểm bằng cách | Kết quả | Chỗ agent làm lệch |
|---|---|---|---|---|
| Task 1: Module tính tuần & kiểm tra hạn mức (`server/quota.js`) | Giao chỉ làm Task 1 trong `docs/plans/weekly-quota.md`, tạo duy nhất `server/quota.js` tính tuần Thứ Hai–Chủ Nhật, `toMinutes`, `formatHoursVi`, `getWeeklyUsedMinutes`, `checkWeeklyQuota` (`300 phút/tuần`), không commit. | Chạy `node -e` kiểm `getWeekRange('2026-12-20')` và `getWeekRange('2026-12-21')`, `formatHoursVi(90/150/300)`, biên `300`/`305` phút trên SQLite in-memory, bỏ qua `cancelled_at` & lịch của `Hà`, và trạng thái có sẵn `360` phút (rút ngắn qua, kéo dài/đặt mới chặn). | Đạt (`ddb9024`) | `getWeekRange` trả về khóa `{start, end}` thay vì `{monday, sunday}` như ghi nháp trong plan. Kiểm thấy tên nhất quán nội bộ và qua đủ mốc biên nên giữ nguyên. |
| Task 2: Tích hợp hạn mức vào API (`server/index.js`) | Giao chỉ làm Task 2, sửa duy nhất `server/index.js` gắn `checkWeeklyQuota` vào `POST /api/bookings` và `PATCH /api/bookings/:id/reschedule` (kiểm trùng phòng `409` trước, vượt hạn mức trả `400` tiếng Việt, giữ nguyên CSDL), không commit. | Khởi chạy `node server/index.js`, gửi HTTP `POST /api/bookings` chạm biên `5,0 giờ` (`201`), vượt `5,5 giờ` (`400`, báo rõ `5 giờ/tuần`, `đã dùng 5 giờ, còn lại 0 giờ`), sang Thứ Hai tuần mới `2026-12-21` (`201`), đối chiếu bảng CSDL bằng `npm run show:bookings`. | Đạt (`b3af0fc`) | Không lệch so với spec; đã soát diff thấy thêm kiểm tra định dạng ngày/giờ chặt chẽ bằng `parseIsoDate` và `parseTimeMinutes`. |
| Task 3: Hiển thị lỗi hạn mức & responsive (`src/BookingForm.jsx`, `src/styles.css`) | Giao chỉ làm Task 3, phân biệt báo thành công (xanh) và báo lỗi hạn mức (đỏ `#b3121b`), giữ nguyên form khi lỗi, không thêm thanh tiến độ cố định ngoài spec, gọn trên mobile `375px`, chạy `npm run build`, không commit. | Chạy `npm run server` + `npm run dev`, mở trình duyệt Chrome (desktop `1280x800` và mobile `375x812`) bấm thử đặt chạm `5,0 giờ`, đặt vượt `5,5 giờ` (thấy lỗi đỏ giữ nguyên ô nội dung), đặt tuần mới `21/12`, hủy lịch rồi đặt bù, đổi giờ vượt biên trên `Lịch của tôi`, đo `scrollWidth === 375` không tràn ngang. | Đạt (`9178936`) | Không lệch spec; xác nhận không thêm thanh tiến độ cố định (`hasQuotaBarBeforeSubmit: false`) và giữ thông báo lỗi hiển thị trong lúc người dùng sửa giờ để dễ đối chiếu số giờ còn lại. |
| Task 4: Bộ kiểm chứng 8 tiêu chí trên CSDL tạm (`server/db.js`, `scripts/verify-quota.mjs`, `package.json`) | Giao chỉ làm Task 4, thêm hỗ trợ `DB_PATH` trong `server/db.js`, tạo `scripts/verify-quota.mjs` và script `npm run verify:quota` chạy đủ TC1–TC8 trên CSDL tạm, chạy kiểm và `npm run build`, không commit. | Chạy `npm run verify:quota` (đạt `8/8`), `npm run build` thành công, kiểm tra `server/data.db` không bị tạo/thay đổi bẩn. | Đạt (`0936686`) | Plan ghi sửa 3 tệp nhưng agent sửa thêm 2 dòng trong `server/index.js` (`const PORT = Number(process.env.PORT) || 5191`) để script chạy trên cổng rảnh tránh đụng cổng `5191`. Đã đọc diff thấy an toàn và có lợi cho bước deploy nên giữ lại. |
| Chuẩn bị bản chạy thật (`prompt-deploy.txt`) | Dùng nguyên câu trong `prompt-deploy.txt` với đích **Render Free (Node 22)**: `npm run build` + `npm start` chạy 1 tiến trình trên `PORT`, thêm `.node-version`, ghi chú SQLite ở chân trang, viết `docs/deploy.md`, không commit. | Chạy `npm run build`, chạy `PORT=4123 npm start`, kiểm chứng HTTP `GET /` (HTML + bundle JS), `GET /rooms` (SPA fallback `200`), `GET /api/rooms` (3 phòng), `GET /api/bookings` (3 lịch), `GET /api/nonexistent` (`404`), và chạy lại `npm run verify:quota` (`8/8`). | Đạt (`4805bdd`) | Agent làm chạm line-ending 3 tệp không thuộc phạm vi (`scripts/verify-quota.mjs`, `server/db.js`, `src/BookingForm.jsx`) và bị treo nền ở bước tự thử server; đã dừng tiến trình, hoàn tác 3 tệp thừa bằng `git checkout --`, tự kiểm chứng lại toàn bộ rồi mới commit. |

## Tiêu chí nghiệm thu của spec

| Tiêu chí | Ở máy | Trên mạng |
|---|---|---|
| TC1: Dữ liệu mẫu (`Nam` `2,5 giờ`), đặt `"Workshop thiết kế"` Phòng Sen `2026-12-16` `09:00–11:30` (`2,5 giờ`, tổng vừa `5,0 giờ`) → thành công, hiện `"Đã đặt phòng"`, có dòng mới trong CSDL. | Đạt (bấm trực tiếp trên trình duyệt + `npm run verify:quota`) | *(Mở link Render bằng điện thoại kiểm lại sau khi Deploy)* |
| TC2: Tiếp TC1 (`Nam` đủ `5,0 giờ`), đặt `"Họp nhanh"` Phòng Trúc `2026-12-17` `10:00–10:30` (`0,5 giờ`) → bị chặn, báo lỗi đỏ nêu rõ `5 giờ/tuần`, `đã dùng 5 giờ`, `còn lại 0 giờ`, không thêm vào CSDL. | Đạt (bấm trực tiếp trên trình duyệt + `npm run verify:quota`) | *(Mở link Render bằng điện thoại kiểm lại sau khi Deploy)* |
| TC3: `Nam` đủ `5,0 giờ` tuần `14/12–20/12`, đặt `"Họp đầu tuần mới"` Phòng Sen `2026-12-21` (Thứ Hai tuần mới) `09:00–11:00` → thành công. | Đạt (bấm trực tiếp trên trình duyệt + `npm run verify:quota`) | *(Kiểm thêm sau khi Deploy nếu cần)* |
| TC4: `Nam` đủ `5,0 giờ`, hủy `"Họp nhóm tuần"` (`1,0 giờ`) ở `Lịch của tôi` rồi đặt `"Họp bổ sung"` Phòng Trúc `2026-12-18` `09:00–10:00` (`1,0 giờ`) → thành công. | Đạt (bấm trực tiếp trên trình duyệt + `npm run verify:quota`) | *(Kiểm thêm sau khi Deploy nếu cần)* |
| TC5: `Nam` có `4,5 giờ`, ở `Lịch của tôi` đổi giờ `"Họp nhóm tuần"` `09:00–10:00` → `09:00–11:00` (`2,0 giờ`, tổng `5,5 giờ`) → bị chặn, báo đã dùng `4,5 giờ` / còn lại `0,5 giờ`, giữ nguyên `09:00–10:00`. | Đạt (bấm kiểm đổi giờ vượt biên trên trình duyệt + `npm run verify:quota`) | *(Kiểm thêm sau khi Deploy nếu cần)* |
| TC6: Tiếp TC5, đổi giờ `"Họp nhóm tuần"` `09:00–10:00` → `09:00–10:30` (`1,5 giờ`, tổng `5,0 giờ`) → thành công, dòng cũ có `cancelled_at`, thêm dòng mới `09:00–10:30`. | Đạt (`npm run verify:quota` đối chiếu bảng SQLite) | *(Kiểm thêm sau khi Deploy nếu cần)* |
| TC7: Dữ liệu sẵn `6,0 giờ` trong tuần `14/12`: giữ nguyên lịch cũ; đặt mới `0,5 giờ` & kéo dài `2,0→2,5 giờ` bị chặn (báo đã dùng `6 giờ`, còn lại `0 giờ`); rút ngắn `2,0→1,5 giờ` thành công (tổng còn `5,5 giờ`). | Đạt (`npm run verify:quota` kịch bản TC7) | *(Kiểm thêm sau khi Deploy nếu cần)* |
| TC8: Dữ liệu mẫu (`Nam` `2,5 giờ`, `Hà` `1,0 giờ`), đặt cho `Nam` `"Tổng kết"` Phòng Trúc `2026-12-20` (Chủ Nhật) `09:00–12:00` (`3,0 giờ`) → bị chặn (gộp 3 phòng = `5,5 giờ > 5,0 giờ`), CSDL giữ nguyên. | Đạt (`npm run verify:quota` kịch bản TC8) | *(Kiểm thêm sau khi Deploy nếu cần)* |

## Cách quay lại bản trước

1. **Quay lại ngay trên Render Dashboard (nhanh nhất):** Mở dịch vụ trên [Render Dashboard](https://dashboard.render.com) → tab **Events** (hoặc **Deploys**) → chọn lần triển khai ổn định gần nhất (tương ứng mốc `v0.1`) → bấm **Rollback to this deploy**.
2. **Quay lại đồng bộ qua Git (không viết lại lịch sử):**
   - Hoàn tác 1 commit gây lỗi: `git revert <ma-commit-loi>` rồi `git push origin main`.
   - Hoặc đưa toàn bộ mã nguồn về đúng tag `v0.1`: `git checkout v0.1 -- .`, commit `Rollback ve ban on dinh v0.1`, rồi `git push origin main` (Render tự build lại nếu bật Auto-Deploy, hoặc bấm **Manual Deploy** → **Deploy latest commit**).
   - Xem chi tiết đầy đủ tại [docs/deploy.md](docs/deploy.md).

## Giới hạn người dùng thử cần biết

- Ứng dụng bản `v0.1` chạy trên gói **Render Free** nên **tự ngủ sau 15 phút không có truy cập**; lượt mở đầu tiên sau khi ngủ mất khoảng **30–60 giây** để khởi động lại.
- Tệp dữ liệu SQLite (`server/data.db`) nằm trên ổ đĩa tạm của gói miễn phí nên **mọi lịch vừa đặt/đổi/hủy sẽ quay về dữ liệu mẫu ban đầu (3 phòng và 3 lịch mẫu)** mỗi khi dịch vụ ngủ, khởi động lại hoặc deploy lại. Thông tin này cũng được hiển thị ở chân trang web cho người dùng thử.
- Bản `v0.1` chưa có đăng nhập (dùng chung người dùng thử cố định `Nam`) và hạn mức cố định `5 giờ/tuần` tính từ Thứ Hai đến Chủ Nhật.
