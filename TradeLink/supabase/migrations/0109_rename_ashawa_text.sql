-- 0109: the site is now called Ashawa Online. Replace the old names (SuqLink, TradeLink) in text that is saved in the database (homepage and banner text, contact templates, settings).
-- Case-sensitive "SuqLink" and "TradeLink" only, so web addresses and handles in lower case are left alone. Safe to run more than once.
do $$
declare t text; c record; n int;
begin
  foreach t in array array['campaign_slides', 'site_banners', 'banner_display', 'contact_settings', 'contact_templates', 'site_settings', 'site_controls', 'checkout_settings'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    for c in select column_name, data_type from information_schema.columns
             where table_schema = 'public' and table_name = t and data_type in ('text', 'character varying', 'jsonb') and coalesce(is_generated, 'NEVER') = 'NEVER' loop
      begin
        if c.data_type = 'jsonb' then
          execute format('update public.%I set %I = replace(%I::text, %L, %L)::jsonb where %I::text like %L', t, c.column_name, c.column_name, 'SuqLink', 'Ashawa Online', c.column_name, '%SuqLink%');
        else
          execute format('update public.%I set %I = replace(%I, %L, %L) where %I like %L', t, c.column_name, c.column_name, 'SuqLink', 'Ashawa Online', c.column_name, '%SuqLink%');
        end if;
      exception when others then null;
      end;
    end loop;
  end loop;
end $$;

do $$
declare t text; c record; n int;
begin
  foreach t in array array['campaign_slides', 'site_banners', 'banner_display', 'contact_settings', 'contact_templates', 'site_settings', 'site_controls', 'checkout_settings'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    for c in select column_name, data_type from information_schema.columns
             where table_schema = 'public' and table_name = t and data_type in ('text', 'character varying', 'jsonb') and coalesce(is_generated, 'NEVER') = 'NEVER' loop
      begin
        if c.data_type = 'jsonb' then
          execute format('update public.%I set %I = replace(%I::text, %L, %L)::jsonb where %I::text like %L', t, c.column_name, c.column_name, 'TradeLink', 'Ashawa Online', c.column_name, '%TradeLink%');
        else
          execute format('update public.%I set %I = replace(%I, %L, %L) where %I like %L', t, c.column_name, c.column_name, 'TradeLink', 'Ashawa Online', c.column_name, '%TradeLink%');
        end if;
      exception when others then null;
      end;
    end loop;
  end loop;
end $$;


