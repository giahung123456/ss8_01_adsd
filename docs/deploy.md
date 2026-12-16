# Hướng dẫn đưa ứng dụng lên Render (gói Free, Node 22)

Tài liệu này hướng dẫn cách chạy thử bản chạy thật ở máy, đưa ứng dụng **Đặt phòng họp** lên [Render](https://render.com) bằng gói miễn phí (**Free**) với một tiến trình Node duy nhất, và cách quay lại bản trước khi cần.

## 1. Tổng quan cấu hình chạy thật

- **Phiên bản Node.js**: Node 22 trở lên (`engines.node` là `>=22.13.0` trong `package.json` và tệp `.node-version` ghim `22.18.0`), dùng sẵn mô-đun `node:sqlite` tích hợp trong Node 22.
- **Một tiến trình duy nhất**:
  - `npm run build` biên dịch giao diện React vào thư mục `dist/`.
  - `npm start` chạy `node server/index.js`, lắng nghe trên địa chỉ `0.0.0.0` và cổng lấy từ biến môi trường `PORT` (mặc định `5191` nếu không truyền `PORT`), phục vụ cả giao diện tĩnh trong `dist/` lẫn toàn bộ API `/api/...`.
- **Không cần thông tin nhạy cảm**: ứng dụng không dùng khóa API, mật khẩu hay token ngoài; không cần khai báo bí mật nào trong mã nguồn hoặc trên Render.

## 2. Tự chạy thử ở máy trước khi đưa lên mạng

1. Kiểm tra phiên bản Node trên máy (cần `v22.13.0` trở lên):

   ```bash
   node -v
   ```

2. Cài thư viện và build giao diện:

   ```bash
   npm install
   npm run build
   ```

3. Khởi động bản chạy thật với cổng bất kỳ qua biến môi trường `PORT` (ví dụ `4123`):

   - Trên **Windows PowerShell**:

     ```powershell
     $env:PORT=4123; npm start
     ```

   - Trên **macOS / Linux / Git Bash**:

     ```bash
     PORT=4123 npm start
     ```

4. Kiểm tra trên máy:
   - Mở `http://localhost:4123` trên trình duyệt: trang tải đủ giao diện (CSS/JS), hiện 3 phòng họp mẫu (`Phòng Sen`, `Phòng Trúc`, `Phòng Mai`) và dòng ghi chú bản `v0.1` ở chân trang.
   - Kiểm tra nhanh API:
     - `GET http://localhost:4123/api/rooms` trả về JSON danh sách 3 phòng.
     - `GET http://localhost:4123/api/bookings` trả về JSON danh sách lịch đặt đang hoạt động.
   - Thử thao tác trực tiếp trên giao diện: đặt lịch mới, mở mục **Lịch của tôi**, thử **Đổi giờ** và **Hủy lịch** (xác nhận có hộp thoại hỏi lại).
   - Chạy bộ kiểm chứng hạn mức 5 giờ/tuần (phải đạt `8/8`):

     ```bash
     npm run verify:quota
     ```

5. Sau khi thử xong, dừng máy chủ (`Ctrl + C`). Nếu muốn đặt lại dữ liệu mẫu ban đầu trên máy, có thể xóa tệp `server/data.db` (tệp này đã được bỏ qua trong `.gitignore`).

## 3. Chuẩn bị GitHub và gắn tag `v0.1`

Khi đã sẵn sàng đưa lên mạng, đẩy mã nguồn lên nhánh chính (`main`) của kho GitHub `giahung123456/ss8_01_adsd` và gắn thẻ mốc `v0.1`:

```bash
git push origin main
git tag -a v0.1 -m "Ban thu nghiem v0.1 cho Render Free"
git push origin v0.1
```

> Thẻ `v0.1` giúp đánh dấu chính xác phiên bản đầu tiên chạy ổn định để tiện đối chiếu hoặc quay lại về sau.

## 4. Các bước đưa lên Render (gói Free)

### Bước 1: Tạo tài khoản Render và kết nối GitHub

1. Truy cập [https://render.com](https://render.com) và chọn **Get Started for Free**.
2. Chọn đăng ký/đăng nhập bằng **GitHub** để liên kết trực tiếp với kho mã nguồn.
3. Khi GitHub hỏi cấp quyền cho ứng dụng Render, chọn cấp quyền cho kho `giahung123456/ss8_01_adsd` (nên chọn **Only select repositories** và chỉ tích đúng repo này).

### Bước 2: Tạo dịch vụ Web Service

1. Trên **Render Dashboard**, bấm **New +** → chọn **Web Service**.
2. Chọn kho GitHub `giahung123456/ss8_01_adsd` → bấm **Connect**.

### Bước 3: Điền thông số cấu hình

Điền đúng các mục sau:

- **Name**: tên dịch vụ tùy chọn, ví dụ `ss8-01-adsd` (Render sẽ cấp địa chỉ dạng `https://<ten-dich-vu>.onrender.com`).
- **Language / Runtime**: `Node` (Render tự nhận phiên bản Node 22 từ tệp `.node-version` và `engines.node`).
- **Branch**: `main`.
- **Region**: chọn vùng gần người dùng nhất (ví dụ **Singapore**).
- **Root Directory**: để trống.
- **Build Command**:

  ```bash
  npm install --include=dev && npm run build
  ```

  *(Dùng `--include=dev` để chắc chắn `vite` và `@vitejs/plugin-react` luôn được cài ngay cả khi Render đặt `NODE_ENV=production`.)*

- **Start Command**:

  ```bash
  npm start
  ```

- **Instance Type**: chọn **Free** (miễn phí).
- **Environment Variables**: không cần thêm biến nào (Render tự truyền biến `PORT`, ứng dụng tự đọc `process.env.PORT` và lắng nghe trên `0.0.0.0`). Không khai báo khóa API, mật khẩu hay token.
- **Bản thiết lập nhanh (`render.yaml`)**: repo đã có sẵn tệp `render.yaml` khai báo đúng `runtime: node`, `plan: free`, `buildCommand: npm install --include=dev && npm run build`, `startCommand: npm start` để dùng với **New + → Blueprint** hoặc điền tay ở **New + → Web Service** như các bước trên.

### Bước 4: Triển khai

1. Bấm **Deploy Web Service** (hoặc **Create Web Service**).
2. Mở tab **Logs** để theo dõi quá trình `npm install && npm run build` và khởi động `npm start`.
3. Khi trạng thái chuyển sang **Live** và log hiển thị `API: http://localhost:...`, ứng dụng đã sẵn sàng truy cập qua địa chỉ `https://<ten-dich-vu>.onrender.com`.

## 5. Kiểm tra sau khi đưa lên mạng

1. Mở địa chỉ `https://<ten-dich-vu>.onrender.com` trên máy tính và trên màn hình nhỏ (~375px):
   - Hiện đầy đủ 3 thẻ phòng họp, không lỗi phông chữ, không tràn ngang.
   - Chân trang hiển thị dòng ghi chú bản thử nghiệm `v0.1` chạy gói miễn phí.
2. Kiểm tra trực tiếp hai đường dẫn API trên trình duyệt hoặc dòng lệnh:
   - `https://<ten-dich-vu>.onrender.com/api/rooms`
   - `https://<ten-dich-vu>.onrender.com/api/bookings`
3. Thực hiện một lượt kiểm tra tính năng đầy đủ:
   - Đặt mới 1 lịch họp và kiểm tra lịch hiện trong mục **Lịch của tôi**.
   - Đổi giờ lịch đó và hủy lịch (xác nhận có hỏi trước khi hủy).
   - Tải lại trang (F5) trên đường dẫn giao diện bất kỳ (ví dụ `/rooms`) để chắc chắn máy chủ trả về giao diện đúng.

## 6. Giới hạn gói miễn phí của Render và dữ liệu SQLite

Khi dùng gói **Free** của Render cho bản `v0.1`, cần nắm rõ và báo trước cho người dùng thử các giới hạn sau:

- **Tự ngủ sau 15 phút không có truy cập**: nếu trong 15 phút liên tiếp không có yêu cầu nào gửi tới trang web, Render sẽ tự động tạm dừng tiến trình (spin down).
- **Khởi động lại mất khoảng ~1 phút**: lượt truy cập đầu tiên sau khi dịch vụ ngủ phải chờ khoảng 30–60 giây (có thể lâu hơn một chút tùy thời điểm) để máy chủ thức dậy (cold start).
- **Dữ liệu SQLite `server/data.db` không được lưu vĩnh viễn**:
  - Ứng dụng lưu toàn bộ dữ liệu vào tệp SQLite cục bộ `server/data.db`.
  - Gói Free của Render sử dụng ổ đĩa tạm (ephemeral filesystem) và không đi kèm ổ đĩa bền vững (Persistent Disk).
  - Vì vậy, **mỗi khi dịch vụ ngủ rồi thức dậy, bị khởi động lại, hoặc khi deploy bản mới**, tệp `server/data.db` sẽ bị xóa và ứng dụng tự khởi tạo lại đúng bộ dữ liệu mẫu ban đầu (3 phòng họp và 3 lịch mẫu).
  - Bản `v0.1` trên Render Free phù hợp để chạy thử, demo và lấy góp ý. Khi cần lưu dữ liệu thực tế lâu dài, cần chuyển sang gói có Persistent Disk hoặc cơ sở dữ liệu quản lý độc lập (ví dụ PostgreSQL).

## 7. Cách quay lại bản trước (Rollback)

Nếu bản mới đưa lên gặp lỗi, có thể quay lại bản ổn định trước đó bằng một trong hai cách sau:

### Cách 1: Quay lại trực tiếp trên Render Dashboard (nhanh nhất)

1. Đăng nhập [Render Dashboard](https://dashboard.render.com) và mở dịch vụ Web Service của ứng dụng.
2. Vào mục **Events** (hoặc **Deploys**) để xem danh sách các lần triển khai trước đó.
3. Tìm lần triển khai ổn định gần nhất (ví dụ bản ứng với mốc `v0.1`).
4. Bấm **Rollback to this deploy** (hoặc mở chi tiết lần deploy đó rồi chọn **Rollback**) để Render đưa máy chủ chạy lại bản cũ.

> Lưu ý: cách này giúp khôi phục dịch vụ ngay lập tức, nhưng mã nguồn trên nhánh `main` của GitHub vẫn đang ở commit mới. Hãy đồng bộ lại nhánh `main` bằng Git theo Cách 2 để lần deploy sau không đưa lỗi quay lại.

### Cách 2: Quay lại bằng Git (đồng bộ cả GitHub lẫn Render)

1. Xem danh sách commit gần đây để xác định commit gây lỗi hoặc kiểm tra tag `v0.1`:

   ```bash
   git log --oneline -n 10
   git tag -l
   ```

2. Chọn một trong hai lệnh an toàn (không viết lại lịch sử Git):
   - **Hoàn tác một commit cụ thể gây lỗi**:

     ```bash
     git revert <ma-commit-loi>
     git push origin main
     ```

   - **Khôi phục toàn bộ mã nguồn về đúng mốc tag `v0.1`** bằng một commit mới:

     ```bash
     git checkout v0.1 -- .
     git commit -m "Rollback ve ban on dinh v0.1"
     git push origin main
     ```

3. Nếu dịch vụ Render đang bật **Auto-Deploy**, Render sẽ tự động build và chạy lại bản vừa đẩy lên. Nếu tắt Auto-Deploy, vào Render Dashboard bấm **Manual Deploy** → **Deploy latest commit**.
4. Sau khi trạng thái trở lại **Live**, mở lại trang chủ và `/api/rooms`, `/api/bookings` để xác nhận dịch vụ hoạt động ổn định.
