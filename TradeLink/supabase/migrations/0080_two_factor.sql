-- Two-factor sign-in for the owner and super admin.
-- mfa_ok(): true unless this is an owner/super admin who HAS a verified authenticator but the
-- current session has not passed the 6-digit code step. Owners who have not enrolled yet are not
-- blocked (the app forces them to enrol at sign-in), so running this file cannot lock anyone out.
create or replace function public.mfa_ok()
returns boolean language sql stable security definer set search_path = public, auth as $$
  select case
    when coalesce(public.current_user_role()::text, '') not in ('owner','super_admin') then true
    when coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2' then true
    when exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified') then false
    else true
  end
$$;
grant execute on function public.mfa_ok() to authenticated;

-- Restrictive policies are ANDed with the existing ones: they only ever remove access.
-- Changing who holds which permission, or which role a person has, needs a verified session.
drop policy if exists "mfa for permission changes" on public.role_permissions;
create policy "mfa for permission changes" on public.role_permissions as restrictive for insert to authenticated with check (public.mfa_ok());
drop policy if exists "mfa for permission removal" on public.role_permissions;
create policy "mfa for permission removal" on public.role_permissions as restrictive for delete to authenticated using (public.mfa_ok());

drop policy if exists "mfa for profile edits" on public.profiles;
create policy "mfa for profile edits" on public.profiles as restrictive for update to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
drop policy if exists "mfa for profile removal" on public.profiles;
create policy "mfa for profile removal" on public.profiles as restrictive for delete to authenticated using (public.mfa_ok());
