MINI POS V14 - CHỌN VẬT DỤNG VÀ XÓA HÀNG LOẠT

- Trong tab Quản lý kho, Admin và Ban Hành Chánh có thể tick chọn từng vật dụng.
- Có checkbox Chọn tất cả cho các vật dụng đang hiển thị theo bộ lọc/tìm kiếm hiện tại.
- Nút Xóa mục đã chọn hiển thị số lượng được chọn và hỏi xác nhận trước khi xóa.
- Admin xóa theo lệnh delete ... in(id,...); BHC gọi RPC bhc_delete_warehouse_item cho từng mục, giữ nguyên cơ chế phân quyền hiện có.
- Khách/nhân viên không có quyền quản lý kho không thấy checkbox hoặc nút xóa hàng loạt.
- Không thay đổi schema Supabase, không cần SQL migration.
