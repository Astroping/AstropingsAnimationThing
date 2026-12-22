create table if not exists public.community_projects (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  author text not null check (char_length(btrim(author)) between 1 and 60),
  description text not null default '' check (char_length(description) <= 280),
  project jsonb not null
    constraint community_projects_project_check
    check (octet_length(project::text) <= 8000000),
  is_published boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.community_projects
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists title text,
  add column if not exists author text,
  add column if not exists description text,
  add column if not exists is_published boolean not null default false,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists project jsonb;

update public.community_projects
set description = ''
where description is null;

alter table public.community_projects
  alter column description set default '',
  alter column description set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.community_projects'::regclass
      and conname = 'community_projects_project_check'
  ) then
    alter table public.community_projects
      add constraint community_projects_project_check
      check (project is not null and octet_length(project::text) <= 8000000)
      not valid;
  end if;
end;
$$;

alter table public.community_projects enable row level security;
grant select, insert on public.community_projects to anon, authenticated;
revoke update, delete, truncate, references, trigger
  on public.community_projects from anon, authenticated;

drop policy if exists "Anyone can read published community projects"
  on public.community_projects;
create policy "Anyone can read published community projects"
  on public.community_projects
  for select
  to anon, authenticated
  using (
    is_published = true
    and project is not null
    and title is not null
    and author is not null
  );

drop policy if exists "Anyone can submit community projects"
  on public.community_projects;
create policy "Anyone can submit community projects"
  on public.community_projects
  for insert
  to anon, authenticated
  with check (is_published = false);

notify pgrst, 'reload schema';
