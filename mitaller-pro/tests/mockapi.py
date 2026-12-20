# Imita la API REST de Supabase (/rest/v1/rpc/...) contra la base local, con el rol "anon" como en la nube
import json, psycopg
ARGS={'tm_register':['p_shop','p_phone','p_name'],'tm_license':['p_shop'],'tm_activate':['p_shop','p_code'],
      'tm_create_team':['p_shop','p_members'],'tm_connect':['p_code'],'tm_login':['p_code','p_member','p_pin'],'tm_new_code':['p_token'],
      'tm_sync':['p_token','p_changes','p_since'],'tm_photo':['p_token','p_id'],'tm_save_member':['p_token','p_member']}
JSONB={'p_members','p_changes'}
DSN='host=127.0.0.1 dbname=taller user=postgres password=local'
def call(fn,body):
    keys=[k for k in ARGS[fn] if k in body]; js=JSONB|({'p_member'} if fn=='tm_save_member' else set())
    sql='select public.%s(%s)'%(fn,', '.join(f'{k} => %s'+('::jsonb' if k in js else '') for k in keys))
    vals=[json.dumps(body[k]) if k in js else body[k] for k in keys]
    with psycopg.connect(DSN) as c:
        c.execute('set role anon')
        return c.execute(sql,vals).fetchone()[0]
def new_team(shop, members, phone=None):
    """Registra el taller (como al crearlo en el teléfono) y lo sube a la nube. Devuelve su código."""
    call('tm_register',{'p_shop':shop,'p_phone':phone or '57300'+str(abs(hash(shop)))[:7].rjust(7,'0'),'p_name':shop})
    r=call('tm_create_team',{'p_shop':shop,'p_members':members}); assert r['ok'], r
    return r['code']
