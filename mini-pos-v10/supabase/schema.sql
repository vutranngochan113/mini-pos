
-- Mini POS: chạy toàn bộ file này trong Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  role text not null default 'staff' check (role in ('admin','staff')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  sku text not null unique,
  name text not null,
  variant text not null default '',
  price numeric(14,2) not null default 0 check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  sold integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.products add column if not exists description text not null default '';
alter table public.products add column if not exists category text not null default 'ÁO';

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_code text not null unique,
  seller_id uuid references auth.users(id),
  seller_name text not null,
  total numeric(14,2) not null check (total >= 0),
  payment_method text not null check (payment_method in ('Tiền mặt','Chuyển khoản MoMo')),
  status text not null default 'Đã thanh toán',
  created_at timestamptz not null default now()
);
alter table public.orders alter column seller_id drop not null;
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id),
  sku text not null,
  product_name text not null,
  variant text not null default '',
  unit_price numeric(14,2) not null,
  quantity integer not null check (quantity > 0),
  line_total numeric(14,2) not null
);
create table if not exists public.app_settings (
  id integer primary key default 1 check (id=1),
  low_stock_threshold integer not null default 5,
  momo_qr_url text,
  updated_at timestamptz not null default now()
);
insert into public.app_settings(id) values(1) on conflict do nothing;

create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.profiles where id=auth.uid() and active=true); $$;
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.profiles where id=auth.uid() and active=true and role='admin'); $$;

-- Tự tạo hồ sơ staff khi tài khoản được tạo trong Supabase Auth.
-- Admin xóa đơn hàng: hoàn lại tồn kho theo từng sản phẩm và xóa đơn + chi tiết trong một transaction.
create or replace function public.admin_delete_pos_order(p_order_id uuid)
returns void language plpgsql security definer set search_path=public
as $$
begin
  if not public.is_admin() then
    raise exception 'Bạn không có quyền xóa đơn hàng';
  end if;
  perform 1 from public.orders where id=p_order_id for update;
  if not found then
    raise exception 'Không tìm thấy đơn hàng';
  end if;
  update public.products p
  set stock=p.stock+x.quantity
  from (
    select product_id, sum(quantity)::integer as quantity
    from public.order_items
    where order_id=p_order_id and product_id is not null
    group by product_id
  ) x
  where p.id=x.product_id;
  delete from public.orders where id=p_order_id;
end;
$$;
revoke all on function public.admin_delete_pos_order(uuid) from public, anon;
grant execute on function public.admin_delete_pos_order(uuid) to authenticated;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=public
as $$
begin
 insert into public.profiles(id,full_name,role)
 values(new.id, coalesce(new.raw_user_meta_data->>'full_name',''), 'staff')
 on conflict(id) do nothing;
 return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.app_settings enable row level security;

drop policy if exists "profile self or admin read" on public.profiles;
create policy "profile self or admin read" on public.profiles for select to authenticated
using (id=auth.uid() or public.is_admin());
drop policy if exists "admin manage profiles" on public.profiles;
create policy "admin manage profiles" on public.profiles for update to authenticated
using(public.is_admin()) with check(public.is_admin());

drop policy if exists "active read products" on public.products;
create policy "active read products" on public.products for select to authenticated using(public.is_active_user());
drop policy if exists "public read products for POS" on public.products;
create policy "public read products for POS" on public.products for select to anon using(true);
drop policy if exists "admin insert products" on public.products;
create policy "admin insert products" on public.products for insert to authenticated with check(public.is_admin());
drop policy if exists "admin update products" on public.products;
create policy "admin update products" on public.products for update to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists "admin delete products" on public.products;
create policy "admin delete products" on public.products for delete to authenticated using(public.is_admin());

drop policy if exists "active read orders" on public.orders;
create policy "active read orders" on public.orders for select to authenticated using(public.is_active_user());
drop policy if exists "public read orders for POS" on public.orders;
create policy "public read orders for POS" on public.orders for select to anon using(true);
drop policy if exists "active read order items" on public.order_items;
create policy "active read order items" on public.order_items for select to authenticated using(public.is_active_user());
drop policy if exists "public read order items for POS" on public.order_items;
create policy "public read order items for POS" on public.order_items for select to anon using(true);
drop policy if exists "active read settings" on public.app_settings;
create policy "active read settings" on public.app_settings for select to authenticated using(public.is_active_user());
drop policy if exists "public read settings for POS" on public.app_settings;
create policy "public read settings for POS" on public.app_settings for select to anon using(true);
drop policy if exists "admin update settings" on public.app_settings;
create policy "admin update settings" on public.app_settings for update to authenticated using(public.is_admin()) with check(public.is_admin());

-- Giao dịch bán hàng nguyên tử: kiểm tra tồn kho, trừ kho và ghi đơn trong một transaction.
create or replace function public.create_pos_order(
 p_order_code text, p_seller_name text, p_payment_method text,
 p_items jsonb
) returns uuid
language plpgsql security definer set search_path=public
as $$
declare v_order_id uuid; v_total numeric(14,2):=0; v_item jsonb; v_product public.products%rowtype;
begin
 if auth.uid() is not null and not public.is_active_user() then raise exception 'Tài khoản không hoạt động'; end if;
 if length(trim(p_seller_name))=0 then raise exception 'Thiếu tên nhân viên bán hàng'; end if;
 if p_payment_method not in ('Tiền mặt','Chuyển khoản MoMo') then raise exception 'Phương thức thanh toán không hợp lệ'; end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Đơn hàng chưa có sản phẩm'; end if;
 for v_item in select * from jsonb_array_elements(p_items) loop
   select * into v_product from public.products where sku=(v_item->>'sku') for update;
   if not found then raise exception 'Không tìm thấy SKU %',v_item->>'sku'; end if;
   if (v_item->>'quantity')::integer < 1 then raise exception 'Số lượng không hợp lệ'; end if;
   if v_product.stock < (v_item->>'quantity')::integer then raise exception 'Không đủ tồn kho cho SKU %',v_product.sku; end if;
   v_total:=v_total + v_product.price * (v_item->>'quantity')::integer;
 end loop;
 insert into public.orders(order_code,seller_id,seller_name,total,payment_method)
 values(p_order_code,auth.uid(),trim(p_seller_name),v_total,p_payment_method) returning id into v_order_id;
 for v_item in select * from jsonb_array_elements(p_items) loop
   select * into v_product from public.products where sku=(v_item->>'sku') for update;
   update public.products set stock=stock-(v_item->>'quantity')::integer,
     sold=sold+(v_item->>'quantity')::integer, updated_at=now() where id=v_product.id;
   insert into public.order_items(order_id,product_id,sku,product_name,variant,unit_price,quantity,line_total)
   values(v_order_id,v_product.id,v_product.sku,v_product.name,v_product.variant,v_product.price,
     (v_item->>'quantity')::integer,v_product.price*(v_item->>'quantity')::integer);
 end loop;
 return v_order_id;
end; $$;
revoke all on function public.create_pos_order(text,text,text,jsonb) from public;
grant execute on function public.create_pos_order(text,text,text,jsonb) to authenticated, anon;

grant select on public.profiles,public.products,public.orders,public.order_items,public.app_settings to authenticated;
grant select on public.products, public.app_settings, public.orders, public.order_items to anon;
grant insert,update,delete on public.products to authenticated;
grant update on public.profiles,public.app_settings to authenticated;

-- Cần tạo admin đầu tiên sau khi đăng ký tài khoản:
-- update public.profiles set role='admin', full_name='Tên quản trị' where id=(select id from auth.users where email='EMAIL_ADMIN');


-- Ghi chú, trạng thái và đặt hàng trước.
alter table public.orders add column if not exists note text not null default '';
alter table public.orders add column if not exists status text not null default 'Hoàn thành';
alter table public.orders drop constraint if exists orders_payment_method_check;
alter table public.orders add constraint orders_payment_method_check
  check (payment_method in ('Tiền mặt','Chuyển khoản MoMo','Chưa thanh toán','Thanh toán khi nhận hàng'));

create or replace function public.create_pos_order_v2(
 p_order_code text, p_seller_name text, p_payment_method text,
 p_items jsonb, p_note text default '', p_preorder boolean default false
) returns uuid
language plpgsql security definer set search_path=public
as $$
declare v_order_id uuid; v_total numeric(14,2):=0; v_item jsonb; v_product public.products%rowtype;
begin
 if auth.uid() is not null and not public.is_active_user() then raise exception 'Tài khoản không hoạt động'; end if;
 if length(trim(p_seller_name))=0 then raise exception 'Thiếu tên nhân viên bán hàng'; end if;
 if p_preorder then
   if p_payment_method not in ('Thanh toán khi nhận hàng','Tiền mặt','Chuyển khoản MoMo') then
     raise exception 'Phương thức thanh toán đơn đặt trước không hợp lệ';
   end if;
 elsif p_payment_method not in ('Tiền mặt','Chuyển khoản MoMo') then
   raise exception 'Phương thức thanh toán không hợp lệ';
 end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Đơn hàng chưa có sản phẩm'; end if;
 for v_item in select * from jsonb_array_elements(p_items) loop
   select * into v_product from public.products where sku=(v_item->>'sku') for update;
   if not found then raise exception 'Không tìm thấy SKU %',v_item->>'sku'; end if;
   if (v_item->>'quantity')::integer < 1 then raise exception 'Số lượng không hợp lệ'; end if;
   if not p_preorder and v_product.stock < (v_item->>'quantity')::integer then raise exception 'Không đủ tồn kho cho SKU %',v_product.sku; end if;
   v_total:=v_total + v_product.price * (v_item->>'quantity')::integer;
 end loop;
 insert into public.orders(order_code,seller_id,seller_name,total,payment_method,note,status)
 values(p_order_code,auth.uid(),trim(p_seller_name),v_total,p_payment_method,coalesce(trim(p_note),''),case when p_preorder then 'Chờ xử lý' else 'Hoàn thành' end)
 returning id into v_order_id;
 for v_item in select * from jsonb_array_elements(p_items) loop
   select * into v_product from public.products where sku=(v_item->>'sku') for update;
   if not p_preorder then
     update public.products set stock=stock-(v_item->>'quantity')::integer,
       sold=sold+(v_item->>'quantity')::integer, updated_at=now() where id=v_product.id;
   end if;
   insert into public.order_items(order_id,product_id,sku,product_name,variant,unit_price,quantity,line_total)
   values(v_order_id,v_product.id,v_product.sku,v_product.name,v_product.variant,v_product.price,
     (v_item->>'quantity')::integer,v_product.price*(v_item->>'quantity')::integer);
 end loop;
 return v_order_id;
end; $$;
revoke all on function public.create_pos_order_v2(text,text,text,jsonb,text,boolean) from public;
grant execute on function public.create_pos_order_v2(text,text,text,jsonb,text,boolean) to authenticated, anon;

create or replace function public.complete_preorder_order(p_order_id uuid)
returns void language plpgsql security definer set search_path=public
as $$
declare v_order public.orders%rowtype; v_item record; v_product public.products%rowtype;
begin
 if auth.uid() is not null and not public.is_active_user() then raise exception 'Tài khoản không hoạt động'; end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Không tìm thấy đơn hàng'; end if;
 if v_order.status<>'Chờ xử lý' then raise exception 'Đơn hàng không ở trạng thái Chờ xử lý'; end if;
 for v_item in select product_id,sku,sum(quantity)::integer quantity from public.order_items
   where order_id=p_order_id group by product_id,sku loop
   if v_item.product_id is null then raise exception 'Sản phẩm % không còn liên kết tồn kho',v_item.sku; end if;
   select * into v_product from public.products where id=v_item.product_id for update;
   if not found then raise exception 'Không tìm thấy sản phẩm %',v_item.sku; end if;
   if v_product.stock<v_item.quantity then raise exception 'Chưa đủ tồn kho cho % (cần %, hiện có %)',v_item.sku,v_item.quantity,v_product.stock; end if;
 end loop;
 for v_item in select product_id,sum(quantity)::integer quantity from public.order_items
   where order_id=p_order_id and product_id is not null group by product_id loop
   update public.products set stock=stock-v_item.quantity,sold=sold+v_item.quantity,updated_at=now()
   where id=v_item.product_id;
 end loop;
 update public.orders set status='Hoàn thành' where id=p_order_id;
end; $$;
revoke all on function public.complete_preorder_order(uuid) from public;
grant execute on function public.complete_preorder_order(uuid) to authenticated, anon;

-- Chỉ hoàn tồn khi xóa đơn đã hoàn thành; đơn chờ xử lý chưa từng trừ tồn.
create or replace function public.admin_delete_pos_order(p_order_id uuid)
returns void language plpgsql security definer set search_path=public
as $$
declare v_status text;
begin
 if not public.is_admin() then raise exception 'Bạn không có quyền xóa đơn hàng'; end if;
 select status into v_status from public.orders where id=p_order_id for update;
 if not found then raise exception 'Không tìm thấy đơn hàng'; end if;
 if v_status='Hoàn thành' then
   update public.products p set stock=p.stock+x.quantity
   from (select product_id,sum(quantity)::integer quantity from public.order_items
     where order_id=p_order_id and product_id is not null group by product_id) x
   where p.id=x.product_id;
 end if;
 delete from public.orders where id=p_order_id;
end; $$;


-- Nhân viên POS (không đăng nhập) và tài khoản nhân viên được phép hoàn thành đơn đặt trước.
-- Hàm tự kiểm tra trạng thái đơn và tồn kho; không yêu cầu quyền admin.
grant execute on function public.complete_preorder_order(uuid) to anon, authenticated;


-- Hoàn thành đơn đặt trước COD sau khi nhân viên chọn hình thức thanh toán thực tế.
create or replace function public.complete_preorder_order_with_payment(
 p_order_id uuid, p_payment_method text
) returns void
language plpgsql security definer set search_path=public
as $$
declare v_order public.orders%rowtype;
begin
 if p_payment_method not in ('Tiền mặt','Chuyển khoản MoMo') then
   raise exception 'Hình thức thanh toán không hợp lệ';
 end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Không tìm thấy đơn hàng'; end if;
 if v_order.status<>'Chờ xử lý' then raise exception 'Đơn hàng không ở trạng thái Chờ xử lý'; end if;
 if v_order.payment_method<>'Thanh toán khi nhận hàng' then
   raise exception 'Đơn hàng không sử dụng hình thức thanh toán khi nhận hàng';
 end if;
 perform public.complete_preorder_order(p_order_id);
 update public.orders set payment_method=p_payment_method where id=p_order_id;
end; $$;
revoke all on function public.complete_preorder_order_with_payment(uuid,text) from public;
grant execute on function public.complete_preorder_order_with_payment(uuid,text) to anon, authenticated;

-- =============================================================
-- Mua hàng công khai + nhật ký hoàn thành đơn (migration 2026-12)
-- =============================================================
alter table public.orders add column if not exists glv_name text not null default '';
alter table public.orders add column if not exists class_name text not null default '';
alter table public.orders add column if not exists completed_by_name text;
alter table public.orders add column if not exists completed_at timestamptz;

create or replace function public.create_purchase_order(
 p_order_code text, p_glv_name text, p_class_name text,
 p_payment_method text, p_items jsonb, p_note text default '', p_preorder boolean default false
) returns uuid
language plpgsql security definer set search_path=public
as $$
declare v_order_id uuid; v_total numeric(14,2):=0; v_item jsonb; v_product public.products%rowtype;
begin
 if length(trim(coalesce(p_glv_name,'')))=0 then raise exception 'Vui lòng nhập Tên GLV'; end if;
 if length(trim(coalesce(p_class_name,'')))=0 then raise exception 'Vui lòng nhập Lớp'; end if;
 if p_payment_method not in ('Tiền mặt','Chuyển khoản MoMo','Thanh toán khi nhận hàng') then raise exception 'Phương thức thanh toán không hợp lệ'; end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Đơn hàng chưa có sản phẩm'; end if;
 for v_item in select * from jsonb_array_elements(p_items) loop
   select * into v_product from public.products where sku=(v_item->>'sku') for update;
   if not found then raise exception 'Không tìm thấy SKU %',v_item->>'sku'; end if;
   if (v_item->>'quantity')::integer < 1 then raise exception 'Số lượng không hợp lệ'; end if;
   if not p_preorder and v_product.stock < (v_item->>'quantity')::integer then raise exception 'Không đủ tồn kho cho SKU %',v_product.sku; end if;
   if p_preorder and v_product.stock > 0 then raise exception 'Đặt hàng trước chỉ áp dụng cho sản phẩm hết hàng: %',v_product.sku; end if;
   v_total:=v_total+v_product.price*(v_item->>'quantity')::integer;
 end loop;
 insert into public.orders(order_code,seller_id,seller_name,total,payment_method,note,status,glv_name,class_name)
 values(p_order_code,null,trim(p_glv_name),v_total,p_payment_method,coalesce(trim(p_note),''),'Chờ xử lý',trim(p_glv_name),trim(p_class_name))
 returning id into v_order_id;
 for v_item in select * from jsonb_array_elements(p_items) loop
   select * into v_product from public.products where sku=(v_item->>'sku') for update;
   if not p_preorder then
     update public.products set stock=stock-(v_item->>'quantity')::integer,sold=sold+(v_item->>'quantity')::integer,updated_at=now() where id=v_product.id;
   end if;
   insert into public.order_items(order_id,product_id,sku,product_name,variant,unit_price,quantity,line_total)
   values(v_order_id,v_product.id,v_product.sku,v_product.name,v_product.variant,v_product.price,(v_item->>'quantity')::integer,v_product.price*(v_item->>'quantity')::integer);
 end loop;
 return v_order_id;
end; $$;
revoke all on function public.create_purchase_order(text,text,text,text,jsonb,text,boolean) from public;
grant execute on function public.create_purchase_order(text,text,text,text,jsonb,text,boolean) to anon,authenticated;

create or replace function public.complete_preorder_order(p_order_id uuid, p_completed_by text default null)
returns void language plpgsql security definer set search_path=public
as $$
declare v_order public.orders%rowtype; v_item record; v_product public.products%rowtype;
begin
 if auth.uid() is not null and not public.is_active_user() then raise exception 'Tài khoản không hoạt động'; end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Không tìm thấy đơn hàng'; end if;
 if v_order.status<>'Chờ xử lý' then raise exception 'Đơn hàng không ở trạng thái Chờ xử lý'; end if;
 for v_item in select product_id,sku,sum(quantity)::integer quantity from public.order_items where order_id=p_order_id group by product_id,sku loop
   if v_item.product_id is null then raise exception 'Sản phẩm % không còn liên kết tồn kho',v_item.sku; end if;
   select * into v_product from public.products where id=v_item.product_id for update;
   if not found or v_product.stock<v_item.quantity then raise exception 'Chưa đủ tồn kho cho %',v_item.sku; end if;
 end loop;
 for v_item in select product_id,sum(quantity)::integer quantity from public.order_items where order_id=p_order_id and product_id is not null group by product_id loop
   update public.products set stock=stock-v_item.quantity,sold=sold+v_item.quantity,updated_at=now() where id=v_item.product_id;
 end loop;
 update public.orders set status='Hoàn thành',completed_by_name=coalesce(nullif(trim(p_completed_by),''),'BHC'),completed_at=now() where id=p_order_id;
end; $$;
revoke all on function public.complete_preorder_order(uuid,text) from public;
grant execute on function public.complete_preorder_order(uuid,text) to anon,authenticated;

create or replace function public.complete_preorder_order_with_payment(p_order_id uuid,p_payment_method text,p_completed_by text default null)
returns void language plpgsql security definer set search_path=public
as $$
declare v_order public.orders%rowtype;
begin
 if p_payment_method not in ('Tiền mặt','Chuyển khoản MoMo') then raise exception 'Hình thức thanh toán không hợp lệ'; end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Không tìm thấy đơn hàng'; end if;
 if v_order.status<>'Chờ xử lý' then raise exception 'Đơn hàng không ở trạng thái Chờ xử lý'; end if;
 if v_order.payment_method<>'Thanh toán khi nhận hàng' then raise exception 'Đơn hàng không sử dụng hình thức thanh toán khi nhận hàng'; end if;
 perform public.complete_preorder_order(p_order_id,p_completed_by);
 update public.orders set payment_method=p_payment_method where id=p_order_id;
end; $$;
revoke all on function public.complete_preorder_order_with_payment(uuid,text,text) from public;
grant execute on function public.complete_preorder_order_with_payment(uuid,text,text) to anon,authenticated;

alter table public.orders add column if not exists stock_deducted boolean not null default false;
-- Existing completed sales already deducted stock at checkout.
update public.orders set stock_deducted=true where status<>'Chờ xử lý' and stock_deducted=false;

create or replace function public.create_purchase_order(
 p_order_code text, p_glv_name text, p_class_name text,
 p_payment_method text, p_items jsonb, p_note text default '', p_preorder boolean default false
) returns uuid
language plpgsql security definer set search_path=public
as $$
declare v_order_id uuid; v_total numeric(14,2):=0; v_item jsonb; v_product public.products%rowtype;
begin
 if length(trim(coalesce(p_glv_name,'')))=0 or length(trim(coalesce(p_class_name,'')))=0 then raise exception 'Vui lòng nhập Tên GLV và Lớp'; end if;
 if p_payment_method not in ('Tiền mặt','Chuyển khoản MoMo','Thanh toán khi nhận hàng') then raise exception 'Phương thức thanh toán không hợp lệ'; end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Đơn hàng chưa có sản phẩm'; end if;
 for v_item in select * from jsonb_array_elements(p_items) loop
   select * into v_product from public.products where sku=(v_item->>'sku') for update;
   if not found then raise exception 'Không tìm thấy SKU %',v_item->>'sku'; end if;
   if (v_item->>'quantity')::integer<1 then raise exception 'Số lượng không hợp lệ'; end if;
   if not p_preorder and v_product.stock<(v_item->>'quantity')::integer then raise exception 'Không đủ tồn kho cho SKU %',v_product.sku; end if;
   if p_preorder and v_product.stock>0 then raise exception 'Đặt hàng trước chỉ áp dụng cho sản phẩm hết hàng: %',v_product.sku; end if;
   v_total:=v_total+v_product.price*(v_item->>'quantity')::integer;
 end loop;
 insert into public.orders(order_code,seller_id,seller_name,total,payment_method,note,status,glv_name,class_name,stock_deducted)
 values(p_order_code,null,trim(p_glv_name),v_total,p_payment_method,coalesce(trim(p_note),''),'Chờ xử lý',trim(p_glv_name),trim(p_class_name),not p_preorder)
 returning id into v_order_id;
 for v_item in select * from jsonb_array_elements(p_items) loop
   select * into v_product from public.products where sku=(v_item->>'sku') for update;
   if not p_preorder then update public.products set stock=stock-(v_item->>'quantity')::integer,sold=sold+(v_item->>'quantity')::integer,updated_at=now() where id=v_product.id; end if;
   insert into public.order_items(order_id,product_id,sku,product_name,variant,unit_price,quantity,line_total)
   values(v_order_id,v_product.id,v_product.sku,v_product.name,v_product.variant,v_product.price,(v_item->>'quantity')::integer,v_product.price*(v_item->>'quantity')::integer);
 end loop;
 return v_order_id;
end; $$;
revoke all on function public.create_purchase_order(text,text,text,text,jsonb,text,boolean) from public;
grant execute on function public.create_purchase_order(text,text,text,text,jsonb,text,boolean) to anon,authenticated;

create or replace function public.complete_preorder_order(p_order_id uuid, p_completed_by text default null)
returns void language plpgsql security definer set search_path=public
as $$
declare v_order public.orders%rowtype; v_item record; v_product public.products%rowtype;
begin
 if auth.uid() is not null and not public.is_active_user() then raise exception 'Tài khoản không hoạt động'; end if;
 if not coalesce(public.is_admin(),false) and coalesce(trim(p_completed_by),'') not in ('Maria Nguyễn Thái Thảo Vy','Teresa Lê Nguyễn Ngọc Anh','Maria Lý Hoài Hồng Ngọc') then raise exception 'Chỉ BHC hoặc Admin được hoàn thành đơn'; end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Không tìm thấy đơn hàng'; end if;
 if v_order.status<>'Chờ xử lý' then raise exception 'Đơn hàng không ở trạng thái Chờ xử lý'; end if;
 if not coalesce(v_order.stock_deducted,false) then
  for v_item in select product_id,sku,sum(quantity)::integer quantity from public.order_items where order_id=p_order_id group by product_id,sku loop
   if v_item.product_id is null then raise exception 'Sản phẩm % không còn liên kết tồn kho',v_item.sku; end if;
   select * into v_product from public.products where id=v_item.product_id for update;
   if not found or v_product.stock<v_item.quantity then raise exception 'Chưa đủ tồn kho cho %',v_item.sku; end if;
  end loop;
  for v_item in select product_id,sum(quantity)::integer quantity from public.order_items where order_id=p_order_id and product_id is not null group by product_id loop
   update public.products set stock=stock-v_item.quantity,sold=sold+v_item.quantity,updated_at=now() where id=v_item.product_id;
  end loop;
 end if;
 update public.orders set status='Hoàn thành',stock_deducted=true,completed_by_name=coalesce(nullif(trim(p_completed_by),''),'Admin'),completed_at=now() where id=p_order_id;
end; $$;
revoke all on function public.complete_preorder_order(uuid,text) from public;
grant execute on function public.complete_preorder_order(uuid,text) to anon,authenticated;

-- Retire the legacy one-argument completion RPC so every completion is audited.
drop function if exists public.complete_preorder_order(uuid);
create or replace function public.complete_preorder_order_with_payment(p_order_id uuid,p_payment_method text,p_completed_by text default null)
returns void language plpgsql security definer set search_path=public
as $$
declare v_order public.orders%rowtype;
begin
 if p_payment_method not in ('Tiền mặt','Chuyển khoản MoMo') then raise exception 'Hình thức thanh toán không hợp lệ'; end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Không tìm thấy đơn hàng'; end if;
 if v_order.status<>'Chờ xử lý' then raise exception 'Đơn hàng không ở trạng thái Chờ xử lý'; end if;
 if v_order.payment_method<>'Thanh toán khi nhận hàng' then raise exception 'Đơn hàng không sử dụng hình thức thanh toán khi nhận hàng'; end if;
 perform public.complete_preorder_order(p_order_id,p_completed_by);
 update public.orders set payment_method=p_payment_method where id=p_order_id;
end; $$;
revoke all on function public.complete_preorder_order_with_payment(uuid,text,text) from public;
grant execute on function public.complete_preorder_order_with_payment(uuid,text,text) to anon,authenticated;

create or replace function public.admin_delete_pos_order(p_order_id uuid)
returns void language plpgsql security definer set search_path=public
as $$
declare v_order public.orders%rowtype;
begin
 if not public.is_admin() then raise exception 'Bạn không có quyền xóa đơn hàng'; end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Không tìm thấy đơn hàng'; end if;
 if coalesce(v_order.stock_deducted,false) then
  update public.products p set stock=p.stock+x.quantity
  from (select product_id,sum(quantity)::integer quantity from public.order_items where order_id=p_order_id and product_id is not null group by product_id) x
  where p.id=x.product_id;
 end if;
 delete from public.orders where id=p_order_id;
end; $$;
revoke all on function public.admin_delete_pos_order(uuid) from public,anon;
grant execute on function public.admin_delete_pos_order(uuid) to authenticated;
