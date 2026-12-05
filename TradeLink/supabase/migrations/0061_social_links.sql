-- Social media links, edited in Admin -> Communication and shown as icons in the website footer.
-- Additive and safe to run more than once. Stored as {"facebook": "https://...", ...}; an empty or missing key means the icon is hidden.
alter table public.contact_settings add column if not exists socials jsonb not null default '{}'::jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'contact_settings_socials_check') then
    alter table public.contact_settings add constraint contact_settings_socials_check check (jsonb_typeof(socials) = 'object' and pg_column_size(socials) < 3000);
  end if;
end $$;
-- The public website reads the same view as before, now with one more column at the end.
create or replace view public.public_contact as
select phone, whatsapp, telegram, email, address, working_hours, socials from public.contact_settings;
grant select on public.public_contact to anon, authenticated;
