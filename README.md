# Mini POS Online

Ứng dụng POS responsive chạy trên Vercel, dùng Supabase Auth + PostgreSQL. Bản này là nền tảng triển khai online; dữ liệu không còn lưu Local Storage.

## 1. Cấu hình Supabase
1. Mở Supabase project.
2. Vào SQL Editor → New query.
3. Mở `supabase/schema.sql`, copy toàn bộ và Run.
4. Vào Authentication → Providers → Email: bật Email provider.
5. Tạo user Admin đầu tiên trong Authentication → Users → Add user.
6. Lấy UUID user vừa tạo, chạy trong SQL Editor:
   ```sql
   update public.profiles
   set role='admin', full_name='Quản trị viên'
   where id='UUID_CUA_ADMIN';
   ```
7. Đăng xuất/đăng nhập lại để tải role mới.

Nhân viên: Admin tạo user tại Authentication → Users → Add user. Trigger tự tạo profile với role `staff`. Cập nhật tên:
```sql
update public.profiles set full_name='Tên nhân viên' where id='UUID_NHAN_VIEN';
```
Không bật public sign-up nếu chỉ muốn Admin tạo tài khoản.

## 2. Chạy local
```bash
npm install
cp .env.example .env
```
Điền `.env`:
```env
VITE_SUPABASE_URL=https://axhqoxhscmhzmhgtugkb.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_xxx
```
Sau đó:
```bash
npm run dev
```

## 3. Deploy Vercel
- Import GitHub repository `vutrangngochan113/mini-pos`.
- Framework preset: Vite.
- Build command: `npm run build`.
- Output directory: `dist`.
- Environment Variables:
  - `VITE_SUPABASE_URL` = Project URL
  - `VITE_SUPABASE_PUBLISHABLE_KEY` = Publishable key
- Deploy.

## 4. Quyền truy cập
- Staff: bán hàng, xem tồn kho và lịch sử đơn hàng; không được CRUD sản phẩm/cài đặt.
- Admin: CRUD sản phẩm, import Excel/CSV, export tồn kho, cấu hình ngưỡng tồn kho và QR URL.
- Tất cả giao dịch bán hàng đi qua RPC `create_pos_order`, khóa dòng sản phẩm và trừ tồn kho nguyên tử.
- Mã đơn là DH + 4 chữ số. Vì chỉ có 10.000 mã có thể có, khi trùng mã hệ thống cần tạo lại mã rồi thử lại.

## 5. Chú ý trước khi vận hành
- QR MoMo tĩnh hiện được giữ từ bản Mini POS HTML trước trong `public/momo-qr.jpg`. Nhân viên phải tự kiểm tra giao dịch trên ứng dụng MoMo rồi mới bấm xác nhận.
- Không đưa Secret key hoặc service_role key lên frontend/GitHub. Chỉ dùng Publishable key.
- Bật RLS; không bỏ các policy trong `supabase/schema.sql`.
- Test kỹ trên staging: tạo tài khoản admin/staff, nhập sản phẩm, hai máy bán cùng SKU, thanh toán MoMo, kiểm tra tồn kho.
- Nếu hai đơn cùng sinh một mã DHxxxx, unique constraint từ chối đơn; thử lại với mã mới. Không dùng mã 4 chữ số làm khóa nội bộ.
- Dữ liệu lịch sử cũ trong Local Storage không tự chuyển sang database. Cần export/import dữ liệu sản phẩm; đơn lịch sử cũ chưa được migrate tự động.
- Nên backup database định kỳ và kiểm thử phục hồi.

## 6. Hạn chế của bản khởi tạo
- Tạo tài khoản nhân viên hiện làm qua Supabase Dashboard, chưa có màn hình quản trị user trong app.
- QR MoMo dùng ảnh tĩnh được nhúng từ bản trước.
- Import Excel cập nhật theo SKU (ghi đè giá/tồn kho); hãy kiểm tra file trước khi nhập.
- Cần cấu hình email/SMTP nếu muốn quy trình xác minh email và reset mật khẩu hoàn chỉnh.


## Nhân viên không cần đăng nhập
Nhân viên mở website và chọn “Vào bán hàng – không cần đăng nhập”, sau đó nhập tên người bán. Vai trò anon chỉ được đọc danh mục sản phẩm/cài đặt tối thiểu và gọi RPC tạo đơn; không được sửa sản phẩm, đọc lịch sử đơn hoặc cấu hình. Ai có đường link đều có thể tạo đơn, vì vậy chỉ chia sẻ link nội bộ. Nếu đã chạy schema cũ, chạy lại toàn bộ `supabase/schema.sql` sau khi cập nhật.
