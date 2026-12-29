create extension if not exists pgcrypto with schema extensions;

create table if not exists public.member_registry (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  full_name text not null check (length(trim(full_name)) between 2 and 100),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);

create table if not exists public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'member')),
  created_at timestamptz not null default now()
);

create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('sunday_school', 'message')),
  title text not null check (length(trim(title)) between 2 and 160),
  service_date date not null,
  scripture text not null default '',
  description text not null default '',
  pdf_path text not null,
  publish_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);

create table if not exists public.church_story (
  id text primary key check (id = 'main'),
  body text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

insert into public.church_story (id, body)
values ('main', '')
on conflict (id) do nothing;

create or replace function public.is_church_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles
    where user_id = (select auth.uid())
      and role = 'admin'
  );
$$;

create or replace function public.is_active_church_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.member_registry
    where phone = ((select auth.jwt()) ->> 'phone')
      and active = true
  );
$$;

create or replace function public.has_church_portal_access()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_church_admin() or public.is_active_church_member();
$$;

revoke all on function public.is_church_admin() from public, anon;
revoke all on function public.is_active_church_member() from public, anon;
revoke all on function public.has_church_portal_access() from public, anon;
grant execute on function public.is_church_admin() to authenticated;
grant execute on function public.is_active_church_member() to authenticated;
grant execute on function public.has_church_portal_access() to authenticated;

alter table public.member_registry enable row level security;
alter table public.user_roles enable row level security;
alter table public.materials enable row level security;
alter table public.church_story enable row level security;

drop policy if exists "Members and admins can view their own role" on public.user_roles;
create policy "Members and admins can view their own role"
on public.user_roles for select to authenticated
using (user_id = (select auth.uid()) or (select public.is_church_admin()));

drop policy if exists "Admins manage member registry" on public.member_registry;
create policy "Admins manage member registry"
on public.member_registry for all to authenticated
using ((select public.is_church_admin()))
with check ((select public.is_church_admin()));

drop policy if exists "Members can view their own active registration" on public.member_registry;
create policy "Members can view their own active registration"
on public.member_registry for select to authenticated
using (phone = ((select auth.jwt()) ->> 'phone') and active = true);

drop policy if exists "Members and admins view published materials" on public.materials;
create policy "Members and admins view published materials"
on public.materials for select to authenticated
using (
  (select public.is_church_admin())
  or (
    (select public.is_active_church_member())
    and publish_at <= now()
  )
);

drop policy if exists "Admins manage materials" on public.materials;
create policy "Admins manage materials"
on public.materials for all to authenticated
using ((select public.is_church_admin()))
with check ((select public.is_church_admin()));

drop policy if exists "Anyone can view church story" on public.church_story;
create policy "Anyone can view church story"
on public.church_story for select to anon, authenticated
using (true);

drop policy if exists "Admins update church story" on public.church_story;
create policy "Admins update church story"
on public.church_story for update to authenticated
using ((select public.is_church_admin()))
with check ((select public.is_church_admin()));

drop policy if exists "Admins create church story" on public.church_story;
create policy "Admins create church story"
on public.church_story for insert to authenticated
with check ((select public.is_church_admin()));

grant select on public.church_story to anon, authenticated;
grant select on public.member_registry, public.user_roles, public.materials to authenticated;
grant insert, update, delete on public.member_registry, public.materials to authenticated;
grant insert, update on public.church_story to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('church-materials', 'church-materials', false, 20971520, array['application/pdf'])
on conflict (id) do update
set public = false, file_size_limit = 20971520, allowed_mime_types = array['application/pdf'];

drop policy if exists "Members download published PDFs" on storage.objects;
create policy "Members download published PDFs"
on storage.objects for select to authenticated
using (
  bucket_id = 'church-materials'
  and (
    (select public.is_church_admin())
    or (
      (select public.is_active_church_member())
      and exists (
        select 1 from public.materials
        where pdf_path = storage.objects.name
          and publish_at <= now()
      )
    )
  )
);

drop policy if exists "Admins upload church PDFs" on storage.objects;
create policy "Admins upload church PDFs"
on storage.objects for insert to authenticated
with check (bucket_id = 'church-materials' and (select public.is_church_admin()));

drop policy if exists "Admins update church PDFs" on storage.objects;
create policy "Admins update church PDFs"
on storage.objects for update to authenticated
using (bucket_id = 'church-materials' and (select public.is_church_admin()))
with check (bucket_id = 'church-materials' and (select public.is_church_admin()));

drop policy if exists "Admins delete church PDFs" on storage.objects;
create policy "Admins delete church PDFs"
on storage.objects for delete to authenticated
using (bucket_id = 'church-materials' and (select public.is_church_admin()));
