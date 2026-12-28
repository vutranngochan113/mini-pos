-- Mini POS V10: Phân loại kho tự động theo file Import
-- Chạy trong Supabase SQL Editor sau các migration kho trước đó.
do $$
declare c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.warehouse_items'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%type%'
  loop
    execute format('alter table public.warehouse_items drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.warehouse_items
  add constraint warehouse_items_type_nonempty
  check (length(trim(type)) > 0);
