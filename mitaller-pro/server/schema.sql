-- Mi Taller: base privada para muchos talleres. Nadie lee las tablas directo; todo pasa por las funciones tm_*.
-- Cada taller (app.teams) tiene su código; cada fila de datos lleva team_id y cada función filtra por el taller de quien llama.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists app;
revoke all on schema app from public;

-- Prueba gratis de 15 días y activación. La fecha que vale es la del servidor, no la del teléfono.
create table app.licenses (shop_id text primary key, phone text not null, name text not null default '',
  trial boolean not null default true,              -- false: ese WhatsApp ya había usado su prueba, este taller nace sin prueba
  trial_started_at timestamptz not null default now(),
  paid_until timestamptz,                           -- hasta cuándo está pagado (cada código suma 30 o 365 días)
  code_fails int not null default 0,                -- intentos de código fallidos seguidos; a los 5 se bloquea
  created_at timestamptz not null default now());
create index licenses_phone on app.licenses (phone);
-- Códigos de activación que genera el dueño del producto. Se guardan cifrados; cada uno sirve para un solo taller.
create table app.activation_codes (code_hash text primary key, days int not null check (days in (30, 365)), note text not null default '',
  created_at timestamptz not null default now(), used_at timestamptz, used_by text);
create table app.teams (id bigint generated always as identity primary key,
  code_hash text not null unique,                   -- sha256 del código del taller (el código no se guarda)
  shop_id text not null unique references app.licenses (shop_id),
  created_at timestamptz not null default now());
create table app.members (
  team_id bigint not null references app.teams (id), id text not null, name text not null, role text not null check (role in ('admin','tecnico')),
  weights jsonb not null default '[1,1,1]', sales boolean not null default false, active boolean not null default true,
  serie text not null, pin_hash text not null, fails int not null default 0, locked_until timestamptz,
  created_at timestamptz not null default now(), primary key (team_id, id));
create unique index members_name on app.members (team_id, lower(name));
create table app.sessions (token_hash bytea primary key, team_id bigint not null, member_id text not null,
  created_at timestamptz not null default now(), foreign key (team_id, member_id) references app.members (team_id, id));
create sequence app.rev_seq;
create table app.records (team_id bigint not null references app.teams (id),
  store text not null, id text not null, data jsonb, deleted boolean not null default false,
  rev bigint not null, updated_by text not null, updated_at timestamptz not null default now(), primary key (team_id, store, id));
create index records_rev on app.records (team_id, rev);
-- Copia de cada versión anterior: nada se pierde aunque se cambie o borre
create table app.history (n bigserial primary key, team_id bigint, store text, id text, data jsonb, updated_by text, updated_at timestamptz, saved_at timestamptz not null default now());
create index history_team on app.history (team_id, store, id);

alter table app.teams enable row level security;
alter table app.members enable row level security;
alter table app.sessions enable row level security;
alter table app.records enable row level security;
alter table app.history enable row level security;
alter table app.licenses enable row level security;
alter table app.activation_codes enable row level security;

create function app.keep_history() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.store <> 'photos' then
    insert into app.history (team_id, store, id, data, updated_by, updated_at) values (old.team_id, old.store, old.id, old.data, old.updated_by, old.updated_at);
  end if;
  return new;
end $$;
create trigger records_history before update on app.records for each row execute function app.keep_history();

/* ---- Prueba y activación ---- */
-- Los 15 días están aquí y en Calc.TRIAL_DAYS (calc.js). El intento número 5 fallido bloquea los códigos.
create function app.norm_code(p text) returns text language plpgsql immutable set search_path = '' as $$
declare v text := upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if length(v) = 14 and left(v, 2) = 'MT' then v := substr(v, 3); end if;
  return v;
end $$;
create function app.code_digest(p text) returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(app.norm_code(p), 'UTF8')), 'hex');
$$;
-- 12 letras y números al azar, sin 0, O, 1 ni I (unos 60 bits: imposible de adivinar)
create function app.random_code() returns text language plpgsql volatile set search_path = '' as $$
declare a text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; b bytea := extensions.gen_random_bytes(12); s text := '';
begin
  for i in 0..11 loop s := s || substr(a, (get_byte(b, i) % 32) + 1, 1); end loop;
  return s;
end $$;
/* Solo el dueño del producto: código mensual (30) o anual (365). Devuelve el código una sola vez. */
create function app.new_activation_code(p_days int, p_note text default '') returns text language plpgsql volatile set search_path = '' as $$
declare s text := app.random_code();
begin
  if p_days not in (30, 365) then raise exception 'Los códigos son de 30 o 365 días'; end if;
  insert into app.activation_codes (code_hash, days, note) values (app.code_digest(s), p_days, coalesce(p_note, ''));
  return 'MT-' || substr(s, 1, 4) || '-' || substr(s, 5, 4) || '-' || substr(s, 9, 4);
end $$;
-- Si un taller se bloqueó por intentos fallidos y el dueño comprueba que es legítimo
create function app.unblock_codes(p_shop text) returns void language sql volatile set search_path = '' as $$
  update app.licenses set code_fails = 0 where shop_id = p_shop;
$$;
create function app.ms(t timestamptz) returns bigint language sql immutable set search_path = '' as $$
  select floor(extract(epoch from t) * 1000)::bigint;
$$;
create function app.trial_end(l app.licenses) returns timestamptz language sql stable set search_path = '' as $$
  select l.trial_started_at + case when l.trial then interval '15 days' else interval '0' end;
$$;
create function app.license_end(l app.licenses) returns timestamptz language sql stable set search_path = '' as $$
  select greatest(app.trial_end(l), coalesce(l.paid_until, '-infinity'));
$$;
/* Todo con la hora del servidor. El teléfono nunca manda su hora. */
create function app.license_json(p_shop text) returns jsonb language sql stable set search_path = '' as $$
  select case when l.shop_id is null then null else jsonb_build_object('shop', l.shop_id, 'trial', l.trial,
    'paid', l.paid_until is not null, 'ends', app.ms(app.license_end(l)), 'now', app.ms(now()), 'tries', greatest(0, 5 - l.code_fails),
    'status', case when now() >= app.license_end(l) then 'vencida' when l.paid_until > now() then 'activa' else 'prueba' end) end
  from (select 1) d left join app.licenses l on l.shop_id = p_shop;
$$;
-- Se puede anotar mientras no venza. Un taller anterior a la prueba (sin shop_id) no se limita.
create function app.license_open(p_shop text) returns boolean language sql stable set search_path = '' as $$
  select coalesce((select now() < app.license_end(l) from app.licenses l where l.shop_id = p_shop), true);
$$;
create function app.norm_phone(p text) returns text language sql immutable set search_path = '' as $$
  select regexp_replace(coalesce(p, ''), '\D', '', 'g');
$$;

/* Se llama al crear el taller (por eso pide internet una vez). Un WhatsApp solo tiene una prueba:
   si ya la usó, el taller se crea igual pero sin prueba, listo para activar con un código. */
create function public.tm_register(p_shop text, p_phone text, p_name text default '') returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_phone text := app.norm_phone(p_phone); v_repeat boolean;
begin
  if coalesce(p_shop, '') !~ '^[a-z0-9]{6,40}$' then return jsonb_build_object('ok', false, 'error', 'taller'); end if;
  if length(v_phone) not between 10 and 15 then return jsonb_build_object('ok', false, 'error', 'telefono'); end if;
  perform pg_advisory_xact_lock(7003); -- dos registros del mismo número a la vez no sacan dos pruebas
  if not exists (select 1 from app.licenses where shop_id = p_shop) then
    -- freno contra quien quiera llenar la base de registros falsos
    if (select count(*) from app.licenses where created_at > now() - interval '1 hour') >= 300 then
      return jsonb_build_object('ok', false, 'error', 'ocupado'); end if;
    v_repeat := exists (select 1 from app.licenses where phone = v_phone);
    insert into app.licenses (shop_id, phone, name, trial) values (p_shop, v_phone, left(coalesce(p_name, ''), 80), not v_repeat);
  end if;
  return jsonb_build_object('ok', true, 'license', app.license_json(p_shop));
end $$;

/* Cuántos días le quedan, con la hora del servidor */
create function public.tm_license(p_shop text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from app.licenses where shop_id = p_shop) then return jsonb_build_object('ok', false, 'error', 'taller'); end if;
  return jsonb_build_object('ok', true, 'license', app.license_json(p_shop));
end $$;

/* Activa o renueva con un código. Suma sus días desde el final de lo que ya tenía (prueba o pago), nunca los pierde.
   Un código sirve para un solo taller y una sola vez. 5 intentos fallidos seguidos bloquean el taller. */
create function public.tm_activate(p_shop text, p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare l app.licenses; c app.activation_codes; v_hash text := app.code_digest(p_code);
  bad jsonb; err text;
begin
  select * into l from app.licenses where shop_id = p_shop for update;
  if l.shop_id is null then return jsonb_build_object('ok', false, 'error', 'taller'); end if;
  if l.code_fails >= 5 then return jsonb_build_object('ok', false, 'error', 'bloqueado', 'license', app.license_json(p_shop)); end if;
  select * into c from app.activation_codes where code_hash = v_hash for update;
  if c.used_by = p_shop then return jsonb_build_object('ok', false, 'error', 'repetido', 'license', app.license_json(p_shop)); end if;
  err := case when c.code_hash is null then 'codigo' when c.used_by is not null then 'usado' end;
  if err is not null then
    update app.licenses set code_fails = code_fails + 1 where shop_id = p_shop;
    return jsonb_build_object('ok', false, 'error', case when l.code_fails + 1 >= 5 then 'bloqueado' else err end, 'license', app.license_json(p_shop));
  end if;
  update app.activation_codes set used_at = now(), used_by = p_shop where code_hash = v_hash;
  update app.licenses set paid_until = greatest(now(), app.license_end(l)) + make_interval(days => c.days), code_fails = 0 where shop_id = p_shop;
  return jsonb_build_object('ok', true, 'days', c.days, 'license', app.license_json(p_shop));
end $$;

/* ---- Talleres ---- */
create function app.team_by_code(p_code text) returns app.teams language sql stable set search_path = '' as $$
  select t.* from app.teams t where t.code_hash = app.code_digest(p_code);
$$;
create function app.format_code(s text) returns text language sql immutable set search_path = '' as $$
  select substr(s, 1, 4) || '-' || substr(s, 5, 4) || '-' || substr(s, 9, 4);
$$;
-- Nuevo código para un taller; el anterior deja de servir (los teléfonos ya conectados siguen funcionando)
create function app.new_team_code(p_team bigint) returns text language plpgsql volatile set search_path = '' as $$
declare s text := app.random_code();
begin
  update app.teams set code_hash = app.code_digest(s) where id = p_team;
  return app.format_code(s);
end $$;
/* Para el dueño del producto, cuando un taller perdió todos sus teléfonos y su código.
   Antes de usarla, confirma por WhatsApp que quien lo pide es el número registrado del taller. */
create function app.reset_team_code(p_shop text) returns text language sql volatile set search_path = '' as $$
  select app.new_team_code(t.id) from app.teams t where t.shop_id = p_shop;
$$;
create function app.public_member(m app.members) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'name', m.name, 'role', m.role, 'weights', m.weights, 'sales', m.sales, 'active', m.active, 'serie', m.serie);
$$;
create function app.members_json(p_team bigint) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(app.public_member(m) order by m.serie), '[]'::jsonb) from app.members m where m.team_id = p_team;
$$;
create function app.who(p_token text) returns app.members language sql stable set search_path = '' as $$
  select m.* from app.sessions s join app.members m on m.team_id = s.team_id and m.id = s.member_id
  where s.token_hash = sha256(convert_to(coalesce(p_token,''), 'UTF8')) and m.active;
$$;
create function app.valid_members(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(p) = 'array' and jsonb_array_length(p) between 1 and 30
    and exists (select 1 from jsonb_array_elements(p) x where x->>'role' = 'admin')
    and not exists (select 1 from jsonb_array_elements(p) x where coalesce(x->>'id','') !~ '^[a-z0-9]{4,40}$'
      or coalesce(x->>'name','') = '' or x->>'role' not in ('admin','tecnico') or coalesce(x->>'pin','') = '');
$$;

/* El administrador sube su taller a la nube: el servidor crea el taller y genera su código (se ve una vez aquí
   y queda en los teléfonos conectados). Un taller por número de taller (shop) registrado. */
create function public.tm_create_team(p_shop text, p_members jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_team bigint; v_code text; m jsonb; i int := 0;
begin
  if not exists (select 1 from app.licenses where shop_id = p_shop) then return jsonb_build_object('ok', false, 'error', 'taller'); end if;
  if not app.valid_members(p_members) then return jsonb_build_object('ok', false, 'error', 'usuarios'); end if;
  perform pg_advisory_xact_lock(7001, hashtext(p_shop));
  if exists (select 1 from app.teams where shop_id = p_shop) then return jsonb_build_object('ok', false, 'error', 'ya_existe'); end if;
  insert into app.teams (code_hash, shop_id) values ('pendiente:' || p_shop, p_shop) returning id into v_team;
  v_code := app.new_team_code(v_team);
  for m in select * from jsonb_array_elements(p_members) loop
    i := i + 1;
    insert into app.members (team_id, id, name, role, weights, sales, active, serie, pin_hash)
    values (v_team, m->>'id', m->>'name', m->>'role', coalesce(m->'weights','[1,1,1]'), coalesce((m->>'sales')::boolean,false),
      coalesce((m->>'active')::boolean,true), chr(64 + i), extensions.crypt(m->>'pin', extensions.gen_salt('bf')));
  end loop;
  return jsonb_build_object('ok', true, 'code', v_code, 'members', app.members_json(v_team));
end $$;

create function public.tm_connect(p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t app.teams := app.team_by_code(p_code);
begin
  if t.id is null then return jsonb_build_object('ok', false, 'error', 'codigo'); end if;
  return jsonb_build_object('ok', true, 'members', app.members_json(t.id));
end $$;

create function public.tm_login(p_code text, p_member text, p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t app.teams := app.team_by_code(p_code); m app.members; tok text;
begin
  if t.id is null then return jsonb_build_object('ok', false, 'error', 'codigo'); end if;
  select * into m from app.members where team_id = t.id and id = p_member for update;
  if m.id is null or not m.active then return jsonb_build_object('ok', false, 'error', 'inactivo'); end if;
  if m.locked_until > now() then return jsonb_build_object('ok', false, 'error', 'bloqueado'); end if;
  if m.pin_hash <> extensions.crypt(coalesce(p_pin,''), m.pin_hash) then
    update app.members set fails = case when fails >= 4 then 0 else fails + 1 end,
      locked_until = case when fails >= 4 then now() + interval '5 minutes' end where team_id = t.id and id = m.id;
    return jsonb_build_object('ok', false, 'error', 'pin');
  end if;
  update app.members set fails = 0, locked_until = null where team_id = t.id and id = m.id;
  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into app.sessions (token_hash, team_id, member_id) values (sha256(convert_to(tok, 'UTF8')), t.id, m.id);
  return jsonb_build_object('ok', true, 'token', tok, 'member', app.public_member(m));
end $$;

/* El administrador cambia el código del taller (si se filtró). Los teléfonos ya conectados siguen funcionando. */
create function public.tm_new_code(p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me app.members := app.who(p_token);
begin
  if me.id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  if me.role <> 'admin' then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  return jsonb_build_object('ok', true, 'code', app.new_team_code(me.team_id));
end $$;

/* Sube los cambios de un teléfono y devuelve lo nuevo que ese usuario puede ver.
   Si otro teléfono cambió el mismo registro antes, se devuelve como conflicto para fusionarlo. */
create function public.tm_sync(p_token text, p_changes jsonb default '[]', p_since bigint default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me app.members := app.who(p_token); c jsonb; r app.records; v_store text; v_id text; v_data jsonb; v_del boolean; v_base bigint; v_rev bigint;
  allowed boolean; v_shop text; v_open boolean; held boolean := false; applied jsonb := '[]'; conflicts jsonb := '[]'; rejected jsonb := '[]'; rows jsonb; v_cursor bigint; n int; admin boolean;
begin
  if me.id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  admin := me.role = 'admin';
  perform pg_advisory_xact_lock(7002, me.team_id::int); -- así ningún teléfono del taller se salta un cambio a medio guardar
  select t.shop_id into v_shop from app.teams t where t.id = me.team_id;
  v_open := app.license_open(v_shop);
  -- Vencida: no se guarda nada, pero tampoco se descarta. Los cambios esperan en el teléfono hasta activar.
  if not v_open and jsonb_array_length(coalesce(p_changes, '[]')) > 0 then held := true; p_changes := '[]'; end if;
  for c in select * from jsonb_array_elements(coalesce(p_changes, '[]')) loop
    v_store := c->>'store'; v_id := c->>'id'; v_del := coalesce((c->>'deleted')::boolean, false);
    v_data := case when v_del then null else c->'data' end; v_base := coalesce((c->>'base_rev')::bigint, 0);
    select * into r from app.records where team_id = me.team_id and store = v_store and id = v_id;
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
      insert into app.records (team_id, store, id, data, deleted, rev, updated_by) values (me.team_id, v_store, v_id, v_data, v_del, v_rev, me.id)
      on conflict (team_id, store, id) do update set data = excluded.data, deleted = excluded.deleted, rev = excluded.rev, updated_by = excluded.updated_by, updated_at = now();
      applied := applied || jsonb_build_object('store', v_store, 'id', v_id, 'rev', v_rev);
    end if;
  end loop;

  -- Un técnico no recibe el dinero del negocio ni la actividad: solo sus propios pagos
  select coalesce(jsonb_agg(jsonb_build_object('store', x.store, 'id', x.id, 'rev', x.rev, 'data', x.data, 'deleted', x.deleted) order by x.rev), '[]'), max(x.rev), count(*)
  into rows, v_cursor, n from (
    select * from app.records q where q.team_id = me.team_id and q.rev > coalesce(p_since, 0) and q.store <> 'photos'
      and (admin or (q.store <> 'log' and (q.store <> 'movements' or q.deleted or q.data->>'userId' = me.id)))
    order by q.rev limit 300) x;

  return jsonb_build_object('ok', true, 'applied', applied, 'conflicts', conflicts, 'rejected', rejected, 'rows', rows,
    'cursor', coalesce(v_cursor, p_since, 0), 'more', n = 300, 'members', app.members_json(me.team_id), 'me', app.public_member(me),
    'held', held, 'license', app.license_json(v_shop));
end $$;

create function public.tm_photo(p_token text, p_id text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me app.members := app.who(p_token);
begin
  if me.id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  return jsonb_build_object('ok', true, 'data', (select data from app.records where team_id = me.team_id and store = 'photos' and id = p_id and not deleted));
end $$;

-- El administrador crea o cambia usuarios de su taller; cada quien puede cambiar su propio PIN
create function public.tm_save_member(p_token text, p_member jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me app.members := app.who(p_token); t app.members; v_id text := p_member->>'id'; v_pin text := p_member->>'pin'; v_serie text;
begin
  if me.id is null then return jsonb_build_object('ok', false, 'error', 'sesion'); end if;
  if me.role <> 'admin' then
    if v_id is distinct from me.id or coalesce(v_pin,'') = '' then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
    update app.members set pin_hash = extensions.crypt(v_pin, extensions.gen_salt('bf')) where team_id = me.team_id and id = me.id;
    return jsonb_build_object('ok', true, 'members', app.members_json(me.team_id));
  end if;
  if coalesce(v_id,'') !~ '^[a-z0-9]{4,40}$' or coalesce(p_member->>'name','') = '' or p_member->>'role' not in ('admin','tecnico') then
    return jsonb_build_object('ok', false, 'error', 'datos'); end if;
  if exists (select 1 from app.members where team_id = me.team_id and lower(name) = lower(p_member->>'name') and id <> v_id) then
    return jsonb_build_object('ok', false, 'error', 'nombre'); end if;
  if v_id = me.id and (p_member->>'role' <> 'admin' or not coalesce((p_member->>'active')::boolean, true)) then
    return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  select * into t from app.members where team_id = me.team_id and id = v_id;
  if t.id is null then
    if coalesce(v_pin,'') = '' then return jsonb_build_object('ok', false, 'error', 'pin'); end if;
    if (select count(*) from app.members where team_id = me.team_id) >= 30 then return jsonb_build_object('ok', false, 'error', 'limite'); end if;
    select chr(65 + count(*)::int) into v_serie from app.members where team_id = me.team_id;
    insert into app.members (team_id, id, name, role, weights, sales, active, serie, pin_hash)
    values (me.team_id, v_id, p_member->>'name', p_member->>'role', p_member->'weights', coalesce((p_member->>'sales')::boolean,false), true, v_serie,
      extensions.crypt(v_pin, extensions.gen_salt('bf')));
  else
    update app.members set name = p_member->>'name', role = p_member->>'role', weights = p_member->'weights',
      sales = coalesce((p_member->>'sales')::boolean,false), active = coalesce((p_member->>'active')::boolean,true),
      pin_hash = case when coalesce(v_pin,'') = '' then pin_hash else extensions.crypt(v_pin, extensions.gen_salt('bf')) end,
      fails = 0, locked_until = null where team_id = me.team_id and id = v_id;
    if not coalesce((p_member->>'active')::boolean,true) or (coalesce(v_pin,'') <> '' and v_id <> me.id) then
      delete from app.sessions where team_id = me.team_id and member_id = v_id; end if;
  end if;
  return jsonb_build_object('ok', true, 'members', app.members_json(me.team_id));
end $$;

-- Solo las funciones tm_* se pueden llamar desde la app (rol anon). En Supabase también se quitan a "authenticated".
revoke execute on all functions in schema public from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke execute on all functions in schema public from authenticated';
  end if;
end $$;
grant execute on function public.tm_register(text, text, text), public.tm_license(text), public.tm_activate(text, text),
  public.tm_create_team(text, jsonb), public.tm_connect(text), public.tm_login(text, text, text), public.tm_new_code(text),
  public.tm_sync(text, jsonb, bigint), public.tm_photo(text, text), public.tm_save_member(text, jsonb) to anon;
