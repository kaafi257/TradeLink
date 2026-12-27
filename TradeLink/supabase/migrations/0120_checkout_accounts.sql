-- Ashawa Online: show the account to pay on the checkout page itself (one-step checkout).
-- These are the same details the customer already sees after placing an order; nothing private is added.
create or replace function public.checkout_options() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'cod', cod_enabled,
    'bank', bank_enabled and account_number is not null,
    'telebirr', telebirr_enabled and telebirr_number is not null,
    'ebirr', ebirr_enabled and ebirr_number is not null,
    'delivery_fee', delivery_fee, 'free_delivery_over', free_delivery_over,
    'accounts', jsonb_build_object(
      'bank', case when bank_enabled and account_number is not null then jsonb_build_object('bank_name', bank_name, 'account_name', account_name, 'account_number', account_number, 'note', bank_note) end,
      'telebirr', case when telebirr_enabled and telebirr_number is not null then jsonb_build_object('bank_name', 'Telebirr', 'account_name', telebirr_name, 'account_number', telebirr_number, 'note', null) end,
      'ebirr', case when ebirr_enabled and ebirr_number is not null then jsonb_build_object('bank_name', 'eBirr', 'account_name', ebirr_name, 'account_number', ebirr_number, 'note', null) end
    )
  )
  from public.checkout_settings where id
$$;
grant execute on function public.checkout_options() to anon, authenticated;
