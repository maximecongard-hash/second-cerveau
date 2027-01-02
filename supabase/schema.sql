-- Brain (Second Cerveau) : base de données complète, en un seul morceau.
--
-- Installation neuve comme mise à jour : coller tout ce fichier dans
-- Supabase > SQL Editor > New query, puis "Run".
-- Il se relance sans risque et monte une base de n'importe quelle ancienne version.
-- Il ne supprime aucune donnée (seule la purge de nuit retire la corbeille de plus de 30 jours).
--
-- Quand ce fichier change, augmenter le numéro renvoyé par brain_status() (section 9)
-- et SCHEMA_VERSION dans js/core/config.js : l'app signale alors la mise à jour à faire.
--
-- Sommaire
--   1. Éléments            5. Calendrier Apple        9. État de l'installation
--   2. Préférences         6. Notifications          10. Purge de la corbeille
--   3. Clés d'accès        7. Comptes et partage     11. Droits des fonctions
--   4. Photos              8. Historique

create extension if not exists pgcrypto;
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- ---------------------------------------------------------------------------
-- 1. Éléments : tâches, projets, notes, séances, recettes… dans une seule table
-- Chaque module déclare ses types (kind) : un nouveau module n'a pas besoin de toucher à la base.
-- ---------------------------------------------------------------------------
create table if not exists public.items (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind           text not null default 'inbox',
  status         text not null default 'active',
  title          text not null default '',
  body           text not null default '',
  url            text,
  image_path     text,
  parent_id      uuid references public.items(id) on delete set null,
  contexts       text[] not null default '{}',
  tags           text[] not null default '{}',
  duration_min   int,
  energy         text check (energy in ('low','medium','high')),
  due_date       date,
  scheduled_date date,
  scheduled_time time,
  day_order      double precision,
  waiting_for    text,
  recurrence     text,
  source         text not null default 'app',
  completed_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- Colonnes ajoutées au fil des versions : une base ancienne les reçoit ici
alter table public.items add column if not exists focus            smallint check (focus between 1 and 3);
alter table public.items add column if not exists outcome          text;
alter table public.items add column if not exists review_date      date;
alter table public.items add column if not exists links            uuid[] not null default '{}';
alter table public.items add column if not exists pinned           boolean not null default false;
alter table public.items add column if not exists remind_at        timestamptz; -- heure du rappel
alter table public.items add column if not exists reminded_at      timestamptz; -- rempli à l'envoi
alter table public.items add column if not exists spent_sec        int not null default 0; -- chronomètre : temps passé
alter table public.items add column if not exists timer_started_at timestamptz; -- chronomètre : départ en cours
alter table public.items add column if not exists end_at           timestamptz; -- fin du créneau, calculée par l'app
alter table public.items add column if not exists end_notified_at  timestamptz; -- rempli à l'envoi
alter table public.items add column if not exists completed_by     uuid references auth.users(id) on delete set null;
alter table public.items add column if not exists meta             jsonb; -- contenu propre à un module (séance, recette…)

alter table public.items drop constraint if exists items_kind_check;
alter table public.items add constraint items_kind_check check (kind ~ '^[a-z][a-z_]*$');
alter table public.items drop constraint if exists items_status_check;
alter table public.items add constraint items_status_check
  check (status in ('active','waiting','someday','done','trashed','clarify'));
-- monthday:25 = le 25 de chaque mois ; nth:1:6 = le 1er samedi de chaque mois
alter table public.items drop constraint if exists items_recurrence_check;
alter table public.items add constraint items_recurrence_check
  check (recurrence ~ '^(daily|weekdays|weekly|monthly|yearly|monthday:[0-9]{1,2}|nth:[1-5]:[0-6])$');

create index if not exists items_user_updated_idx on public.items (user_id, updated_at);
create index if not exists items_parent_idx on public.items (parent_id);
create index if not exists items_remind_idx on public.items (remind_at) where reminded_at is null;
create index if not exists items_end_idx on public.items (end_at) where end_notified_at is null;

-- updated_at est toujours fixé par le serveur : il sert de curseur de synchro
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists items_touch on public.items;
create trigger items_touch before insert or update on public.items
  for each row execute function public.touch_updated_at();

-- Changer l'heure du rappel ou du créneau réarme la notification
create or replace function public.rearm_reminder() returns trigger language plpgsql as $$
begin
  if new.remind_at is distinct from old.remind_at then new.reminded_at := null; end if;
  if new.end_at is distinct from old.end_at then new.end_notified_at := null; end if;
  return new;
end $$;
drop trigger if exists items_rearm_reminder on public.items;
create trigger items_rearm_reminder before update on public.items
  for each row execute function public.rearm_reminder();

-- Le propriétaire d'une ligne ne change jamais (un invité qui modifie garde le user_id d'origine)
create or replace function public.keep_item_owner() returns trigger language plpgsql as $$
begin
  new.user_id := old.user_id;
  return new;
end $$;
drop trigger if exists items_keep_owner on public.items;
create trigger items_keep_owner before update on public.items
  for each row execute function public.keep_item_owner();

-- Qui a terminé une tâche : fixé par le serveur, l'app ne peut pas le falsifier
create or replace function public.set_completed_by() returns trigger language plpgsql as $$
begin
  if new.status = 'done' then
    if tg_op = 'INSERT' or old.status is distinct from 'done' then
      new.completed_by := coalesce(auth.uid(), new.completed_by);
    else
      new.completed_by := old.completed_by;
    end if;
  else
    new.completed_by := null;
  end if;
  return new;
end $$;
drop trigger if exists items_set_completed_by on public.items;
create trigger items_set_completed_by before insert or update on public.items
  for each row execute function public.set_completed_by();

alter table public.items enable row level security;
-- les règles d'accès de la table sont en section 7, avec le partage

-- ---------------------------------------------------------------------------
-- 2. Préférences (contextes, modules, dates de revue…), une ligne par compte
-- ---------------------------------------------------------------------------
create table if not exists public.prefs (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.prefs enable row level security;
drop policy if exists "prefs_owner" on public.prefs;
create policy "prefs_owner" on public.prefs
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 3. Clés d'accès des raccourcis iPhone et du widget (table historique capture_tokens)
-- Trois portes, sans mot de passe : capture (Inbox), agenda (Calendrier), widget (lecture du jour).
-- ---------------------------------------------------------------------------
create table if not exists public.capture_tokens (
  token      text primary key check (length(token) >= 32),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.capture_tokens add column if not exists name         text;
alter table public.capture_tokens add column if not exists uses         jsonb not null default '{}'::jsonb; -- compteur par porte
alter table public.capture_tokens add column if not exists last_used_at timestamptz;

alter table public.capture_tokens enable row level security;
drop policy if exists "tokens_owner" on public.capture_tokens;
create policy "tokens_owner" on public.capture_tokens
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Vérifie la clé, compte l'utilisation et rend le compte propriétaire
create or replace function public.use_token(p_token text, p_door text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_user uuid;
begin
  update public.capture_tokens
     set uses = jsonb_set(uses, array[p_door], to_jsonb(coalesce((uses ->> p_door)::int, 0) + 1)),
         last_used_at = now()
   where token = p_token
   returning user_id into v_user;
  return v_user;
end $$;

create or replace function public.capture_token_valid(p_token text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.capture_tokens where token = p_token);
$$;

-- Porte « capture » : ajoute un élément dans l'Inbox
create or replace function public.capture(
  p_token      text,
  p_text       text default null,
  p_url        text default null,
  p_image_path text default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_user  uuid;
  v_id    uuid;
  v_text  text := btrim(coalesce(p_text, ''));
  v_url   text := nullif(btrim(coalesce(p_url, '')), '');
  v_img   text := nullif(btrim(coalesce(p_image_path, '')), '');
  v_title text;
  v_body  text := '';
  v_nl    int;
begin
  v_user := public.use_token(p_token, 'capture');
  if v_user is null then
    raise exception 'Clé d''accès invalide' using errcode = '28000';
  end if;

  -- un lien partagé seul arrive souvent comme texte
  if v_url is null and v_text ~ '^https?://\S+$' then
    v_url := v_text;
    v_text := '';
  end if;

  -- une image doit venir du dossier de cette clé
  if v_img is not null and v_img not like 'inbox/' || p_token || '/%' then
    v_img := null;
  end if;

  if v_text = '' and v_url is null and v_img is null then
    raise exception 'Capture vide';
  end if;

  v_nl := position(E'\n' in v_text);
  if v_nl > 0 then
    v_title := btrim(left(v_text, v_nl - 1));
    v_body  := btrim(substr(v_text, v_nl + 1));
  else
    v_title := v_text;
  end if;
  if v_title = '' then
    v_title := coalesce(v_url, 'Photo');
  end if;

  insert into public.items (user_id, kind, title, body, url, image_path, source)
  values (v_user, 'inbox', left(v_title, 500), v_body, v_url, v_img, 'shortcut')
  returning id into v_id;

  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Photos (bucket privé)
--   app       : <user_id>/<fichier>.jpg
--   raccourci : inbox/<clé>/<fichier>.jpg
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('captures', 'captures', false, 10485760,
        array['image/jpeg','image/png','image/heic','image/webp','image/gif'])
on conflict (id) do nothing;
-- Les fichiers d'activité (FIT, TCX, GPX) déposés par le raccourci « Importer séance » arrivent en flux binaire
update storage.buckets set allowed_mime_types = array['image/jpeg','image/png','image/heic','image/webp','image/gif','application/octet-stream']
 where id = 'captures';

-- Lecture des photos du raccourci : la clé du dossier est-elle à moi ? (security definer : la politique
-- de stockage ne dépend plus des règles d'accès de capture_tokens)
create or replace function public.inbox_key_is_mine(p_token text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.capture_tokens where token = p_token and user_id = auth.uid());
$$;

drop policy if exists "captures_owner" on storage.objects;
create policy "captures_owner" on storage.objects
  for all to authenticated
  using (
    bucket_id = 'captures' and (
      (storage.foldername(name))[1] = auth.uid()::text
      or (
        (storage.foldername(name))[1] = 'inbox'
        and public.inbox_key_is_mine((storage.foldername(name))[2])
      )
    )
  )
  with check (
    bucket_id = 'captures' and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Lecture des photos partagées : un fichier est lisible si un élément que je peux voir (règles de la table items)
-- l'utilise comme photo. Lecture seule, l'envoi reste réservé au propriétaire.
drop policy if exists "captures_shared_read" on storage.objects;
create policy "captures_shared_read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'captures'
    and exists (select 1 from public.items i where i.image_path = name)
  );

drop policy if exists "captures_shortcut_upload" on storage.objects;
create policy "captures_shortcut_upload" on storage.objects
  for insert to anon
  with check (
    bucket_id = 'captures'
    and (storage.foldername(name))[1] = 'inbox'
    and public.capture_token_valid((storage.foldername(name))[2])
  );

-- ---------------------------------------------------------------------------
-- 4 bis. Séances de la montre déposées par le raccourci « Importer séance »
-- Le raccourci envoie le fichier dans captures/inbox/<clé>/ puis inscrit son chemin ici ; l'app lit le fichier à
-- l'ouverture, l'importe dans l'Historique Sport, puis supprime la ligne et le fichier.
-- ---------------------------------------------------------------------------
create table if not exists public.activity_inbox (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  path       text not null,
  created_at timestamptz not null default now()
);
alter table public.activity_inbox enable row level security;
drop policy if exists "activity_inbox_owner" on public.activity_inbox;
create policy "activity_inbox_owner" on public.activity_inbox
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create or replace function public.capture_activity(p_token text, p_path text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_user uuid;
  v_id   uuid;
begin
  v_user := public.use_token(p_token, 'activity');
  if v_user is null then
    raise exception 'Clé d''accès invalide' using errcode = '28000';
  end if;
  -- le fichier doit venir du dossier de cette clé
  if p_path is null or p_path not like 'inbox/' || p_token || '/%' then
    raise exception 'Fichier invalide';
  end if;
  insert into public.activity_inbox (user_id, path) values (v_user, p_path) returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Calendrier Apple, dans les deux sens et en lecture seule
-- ---------------------------------------------------------------------------
-- Brain vers Calendrier : jeton du lien d'abonnement, il ne permet que de lire l'agenda
create table if not exists public.calendar_tokens (
  token      text primary key check (length(token) >= 32),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.calendar_tokens enable row level security;
drop policy if exists "calendar_tokens_owner" on public.calendar_tokens;
create policy "calendar_tokens_owner" on public.calendar_tokens
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Éléments placés à une heure, d'un mois en arrière à six mois devant (lus par la fonction brain)
create or replace function public.calendar_feed(p_token text)
returns table (
  id             uuid,
  kind           text,
  status         text,
  title          text,
  body           text,
  scheduled_date date,
  scheduled_time time,
  duration_min   int,
  project        text,
  updated_at     timestamptz
)
language sql stable security definer set search_path = public as $$
  select i.id, i.kind, i.status, i.title, left(i.body, 2000), i.scheduled_date, i.scheduled_time,
         i.duration_min, p.title, i.updated_at
  from public.calendar_tokens t
  join public.items i on i.user_id = t.user_id
  left join public.items p on p.id = i.parent_id and p.status <> 'trashed'
  where t.token = p_token
    and i.scheduled_date is not null and i.scheduled_time is not null
    and i.status in ('active', 'waiting', 'done')
    and i.scheduled_date between current_date - 31 and current_date + 183
  order by i.scheduled_date, i.scheduled_time
  limit 2000;
$$;

-- Calendrier vers Brain : événements envoyés par le raccourci « Agenda Apple »
-- Lecture seule dans l'app. Heures locales sans fuseau, comme les créneaux de Brain.
create table if not exists public.events (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  calendar   text not null default '',
  title      text not null default '',
  location   text not null default '',
  starts_at  timestamp not null,
  ends_at    timestamp not null,
  all_day    boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists events_user_start_idx on public.events (user_id, starts_at);

alter table public.events enable row level security;
drop policy if exists "events_owner_read" on public.events;
create policy "events_owner_read" on public.events
  for select to authenticated
  using (user_id = auth.uid());

-- Calendriers iCloud, lus et écrits par la fonction brain (route icloud).
-- Repères de l'événement chez iCloud ; vides pour ceux du raccourci
alter table public.events add column if not exists cal_id     text;
alter table public.events add column if not exists notes      text not null default '';
alter table public.events add column if not exists href       text;
alter table public.events add column if not exists etag       text;
alter table public.events add column if not exists occurrence timestamptz; -- date d'une série
alter table public.events add column if not exists editable   boolean not null default false;
create index if not exists events_cal_idx on public.events (user_id, cal_id);

-- Compte iCloud. Aucune règle RLS : seule la clé de service (la fonction brain) lit cette table.
-- secret : mot de passe d'app chiffré, la clé n'est pas dans la base
create table if not exists public.icloud_accounts (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  email      text not null,
  secret     text not null,
  home       text not null,
  tz         text not null default 'Europe/Paris',
  calendars  jsonb not null default '[]',
  synced_at  timestamptz,
  error      text,
  created_at timestamptz not null default now()
);
alter table public.icloud_accounts enable row level security;

-- Remplace d'un coup la copie d'un calendrier
create or replace function public.icloud_store(p_user uuid, p_cal text, p_name text, p_rows jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.events where user_id = p_user and cal_id = p_cal;
  insert into public.events (user_id, cal_id, calendar, title, location, notes, starts_at, ends_at, all_day, href, etag, occurrence, editable)
  select p_user, p_cal, p_name, r.title, r.location, r.notes, r.starts_at, r.ends_at, r.all_day, r.href, r.etag, r.occurrence, r.editable
  from jsonb_to_recordset(p_rows) as r(title text, location text, notes text, starts_at timestamp, ends_at timestamp,
    all_day boolean, href text, etag text, occurrence timestamptz, editable boolean);
end $$;

-- Oublie les calendriers disparus, et la copie faite par l'ancien raccourci
create or replace function public.icloud_keep(p_user uuid, p_cals text[])
returns void language sql security definer set search_path = public as $$
  delete from public.events where user_id = p_user and (cal_id is null or cal_id <> all (p_cals));
$$;

-- Toutes les 15 minutes : relit les calendriers, pour le widget
select cron.unschedule('brain-icloud') where exists (select 1 from cron.job where jobname = 'brain-icloud');
select cron.schedule('brain-icloud', '*/15 * * * *', $$
  select net.http_post(
    url := c.project_url || '/functions/v1/brain/icloud',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', c.cron_secret),
    body := '{"action":"cron"}'::jsonb,
    timeout_milliseconds := 60000
  )
  from public.push_config c
  where c.id = 1 and c.project_url is not null and exists (select 1 from public.icloud_accounts where error is null);
$$);

-- Porte « agenda ». p_lines : un événement par enregistrement, séparés par ␞, champs séparés par une tabulation :
--   calendrier, début, fin, journée entière, titre, lieu   (dates au format 2026-11-02T09:30)
-- Remplace les événements à partir du premier début reçu, ignore le calendrier « Brain »
-- (l'abonnement à Brain lui-même) et oublie ceux de plus de deux mois.
create or replace function public.sync_events(p_token text, p_lines text default '')
returns int language plpgsql security definer set search_path = public as $$
declare
  v_user  uuid;
  v_count int;
begin
  v_user := public.use_token(p_token, 'agenda');
  if v_user is null then
    raise exception 'Clé d''accès invalide' using errcode = '28000';
  end if;

  -- iCloud connecté : le raccourci n'a plus rien à envoyer
  if exists (select 1 from public.icloud_accounts where user_id = v_user) then
    return 0;
  end if;

  with recs as (
    select string_to_array(r, E'\t') as f
    from regexp_split_to_table(coalesce(p_lines, ''), '␞') as r
    where btrim(r, E' \t\r\n') <> ''
    limit 1000
  ), parsed as (
    select f,
           case when btrim(f[2]) ~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}' then btrim(f[2])::timestamp end as s,
           case when btrim(f[3]) ~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}' then btrim(f[3])::timestamp end as e
    from recs
  ), ev as (
    select left(btrim(f[1]), 200) as calendar,
           left(btrim(regexp_replace(coalesce(f[5], ''), '\s+', ' ', 'g')), 500) as title,
           left(btrim(regexp_replace(coalesce(f[6], ''), '\s+', ' ', 'g')), 500) as location,
           s as starts_at, greatest(s, coalesce(e, s)) as ends_at,
           lower(btrim(coalesce(f[4], ''))) in ('1', 'yes', 'oui', 'true', 'vrai') as all_day
    from parsed
    where s is not null and btrim(f[1]) <> 'Brain'
  ), del as (
    delete from public.events
    where user_id = v_user
      and (starts_at >= (select coalesce(min(starts_at), current_date::timestamp) from ev)
           or starts_at < current_date - 62)
  )
  insert into public.events (user_id, calendar, title, location, starts_at, ends_at, all_day)
  select v_user, calendar, title, location, starts_at, ends_at, all_day from ev;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Porte « widget » : résumé de la journée (Top 3, tâches datées, échéances, Inbox, événements).
-- p_day : le jour vu par l'iPhone (évite le décalage de fuseau du serveur).
-- Réglages du widget dans la préférence « widget » : { cals, label }. cals : calendriers montrés à part
-- (cal_id, ou « nom:… » sans iCloud), ils vont dans « other » et sortent de « events ». cal, un seul
-- calendrier, vient des réglages d'avant le schéma 31.
create or replace function public.widget_today(p_token text, p_day date default current_date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_user uuid;
  v_widget jsonb;
  v_cals text[];
begin
  v_user := public.use_token(p_token, 'widget');
  if v_user is null then
    raise exception 'Clé d''accès invalide' using errcode = '28000';
  end if;
  select p.data -> 'widget' into v_widget from public.prefs p where p.user_id = v_user;
  if jsonb_typeof(v_widget -> 'cals') = 'array' then
    v_cals := array(select jsonb_array_elements_text(v_widget -> 'cals'));
  else
    v_cals := array_remove(array[v_widget ->> 'cal'], null);
  end if;

  return jsonb_build_object(
    'day', p_day,
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', i.title, 'time', to_char(i.scheduled_time, 'HH24:MI'), 'duration', i.duration_min,
        'focus', i.focus, 'done', i.status = 'done', 'sport', i.kind = 'workout')
        order by i.scheduled_time nulls last, i.day_order nulls last, i.created_at)
      from public.items i
      where i.user_id = v_user and i.kind in ('task', 'workout') and i.scheduled_date = p_day
        and i.status in ('active', 'waiting', 'done')), '[]'::jsonb),
    -- à venir : les 30 jours suivants, dans l'ordre
    'upcoming', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', u.title, 'date', u.scheduled_date, 'time', to_char(u.scheduled_time, 'HH24:MI'),
        'focus', u.focus, 'sport', u.kind = 'workout') order by u.scheduled_date, u.scheduled_time nulls last, u.day_order nulls last)
      from (
        select i.title, i.scheduled_date, i.scheduled_time, i.focus, i.day_order, i.kind
        from public.items i
        where i.user_id = v_user and i.kind in ('task', 'workout') and i.status in ('active', 'waiting')
          and i.scheduled_date > p_day and i.scheduled_date <= p_day + 30
        order by i.scheduled_date, i.scheduled_time nulls last, i.day_order nulls last
        limit 20) u), '[]'::jsonb),
    -- à reprendre : tâches en retard, et séances manquées depuis moins d'une semaine
    'late', coalesce((
      select jsonb_agg(jsonb_build_object('title', l.title, 'date', l.d, 'sport', l.kind = 'workout') order by l.d desc)
      from (
        select i.title, i.kind, coalesce(i.scheduled_date, i.due_date) as d
        from public.items i
        where i.user_id = v_user and i.status = 'active' and i.scheduled_date is distinct from p_day
          and ((i.kind = 'task' and (i.scheduled_date < p_day or (i.scheduled_date is null and i.due_date < p_day)))
               or (i.kind = 'workout' and i.scheduled_date < p_day and i.scheduled_date >= p_day - 7))
        order by d desc
        limit 10) l), '[]'::jsonb),
    'overdue', (
      select count(*) from public.items i
      where i.user_id = v_user and i.kind = 'task' and i.status = 'active'
        and (i.due_date < p_day or i.scheduled_date < p_day)),
    'inbox', (
      select count(*) from public.items i
      where i.user_id = v_user and i.kind = 'inbox' and i.status <> 'trashed'),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', e.title, 'start', to_char(e.starts_at, 'HH24:MI'), 'end', to_char(e.ends_at, 'HH24:MI'),
        'allDay', e.all_day, 'calendar', e.calendar) order by e.all_day desc, e.starts_at)
      from public.events e
      where e.user_id = v_user and e.starts_at::date <= p_day and e.ends_at::date >= p_day
        -- une journée entière finit à minuit le lendemain
        and (e.ends_at > p_day or e.starts_at::date = p_day)
        and coalesce(e.cal_id, 'nom:' || e.calendar) <> all (v_cals)
        -- calendriers masqués dans l'agenda
        and not coalesce((select p.data -> 'agHide' ? coalesce(e.cal_id, 'nom:' || e.calendar) from public.prefs p where p.user_id = v_user), false)), '[]'::jsonb),
    -- calendriers choisis dans le widget, même masqués dans l'agenda : aujourd'hui, et une semaine d'avance
    -- pour le hors ligne. color : la couleur du calendrier dans iCloud
    'other', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', o.title, 'start', to_char(o.starts_at, 'YYYY-MM-DD"T"HH24:MI'), 'end', to_char(o.ends_at, 'YYYY-MM-DD"T"HH24:MI'),
        'allDay', o.all_day, 'color', (
          select c ->> 'color' from public.icloud_accounts a, jsonb_array_elements(a.calendars) c
          where a.user_id = v_user and c ->> 'id' = o.cal_id limit 1)) order by o.starts_at)
      from (
        select e.title, e.starts_at, e.ends_at, e.all_day, e.cal_id
        from public.events e
        where e.user_id = v_user and coalesce(e.cal_id, 'nom:' || e.calendar) = any (v_cals)
          and e.starts_at < p_day + 8 and (e.ends_at > p_day or e.starts_at >= p_day)
        order by e.starts_at
        limit 60) o), '[]'::jsonb),
    'widget', v_widget
  );
end $$;

-- ---------------------------------------------------------------------------
-- 6. Notifications (Web Push, envoyées par la fonction brain, appelée chaque minute par pg_cron)
-- ---------------------------------------------------------------------------
-- Appareils abonnés (un par iPhone, Mac…)
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  device     text,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists "push_owner" on public.push_subscriptions;
create policy "push_owner" on public.push_subscriptions
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Réglages de l'envoi. Aucune règle RLS : seule la clé de service (la fonction brain) lit cette table.
--   public_key, private_jwk : clés VAPID, créées par la fonction au premier appel
--   cron_secret             : autorise pg_cron à appeler la fonction
--   project_url             : adresse du projet, donnée par l'app à la première ouverture de l'administrateur
create table if not exists public.push_config (
  id          int primary key default 1 check (id = 1),
  public_key  text,
  private_jwk jsonb,
  cron_secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
alter table public.push_config add column if not exists project_url text;
alter table public.push_config enable row level security;
insert into public.push_config (id) values (1) on conflict (id) do nothing;

-- Une base déjà installée retrouve son adresse dans l'ancienne tâche planifiée
update public.push_config
   set project_url = (select substring(command from 'https://[a-z0-9-]+\.supabase\.co') from cron.job
                       where jobname = 'brain-reminders' limit 1)
 where id = 1 and project_url is null;

-- Clé publique VAPID, dont l'app a besoin pour s'abonner
create or replace function public.push_public_key() returns text
language sql security definer set search_path = public stable as $$
  select public_key from public.push_config where id = 1;
$$;

-- Chaque minute : appelle la fonction brain (rien tant que l'adresse du projet n'est pas connue)
select cron.unschedule('brain-reminders') where exists (select 1 from cron.job where jobname = 'brain-reminders');
select cron.schedule('brain-reminders', '* * * * *', $$
  select net.http_post(
    url := c.project_url || '/functions/v1/brain/reminders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', c.cron_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  )
  from public.push_config c
  where c.id = 1 and c.project_url is not null;
$$);

-- ---------------------------------------------------------------------------
-- 7. Comptes et partage
-- ---------------------------------------------------------------------------
-- Profils : un par compte (email, nom affiché, administrateur)
create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  email      text not null default '',
  name       text not null default '',
  is_admin   boolean not null default false,
  created_at timestamptz not null default now()
);

-- Tout nouveau compte reçoit son profil ; le premier devient administrateur
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, is_admin)
  values (new.id, coalesce(new.email, ''),
          coalesce(nullif(btrim(new.raw_user_meta_data->>'name'), ''), split_part(coalesce(new.email, ''), '@', 1)),
          not exists (select 1 from public.profiles where is_admin))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Comptes déjà présents ; le plus ancien devient administrateur s'il n'y en a pas
insert into public.profiles (id, email, name, created_at)
select u.id, coalesce(u.email, ''), split_part(coalesce(u.email, ''), '@', 1), u.created_at from auth.users u
on conflict (id) do nothing;

update public.profiles set is_admin = true
where id = (select id from public.profiles order by created_at limit 1)
  and not exists (select 1 from public.profiles where is_admin);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false);
$$;

-- Profils visibles de tous les comptes (petit groupe privé), pour choisir avec qui partager.
-- Seul le nom se modifie depuis l'app ; is_admin ne se change que dans le SQL Editor.
alter table public.profiles enable row level security;
drop policy if exists "profiles_read" on public.profiles;
create policy "profiles_read" on public.profiles
  for select to authenticated
  using (true);
drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.profiles from authenticated;
grant update (name) on public.profiles to authenticated;

-- Partages : un élément (projet, tâche, foyer…) partagé avec un autre compte.
-- Un élément partagé donne aussi accès à tout ce qui y est rangé et à ce qui y est lié (voir row_role).
create table if not exists public.shares (
  id         uuid primary key default gen_random_uuid(),
  item_id    uuid not null references public.items(id) on delete cascade,
  owner_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null default 'edit' check (role in ('view', 'edit')),
  created_at timestamptz not null default now(),
  unique (item_id, user_id),
  check (owner_id <> user_id)
);
create index if not exists shares_user_idx on public.shares (user_id);

alter table public.shares enable row level security;
drop policy if exists "shares_read" on public.shares;
create policy "shares_read" on public.shares
  for select to authenticated using (owner_id = auth.uid() or user_id = auth.uid());
-- le propriétaire retire un partage, l'invité le quitte ; la création passe par share_item()
drop policy if exists "shares_delete" on public.shares;
create policy "shares_delete" on public.shares
  for delete to authenticated using (owner_id = auth.uid() or user_id = auth.uid());

-- Compte agent : un seul compte, désigné par le propriétaire, qui lit et modifie TOUS ses éléments
-- (droit « edit » : jamais de suppression définitive, un élément se met à la corbeille donc se récupère).
-- Rien d'autre n'est ouvert : ni réglages, ni clés, ni abonnements. Le propriétaire le retire à tout moment.
-- La désignation se fait dans le SQL Editor, jamais depuis l'app (aucune règle d'insertion : un compte ne peut pas se l'accorder).
--   insert into public.agent_grants (owner_id, agent_id)
--   select o.id, a.id from auth.users o, auth.users a
--   where lower(o.email) = lower('EMAIL DU PROPRIÉTAIRE') and lower(a.email) = lower('EMAIL DE L''AGENT')
--   on conflict (owner_id) do update set agent_id = excluded.agent_id;
-- Retirer : delete from public.agent_grants where owner_id = (select id from auth.users where lower(email) = lower('EMAIL DU PROPRIÉTAIRE'));
create table if not exists public.agent_grants (
  owner_id   uuid primary key references auth.users(id) on delete cascade,
  agent_id   uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (owner_id <> agent_id)
);
alter table public.agent_grants enable row level security;
drop policy if exists "agent_grants_read" on public.agent_grants;
create policy "agent_grants_read" on public.agent_grants
  for select to authenticated using (owner_id = auth.uid() or agent_id = auth.uid());
drop policy if exists "agent_grants_delete" on public.agent_grants;
create policy "agent_grants_delete" on public.agent_grants
  for delete to authenticated using (owner_id = auth.uid());
revoke insert, update on public.agent_grants from authenticated, anon;

-- Droits d'une ligne (schéma 27). Le partage suit deux chemins :
--   1. le rangement : un élément partagé emporte tout ce qui est rangé dedans (parent_id), à toutes les profondeurs ;
--      le propriétaire d'un ancêtre est aussi propriétaire de ce qu'un invité y range ;
--   2. les liens (colonne links, lus dans les deux sens) : un élément lié directement à un élément accessible
--      par le rangement reçoit le même droit (« modifier » au plus). Un seul saut : le lien d'un lien ne suit pas.
--      Un lien posé depuis l'élément d'un autre propriétaire n'ouvre rien.
-- Ranger un élément dans un parent (insertion ou déplacement) demande le droit de modifier ce parent.
create index if not exists items_links_idx on public.items using gin (links);

-- Droit par le rangement seul : la ligne (valeurs données, pour qu'une insertion se teste avant d'exister) puis ses ancêtres
create or replace function public.tree_role(p_id uuid, p_parent uuid, p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  with recursive up (id, user_id, parent_id, depth) as (
    select p_id, p_user, p_parent, 0
    union all
    select i.id, i.user_id, i.parent_id, u.depth + 1
    from public.items i join up u on i.id = u.parent_id
    where u.depth < 12
  )
  select case
    when p_user = auth.uid() then 'owner'
    when exists (select 1 from up where up.depth > 0 and up.user_id = auth.uid()) then 'owner'
    when exists (select 1 from up join public.agent_grants g on g.owner_id = up.user_id where g.agent_id = auth.uid()) then 'edit'
    else (select s.role from public.shares s join up on s.item_id = up.id
          where s.user_id = auth.uid() order by (s.role = 'edit') desc limit 1)
  end;
$$;

-- Droit de l'utilisateur courant sur une ligne : 'owner', 'edit', 'view' ou null
create or replace function public.row_role(p_id uuid, p_parent uuid, p_user uuid, p_links uuid[])
returns text language sql stable security definer set search_path = public as $$
  select r.role from (
    select public.tree_role(p_id, p_parent, p_user) as role
    union all
    select case t.role when 'owner' then 'edit' else t.role end
    from (
      select public.tree_role(l.id, l.parent_id, l.user_id) as role
      from public.items l
      where l.id <> p_id and l.status <> 'trashed'
        -- un lien posé sur un autre élément ne compte que si cet élément a le même propriétaire :
        -- sinon n'importe qui pourrait s'ouvrir un élément caché en le liant depuis sa propre note
        and (l.id = any (coalesce(p_links, '{}')) or (l.links @> array[p_id] and l.user_id = p_user))
    ) t
  ) r
  where r.role is not null
  order by case r.role when 'owner' then 0 when 'edit' then 1 else 2 end
  limit 1;
$$;

-- Ancienne forme (sans les liens), gardée pour les appels existants : lit les liens dans la table
create or replace function public.row_role(p_id uuid, p_parent uuid, p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select public.row_role(p_id, p_parent, p_user, coalesce((select i.links from public.items i where i.id = p_id), '{}'));
$$;

create or replace function public.item_role(p_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select public.row_role(i.id, i.parent_id, i.user_id, i.links) from public.items i where i.id = p_id;
$$;

-- Ranger dans ce parent est permis : pas de parent, droit de modifier le parent, ou parent encore absent
-- (envoyé dans le même lot que l'élément : sa propre ligne est vérifiée à part)
create or replace function public.parent_ok(p_parent uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_parent is null
      or not exists (select 1 from public.items i where i.id = p_parent)
      or coalesce(public.item_role(p_parent) in ('owner', 'edit'), false); -- aucun droit : faux, jamais « inconnu » (guard_item le lirait comme un oui)
$$;

-- Un lien ajouté ou un élément déplacé ouvre l'accès à d'autres lignes : elles sont « touchées »
-- pour que les invités les reçoivent à leur prochaine synchro (curseur updated_at)
create or replace function public.touch_related() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() > 1 then return null; end if;
  if new.links is distinct from old.links then
    update public.items set updated_at = updated_at
    where id = any (new.links) and not (id = any (coalesce(old.links, '{}')));
  end if;
  if new.parent_id is distinct from old.parent_id then
    with recursive down (id, depth) as (
      select i.id, 1 from public.items i where i.parent_id = new.id
      union all
      select i.id, d.depth + 1 from public.items i join down d on i.parent_id = d.id where d.depth < 12
    )
    update public.items set updated_at = updated_at where id in (select id from down);
  end if;
  return null;
end $$;
drop trigger if exists items_touch_related on public.items;
create trigger items_touch_related after update of links, parent_id on public.items
  for each row execute function public.touch_related();

-- L'élément est à moi : j'en suis propriétaire, ou propriétaire d'un ancêtre, ou compte agent de l'un d'eux
create or replace function public.holds(p_parent uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  with recursive up (user_id, parent_id, depth) as (
    select p_user, p_parent, 0
    union all
    select i.user_id, i.parent_id, u.depth + 1
    from public.items i join up u on i.id = u.parent_id
    where u.depth < 12
  )
  select exists (
    select 1 from up
    where up.user_id = auth.uid()
       or exists (select 1 from public.agent_grants g where g.owner_id = up.user_id and g.agent_id = auth.uid())
  );
$$;

-- Contrôle des changements (schéma 34). Personne ne gagne un droit durable en rangeant, en liant ou en créant :
--   1. créer au nom d'un autre : seulement dans un élément de cet autre, que je peux modifier (ou compte agent) ;
--   2. ranger : il faut pouvoir modifier le nouveau parent, et l'élément d'un autre reste chez son propriétaire ;
--   3. lier : un lien ajouté sans en avoir le droit est retiré, sans bloquer le reste de la modification.
-- Une ligne inchangée sur ces points passe : une action confiée se coche même si son projet n'est pas partagé.
-- Mêmes règles dans l'app : canPlace() et link() de js/core/store.js.
create or replace function public.guard_item() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_mine boolean;
  v_old  uuid[] := '{}';
begin
  -- serveur (raccourcis, purge, fonction brain) et triggers : hors contrôle
  if auth.uid() is null or pg_trigger_depth() > 1 then return new; end if;

  if tg_op = 'INSERT' then
    -- « création ou mise à jour » d'une ligne existante : le contrôle se fait au passage en mise à jour
    if exists (select 1 from public.items where id = new.id) then return new; end if;
    if new.user_id is distinct from auth.uid()
       and not exists (select 1 from public.agent_grants where owner_id = new.user_id and agent_id = auth.uid())
       and not exists (select 1 from public.items p where p.id = new.parent_id and p.user_id = new.user_id
                       and public.item_role(p.id) in ('owner', 'edit')) then
      raise exception 'Création refusée : cet élément serait au nom d’un autre compte' using errcode = '42501';
    end if;
    if not public.parent_ok(new.parent_id) then
      raise exception 'Rangement refusé : droit de modifier nécessaire' using errcode = '42501';
    end if;
    v_mine := public.holds(new.parent_id, new.user_id);
  else
    v_old := coalesce(old.links, '{}');
    v_mine := public.holds(old.parent_id, old.user_id);
    if new.parent_id is distinct from old.parent_id and new.parent_id is not null
       and not (public.parent_ok(new.parent_id)
                and (v_mine or exists (select 1 from public.items p where p.id = new.parent_id and p.user_id = old.user_id))) then
      raise exception 'Rangement refusé : cet élément reste chez son propriétaire' using errcode = '42501';
    end if;
    -- rouvert : la suite demandée à spawn_next() n'a plus lieu d'être
    if old.status = 'done' and new.status not in ('done', 'trashed') then new.meta := new.meta - 'next'; end if;
  end if;

  if not (coalesce(new.links, '{}') <@ v_old) then
    new.links := array(
      select x.l from unnest(new.links) with ordinality x (l, n)
      where x.l = any (v_old)
         or case when v_mine
              then not exists (select 1 from public.items i where i.id = x.l) or public.item_role(x.l) is not null
              else exists (select 1 from public.items i where i.id = x.l and i.user_id = new.user_id
                           and public.item_role(i.id) in ('owner', 'edit')) end
      order by x.n);
  end if;
  return new;
end $$;
drop trigger if exists items_guard on public.items;
create trigger items_guard before insert or update on public.items
  for each row execute function public.guard_item();

-- Suite d'un élément répété, quand il est partagé ou terminé par un invité (schéma 34). L'app calcule les dates et les
-- pose dans meta.next ; la base crée la copie chez le propriétaire, avec les mêmes partages. meta.from garde l'origine :
-- rouvrir l'élément met la copie à la corbeille si elle n'a pas encore servi.
create or replace function public.spawn_next() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_next jsonb := new.meta -> 'next';
  v_meta jsonb;
  v_id   uuid := gen_random_uuid();
begin
  if old.status = 'done' and new.status not in ('done', 'trashed') then
    update public.items set status = 'trashed'
    where user_id = new.user_id and status = 'active' and meta ->> 'from' = new.id::text;
    return null;
  end if;
  if new.status <> 'done' or new.recurrence is null or jsonb_typeof(v_next) is distinct from 'object'
     or (old.status = 'done' and old.meta -> 'next' is not distinct from v_next)
     or exists (select 1 from public.items where user_id = new.user_id and status <> 'trashed' and meta ->> 'from' = new.id::text) then
    return null;
  end if;
  v_meta := (new.meta - 'next') || jsonb_build_object('from', new.id);
  -- créneau de travail : l'action associée n'est reprise que si elle est encore ouverte
  if new.kind = 'work' and v_meta ->> 'task' is not null and not exists (
       select 1 from public.items t where t.id::text = v_meta ->> 'task' and t.kind = 'task'
         and t.parent_id = new.parent_id and t.status not in ('done', 'trashed')) then
    v_meta := v_meta || '{"task": null}';
  end if;
  insert into public.items
  select r.* from jsonb_populate_record(new, jsonb_build_object(
    'id', v_id, 'status', 'active', 'meta', v_meta, 'created_at', now(),
    'scheduled_date', v_next ->> 'scheduled_date', 'due_date', v_next ->> 'due_date', 'remind_at', v_next ->> 'remind_at',
    'completed_at', null, 'completed_by', null, 'spent_sec', 0, 'timer_started_at', null,
    'end_at', null, 'end_notified_at', null, 'reminded_at', null, 'day_order', null, 'focus', null)) r;
  insert into public.shares (item_id, owner_id, user_id, role)
  select v_id, s.owner_id, s.user_id, s.role from public.shares s where s.item_id = new.id;
  return null;
end $$;
drop trigger if exists items_spawn_next on public.items;
create trigger items_spawn_next after update of status, meta on public.items
  for each row execute function public.spawn_next();

-- Règles d'accès des éléments : le propriétaire, les invités du partage (rangement et liens),
-- le propriétaire d'un ancêtre pour ce que ses invités y rangent, et le compte agent
drop policy if exists "items_owner" on public.items;
drop policy if exists "items_select" on public.items;
drop policy if exists "items_insert" on public.items;
drop policy if exists "items_update" on public.items;
drop policy if exists "items_delete" on public.items;

create policy "items_select" on public.items
  for select to authenticated
  using (public.row_role(id, parent_id, user_id, links) is not null);

-- L'app envoie « création ou mise à jour » : ces deux règles voient aussi les modifications ordinaires.
-- Ce qui dépend d'un changement (rangement, liens, élément nouveau) est donc contrôlé par guard_item().
create policy "items_insert" on public.items
  for insert to authenticated
  with check (public.row_role(id, parent_id, user_id, links) in ('owner', 'edit'));

create policy "items_update" on public.items
  for update to authenticated
  using (public.row_role(id, parent_id, user_id, links) in ('owner', 'edit'))
  with check (public.row_role(id, parent_id, user_id, links) in ('owner', 'edit'));

create policy "items_delete" on public.items
  for delete to authenticated
  using (user_id = auth.uid());

-- Partager un élément avec un compte, par email (ou changer son droit).
-- Le propriétaire seul peut partager. Les éléments concernés sont « touchés »
-- pour que l'invité les reçoive à sa prochaine synchro.
create or replace function public.share_item(p_item uuid, p_email text, p_role text default 'edit')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid;
  v_guest uuid;
  v_role  text := case when p_role = 'view' then 'view' else 'edit' end;
  v_share uuid;
  v_prof  public.profiles;
begin
  select user_id into v_owner from public.items where id = p_item;
  if auth.uid() is null or v_owner is distinct from auth.uid() then
    raise exception 'Tu ne peux partager que tes propres éléments';
  end if;
  select id into v_guest from auth.users where lower(email) = lower(btrim(p_email));
  if v_guest is null then
    raise exception 'Aucun compte avec cet email';
  end if;
  if v_guest = auth.uid() then
    raise exception 'C’est déjà ton compte';
  end if;

  insert into public.shares (item_id, owner_id, user_id, role)
  values (p_item, auth.uid(), v_guest, v_role)
  on conflict (item_id, user_id) do update set role = excluded.role
  returning id into v_share;

  -- tout ce que le partage ouvre (rangé dedans, à toutes les profondeurs, et liens directs) est « touché »
  with recursive down (id, depth) as (
    select p_item, 0
    union all
    select i.id, d.depth + 1 from public.items i join down d on i.parent_id = d.id where d.depth < 12
  )
  update public.items x set updated_at = x.updated_at
  where x.id in (select id from down)
     or x.links && (select array_agg(id) from down)
     or x.id in (select unnest(i.links) from public.items i where i.id in (select id from down));

  select * into v_prof from public.profiles where id = v_guest;
  return jsonb_build_object('id', v_share, 'item_id', p_item, 'owner_id', auth.uid(), 'user_id', v_guest, 'role', v_role,
                            'email', v_prof.email, 'name', v_prof.name);
end $$;

-- ---------------------------------------------------------------------------
-- 8. Historique : une ligne par évènement sur un projet ou l'une de ses tâches
-- Écrit uniquement par le trigger ci-dessous. Lisible par ceux qui ont accès au projet.
-- ---------------------------------------------------------------------------
create table if not exists public.item_events (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  item_id    uuid not null,
  kind       text not null,
  actor      uuid references auth.users(id) on delete set null,
  action     text not null,
  title      text not null default '',
  detail     text not null default '',
  at         timestamptz not null default now()
);
create index if not exists item_events_project_idx on public.item_events (project_id, at desc);

alter table public.item_events enable row level security;
drop policy if exists "item_events_read" on public.item_events;
create policy "item_events_read" on public.item_events
  for select to authenticated using (public.item_role(project_id) is not null);

create or replace function public.log_item_event() returns trigger language plpgsql security definer set search_path = public as $$
declare
  r      public.items;
  v_proj uuid;
  v_name text;
  v_old  text;
  v_new  text;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  if r.kind not in ('task', 'project') then return null; end if;
  v_proj := case when r.kind = 'project' then r.id else r.parent_id end;

  if tg_op = 'INSERT' then
    if v_proj is not null then
      insert into public.item_events (project_id, item_id, kind, actor, action, title) values (v_proj, r.id, r.kind, auth.uid(), 'created', r.title);
    end if;
  elsif tg_op = 'DELETE' then
    if v_proj is not null then
      insert into public.item_events (project_id, item_id, kind, actor, action, title) values (v_proj, r.id, r.kind, auth.uid(), 'deleted', r.title);
    end if;
  else
    if new.status is distinct from old.status and v_proj is not null then
      v_name := case
        when new.status = 'trashed' then 'trashed'
        when old.status = 'trashed' then 'restored'
        when new.status = 'done' then 'done'
        when old.status = 'done' then 'reopened'
        else null end;
      if v_name is not null then
        insert into public.item_events (project_id, item_id, kind, actor, action, title) values (v_proj, new.id, new.kind, auth.uid(), v_name, new.title);
      end if;
    end if;
    if new.title is distinct from old.title and v_proj is not null and old.title <> '' then
      insert into public.item_events (project_id, item_id, kind, actor, action, title, detail) values (v_proj, new.id, new.kind, auth.uid(), 'renamed', new.title, old.title);
    end if;
    if new.kind = 'task' and new.parent_id is distinct from old.parent_id then
      select title into v_old from public.items where id = old.parent_id;
      select title into v_new from public.items where id = new.parent_id;
      if new.parent_id is not null then
        insert into public.item_events (project_id, item_id, kind, actor, action, title, detail) values (new.parent_id, new.id, 'task', auth.uid(), 'moved_in', new.title, coalesce(v_old, ''));
      end if;
      if old.parent_id is not null then
        insert into public.item_events (project_id, item_id, kind, actor, action, title, detail) values (old.parent_id, new.id, 'task', auth.uid(), 'moved_out', new.title, coalesce(v_new, ''));
      end if;
    end if;
  end if;
  return null;
end $$;
drop trigger if exists items_log_event on public.items;
create trigger items_log_event after insert or update or delete on public.items
  for each row execute function public.log_item_event();

-- ---------------------------------------------------------------------------
-- 8 bis. Avis à envoyer sur l'iPhone (schéma 28) : action confiée, action confiée terminée.
-- Remplis par le trigger ci-dessous, envoyés chaque minute par la route reminders de la fonction brain.
-- Aucune règle d'accès : seule la fonction (clé service) les lit.
-- ---------------------------------------------------------------------------
create table if not exists public.notices (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  item_id    uuid,
  title      text not null default '',
  body       text not null default '',
  created_at timestamptz not null default now(),
  sent_at    timestamptz
);
create index if not exists notices_unsent_idx on public.notices (created_at) where sent_at is null;
alter table public.notices enable row level security;

-- meta.assignee = compte à qui l'action est confiée
create or replace function public.queue_notice() returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_to   uuid;
  v_old  uuid;
  v_who  text;
  v_proj text;
begin
  if new.kind <> 'task' or coalesce(new.meta->>'assignee', '') !~ '^[0-9a-f-]{36}$' then return null; end if;
  v_to := (new.meta->>'assignee')::uuid;
  if tg_op = 'UPDATE' and coalesce(old.meta->>'assignee', '') ~ '^[0-9a-f-]{36}$' then v_old := (old.meta->>'assignee')::uuid; end if;
  select title into v_proj from public.items where id = new.parent_id;
  -- confiée (ou confiée à quelqu'un d'autre)
  -- rien pour celui qui vient d'agir (la suite d'une action répétée, créée quand il la coche)
  if v_to is distinct from v_old and v_to <> new.user_id and v_to is distinct from auth.uid() and new.status not in ('done', 'trashed') then
    select name into v_who from public.profiles where id = new.user_id;
    insert into public.notices (user_id, item_id, title, body)
    values (v_to, new.id, coalesce(nullif(v_who, ''), 'Quelqu’un') || ' t’a confié une action',
            concat_ws(' · ', nullif(new.title, ''), nullif(v_proj, ''), nullif(new.meta->>'assign_note', '')));
  end if;
  -- terminée par quelqu'un d'autre que le propriétaire
  if tg_op = 'UPDATE' and new.status = 'done' and old.status <> 'done' and new.completed_by is not null and new.completed_by <> new.user_id then
    select name into v_who from public.profiles where id = new.completed_by;
    insert into public.notices (user_id, item_id, title, body)
    values (new.user_id, new.id, coalesce(nullif(v_who, ''), 'Quelqu’un') || ' a terminé', concat_ws(' · ', nullif(new.title, ''), nullif(v_proj, '')));
  end if;
  return null;
end $$;
drop trigger if exists items_queue_notice on public.items;
create trigger items_queue_notice after insert or update of meta, status on public.items
  for each row execute function public.queue_notice();

-- ---------------------------------------------------------------------------
-- 9. État de l'installation, lu par Réglages > Installation
-- ---------------------------------------------------------------------------
-- Nouveau partage d'un projet ou d'une note : avis à la personne invitée (schéma 32).
-- Un changement de droit ne prévient pas (share_item met alors la ligne à jour, sans insertion).
create or replace function public.queue_share_notice() returns trigger language plpgsql security definer set search_path = public as $$
declare
  it    public.items;
  v_who text;
begin
  select * into it from public.items where id = new.item_id;
  if it.kind not in ('project', 'note') then return null; end if;
  select name into v_who from public.profiles where id = new.owner_id;
  insert into public.notices (user_id, item_id, title, body)
  values (new.user_id, it.id,
          coalesce(nullif(v_who, ''), 'Quelqu’un') || ' t’a partagé ' || case it.kind when 'note' then 'une note' else 'un projet' end,
          concat_ws(' · ', nullif(it.title, ''), case new.role when 'view' then 'lecture seule' else 'tu peux modifier' end));
  return null;
end $$;
drop trigger if exists shares_notice on public.shares;
create trigger shares_notice after insert on public.shares
  for each row execute function public.queue_share_notice();

-- Qui reçoit le rappel d'un élément (schéma 32), pour la fonction brain seulement :
--   action confiée : la personne à qui elle est confiée, elle seule ;
--   action partagée (mêmes chemins que row_role : rangement, puis un lien direct) : tous ceux qui y ont accès ;
--   sinon : le propriétaire.
create or replace function public.remind_audience(p_item uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  with recursive it as (select * from public.items where id = p_item),
  seeds as (
    select i.id, i.user_id, i.parent_id from it i
    union all
    select l.id, l.user_id, l.parent_id from it i join public.items l
      on l.id <> i.id and l.status <> 'trashed' and (l.id = any (i.links) or (l.links @> array[i.id] and l.user_id = i.user_id))
  ),
  up (id, user_id, parent_id, depth) as (
    select id, user_id, parent_id, 0 from seeds
    union all
    select p.id, p.user_id, p.parent_id, u.depth + 1 from public.items p join up u on p.id = u.parent_id where u.depth < 12
  ),
  who as (
    select user_id from it
    union select s.user_id from public.shares s join up on s.item_id = up.id
    -- le propriétaire d'un ancêtre est aussi propriétaire de ce qu'un invité y range
    union select u.user_id from up u where u.id in (with recursive a (id, parent_id, depth) as (
        select id, parent_id, 0 from it
        union all
        select p.id, p.parent_id, a.depth + 1 from public.items p join a on p.id = a.parent_id where a.depth < 12
      ) select id from a)
  ),
  given as (
    select w.user_id from who w join it i on i.kind = 'task' and i.meta->>'assignee' = w.user_id::text
  )
  select user_id from given
  union all
  select w.user_id from who w
  where not exists (select 1 from given)
    and (exists (select 1 from it where kind = 'task') or w.user_id = (select user_id from it));
$$;

create or replace function public.brain_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'schema', 34, -- à augmenter avec SCHEMA_VERSION de js/core/config.js
    'vapid', c.public_key is not null,
    'url', c.project_url,
    'cron', exists (select 1 from cron.job where jobname = 'brain-reminders'),
    'purge', exists (select 1 from cron.job where jobname = 'brain-purge')
  )
  from public.push_config c where c.id = 1;
$$;

-- L'app de l'administrateur donne l'adresse du projet : aucune adresse n'est écrite dans ce fichier
create or replace function public.brain_setup(p_url text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Réservé à l’administrateur';
  end if;
  if p_url !~ '^https://[a-zA-Z0-9.-]+$' then
    raise exception 'Adresse de projet invalide';
  end if;
  update public.push_config set project_url = p_url where id = 1;
end $$;

-- ---------------------------------------------------------------------------
-- 10. Purge de la corbeille : chaque nuit, les éléments supprimés depuis plus de 30 jours
-- ---------------------------------------------------------------------------
create or replace function public.brain_purge() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_count int;
begin
  delete from public.items where status = 'trashed' and updated_at < now() - interval '30 days';
  get diagnostics v_count = row_count;
  -- l'historique d'un projet disparu ne se lit plus
  delete from public.item_events e where not exists (select 1 from public.items i where i.id = e.project_id);
  delete from public.notices where created_at < now() - interval '30 days';
  return v_count;
end $$;

select cron.unschedule('brain-purge') where exists (select 1 from cron.job where jobname = 'brain-purge');
select cron.schedule('brain-purge', '17 3 * * *', 'select public.brain_purge();');

-- ---------------------------------------------------------------------------
-- 11. Droits des fonctions. Supabase donne EXECUTE à anon et authenticated par défaut :
-- un « revoke from public » ne suffit pas, chaque rôle est retiré puis redonné au besoin.
-- ---------------------------------------------------------------------------
do $$
declare
  f text;
begin
  -- internes : jamais appelées depuis l'API
  foreach f in array array[
    'use_token(text, text)', 'brain_purge()', 'handle_new_user()', 'log_item_event()',
    'touch_updated_at()', 'rearm_reminder()', 'keep_item_owner()', 'set_completed_by()', 'touch_related()', 'guard_item()', 'spawn_next()', 'holds(uuid, uuid)', 'queue_notice()', 'queue_share_notice()', 'remind_audience(uuid)',
    'icloud_store(uuid, text, text, jsonb)', 'icloud_keep(uuid, text[])'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  -- portes des raccourcis, du widget et de l'abonnement : ouvertes, protégées par une clé
  foreach f in array array[
    'capture_token_valid(text)', 'capture(text, text, text, text)', 'capture_activity(text, text)', 'calendar_feed(text)',
    'sync_events(text, text)', 'widget_today(text, date)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
  -- réservées aux comptes connectés
  foreach f in array array[
    'push_public_key()', 'is_admin()', 'row_role(uuid, uuid, uuid)', 'row_role(uuid, uuid, uuid, uuid[])', 'tree_role(uuid, uuid, uuid)', 'parent_ok(uuid)', 'item_role(uuid)',
    'share_item(uuid, text, text)', 'brain_status()', 'brain_setup(text)', 'inbox_key_is_mine(text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- recharge le cache de l'API pour qu'elle voie tout de suite les changements
notify pgrst, 'reload schema';
