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

-- Liste d'invitation : seules ces adresses peuvent créer un compte.
-- Pour inviter un médecin : Table Editor > invitations > Insert row > son e-mail.
-- Retirer une adresse n'efface pas un compte déjà créé (pour cela : Authentication > Users).
create table if not exists public.invitations (
  email    text primary key,
  added_at timestamptz not null default now()
);

alter table public.invitations enable row level security;
revoke all on public.invitations from anon, authenticated; -- invisible depuis le site

create or replace function public.invited_only() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.invitations i where lower(trim(i.email)) = lower(trim(new.email))) then
    raise exception 'This e-mail address has not been invited.';
  end if;
  return new;
end $$;

drop trigger if exists only_one_doctor on auth.users; -- ancienne règle « un seul médecin »
drop function if exists public.only_one_doctor();
drop trigger if exists invited_only on auth.users;
create trigger invited_only before insert on auth.users
  for each row execute function public.invited_only();

-- Suspendre un médecin (abonnement impayé) sans rien effacer : Table Editor > invitations > active = false.
-- Ses appareils ne peuvent plus écrire ni imprimer dès leur prochaine connexion ; true rétablit tout.
alter table public.invitations add column if not exists active boolean not null default true;

create or replace function public.account_active() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    where u.id = auth.uid()
      and (u.banned_until is null or u.banned_until < now())
      and not exists (
        select 1 from public.invitations i
        where lower(trim(i.email)) = lower(trim(u.email)) and not i.active
      )
  );
$$;

revoke all on function public.account_active() from public, anon;
grant execute on function public.account_active() to authenticated;
