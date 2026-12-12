-- 0085 Customer help centre: signed-in customers can open a support request, follow it, and reply.
-- Additive only. Customers never touch the tables directly: everything goes through the functions below,
-- and each one checks that the ticket belongs to the person calling. Internal staff notes are never returned.

alter table public.support_tickets add column if not exists customer_id uuid references auth.users(id) on delete set null;
create index if not exists support_tickets_customer_idx on public.support_tickets(customer_id, updated_at desc);

-- Which conversations the customer has already opened (for the unread dot).
create table if not exists public.support_ticket_reads (
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (ticket_id, user_id)
);
alter table public.support_ticket_reads enable row level security;   -- no policies: functions only
revoke all on public.support_ticket_reads from anon, authenticated;

-- 1) Open a request. Optional order number must belong to the caller.
create or replace function public.support_open_ticket(p_category text, p_subject text, p_body text, p_order_number text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''));
  v_subject text := btrim(coalesce(p_subject, ''));
  v_cat text := coalesce(nullif(btrim(p_category), ''), 'other');
  v_order public.orders;
  v_name text; v_email text; v_phone text;
  t public.support_tickets;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  if v_cat not in ('order','payment','delivery','product','account','other') then v_cat := 'other'; end if;
  if char_length(v_body) < 2 or char_length(v_body) > 2000 then raise exception 'Please write your message (up to 2000 characters).'; end if;
  if (select count(*) from public.support_tickets where customer_id = me and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'You have sent several requests already. Please wait a little, we are on it.';
  end if;
  if nullif(btrim(coalesce(p_order_number, '')), '') is not null then
    select * into v_order from public.orders where order_number = btrim(p_order_number) and customer_id = me;
    if not found then raise exception 'That order was not found on your account.'; end if;
  end if;
  select nullif(btrim(full_name), ''), nullif(btrim(email), '') into v_name, v_email from public.profiles where id = me;
  v_phone := left(v_order.phone, 40);
  if v_subject = '' then v_subject := left(v_body, 60); end if;
  if char_length(v_subject) < 3 then v_subject := v_subject || '...'; end if;
  insert into public.support_tickets(customer_name, phone, email, subject, category, order_id, customer_id)
  values (case when char_length(coalesce(v_name, '')) >= 2 then left(v_name, 80) else 'Customer' end, v_phone, left(v_email, 160), left(v_subject, 140), v_cat, v_order.id, me)
  returning * into t;
  insert into public.support_messages(ticket_id, kind, body) values (t.id, 'customer', v_body);
  perform public.notify_managers('support', 'New customer request', left(v_subject, 120), '/admin/support');
  return jsonb_build_object('id', t.id, 'ref', t.ref);
end $$;

-- 2) My requests, newest activity first, with an unread flag.
create or replace function public.support_my_tickets()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x.updated_at desc), '[]'::jsonb) from (
    select t.id, t.ref, t.subject, t.category, t.status, t.updated_at,
           (select o.order_number from public.orders o where o.id = t.order_id) as order_number,
           (select left(m.body, 90) from public.support_messages m where m.ticket_id = t.id and m.kind in ('reply','customer') order by m.created_at desc limit 1) as last_body,
           (select m.kind from public.support_messages m where m.ticket_id = t.id and m.kind in ('reply','customer') order by m.created_at desc limit 1) as last_kind,
           exists (select 1 from public.support_messages m where m.ticket_id = t.id and m.kind = 'reply'
                   and m.created_at > coalesce((select r.seen_at from public.support_ticket_reads r where r.ticket_id = t.id and r.user_id = auth.uid()), '-infinity'::timestamptz)) as unread
    from public.support_tickets t where t.customer_id = auth.uid() and auth.uid() is not null
    order by t.updated_at desc limit 50
  ) x
$$;

-- 3) One conversation (marks it as read). Staff notes are never included.
create or replace function public.support_ticket_thread(p_ticket uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.support_tickets; me uuid := auth.uid();
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  select * into t from public.support_tickets where id = p_ticket and customer_id = me;
  if not found then raise exception 'Conversation not found.'; end if;
  insert into public.support_ticket_reads(ticket_id, user_id, seen_at) values (t.id, me, now())
  on conflict (ticket_id, user_id) do update set seen_at = now();
  return jsonb_build_object(
    'ticket', jsonb_build_object('id', t.id, 'ref', t.ref, 'subject', t.subject, 'category', t.category, 'status', t.status,
              'order_number', (select o.order_number from public.orders o where o.id = t.order_id)),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'body', m.body, 'created_at', m.created_at) order by m.created_at)
                          from public.support_messages m where m.ticket_id = t.id and m.kind in ('reply','customer')), '[]'::jsonb));
end $$;

-- 4) Customer adds a message. A closed conversation stays closed.
create or replace function public.support_customer_reply(p_ticket uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare t public.support_tickets; me uuid := auth.uid(); v_body text := btrim(coalesce(p_body, ''));
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  select * into t from public.support_tickets where id = p_ticket and customer_id = me;
  if not found then raise exception 'Conversation not found.'; end if;
  if t.status = 'closed' then raise exception 'This conversation is closed. Please start a new request.'; end if;
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then raise exception 'Please write your message (up to 2000 characters).'; end if;
  if (select count(*) from public.support_messages where ticket_id = t.id and kind = 'customer' and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many messages in a short time. Please wait a little.';
  end if;
  insert into public.support_messages(ticket_id, kind, body) values (t.id, 'customer', v_body);
  if t.status in ('pending','resolved') then update public.support_tickets set status = 'open' where id = t.id; end if;
  if t.assigned_to is not null then
    perform public.notify(t.assigned_to, 'support', 'Customer replied', left(t.subject, 120), '/admin/support');
  else
    perform public.notify_managers('support', 'Customer replied', left(t.subject, 120), '/admin/support');
  end if;
end $$;

-- 5) Number of conversations with an unread reply (for a small badge).
create or replace function public.support_unread_count()
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from public.support_tickets t
  where t.customer_id = auth.uid() and auth.uid() is not null
    and exists (select 1 from public.support_messages m where m.ticket_id = t.id and m.kind = 'reply'
                and m.created_at > coalesce((select r.seen_at from public.support_ticket_reads r where r.ticket_id = t.id and r.user_id = auth.uid()), '-infinity'::timestamptz))
$$;

-- 6) When staff reply, the customer gets a notification.
create or replace function public.support_notify_customer() returns trigger language plpgsql security definer set search_path = public as $$
declare t public.support_tickets;
begin
  if new.kind <> 'reply' then return new; end if;
  select * into t from public.support_tickets where id = new.ticket_id;
  if t.customer_id is not null then
    perform public.notify(t.customer_id, 'support', 'Support replied', left(new.body, 120), '/help?t=' || t.id::text);
  end if;
  return new;
end $$;
drop trigger if exists support_messages_notify_customer on public.support_messages;
create trigger support_messages_notify_customer after insert on public.support_messages for each row execute function public.support_notify_customer();

revoke all on function public.support_open_ticket(text, text, text, text) from public, anon;
revoke all on function public.support_my_tickets() from public, anon;
revoke all on function public.support_ticket_thread(uuid) from public, anon;
revoke all on function public.support_customer_reply(uuid, text) from public, anon;
revoke all on function public.support_unread_count() from public, anon;
revoke all on function public.support_notify_customer() from public, anon, authenticated;
grant execute on function public.support_open_ticket(text, text, text, text) to authenticated;
grant execute on function public.support_my_tickets() to authenticated;
grant execute on function public.support_ticket_thread(uuid) to authenticated;
grant execute on function public.support_customer_reply(uuid, text) to authenticated;
grant execute on function public.support_unread_count() to authenticated;
