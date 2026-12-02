create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  contact_method text not null default 'phone'
    check (contact_method in ('phone', 'whatsapp', 'sms')),
  contact_value text not null default '',
  account_status text not null default 'active'
    check (account_status in ('active', 'suspended', 'removed')),
  is_moderator boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  material text not null check (length(material) between 1 and 80),
  quantity numeric(12, 2) not null check (quantity > 0),
  unit text not null check (length(unit) between 1 and 40),
  area text not null check (length(area) between 1 and 80),
  availability text not null check (length(availability) between 1 and 80),
  price_mode text not null check (price_mode in ('Negotiable', 'Fixed', 'No price')),
  price numeric(12, 2),
  description text not null default '' check (length(description) <= 500),
  status text not null default 'available'
    check (status in ('available', 'unavailable', 'completed', 'removed', 'hidden')),
  inquiry_state text not null default 'none'
    check (inquiry_state in ('none', 'inquiry', 'completed', 'other')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  constraint listing_price_matches_mode check (
    (price_mode = 'Fixed' and price is not null and price >= 0)
    or (price_mode <> 'Fixed' and price is null)
  )
);

create index if not exists listings_active_created_idx
  on public.listings (created_at desc) where status = 'available';
create index if not exists listings_owner_created_idx
  on public.listings (owner_id, created_at desc);
create index if not exists listings_material_status_idx
  on public.listings (material, status);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references auth.users(id) on delete set null,
  target_type text not null check (target_type in ('listing', 'profile')),
  target_id uuid not null,
  reason text not null check (reason in (
    'Misleading or fraudulent',
    'Unsafe or prohibited item',
    'Privacy concern',
    'Spam',
    'Other'
  )),
  details text not null default '' check (length(details) <= 300),
  status text not null default 'open'
    check (status in ('open', 'retained', 'hidden', 'removed')),
  moderator_id uuid references auth.users(id) on delete set null,
  decision_reason text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

create index if not exists reports_open_created_idx
  on public.reports (created_at desc) where status = 'open';
create index if not exists reports_reporter_created_idx
  on public.reports (reporter_id, created_at desc);

create table if not exists public.moderation_audit (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  subject_type text not null check (subject_type in ('listing', 'profile', 'report')),
  subject_id uuid not null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists moderation_audit_created_idx
  on public.moderation_audit (created_at desc);

create table if not exists public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  listing_id uuid references public.listings(id) on delete set null,
  event_name text not null check (event_name in (
    'listing_started',
    'listing_published',
    'listing_edited',
    'listing_marked_unavailable',
    'search_performed',
    'listing_viewed',
    'supplier_contacted',
    'listing_inquiry_recorded',
    'exchange_completed',
    'listing_reported'
  )),
  material text,
  status text,
  result_count integer check (result_count is null or result_count >= 0),
  created_at timestamptz not null default now()
);

create index if not exists analytics_events_name_created_idx
  on public.analytics_events (event_name, created_at desc);
create index if not exists analytics_events_listing_idx
  on public.analytics_events (listing_id, event_name, created_at);

create table if not exists public.contact_reveals (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists contact_reveals_actor_created_idx
  on public.contact_reveals (actor_id, created_at desc);

create table if not exists public.search_rate_limits (
  ip_hash text primary key check (ip_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0 check (request_count >= 0)
);

create index if not exists search_rate_limits_window_idx
  on public.search_rate_limits (window_started_at);

create or replace function public.redact_user_data_before_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.reports r
  set details = '',
      decision_reason = null
  where r.reporter_id = old.id
    or (r.target_type = 'profile' and r.target_id = old.id)
    or (
      r.target_type = 'listing'
      and r.target_id in (select l.id from public.listings l where l.owner_id = old.id)
    );

  update public.moderation_audit a
  set details = '{}'::jsonb
  where (a.subject_type = 'profile' and a.subject_id = old.id)
    or (
      a.subject_type = 'report'
      and a.subject_id in (
        select r.id
        from public.reports r
        where r.reporter_id = old.id
          or (r.target_type = 'profile' and r.target_id = old.id)
          or (
            r.target_type = 'listing'
            and r.target_id in (select l.id from public.listings l where l.owner_id = old.id)
          )
      )
    );
  return old;
end;
$$;

revoke all on function public.redact_user_data_before_delete() from public, anon, authenticated;

drop trigger if exists redact_user_data_before_delete on auth.users;
create trigger redact_user_data_before_delete
  before delete on auth.users
  for each row execute function public.redact_user_data_before_delete();

create or replace function public.is_maizelink_moderator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.is_moderator
  );
$$;

revoke all on function public.is_maizelink_moderator() from public;
grant execute on function public.is_maizelink_moderator() to anon, authenticated;

create or replace function public.api_public_listings(
  p_ip_hash text,
  p_listing_id uuid default null,
  p_material text default null,
  p_area_query text default null,
  p_limit integer default 100
)
returns table (
  id uuid,
  owner_id uuid,
  material text,
  quantity numeric,
  unit text,
  area text,
  availability text,
  price_mode text,
  price numeric,
  description text,
  status text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  requests_in_window integer;
  results_count integer;
  safe_limit integer := least(greatest(coalesce(p_limit, 100), 1), 100);
begin
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'A valid request fingerprint is required';
  end if;
  if p_material is not null and p_material not in (
    'Stalks', 'Leaves / stover', 'Husks', 'Cobs', 'Damaged grain', 'Other'
  ) then
    raise exception 'Invalid material filter';
  end if;
  if length(coalesce(p_area_query, '')) > 80 then
    raise exception 'Area filter is too long';
  end if;

  perform pg_advisory_xact_lock(hashtext('maizelink-public-listings'), hashtext(p_ip_hash));
  insert into public.search_rate_limits (ip_hash, window_started_at, request_count)
  values (p_ip_hash, now(), 1)
  on conflict (ip_hash) do update
  set window_started_at = case
        when public.search_rate_limits.window_started_at <= now() - interval '10 minutes' then now()
        else public.search_rate_limits.window_started_at
      end,
      request_count = case
        when public.search_rate_limits.window_started_at <= now() - interval '10 minutes' then 1
        else public.search_rate_limits.request_count + 1
      end
  returning request_count into requests_in_window;

  if requests_in_window > 30 then
    raise exception 'Search limit reached; try again later';
  end if;

  delete from public.search_rate_limits
  where window_started_at < now() - interval '1 day';

  if p_listing_id is not null then
    select count(*) into results_count
    from public.listings l
    where l.id = p_listing_id
      and l.status = 'available'
      and (l.expires_at is null or l.expires_at > now())
      and exists (
        select 1 from public.profiles p
        where p.id = l.owner_id and p.account_status = 'active'
      );
    if results_count > 0 then
      insert into public.analytics_events (listing_id, event_name)
      values (p_listing_id, 'listing_viewed');
    end if;
    return query
    select l.id, l.owner_id, l.material, l.quantity, l.unit, l.area, l.availability,
      l.price_mode, l.price, l.description, l.status, l.created_at
    from public.listings l
    where l.id = p_listing_id
      and l.status = 'available'
      and (l.expires_at is null or l.expires_at > now())
      and exists (
        select 1 from public.profiles p
        where p.id = l.owner_id and p.account_status = 'active'
      );
    return;
  end if;

  select count(*) into results_count
  from public.listings l
  where l.status = 'available'
    and (l.expires_at is null or l.expires_at > now())
    and exists (
      select 1 from public.profiles p
      where p.id = l.owner_id and p.account_status = 'active'
    )
    and (p_material is null or l.material = p_material)
    and (
      coalesce(p_area_query, '') = ''
      or position(lower(p_area_query) in lower(l.area)) > 0
    );

  insert into public.analytics_events (event_name, material, result_count)
  values ('search_performed', p_material, results_count);

  return query
  select l.id, l.owner_id, l.material, l.quantity, l.unit, l.area, l.availability,
    l.price_mode, l.price, l.description, l.status, l.created_at
  from public.listings l
  where l.status = 'available'
    and (l.expires_at is null or l.expires_at > now())
    and exists (
      select 1 from public.profiles p
      where p.id = l.owner_id and p.account_status = 'active'
    )
    and (p_material is null or l.material = p_material)
    and (
      coalesce(p_area_query, '') = ''
      or position(lower(p_area_query) in lower(l.area)) > 0
    )
  order by l.created_at desc
  limit safe_limit;
end;
$$;

revoke all on function public.api_public_listings(text, uuid, text, text, integer) from public;
grant execute on function public.api_public_listings(text, uuid, text, text, integer) to service_role;

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'display_name', ''),
      split_part(coalesce(new.email, ''), '@', 1)
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.create_profile_for_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.create_profile_for_new_user();

insert into public.profiles (id, display_name)
select
  u.id,
  coalesce(
    nullif(u.raw_user_meta_data ->> 'display_name', ''),
    split_part(coalesce(u.email, ''), '@', 1)
  )
from auth.users u
on conflict (id) do nothing;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists listings_set_updated_at on public.listings;
create trigger listings_set_updated_at
  before update on public.listings
  for each row execute function public.set_updated_at();

create or replace function public.audit_listing_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.moderation_audit (actor_id, subject_type, subject_id, action, details)
    values (
      new.owner_id,
      'listing',
      new.id,
      'created',
      jsonb_build_object('status', new.status, 'material', new.material)
    );
    insert into public.analytics_events (actor_id, listing_id, event_name, material, status)
    values (new.owner_id, new.id, 'listing_published', new.material, new.status);
    return new;
  end if;

  if old.status in ('completed', 'removed', 'hidden')
    and new.status is distinct from old.status
    and not public.is_maizelink_moderator() then
    raise exception 'This listing status cannot be changed';
  end if;

  if old.status is distinct from new.status then
    insert into public.moderation_audit (actor_id, subject_type, subject_id, action, details)
    values (
      (select auth.uid()),
      'listing',
      new.id,
      'status_changed',
      jsonb_build_object('from', old.status, 'to', new.status)
    );

    if new.status = 'unavailable' then
      insert into public.analytics_events (actor_id, listing_id, event_name, material, status)
      values (new.owner_id, new.id, 'listing_marked_unavailable', new.material, new.status);
    end if;
  end if;

  if old.material is distinct from new.material
    or old.quantity is distinct from new.quantity
    or old.unit is distinct from new.unit
    or old.area is distinct from new.area
    or old.availability is distinct from new.availability
    or old.price_mode is distinct from new.price_mode
    or old.price is distinct from new.price
    or old.description is distinct from new.description then
    insert into public.analytics_events (actor_id, listing_id, event_name, material, status)
    values (new.owner_id, new.id, 'listing_edited', new.material, new.status);
  end if;

  if old.inquiry_state is distinct from new.inquiry_state then
    insert into public.analytics_events (actor_id, listing_id, event_name, material, status)
    values (new.owner_id, new.id, 'listing_inquiry_recorded', new.material, new.inquiry_state);
  end if;

  if new.inquiry_state = 'completed' and old.inquiry_state is distinct from 'completed' then
    insert into public.analytics_events (actor_id, listing_id, event_name, material, status)
    values (new.owner_id, new.id, 'exchange_completed', new.material, new.status);
  end if;

  return new;
end;
$$;

revoke all on function public.audit_listing_changes() from public, anon, authenticated;

drop trigger if exists listings_audit_changes on public.listings;
create trigger listings_audit_changes
  after insert or update on public.listings
  for each row execute function public.audit_listing_changes();

create or replace function public.validate_and_audit_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  recent_reports integer;
begin
  if new.reporter_id is null or new.reporter_id <> (select auth.uid()) then
    raise exception 'A signed-in reporter is required';
  end if;
  if not exists (
    select 1 from public.profiles p
    where p.id = new.reporter_id and p.account_status = 'active'
  ) then
    raise exception 'An active account is required to submit a report';
  end if;
  perform pg_advisory_xact_lock(hashtext('maizelink-reports'), hashtext(new.reporter_id::text));

  if new.target_type = 'listing' and not exists (
    select 1 from public.listings l where l.id = new.target_id
  ) then
    raise exception 'The reported listing does not exist';
  end if;

  if new.target_type = 'profile' and not exists (
    select 1 from public.profiles p where p.id = new.target_id
  ) then
    raise exception 'The reported profile does not exist';
  end if;

  select count(*) into recent_reports
  from public.reports r
  where r.reporter_id = new.reporter_id
    and r.created_at > now() - interval '10 minutes';

  if recent_reports >= 5 then
    raise exception 'Report limit reached; try again later';
  end if;

  return new;
end;
$$;

revoke all on function public.validate_and_audit_report() from public, anon, authenticated;

drop trigger if exists reports_validate_before_insert on public.reports;
create trigger reports_validate_before_insert
  before insert on public.reports
  for each row execute function public.validate_and_audit_report();

create or replace function public.audit_new_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.moderation_audit (actor_id, subject_type, subject_id, action, details)
  values (
    new.reporter_id,
    'report',
    new.id,
    'submitted',
    jsonb_build_object('target_type', new.target_type, 'target_id', new.target_id)
  );
  insert into public.analytics_events (actor_id, listing_id, event_name)
  values (
    new.reporter_id,
    case when new.target_type = 'listing' then new.target_id else null end,
    'listing_reported'
  );
  return new;
end;
$$;

revoke all on function public.audit_new_report() from public, anon, authenticated;

drop trigger if exists reports_audit_after_insert on public.reports;
create trigger reports_audit_after_insert
  after insert on public.reports
  for each row execute function public.audit_new_report();

create or replace function public.reveal_listing_contact(p_listing_id uuid)
returns table (contact_method text, contact_value text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  listing_owner uuid;
  owner_contact_method text;
  owner_contact_value text;
  recent_reveals integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to reveal contact details';
  end if;
  if not exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.account_status = 'active'
  ) then
    raise exception 'An active account is required to reveal contact details';
  end if;

  select l.owner_id into listing_owner
  from public.listings l
  join public.profiles supplier on supplier.id = l.owner_id
  where l.id = p_listing_id
    and l.status = 'available'
    and supplier.account_status = 'active';

  if listing_owner is null then
    raise exception 'This listing is not available';
  end if;

  if listing_owner = (select auth.uid()) then
    raise exception 'You cannot reveal your own contact details';
  end if;

  perform pg_advisory_xact_lock(hashtext('maizelink-contact'), hashtext((select auth.uid())::text));
  select count(*) into recent_reveals
  from public.contact_reveals cr
  where cr.actor_id = (select auth.uid())
    and cr.created_at > now() - interval '10 minutes';

  if recent_reveals >= 10 then
    raise exception 'Contact reveal limit reached; try again later';
  end if;

  select p.contact_method, p.contact_value
    into owner_contact_method, owner_contact_value
  from public.profiles p
  where p.id = listing_owner and p.contact_value <> '';

  if owner_contact_value is null then
    raise exception 'The supplier has not added contact details';
  end if;

  insert into public.contact_reveals (actor_id, listing_id)
  values ((select auth.uid()), p_listing_id);

  insert into public.analytics_events (actor_id, listing_id, event_name)
  values ((select auth.uid()), p_listing_id, 'supplier_contacted');

  return query select owner_contact_method, owner_contact_value;
end;
$$;

revoke all on function public.reveal_listing_contact(uuid) from public;
grant execute on function public.reveal_listing_contact(uuid) to authenticated;

create or replace function public.moderate_report(
  p_report_id uuid,
  p_decision text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  report_row public.reports%rowtype;
begin
  if not public.is_maizelink_moderator() then
    raise exception 'Moderator access required';
  end if;
  if p_decision not in ('retained', 'hidden', 'removed') then
    raise exception 'Invalid moderation decision';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then
    raise exception 'A decision reason of 3 to 300 characters is required';
  end if;

  select * into report_row
  from public.reports r
  where r.id = p_report_id
  for update;

  if report_row.id is null or report_row.status <> 'open' then
    raise exception 'This report is no longer open';
  end if;

  update public.reports
  set status = p_decision,
      moderator_id = (select auth.uid()),
      decision_reason = trim(p_reason),
      decided_at = now()
  where id = p_report_id;

  insert into public.moderation_audit (actor_id, subject_type, subject_id, action, details)
  values (
    (select auth.uid()),
    'report',
    p_report_id,
    'decision:' || p_decision,
    jsonb_build_object('reason', trim(p_reason), 'target_type', report_row.target_type, 'target_id', report_row.target_id)
  );

  if report_row.target_type = 'listing' and p_decision in ('hidden', 'removed') then
    update public.listings
    set status = p_decision
    where id = report_row.target_id;
  elsif report_row.target_type = 'profile' and p_decision in ('hidden', 'removed') then
    update public.profiles
    set account_status = case when p_decision = 'hidden' then 'suspended' else 'removed' end
    where id = report_row.target_id;
    insert into public.moderation_audit (actor_id, subject_type, subject_id, action, details)
    values (
      (select auth.uid()),
      'profile',
      report_row.target_id,
      'moderation:' || p_decision,
      jsonb_build_object('reason', trim(p_reason))
    );
  end if;
end;
$$;

revoke all on function public.moderate_report(uuid, text, text) from public;
grant execute on function public.moderate_report(uuid, text, text) to authenticated;

create or replace function public.pilot_dashboard_metrics()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  published_count bigint;
  start_count bigint;
  search_count bigint;
  inquiry_listing_count bigint;
  completion_count bigint;
  open_report_count bigint;
  search_with_results bigint;
  average_minutes numeric;
  event_counts jsonb;
begin
  if not public.is_maizelink_moderator() then
    raise exception 'Moderator access required';
  end if;

  select count(*) into published_count
  from public.analytics_events e where e.event_name = 'listing_published';

  select count(*) into start_count
  from public.analytics_events e where e.event_name = 'listing_started';

  select count(*) into search_count
  from public.analytics_events e where e.event_name = 'search_performed';

  select count(distinct e.listing_id) into inquiry_listing_count
  from public.analytics_events e where e.event_name = 'supplier_contacted';

  select count(*) into completion_count
  from public.analytics_events e where e.event_name = 'exchange_completed';

  select count(*) into open_report_count
  from public.reports r where r.status = 'open';

  select count(*) into search_with_results
  from public.analytics_events e
  where e.event_name = 'search_performed' and coalesce(e.result_count, 0) > 0;

  select round(avg(extract(epoch from (first_contact.created_at - published.created_at)) / 60)::numeric, 1)
    into average_minutes
  from (
    select e.listing_id, min(e.created_at) as created_at
    from public.analytics_events e
    where e.event_name = 'supplier_contacted' and e.listing_id is not null
    group by e.listing_id
  ) first_contact
  join (
    select e.listing_id, min(e.created_at) as created_at
    from public.analytics_events e
    where e.event_name = 'listing_published' and e.listing_id is not null
    group by e.listing_id
  ) published using (listing_id)
  where first_contact.created_at >= published.created_at;

  select coalesce(jsonb_object_agg(counts.event_name, counts.total), '{}'::jsonb)
    into event_counts
  from (
    select e.event_name, count(*) as total
    from public.analytics_events e
    group by e.event_name
  ) counts;

  return jsonb_build_object(
    'listing_starts', start_count,
    'published_listings', published_count,
    'searches', search_count,
    'searches_with_results', search_with_results,
    'listings_with_inquiry', inquiry_listing_count,
    'response_rate', case when published_count = 0 then 0
      else round(inquiry_listing_count::numeric / published_count, 4) end,
    'exchange_completions', completion_count,
    'completion_rate', case when published_count = 0 then 0
      else round(completion_count::numeric / published_count, 4) end,
    'average_minutes_to_first_contact', average_minutes,
    'open_reports', open_report_count,
    'event_counts', event_counts
  );
end;
$$;

revoke all on function public.pilot_dashboard_metrics() from public;
grant execute on function public.pilot_dashboard_metrics() to authenticated;

alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.reports enable row level security;
alter table public.moderation_audit enable row level security;
alter table public.analytics_events enable row level security;
alter table public.contact_reveals enable row level security;
alter table public.search_rate_limits enable row level security;

revoke all on public.profiles, public.listings, public.reports,
  public.moderation_audit, public.analytics_events, public.contact_reveals,
  public.search_rate_limits
  from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (display_name, contact_method, contact_value) on public.profiles to authenticated;
grant select on public.listings to authenticated;
grant insert (owner_id, material, quantity, unit, area, availability, price_mode, price, description, status)
  on public.listings to authenticated;
grant update (material, quantity, unit, area, availability, price_mode, price, description, status, inquiry_state)
  on public.listings to authenticated;
grant select on public.reports to authenticated;
grant insert (reporter_id, target_type, target_id, reason, details) on public.reports to authenticated;
grant select on public.analytics_events to authenticated;
grant insert (actor_id, event_name) on public.analytics_events to authenticated;
grant select on public.moderation_audit to authenticated;

drop policy if exists "profiles_read_own" on public.profiles;
create policy "profiles_read_own" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists "listings_read_owner_or_moderator" on public.listings;
create policy "listings_read_owner_or_moderator" on public.listings
  for select to authenticated
  using (
    owner_id = (select auth.uid())
    or (select public.is_maizelink_moderator())
  );

drop policy if exists "listings_insert_as_owner" on public.listings;
create policy "listings_insert_as_owner" on public.listings
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and status = 'available'
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.account_status = 'active'
    )
  );

drop policy if exists "listings_update_as_owner" on public.listings;
create policy "listings_update_as_owner" on public.listings
  for update to authenticated
  using (
    owner_id = (select auth.uid())
    and status not in ('hidden', 'removed', 'completed')
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.account_status = 'active'
    )
  )
  with check (
    owner_id = (select auth.uid())
    and status in ('available', 'unavailable', 'completed', 'removed')
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.account_status = 'active'
    )
  );

drop policy if exists "reports_insert_as_reporter" on public.reports;
create policy "reports_insert_as_reporter" on public.reports
  for insert to authenticated
  with check (reporter_id = (select auth.uid()) and status = 'open');

drop policy if exists "reports_read_own_or_moderator" on public.reports;
create policy "reports_read_own_or_moderator" on public.reports
  for select to authenticated
  using (
    reporter_id = (select auth.uid())
    or (select public.is_maizelink_moderator())
  );

drop policy if exists "analytics_insert_safe_client_events" on public.analytics_events;
create policy "analytics_insert_safe_client_events" on public.analytics_events
  for insert to authenticated
  with check (
    actor_id = (select auth.uid())
    and event_name = 'listing_started'
  );

drop policy if exists "analytics_read_moderators" on public.analytics_events;
create policy "analytics_read_moderators" on public.analytics_events
  for select to authenticated
  using ((select public.is_maizelink_moderator()));

drop policy if exists "audit_read_moderators" on public.moderation_audit;
create policy "audit_read_moderators" on public.moderation_audit
  for select to authenticated
  using ((select public.is_maizelink_moderator()));

