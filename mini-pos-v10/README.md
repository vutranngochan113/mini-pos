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


## Nhân viên xem lịch sử đơn hàng không cần đăng nhập
Phiên bản này cho phép anon đọc toàn bộ `orders` và `order_items` để xem lịch sử đơn hàng trên màn hình Đơn hàng. Điều này có nghĩa bất kỳ ai có URL website đều có thể xem mã đơn, thời gian, tên người bán, mặt hàng, phương thức thanh toán và tổng tiền. Không lưu thông tin nhạy cảm khách hàng trong các trường này. Nếu không muốn công khai dữ liệu doanh thu, nên dùng mã PIN hoặc tài khoản nhân viên thay vì quyền anon.
Chạy lại `supabase/schema.sql` trong SQL Editor sau khi cập nhật để áp dụng policy mới.


## Xóa đơn hàng (chỉ Admin)
Trong Lịch sử đơn hàng, tài khoản Admin có nút Xóa. Khi xác nhận, hệ thống hoàn lại số lượng đã bán vào tồn kho, sau đó xóa đơn và chi tiết đơn trong cùng transaction. Nhân viên không có nút này và RPC từ chối tài khoản không phải Admin. Sau khi cập nhật mã nguồn, chạy lại `supabase/schema.sql` trong Supabase SQL Editor.


## Cập nhật trường Mô tả sản phẩm
- Form thêm/sửa sản phẩm có trường `Mô tả` (không bắt buộc).
- Mô tả hiển thị bên dưới tên sản phẩm ở màn hình bán hàng, gợi ý tìm kiếm và giỏ hàng bằng chữ nhỏ, nghiêng, không đậm.
- Import nhận cột `Mô tả`; export tồn kho có thêm cột này.
- Có nút `Tải template Import` để tải mẫu Excel có sẵn cột `Mô tả`.
- Sau khi cập nhật mã nguồn, chạy lại `supabase/schema.sql` trong Supabase SQL Editor để thêm cột `products.description` cho database hiện tại.


## Phân loại sản phẩm trên màn hình bán hàng
- Thêm trường `Phân loại` với các nhóm: ÁO, KHĂN, SÁCH, TÂN ƯỚC, CẤP HIỆU.
- Màn hình bán hàng có các tab nhóm; chọn tab để chỉ xem sản phẩm thuộc nhóm đó.
- Import/Export có cột `Phân loại`; cột `Size` lưu riêng size/phân loại chi tiết của sản phẩm.
- Sản phẩm cũ chưa có phân loại sẽ mặc định thuộc nhóm `ÁO`.
- Chạy lại `supabase/schema.sql` trong Supabase SQL Editor để thêm cột `category`.


## Ghi chú đơn hàng và đặt hàng trước
- Màn hình bán hàng có trường `Ghi chú` không bắt buộc; ghi chú được lưu trong đơn và hiển thị ở lịch sử.
- Bật `Đặt hàng trước` để thêm cả sản phẩm còn tồn hoặc hết tồn vào giỏ. Khi tạo đơn, hệ thống lưu trạng thái `Chờ xử lý`, phương thức thanh toán `Chưa thanh toán` và KHÔNG trừ tồn kho.
- Trong mục `Đơn hàng`, nhân viên bấm `Hoàn thành` khi hàng đã về. RPC sẽ kiểm tra tồn kho đủ cho toàn bộ đơn; nếu đủ, trừ tồn kho, cộng số đã bán và đổi trạng thái sang `Hoàn thành` trong một giao dịch. Nếu thiếu bất kỳ SKU nào, toàn bộ thao tác bị hủy và đơn vẫn `Chờ xử lý`.
- Đơn bán hàng thông thường được lưu trạng thái `Hoàn thành` và trừ tồn ngay khi thanh toán.
- Khi admin xóa đơn `Hoàn thành`, tồn kho được hoàn lại; xóa đơn `Chờ xử lý` không cộng tồn vì đơn chưa từng trừ tồn.
- **Bắt buộc:** sau khi cập nhật mã nguồn, chạy toàn bộ `supabase/schema.sql` trong Supabase SQL Editor để thêm cột `orders.note`, `orders.status`, cập nhật ràng buộc phương thức thanh toán và tạo các RPC mới.


## Hai tab bán hàng: Đặt hàng và Đặt hàng trước
- Màn hình giỏ hàng có hai tab riêng: `Đặt hàng` và `Đặt hàng trước`.
- Tab `Đặt hàng`: sản phẩm hết tồn bị disable ở danh sách và gợi ý tìm kiếm; thanh toán Tiền mặt hoặc Chuyển khoản MoMo như luồng hiện tại; đơn tạo xong có trạng thái `Hoàn thành` và trừ tồn ngay.
- Tab `Đặt hàng trước`: cho phép thêm sản phẩm hết tồn; chọn phương thức `Thanh toán khi nhận hàng`, `Tiền mặt`, hoặc `Chuyển khoản` (dùng QR MoMo hiện tại). Đơn được tạo ở trạng thái `Chờ xử lý`, chưa trừ tồn.
- Cả hai tab đều có trường `Ghi chú` không bắt buộc.
- Khi hàng về, nhân viên bấm `Hoàn thành` trong Lịch sử đơn hàng. Hệ thống kiểm tra đủ tồn cho toàn bộ đơn rồi mới trừ kho và chuyển trạng thái sang `Hoàn thành`. Nếu thiếu một SKU, đơn vẫn chờ và không có sản phẩm nào bị trừ.
- Chạy lại toàn bộ `supabase/schema.sql` trong Supabase SQL Editor để cập nhật các hàm và ràng buộc phương thức thanh toán.


## UI refinement for pre-orders
- `Hoàn thành` is disabled until current stock for every SKU in the preorder is at least the ordered quantity. It becomes enabled after stock is refilled sufficiently; the database RPC still performs its own locked stock check before deduction.
- Order note label is displayed above a separate textarea box.
- Preorder helper message: `Đơn đặt trước dành cho sản phẩm hết hàng, BHC sẽ đặt thêm & gửi hàng sau.` It retains the pale filled background and uses red text.
- Preorder payment actions are three buttons matching normal checkout: blue `Thanh toán tiền mặt`, purple `Chuyển khoản MoMo`, green `Thanh toán khi nhận hàng`. Each still creates a preorder with status `Chờ xử lý`; no stock is deducted until the employee completes the preorder after refill.


## Quyền nhân viên hoàn thành đơn đặt trước
- Nút `Hoàn thành` trong Lịch sử đơn hàng hiển thị cho cả nhân viên không đăng nhập và admin.
- Nhân viên được phép bấm khi tồn kho hiện tại đủ cho tất cả SKU trong đơn.
- Supabase cấp quyền EXECUTE RPC `complete_preorder_order` cho cả `anon` và `authenticated`; RPC tự kiểm tra trạng thái và tồn kho trước khi trừ kho.
- Chạy lại toàn bộ `supabase/schema.sql` để áp dụng quyền RPC cho nhân viên.


## Thanh toán đơn đặt trước – Thanh toán khi nhận hàng
- Khi nhân viên bấm `Hoàn thành` trên đơn có phương thức `Thanh toán khi nhận hàng`, hệ thống mở popup chọn `Tiền mặt` hoặc `Chuyển khoản`.
- Chọn xong, hệ thống gọi RPC hoàn thành đơn, kiểm tra/trừ tồn kho và cập nhật phương thức thanh toán cuối cùng thành lựa chọn của nhân viên.
- Chạy lại `supabase/schema.sql` để tạo RPC `complete_preorder_order_with_payment`.


## Chuyển khoản khi hoàn thành đơn đặt trước COD
- Khi chọn `Chuyển khoản` trong popup của đơn `Thanh toán khi nhận hàng`, mở lại popup QR MoMo như luồng thanh toán thông thường.
- QR hiển thị mã đơn và đúng tổng tiền của đơn đặt trước đang xử lý.
- Sau khi nhân viên kiểm tra giao dịch thực tế và xác nhận, hệ thống hoàn thành đơn, trừ tồn kho và cập nhật phương thức thanh toán thành `Chuyển khoản MoMo`.


## Fix nút xác nhận chuyển khoản đơn đặt trước
- Tách riêng thao tác mở popup QR và thao tác xác nhận đã nhận tiền.
- Nút `Đã nhận tiền – Hoàn thành đơn` trong popup QR gọi trực tiếp RPC hoàn tất đơn, không mở lại popup QR.

## Cập nhật BHC và Mua hàng (28/12/2026)

- Tab **Bán hàng** giữ nguyên luồng bán hàng cũ; giao diện chỉ hiển thị cho Admin và chế độ BHC.
- BHC nhận diện bằng một trong ba số điện thoại đã được cấu hình trong giao diện. Đây là nhận diện đơn giản, không phải xác thực danh tính; người biết số điện thoại có thể giả danh.
- Tab **Mua hàng** mở công khai, bắt buộc nhập Tên GLV và Lớp.
- Đặt hàng: chỉ nhận sản phẩm còn đủ kho, trừ kho ngay và tạo đơn Chờ xử lý.
- Đặt hàng trước: chỉ nhận sản phẩm hết kho, chưa trừ kho và tạo đơn Chờ xử lý.
- Khi hoàn thành đơn, hệ thống kiểm tra tồn kho và chỉ trừ kho cho đơn chưa được trừ trước đó. Lưu người hoàn thành và thời gian.
- Admin vẫn có toàn quyền Bán hàng, Đơn hàng, Sản phẩm, Tồn kho và Cài đặt.

### SQL

Chạy toàn bộ `supabase/schema.sql` trong Supabase SQL Editor để cập nhật schema và RPC. Nên sao lưu dữ liệu trước khi chạy migration. SQL này thêm cột `glv_name`, `class_name`, `stock_deducted`, `completed_by_name`, `completed_at` và thay thế các RPC tạo/hoàn thành/xóa đơn.

### Kiểm tra

Mã JSX đã được kiểm tra cú pháp bằng TypeScript transpiler (0 diagnostics). Chưa thể xác nhận `npm run build`: cài dependencies trong môi trường kiểm tra bị timeout, do đó cần chạy `npm install` và `npm run build` tại máy local hoặc CI trước khi deploy.

## Quản lý kho vật dụng

Sau khi chạy `supabase/schema.sql` hiện tại, chạy thêm file `supabase/warehouse-migration.sql` trong Supabase SQL Editor.

Tab **Quản lý kho** hiển thị cho mọi người. Admin và thành viên BHC có thể thêm/sửa/xóa; khách và các tài khoản khác chỉ xem và tìm kiếm. Mỗi vật dụng có tên, phân loại, nhóm, số lượng, size, vị trí, tình trạng, ghi chú và đường dẫn ảnh minh họa. Ảnh có thể tải trực tiếp từ điện thoại/máy tính (JPG, PNG, WEBP, tối đa 5MB); ảnh được lưu trong Supabase Storage và hiển thị công khai để mọi người tra cứu.

Lưu ý: thao tác BHC vẫn dùng nhận diện số điện thoại không OTP như yêu cầu trước đó; đây không phải xác thực danh tính mạnh.
