-- Ordonnance — table de synchronisation (à coller dans Supabase > SQL Editor > Run).
-- Les données sont chiffrées par le navigateur (AES-256-GCM). La table « recovery » garde la clé de secours
-- qui permet « Mot de passe oublié » par e-mail : protégez bien l'accès à ce projet Supabase.
-- Le fichier peut être relancé sans risque : il ne supprime aucune donnée.

create table if not exists public.records (
  user_id    uuid    not null default auth.uid() references auth.users (id) on delete cascade,
  id         text    not null,
  updated_at bigint  not null,
  deleted    boolean not null default false,
  data       text    not null default '',
  rev        bigint  not null default 0,
  primary key (user_id, id)
);

create sequence if not exists public.records_rev_seq;

create or replace function public.records_set_rev() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.rev := nextval('public.records_rev_seq');
  return new;
end $$;

drop trigger if exists records_rev on public.records;
create trigger records_rev before insert or update on public.records
  for each row execute function public.records_set_rev();

create index if not exists records_user_rev on public.records (user_id, rev);

alter table public.records enable row level security;

drop policy if exists "own rows" on public.records;
create policy "own rows" on public.records for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

grant select, insert, update, delete on public.records to authenticated;

-- Clé de secours pour « Mot de passe oublié » : lisible seulement par le compte connecté, jamais modifiable.
create table if not exists public.recovery (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  secret  text not null
);

alter table public.recovery enable row level security;

drop policy if exists "read own key" on public.recovery;
create policy "read own key" on public.recovery for select to authenticated using (auth.uid() = user_id);
drop policy if exists "add own key" on public.recovery;
create policy "add own key" on public.recovery for insert to authenticated with check (auth.uid() = user_id);

revoke all on public.recovery from anon, authenticated;
grant select, insert on public.recovery to authenticated;

-- Un seul médecin : dès qu'un compte existe, toute nouvelle inscription est refusée par la base.
create or replace function public.only_one_doctor() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from auth.users) then
    raise exception 'Signups are closed: this app is for a single doctor.';
  end if;
  return new;
end $$;

drop trigger if exists only_one_doctor on auth.users;
create trigger only_one_doctor before insert on auth.users
  for each row execute function public.only_one_doctor();
