-- Taller Conexiones MD: base privada. Nadie lee las tablas directo; todo pasa por las funciones tm_*.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists app;
revoke all on schema app from public;

create table app.team (id int primary key default 1 check (id = 1), code_hash text not null);
create table app.members (
  id text primary key, name text not null, role text not null check (role in ('admin','tecnico')),
  weights jsonb not null default '[1,1,1]', sales boolean not null default false, active boolean not null default true,
  serie text not null, pin_hash text not null, fails int not null default 0, locked_until timestamptz,
  created_at timestamptz not null default now());
create unique index members_name on app.members (lower(name));
create table app.sessions (token_hash bytea primary key, member_id text not null references app.members(id), created_at timestamptz not null default now());
create sequence app.rev_seq;
create table app.records (
  store text not null, id text not null, data jsonb, deleted boolean not null default false,
  rev bigint not null, updated_by text not null, updated_at timestamptz not null default now(), primary key (store, id));
create index records_rev on app.records (rev);
-- Copia de cada versión anterior: nada se pierde aunque se cambie o borre
create table app.history (n bigserial primary key, store text, id text, data jsonb, updated_by text, updated_at timestamptz, saved_at timestamptz not null default now());

alter table app.team enable row level security;
alter table app.members enable row level security;
alter table app.sessions enable row level security;
alter table app.records enable row level security;
alter table app.history enable row level security;

create function app.keep_history() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.store <> 'photos' then
    insert into app.history (store, id, data, updated_by, updated_at) values (old.store, old.id, old.data, old.updated_by, old.updated_at);
  end if;
  return new;
end $$;
create trigger records_history before update on app.records for each row execute function app.keep_history();

create function app.code_ok(p_code text) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from app.team t where t.code_hash = extensions.crypt(upper(regexp_replace(coalesce(p_code,''), '[^A-Za-z0-9]', '', 'g')), t.code_hash));
$$;
create function app.public_member(m app.members) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'name', m.name, 'role', m.role, 'weights', m.weights, 'sales', m.sales, 'active', m.active, 'serie', m.serie);
$$;
create function app.members_json() returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(app.public_member(m) order by m.serie), '[]'::jsonb) from app.members m;
$$;
create function app.who(p_token text) returns app.members language sql stable set search_path = '' as $$
  select m.* from app.sessions s join app.members m on m.id = s.member_id
  where s.token_hash = sha256(convert_to(coalesce(p_token,''), 'UTF8')) and m.active;
$$;

create function public.tm_connect(p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not app.code_ok(p_code) then return jsonb_build_object('ok', false, 'error', 'codigo'); end if;
  return jsonb_build_object('ok', true, 'members', app.members_json());
end $$;

-- Solo funciona una vez, cuando todavía no hay usuarios
create function public.tm_setup(p_code text, p_members jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m jsonb; i int := 0;
begin
  if not app.code_ok(p_code) then return jsonb_build_object('ok', false, 'error', 'codigo'); end if;
  perform pg_advisory_xact_lock(7001);
  if exists (select 1 from app.members) then return jsonb_build_object('ok', false, 'error', 'ya_existe'); end if;
  if not exists (select 1 from jsonb_array_elements(p_members) x where x->>'role' = 'admin') then
    return jsonb_build_object('ok', false, 'error', 'falta_admin'); end if;
  for m in select * from jsonb_array_elements(p_members) loop
    i := i + 1;
    insert into app.members (id, name, role, weights, sales, active, serie, pin_hash)
    values (m->>'id', m->>'name', m->>'role', coalesce(m->'weights','[1,1,1]'), coalesce((m->>'sales')::boolean,false),
      coalesce((m->>'active')::boolean,true), chr(64 + i), extensions.crypt(m->>'pin', extensions.gen_salt('bf')));
  end loop;
  return jsonb_build_object('ok', true, 'members', app.members_json());
end $$;

create function public.tm_login(p_code text, p_member text, p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m app.members; tok text;
begin
  if not app.code_ok(p_code) then return jsonb_build_object('ok', false, 'error', 'codigo'); end if;
  select * into m from app.members where id = p_member for update;
  if m.id is null or not m.active then return jsonb_build_object('ok', false, 'error', 'inactivo'); end if;
  if m.locked_until > now() then return jsonb_build_object('ok', false, 'error', 'bloqueado'); end if;
  if m.pin_hash <> extensions.crypt(coalesce(p_pin,''), m.pin_hash) then
    update app.members set fails = case when fails >= 4 then 0 else fails + 1 end,
      locked_until = case when fails >= 4 then now() + interval '5 minutes' end where id = m.id;
    return jsonb_build_object('ok', false, 'error', 'pin');
  end if;
  update app.members set fails = 0, locked_until = null where id = m.id;
  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into app.sessions (token_hash, member_id) values (sha256(convert_to(tok, 'UTF8')), m.id);
  return jsonb_build_object('ok', true, 'token', tok, 'member', app.public_member(m));
end $$;

/* Sube los cambios de un teléfono y devuelve lo nuevo que ese usuario puede ver.
   Si otro teléfono cambió el mismo registro antes, se devuelve como conflicto para fusionarlo. */
create function public.tm_sync(p_token text, p_changes jsonb default '[]', p_since bigint default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me app.members := app.who(p_token); c jsonb; r app.records; v_store text; v_id text; v_data jsonb; v_del boolean; v_base bigint; v_rev bigint;
  allowed boolean; applied jsonb := '[]'; conflicts jsonb := '[]'; rejected jsonb := '[]'; rows jsonb; v_cursor bigint; n int; admin boolean;
begin
  if me.id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  admin := me.role = 'admin';
  perform pg_advisory_xact_lock(7002); -- así ningún teléfono se salta un cambio a medio guardar
  for c in select * from jsonb_array_elements(coalesce(p_changes, '[]')) loop
    v_store := c->>'store'; v_id := c->>'id'; v_del := coalesce((c->>'deleted')::boolean, false);
    v_data := case when v_del then null else c->'data' end; v_base := coalesce((c->>'base_rev')::bigint, 0);
    select * into r from app.records where store = v_store and id = v_id;
    allowed := v_store in ('orders','products','sales','clients','movements','photos','log','cfg') and v_id is not null
      and (v_del or jsonb_typeof(v_data) = 'object');
    if v_store = 'log' then allowed := allowed and r.id is null and not v_del; -- el registro de actividad no se edita ni se borra
    elsif not admin then
      if v_del then allowed := allowed and v_store = 'photos'; end if;
      if v_store = 'movements' then allowed := allowed and r.id is null and v_data->>'type' = 'compra' and v_data->>'fund' <> 'sueldo'; end if;
    end if;
    if r.id is not null and r.deleted = v_del and r.data is not distinct from v_data then
      applied := applied || jsonb_build_object('store', v_store, 'id', v_id, 'rev', r.rev); -- reintento: ya estaba
    elsif not coalesce(allowed, false) then
      if r.id is not null and v_store = 'log' then applied := applied || jsonb_build_object('store', v_store, 'id', v_id, 'rev', r.rev);
      else rejected := rejected || jsonb_build_object('store', v_store, 'id', v_id, 'rev', coalesce(r.rev,0), 'data', r.data, 'deleted', coalesce(r.deleted, true)); end if;
    elsif r.id is not null and r.rev <> v_base and v_store <> 'photos' then
      conflicts := conflicts || jsonb_build_object('store', v_store, 'id', v_id, 'rev', r.rev, 'data', r.data, 'deleted', r.deleted);
    else
      if v_store = 'log' then v_data := v_data || jsonb_build_object('userId', me.id, 'by', me.name); end if;
      v_rev := nextval('app.rev_seq');
      insert into app.records (store, id, data, deleted, rev, updated_by) values (v_store, v_id, v_data, v_del, v_rev, me.id)
      on conflict (store, id) do update set data = excluded.data, deleted = excluded.deleted, rev = excluded.rev, updated_by = excluded.updated_by, updated_at = now();
      applied := applied || jsonb_build_object('store', v_store, 'id', v_id, 'rev', v_rev);
    end if;
  end loop;

  -- Un técnico no recibe el dinero del negocio ni la actividad: solo sus propios pagos
  select coalesce(jsonb_agg(jsonb_build_object('store', x.store, 'id', x.id, 'rev', x.rev, 'data', x.data, 'deleted', x.deleted) order by x.rev), '[]'), max(x.rev), count(*)
  into rows, v_cursor, n from (
    select * from app.records q where q.rev > coalesce(p_since, 0) and q.store <> 'photos'
      and (admin or (q.store <> 'log' and (q.store <> 'movements' or q.deleted or q.data->>'userId' = me.id)))
    order by q.rev limit 300) x;

  return jsonb_build_object('ok', true, 'applied', applied, 'conflicts', conflicts, 'rejected', rejected, 'rows', rows,
    'cursor', coalesce(v_cursor, p_since, 0), 'more', n = 300, 'members', app.members_json(), 'me', app.public_member(me));
end $$;

create function public.tm_photo(p_token text, p_id text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if (app.who(p_token)).id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  return jsonb_build_object('ok', true, 'data', (select data from app.records where store = 'photos' and id = p_id and not deleted));
end $$;

-- El administrador crea o cambia usuarios; cada quien puede cambiar su propio PIN
create function public.tm_save_member(p_token text, p_member jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me app.members := app.who(p_token); t app.members; v_id text := p_member->>'id'; v_pin text := p_member->>'pin'; v_serie text;
begin
  if me.id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  if me.role <> 'admin' then
    if v_id is distinct from me.id or coalesce(v_pin,'') = '' then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
    update app.members set pin_hash = extensions.crypt(v_pin, extensions.gen_salt('bf')) where id = me.id;
    return jsonb_build_object('ok', true, 'members', app.members_json());
  end if;
  if exists (select 1 from app.members where lower(name) = lower(p_member->>'name') and id <> v_id) then
    return jsonb_build_object('ok', false, 'error', 'nombre'); end if;
  if v_id = me.id and (p_member->>'role' <> 'admin' or not coalesce((p_member->>'active')::boolean, true)) then
    return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  select * into t from app.members where id = v_id;
  if t.id is null then
    if coalesce(v_pin,'') = '' then return jsonb_build_object('ok', false, 'error', 'pin'); end if;
    select chr(65 + count(*)::int) into v_serie from app.members;
    insert into app.members (id, name, role, weights, sales, active, serie, pin_hash)
    values (v_id, p_member->>'name', p_member->>'role', p_member->'weights', coalesce((p_member->>'sales')::boolean,false), true, v_serie,
      extensions.crypt(v_pin, extensions.gen_salt('bf')));
  else
    update app.members set name = p_member->>'name', role = p_member->>'role', weights = p_member->'weights',
      sales = coalesce((p_member->>'sales')::boolean,false), active = coalesce((p_member->>'active')::boolean,true),
      pin_hash = case when coalesce(v_pin,'') = '' then pin_hash else extensions.crypt(v_pin, extensions.gen_salt('bf')) end,
      fails = 0, locked_until = null where id = v_id;
    if not coalesce((p_member->>'active')::boolean,true) or (coalesce(v_pin,'') <> '' and v_id <> me.id) then
      delete from app.sessions where member_id = v_id; end if;
  end if;
  return jsonb_build_object('ok', true, 'members', app.members_json());
end $$;

revoke execute on all functions in schema public from public;
grant execute on function public.tm_connect(text), public.tm_setup(text, jsonb), public.tm_login(text, text, text),
  public.tm_sync(text, jsonb, bigint), public.tm_photo(text, text), public.tm_save_member(text, jsonb) to anon;
