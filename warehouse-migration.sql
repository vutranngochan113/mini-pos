-- Mini POS: Quản lý kho vật dụng (run after the existing schema.sql)
create extension if not exists pgcrypto;
create table if not exists public.warehouse_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type text not null check (type in ('Trang phục','Đạo cụ','Vật dụng kho')),
  group_name text not null default 'Khác',
  quantity integer not null default 0 check (quantity >= 0),
  size text not null default 'Free size',
  location text not null default '',
  condition text not null default 'Tốt',
  image_url text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists warehouse_items_name_idx on public.warehouse_items using gin (to_tsvector('simple', coalesce(name,'') || ' ' || coalesce(group_name,'') || ' ' || coalesce(location,'')));
alter table public.warehouse_items enable row level security;
drop policy if exists "public read warehouse items" on public.warehouse_items;
create policy "public read warehouse items" on public.warehouse_items for select to anon, authenticated using (true);
drop policy if exists "admin manage warehouse items" on public.warehouse_items;
create policy "admin manage warehouse items" on public.warehouse_items for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.warehouse_items to anon, authenticated;
grant insert, update, delete on public.warehouse_items to authenticated;

-- BHC phone-only identification is intentionally a convenience gate, not strong authentication.
-- Anyone who knows a registered phone number can impersonate that BHC member.
create or replace function public.bhc_save_warehouse_item(p_phone text, p_item_id uuid, p_item jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare v_phone text := regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
begin
 if v_phone not in ('0938009134','0898137521','0906651085') then raise exception 'Số điện thoại không có quyền BHC'; end if;
 if p_item_id is null then
  insert into public.warehouse_items(name,type,group_name,quantity,size,location,condition,image_url,notes)
  values (p_item->>'name',p_item->>'type',coalesce(p_item->>'group_name','Khác'),coalesce((p_item->>'quantity')::int,0),coalesce(p_item->>'size','Free size'),coalesce(p_item->>'location',''),coalesce(p_item->>'condition','Tốt'),coalesce(p_item->>'image_url',''),coalesce(p_item->>'notes',''));
 else
  update public.warehouse_items set name=p_item->>'name',type=p_item->>'type',group_name=coalesce(p_item->>'group_name','Khác'),quantity=coalesce((p_item->>'quantity')::int,0),size=coalesce(p_item->>'size','Free size'),location=coalesce(p_item->>'location',''),condition=coalesce(p_item->>'condition','Tốt'),image_url=coalesce(p_item->>'image_url',''),notes=coalesce(p_item->>'notes',''),updated_at=now() where id=p_item_id;
  if not found then raise exception 'Không tìm thấy vật dụng'; end if;
 end if;
end; $$;
create or replace function public.bhc_delete_warehouse_item(p_phone text, p_item_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare v_phone text := regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
begin
 if v_phone not in ('0938009134','0898137521','0906651085') then raise exception 'Số điện thoại không có quyền BHC'; end if;
 delete from public.warehouse_items where id=p_item_id;
end; $$;
revoke all on function public.bhc_save_warehouse_item(text,uuid,jsonb) from public;
revoke all on function public.bhc_delete_warehouse_item(text,uuid) from public;
grant execute on function public.bhc_save_warehouse_item(text,uuid,jsonb) to anon, authenticated;
grant execute on function public.bhc_delete_warehouse_item(text,uuid) to anon, authenticated;

-- Storage ảnh kho: public read để mọi người xem ảnh; giới hạn loại file và dung lượng.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('warehouse-images', 'warehouse-images', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=true, file_size_limit=5242880, allowed_mime_types=array['image/jpeg','image/png','image/webp'];
drop policy if exists "Public read warehouse images" on storage.objects;
create policy "Public read warehouse images" on storage.objects for select to anon, authenticated using (bucket_id='warehouse-images');
drop policy if exists "Upload warehouse images" on storage.objects;
create policy "Upload warehouse images" on storage.objects for insert to anon, authenticated with check (bucket_id='warehouse-images');
-- Lưu ý: BHC hiện đăng nhập bằng số điện thoại ở giao diện, không phải Supabase Auth.
-- Vì vậy quyền upload anon chỉ giới hạn theo bucket; đây không phải xác thực mạnh.
