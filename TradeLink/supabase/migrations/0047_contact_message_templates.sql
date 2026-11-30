-- 0047: editable WhatsApp / Telegram message templates and channel switches (Admin -> Settings -> Contact Message Templates).
-- ADDITIVE and re-runnable: one new table and one new public view. No existing table, policy or function is changed.
create table if not exists public.contact_templates (
  id boolean primary key default true check (id),
  whatsapp_enabled boolean not null default true,
  telegram_enabled boolean not null default true,
  call_enabled boolean not null default true,
  whatsapp_template text not null default ('Hello! I' || chr(39) || 'm interested in this product.' || chr(10) || 'Product: {product_name}' || chr(10) || 'Price: {price} ETB' || chr(10) || 'Quantity: {quantity} {unit}' || chr(10) || 'View product: {product_link}' || chr(10) || 'Thank you!') check (char_length(whatsapp_template) between 1 and 1000),
  telegram_template text not null default ('Hello! I' || chr(39) || 'm interested in this product.' || chr(10) || 'Product: {product_name}' || chr(10) || 'Price: {price} ETB' || chr(10) || 'Quantity: {quantity} {unit}' || chr(10) || 'View product: {product_link}' || chr(10) || 'Thank you!') check (char_length(telegram_template) between 1 and 1000),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id)
);
insert into public.contact_templates (id) values (true) on conflict do nothing;
alter table public.contact_templates enable row level security;

drop policy if exists "Staff read contact templates" on public.contact_templates;
create policy "Staff read contact templates" on public.contact_templates for select to authenticated
using (public.has_any_role(array['owner','manager','sales']::public.app_role[]));
drop policy if exists "Managers update contact templates" on public.contact_templates;
create policy "Managers update contact templates" on public.contact_templates for update to authenticated
using (public.has_any_role(array['owner','manager']::public.app_role[]))
with check (public.has_any_role(array['owner','manager']::public.app_role[]));

create or replace function public.contact_templates_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.id := true;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;
drop trigger if exists contact_templates_before_update on public.contact_templates;
create trigger contact_templates_before_update before update on public.contact_templates
for each row execute function public.contact_templates_before_update();

revoke all on public.contact_templates from anon;
revoke insert, delete, truncate on public.contact_templates from authenticated;
grant select, update on public.contact_templates to authenticated;

-- What the public website may read (same pattern as public_contact).
drop view if exists public.public_contact_templates;
create view public.public_contact_templates as
select whatsapp_enabled, telegram_enabled, call_enabled, whatsapp_template, telegram_template from public.contact_templates;
grant select on public.public_contact_templates to anon, authenticated;

revoke execute on function public.contact_templates_before_update() from public, anon, authenticated;
