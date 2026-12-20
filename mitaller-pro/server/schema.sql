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
  lifetime boolean not null default false,          -- de por vida (lo da y lo quita el dueño desde el panel)
  created_at timestamptz not null default now());
create index licenses_phone on app.licenses (phone);
-- Códigos de activación que genera el dueño del producto. Se guardan cifrados; cada uno sirve para un solo taller.
-- kind: 'venta' (lo pagó) o 'regalo' (concurso, promoción); así el panel distingue quién paga.
create table app.activation_codes (code_hash text primary key, days int not null check (days in (15, 30, 180, 365)), note text not null default '',
  kind text not null default 'venta' check (kind in ('venta', 'regalo')),
  created_at timestamptz not null default now(), used_at timestamptz, used_by text);
-- Cuenta del taller: correo y contraseña para entrar desde otro teléfono (sin código de verificación, por decisión del dueño).
-- Un correo = un taller. La contraseña se guarda cifrada (bcrypt); 5 intentos fallidos bloquean 15 minutos.
create table app.accounts (email text primary key, pass_hash text not null, shop_id text not null unique references app.licenses (shop_id),
  fails int not null default 0, locked_until timestamptz, created_at timestamptz not null default now());
-- Dueños del producto: los únicos que entran al panel. Se identifican por su usuario de Supabase Auth (no por correo).
create table app.owners (user_id uuid primary key, note text not null default '', created_at timestamptz not null default now());
-- Historial de cada taller: códigos usados, regalos, de por vida puesto y quitado
create table app.license_log (n bigserial primary key, shop_id text not null, action text not null, days int, kind text, note text not null default '',
  at timestamptz not null default now());
create index license_log_shop on app.license_log (shop_id, n);
-- Datos de pago del dueño del producto (Nequi, Bancolombia, Binance…): los ve el taller al pagar
create table app.pay_methods (id bigint generated always as identity primary key, name text not null, details text not null default '',
  active boolean not null default true, created_at timestamptz not null default now());
-- Comprobantes que suben los talleres. El dueño los revisa en el panel y al aprobar se suman los días del plan.
create table app.payments (id bigint generated always as identity primary key,
  shop_id text not null references app.licenses (shop_id) on delete cascade,
  days int not null check (days in (30, 365)), price text not null default '', method text not null default '', reference text not null default '',
  proof text not null,                               -- foto del comprobante (jpeg en base64, reducida en el teléfono)
  status text not null default 'pendiente' check (status in ('pendiente', 'aprobado', 'rechazado')), note text not null default '',
  created_at timestamptz not null default now(), reviewed_at timestamptz);
create index payments_shop on app.payments (shop_id, id desc);
create index payments_status on app.payments (status, created_at);
-- WhatsApp de talleres borrados: solo su huella (sha256), para que borrar y volver a crear no dé otra prueba gratis
create table app.used_phones (hash text primary key, at timestamptz not null default now());
alter table app.pay_methods enable row level security;
alter table app.payments enable row level security;
alter table app.used_phones enable row level security;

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
alter table app.owners enable row level security;
alter table app.accounts enable row level security;
alter table app.license_log enable row level security;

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
/* Solo el dueño del producto: código de 15, 30, 180 o 365 días, de venta o de regalo. Devuelve el código una sola vez. */
create function app.new_activation_code(p_days int, p_note text default '', p_kind text default 'venta') returns text language plpgsql volatile set search_path = '' as $$
declare s text := app.random_code();
begin
  if p_days not in (15, 30, 180, 365) then raise exception 'Los códigos son de 15, 30, 180 o 365 días'; end if;
  if p_kind not in ('venta', 'regalo') then raise exception 'El código es de venta o de regalo'; end if;
  insert into app.activation_codes (code_hash, days, note, kind) values (app.code_digest(s), p_days, coalesce(p_note, ''), p_kind);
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
-- Fin de lo pagado o regalado, sin contar "de por vida": si se le quita, vuelve a esta fecha.
create function app.base_end(l app.licenses) returns timestamptz language sql stable set search_path = '' as $$
  select greatest(app.trial_end(l), coalesce(l.paid_until, '-infinity'));
$$;
create function app.license_end(l app.licenses) returns timestamptz language sql stable set search_path = '' as $$
  select case when l.lifetime then 'infinity'::timestamptz else app.base_end(l) end;
$$;
/* Todo con la hora del servidor. El teléfono nunca manda su hora. */
create function app.license_json(p_shop text) returns jsonb language sql stable set search_path = '' as $$
  select case when l.shop_id is null then null else jsonb_build_object('shop', l.shop_id, 'trial', l.trial,
    'paid', l.paid_until is not null or l.lifetime, 'lifetime', l.lifetime,
    'ends', case when l.lifetime then 253402300799000 else app.ms(app.license_end(l)) end, -- de por vida: año 9999
    'now', app.ms(now()), 'tries', greatest(0, 5 - l.code_fails),
    'status', case when l.lifetime or l.paid_until > now() then 'activa' when now() >= app.license_end(l) then 'vencida' else 'prueba' end) end
  from (select 1) d left join app.licenses l on l.shop_id = p_shop;
$$;
-- Se puede anotar mientras no venza. Un taller anterior a la prueba (sin shop_id) no se limita.
create function app.license_open(p_shop text) returns boolean language sql stable set search_path = '' as $$
  select coalesce((select now() < app.license_end(l) from app.licenses l where l.shop_id = p_shop), true);
$$;
create function app.norm_phone(p text) returns text language sql immutable set search_path = '' as $$
  select regexp_replace(coalesce(p, ''), '\D', '', 'g');
$$;
create function app.norm_email(p text) returns text language sql immutable set search_path = '' as $$
  select lower(btrim(coalesce(p, '')));
$$;

/* Se llama al crear el taller (por eso pide internet una vez). Un WhatsApp solo tiene una prueba:
   si ya la usó, el taller se crea igual pero sin prueba, listo para activar con un código. */
create function public.tm_register(p_shop text, p_phone text, p_name text default '', p_email text default null, p_pass text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_phone text := app.norm_phone(p_phone); v_email text := app.norm_email(p_email); v_repeat boolean; v_owner text;
begin
  if coalesce(p_shop, '') !~ '^[a-z0-9]{6,40}$' then return jsonb_build_object('ok', false, 'error', 'taller'); end if;
  if length(v_phone) not between 10 and 15 then return jsonb_build_object('ok', false, 'error', 'telefono'); end if;
  if p_email is not null then  -- la app nueva siempre manda cuenta; las pruebas y talleres viejos no
    if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 120 then return jsonb_build_object('ok', false, 'error', 'correo'); end if;
    if length(coalesce(p_pass, '')) < 6 or length(p_pass) > 72 then return jsonb_build_object('ok', false, 'error', 'clave'); end if;
  end if;
  perform pg_advisory_xact_lock(7003); -- dos registros del mismo número a la vez no sacan dos pruebas
  select shop_id into v_owner from app.accounts where email = v_email;
  if v_owner is not null and v_owner <> p_shop then return jsonb_build_object('ok', false, 'error', 'correo_existe'); end if;
  if not exists (select 1 from app.licenses where shop_id = p_shop) then
    -- freno contra quien quiera llenar la base de registros falsos
    if (select count(*) from app.licenses where created_at > now() - interval '1 hour') >= 300 then
      return jsonb_build_object('ok', false, 'error', 'ocupado'); end if;
    v_repeat := exists (select 1 from app.licenses where phone = v_phone) or exists (select 1 from app.used_phones where hash = app.phone_hash(v_phone));
    insert into app.licenses (shop_id, phone, name, trial) values (p_shop, v_phone, left(coalesce(p_name, ''), 80), not v_repeat);
  end if;
  if p_email is not null and v_owner is null and not exists (select 1 from app.accounts where shop_id = p_shop) then
    insert into app.accounts (email, pass_hash, shop_id) values (v_email, extensions.crypt(p_pass, extensions.gen_salt('bf')), p_shop);
  end if;
  return jsonb_build_object('ok', true, 'license', app.license_json(p_shop),
    'email', (select a.email from app.accounts a where a.shop_id = p_shop));
end $$;

/* Entrar a un taller desde otro teléfono con su correo y contraseña. Si el taller está en la nube, se genera un código
   nuevo del taller (los teléfonos ya conectados siguen) y con él este teléfono se une; luego cada quien entra con su PIN. */
create function public.tm_sign_in(p_email text, p_pass text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a app.accounts; l app.licenses; t app.teams; v_code text;
begin
  select * into a from app.accounts where email = app.norm_email(p_email) for update;
  if a.email is null then return jsonb_build_object('ok', false, 'error', 'clave'); end if; -- mismo error: no revela qué correos existen
  if a.locked_until > now() then return jsonb_build_object('ok', false, 'error', 'bloqueado'); end if;
  if a.pass_hash <> extensions.crypt(coalesce(p_pass, ''), a.pass_hash) then
    update app.accounts set fails = case when fails >= 4 then 0 else fails + 1 end,
      locked_until = case when fails >= 4 then now() + interval '15 minutes' end where email = a.email;
    return jsonb_build_object('ok', false, 'error', 'clave');
  end if;
  update app.accounts set fails = 0, locked_until = null where email = a.email;
  select * into l from app.licenses where shop_id = a.shop_id;
  select * into t from app.teams where shop_id = a.shop_id;
  if t.id is not null then v_code := app.new_team_code(t.id); end if;
  return jsonb_build_object('ok', true, 'shop', l.shop_id, 'name', l.name, 'phone', l.phone, 'email', a.email, 'license', app.license_json(l.shop_id),
    'team', t.id is not null, 'code', v_code, 'members', case when t.id is not null then app.members_json(t.id) end);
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
  update app.licenses set paid_until = greatest(now(), app.base_end(l)) + make_interval(days => c.days), code_fails = 0 where shop_id = p_shop;
  insert into app.license_log (shop_id, action, days, kind, note) values (p_shop, 'codigo', c.days, c.kind, c.note);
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

/* ---- Panel del dueño del producto ----
   Entra con su usuario de Supabase Auth (correo y contraseña). Cada función revisa que ese usuario esté en app.owners. */
create function app.is_owner() returns boolean language sql stable set search_path = '' as $$
  select coalesce(current_setting('request.jwt.claims', true), '') <> ''
    and current_setting('request.jwt.claims', true)::jsonb->>'role' = 'authenticated'
    and exists (select 1 from app.owners o where o.user_id::text = current_setting('request.jwt.claims', true)::jsonb->>'sub');
$$;
create function app.owner_row(l app.licenses) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('shop', l.shop_id, 'name', l.name, 'phone', l.phone, 'created', app.ms(l.created_at),
    'email', (select a.email from app.accounts a where a.shop_id = l.shop_id),
    'trial', l.trial, 'lifetime', l.lifetime, 'paid_until', app.ms(l.paid_until),
    'ends', case when l.lifetime then null else app.ms(app.license_end(l)) end,
    'status', case when l.lifetime then 'vida' when now() >= app.license_end(l) then 'vencida' when l.paid_until > now() then 'activa' else 'prueba' end,
    'blocked', l.code_fails >= 5,
    'pending', exists (select 1 from app.payments p where p.shop_id = l.shop_id and p.status = 'pendiente'),
    'team', exists (select 1 from app.teams t where t.shop_id = l.shop_id),
    'members', (select count(*) from app.members m join app.teams t on t.id = m.team_id where t.shop_id = l.shop_id and m.active),
    'last_sync', (select app.ms(max(r.updated_at)) from app.records r join app.teams t on t.id = r.team_id where t.shop_id = l.shop_id),
    'last', (select jsonb_build_object('action', g.action, 'days', g.days, 'kind', g.kind, 'note', g.note, 'at', app.ms(g.at))
             from app.license_log g where g.shop_id = l.shop_id and g.action in ('codigo', 'regalo', 'pago') order by g.n desc limit 1));
$$;
create function public.tm_admin_list() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner() then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  return jsonb_build_object('ok', true, 'now', app.ms(now()), 'pending', (select count(*) from app.payments where status = 'pendiente'),
    'shops', (select coalesce(jsonb_agg(app.owner_row(l) order by l.created_at desc), '[]') from app.licenses l));
end $$;
create function public.tm_admin_shop(p_shop text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare l app.licenses;
begin
  if not app.is_owner() then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  select * into l from app.licenses where shop_id = p_shop;
  if l.shop_id is null then return jsonb_build_object('ok', false, 'error', 'taller'); end if;
  return jsonb_build_object('ok', true, 'shop', app.owner_row(l),
    'log', (select coalesce(jsonb_agg(jsonb_build_object('action', g.action, 'days', g.days, 'kind', g.kind, 'note', g.note, 'at', app.ms(g.at)) order by g.n desc), '[]')
            from app.license_log g where g.shop_id = p_shop));
end $$;
/* Regala días (15, 30, 180 o 365). Se suman al final de lo que ya tenía, igual que un código. */
create function public.tm_admin_gift(p_shop text, p_days int, p_note text default '') returns jsonb language plpgsql security definer set search_path = '' as $$
declare l app.licenses;
begin
  if not app.is_owner() then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  if p_days not in (15, 30, 180, 365) then return jsonb_build_object('ok', false, 'error', 'dias'); end if;
  select * into l from app.licenses where shop_id = p_shop for update;
  if l.shop_id is null then return jsonb_build_object('ok', false, 'error', 'taller'); end if;
  update app.licenses set paid_until = greatest(now(), app.base_end(l)) + make_interval(days => p_days) where shop_id = p_shop;
  insert into app.license_log (shop_id, action, days, kind, note) values (p_shop, 'regalo', p_days, 'regalo', left(coalesce(p_note, ''), 200));
  return public.tm_admin_shop(p_shop);
end $$;
/* De por vida: se da y se quita. Al quitarlo, vuelve a lo que tenía pagado o regalado (o queda vencido). */
create function public.tm_admin_lifetime(p_shop text, p_on boolean, p_note text default '') returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner() then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  update app.licenses set lifetime = p_on where shop_id = p_shop;
  if not found then return jsonb_build_object('ok', false, 'error', 'taller'); end if;
  insert into app.license_log (shop_id, action, note) values (p_shop, case when p_on then 'vida' else 'quitar_vida' end, left(coalesce(p_note, ''), 200));
  return public.tm_admin_shop(p_shop);
end $$;
create function public.tm_admin_unblock(p_shop text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner() then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  perform app.unblock_codes(p_shop);
  insert into app.license_log (shop_id, action) values (p_shop, 'desbloqueo');
  return public.tm_admin_shop(p_shop);
end $$;
/* Si un cliente olvidó su contraseña: el dueño le da una temporal (se ve una sola vez) y él la cambia después. */
create function public.tm_admin_reset_pass(p_shop text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v text := lower(app.random_code());
begin
  if not app.is_owner() then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  v := substr(v, 1, 4) || '-' || substr(v, 5, 4);
  update app.accounts set pass_hash = extensions.crypt(v, extensions.gen_salt('bf')), fails = 0, locked_until = null where shop_id = p_shop;
  if not found then return jsonb_build_object('ok', false, 'error', 'cuenta'); end if;
  insert into app.license_log (shop_id, action) values (p_shop, 'clave');
  return jsonb_build_object('ok', true, 'password', v);
end $$;
/* El cliente cambia su contraseña desde Ajustes (con la actual). */
create function public.tm_change_pass(p_email text, p_old text, p_new text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a app.accounts;
begin
  if length(coalesce(p_new, '')) < 6 or length(p_new) > 72 then return jsonb_build_object('ok', false, 'error', 'clave_nueva'); end if;
  select * into a from app.accounts where email = app.norm_email(p_email) for update;
  if a.email is null or a.locked_until > now() then return jsonb_build_object('ok', false, 'error', case when a.email is null then 'clave' else 'bloqueado' end); end if;
  if a.pass_hash <> extensions.crypt(coalesce(p_old, ''), a.pass_hash) then
    update app.accounts set fails = case when fails >= 4 then 0 else fails + 1 end,
      locked_until = case when fails >= 4 then now() + interval '15 minutes' end where email = a.email;
    return jsonb_build_object('ok', false, 'error', 'clave');
  end if;
  update app.accounts set pass_hash = extensions.crypt(p_new, extensions.gen_salt('bf')), fails = 0 where email = a.email;
  return jsonb_build_object('ok', true);
end $$;
create function public.tm_admin_new_code(p_days int, p_kind text default 'venta', p_note text default '') returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner() then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  if p_days not in (15, 30, 180, 365) or p_kind not in ('venta', 'regalo') then return jsonb_build_object('ok', false, 'error', 'datos'); end if;
  return jsonb_build_object('ok', true, 'code', app.new_activation_code(p_days, left(coalesce(p_note, ''), 200), p_kind));
end $$;
create function public.tm_admin_codes() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner() then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  return jsonb_build_object('ok', true, 'codes', (select coalesce(jsonb_agg(x.j order by x.created_at desc), '[]') from (
    select c.created_at, jsonb_build_object('days', c.days, 'kind', c.kind, 'note', c.note, 'created', app.ms(c.created_at), 'used_at', app.ms(c.used_at),
      'used_by', c.used_by, 'shop_name', (select l.name from app.licenses l where l.shop_id = c.used_by)) j
    from app.activation_codes c order by c.created_at desc limit 300) x));
end $$;

/* ---- Pagos dentro de la app y borrar cuenta ---- */
create function app.phone_hash(p text) returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(app.norm_phone(p), 'sha256'), 'hex');
$$;
create function app.pay_json(p app.payments) returns jsonb language sql stable set search_path = '' as $$
  select case when p.id is null then null else jsonb_build_object('id', p.id, 'days', p.days, 'price', p.price, 'method', p.method, 'reference', p.reference,
    'status', p.status, 'note', p.note, 'created', app.ms(p.created_at), 'reviewed', app.ms(p.reviewed_at),
    -- pasada 1 hora sin revisar, la app muestra el botón de WhatsApp
    'wait_ms', greatest(0, app.ms(p.created_at + interval '1 hour') - app.ms(now()))) end;
$$;
create function public.tm_pay_info() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ok', true, 'methods', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'details', m.details) order by m.id)
    from app.pay_methods m where m.active), '[]'));
$$;
create function public.tm_pay_status(p_shop text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p app.payments;
begin
  if not exists (select 1 from app.licenses where shop_id = p_shop) then return jsonb_build_object('ok', false, 'error', 'taller'); end if;
  select * into p from app.payments where shop_id = p_shop order by id desc limit 1;
  return jsonb_build_object('ok', true, 'payment', app.pay_json(p), 'license', app.license_json(p_shop));
end $$;
/* El taller sube su comprobante. Uno pendiente a la vez por taller; máximo 5 por día; tope de pendientes en total. */
create function public.tm_pay_submit(p_shop text, p_days int, p_price text, p_method text, p_reference text, p_proof text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p app.payments;
begin
  if not exists (select 1 from app.licenses where shop_id = p_shop) then return jsonb_build_object('ok', false, 'error', 'taller'); end if;
  if p_days not in (30, 365) then return jsonb_build_object('ok', false, 'error', 'plan'); end if;
  if coalesce(p_proof, '') !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$' or length(p_proof) > 1200000 then
    return jsonb_build_object('ok', false, 'error', 'foto'); end if;
  perform pg_advisory_xact_lock(7004);
  if exists (select 1 from app.payments where shop_id = p_shop and status = 'pendiente') then
    return jsonb_build_object('ok', false, 'error', 'pendiente'); end if;
  if (select count(*) from app.payments where shop_id = p_shop and created_at > now() - interval '1 day') >= 5
    or (select count(*) from app.payments where status = 'pendiente') >= 500 then
    return jsonb_build_object('ok', false, 'error', 'ocupado'); end if;
  insert into app.payments (shop_id, days, price, method, reference, proof)
    values (p_shop, p_days, left(coalesce(p_price, ''), 60), left(coalesce(p_method, ''), 80), left(btrim(coalesce(p_reference, '')), 120), p_proof)
    returning * into p;
  return jsonb_build_object('ok', true, 'payment', app.pay_json(p));
end $$;

/* Borra un taller y todo lo suyo: cuenta, usuarios, datos en la nube, historial y comprobantes.
   Del WhatsApp solo queda su huella, para que no vuelva a sacar prueba gratis. Los códigos usados quedan usados. */
create function app.delete_shop(p_shop text) returns boolean language plpgsql volatile set search_path = '' as $$
declare l app.licenses; t bigint;
begin
  select * into l from app.licenses where shop_id = p_shop for update;
  if l.shop_id is null then return false; end if;
  select id into t from app.teams where shop_id = p_shop;
  if t is not null then
    delete from app.sessions where team_id = t;
    delete from app.history where team_id = t;
    delete from app.records where team_id = t;
    delete from app.members where team_id = t;
    delete from app.teams where id = t;
  end if;
  delete from app.accounts where shop_id = p_shop;
  delete from app.payments where shop_id = p_shop;
  delete from app.license_log where shop_id = p_shop;
  update app.activation_codes set used_by = 'borrado' where used_by = p_shop;
  if app.norm_phone(l.phone) <> '' then insert into app.used_phones (hash) values (app.phone_hash(l.phone)) on conflict do nothing; end if;
  delete from app.licenses where shop_id = p_shop;
  return true;
end $$;
/* El administrador del taller borra su cuenta desde la app (con su contraseña) */
create function public.tm_delete_account(p_email text, p_pass text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a app.accounts;
begin
  select * into a from app.accounts where email = app.norm_email(p_email) for update;
  if a.email is null then return jsonb_build_object('ok', false, 'error', 'clave'); end if;
  if a.locked_until > now() then return jsonb_build_object('ok', false, 'error', 'bloqueado'); end if;
  if a.pass_hash <> extensions.crypt(coalesce(p_pass, ''), a.pass_hash) then
    update app.accounts set fails = case when fails >= 4 then 0 else fails + 1 end,
      locked_until = case when fails >= 4 then now() + interval '15 minutes' end where email = a.email;
    return jsonb_build_object('ok', false, 'error', 'clave');
  end if;
  perform app.delete_shop(a.shop_id);
  return jsonb_build_object('ok', true);
end $$;

/* ---- Panel: pagos, datos de pago y borrar ---- */
create function public.tm_admin_payments(p_status text default 'pendiente') returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner() then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  return jsonb_build_object('ok', true, 'pending', (select count(*) from app.payments where status = 'pendiente'),
    'payments', (select coalesce(jsonb_agg(x.j order by x.id desc), '[]') from (
      select p.id, app.pay_json(p) || jsonb_build_object('shop', p.shop_id, 'name', l.name, 'phone', l.phone,
        'email', (select a.email from app.accounts a where a.shop_id = p.shop_id)) j
      from app.payments p join app.licenses l on l.shop_id = p.shop_id
      where (p_status = 'pendiente') = (p.status = 'pendiente') order by p.id desc limit 100) x));
end $$;
create function public.tm_admin_payment(p_id bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p app.payments;
begin
  if not app.is_owner() then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  select * into p from app.payments where id = p_id;
  if p.id is null then return jsonb_build_object('ok', false, 'error', 'pago'); end if;
  return jsonb_build_object('ok', true, 'payment', app.pay_json(p) || jsonb_build_object('proof', p.proof, 'shop', p.shop_id));
end $$;
/* Aprobar suma los días del plan (igual que un código de venta); rechazar deja la razón para que el taller la vea */
create function public.tm_admin_pay_review(p_id bigint, p_ok boolean, p_note text default '') returns jsonb language plpgsql security definer set search_path = '' as $$
declare p app.payments; l app.licenses;
begin
  if not app.is_owner() then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  select * into p from app.payments where id = p_id for update;
  if p.id is null then return jsonb_build_object('ok', false, 'error', 'pago'); end if;
  if p.status <> 'pendiente' then return jsonb_build_object('ok', false, 'error', 'revisado'); end if;
  update app.payments set status = case when p_ok then 'aprobado' else 'rechazado' end, note = left(coalesce(p_note, ''), 300), reviewed_at = now() where id = p_id;
  if p_ok then
    select * into l from app.licenses where shop_id = p.shop_id for update;
    update app.licenses set paid_until = greatest(now(), app.base_end(l)) + make_interval(days => p.days), code_fails = 0 where shop_id = p.shop_id;
    insert into app.license_log (shop_id, action, days, kind, note) values (p.shop_id, 'pago', p.days, 'venta', btrim(p.method || ' ' || p.reference));
  end if;
  return jsonb_build_object('ok', true, 'shop', app.owner_row((select l2 from app.licenses l2 where l2.shop_id = p.shop_id)));
end $$;
create function public.tm_admin_pay_methods() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner() then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  return jsonb_build_object('ok', true, 'methods', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'details', m.details, 'active', m.active) order by m.id), '[]') from app.pay_methods m));
end $$;
create function public.tm_admin_pay_method_save(p_id bigint, p_name text, p_details text, p_active boolean default true) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner() then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  if btrim(coalesce(p_name, '')) = '' then return jsonb_build_object('ok', false, 'error', 'nombre'); end if;
  if p_id is null then
    insert into app.pay_methods (name, details, active) values (left(btrim(p_name), 60), left(coalesce(p_details, ''), 600), coalesce(p_active, true));
  else
    update app.pay_methods set name = left(btrim(p_name), 60), details = left(coalesce(p_details, ''), 600), active = coalesce(p_active, true) where id = p_id;
  end if;
  return public.tm_admin_pay_methods();
end $$;
create function public.tm_admin_pay_method_delete(p_id bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner() then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  delete from app.pay_methods where id = p_id;
  return public.tm_admin_pay_methods();
end $$;
create function public.tm_admin_delete(p_shop text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner() then return jsonb_build_object('ok', false, 'error', 'permiso'); end if;
  if not app.delete_shop(p_shop) then return jsonb_build_object('ok', false, 'error', 'taller'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- Solo las funciones tm_* se pueden llamar desde la app (rol anon). En Supabase también se quitan a "authenticated".
revoke execute on all functions in schema public from public;
-- Doble candado: las funciones internas tampoco se pueden ejecutar desde afuera (además de no tener acceso al esquema app)
revoke execute on all functions in schema app from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke execute on all functions in schema public from authenticated';
    execute 'revoke execute on all functions in schema app from anon, authenticated';
  end if;
end $$;
grant execute on function public.tm_register(text, text, text, text, text), public.tm_sign_in(text, text), public.tm_change_pass(text, text, text), public.tm_license(text), public.tm_activate(text, text),
  public.tm_create_team(text, jsonb), public.tm_connect(text), public.tm_login(text, text, text), public.tm_new_code(text),
  public.tm_sync(text, jsonb, bigint), public.tm_photo(text, text), public.tm_save_member(text, jsonb),
  public.tm_pay_info(), public.tm_pay_status(text), public.tm_pay_submit(text, int, text, text, text, text), public.tm_delete_account(text, text) to anon;
-- El panel: solo usuarios con sesión iniciada (y cada función revisa que sea dueño). La app (anon) no las puede llamar.
grant execute on function public.tm_admin_list(), public.tm_admin_shop(text), public.tm_admin_gift(text, int, text),
  public.tm_admin_lifetime(text, boolean, text), public.tm_admin_unblock(text), public.tm_admin_reset_pass(text), public.tm_admin_new_code(int, text, text),
  public.tm_admin_codes(), public.tm_admin_payments(text), public.tm_admin_payment(bigint), public.tm_admin_pay_review(bigint, boolean, text),
  public.tm_admin_pay_methods(), public.tm_admin_pay_method_save(bigint, text, text, boolean), public.tm_admin_pay_method_delete(bigint), public.tm_admin_delete(text) to authenticated;
revoke execute on function public.tm_admin_list(), public.tm_admin_shop(text), public.tm_admin_gift(text, int, text),
  public.tm_admin_lifetime(text, boolean, text), public.tm_admin_unblock(text), public.tm_admin_reset_pass(text), public.tm_admin_new_code(int, text, text),
  public.tm_admin_codes(), public.tm_admin_payments(text), public.tm_admin_payment(bigint), public.tm_admin_pay_review(bigint, boolean, text),
  public.tm_admin_pay_methods(), public.tm_admin_pay_method_save(bigint, text, text, boolean), public.tm_admin_pay_method_delete(bigint), public.tm_admin_delete(text) from anon;
