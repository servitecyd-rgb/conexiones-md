# Imita la API REST de Supabase (/rest/v1/rpc/...) contra la base local
import json, psycopg
ARGS={'tm_connect':['p_code'],'tm_setup':['p_code','p_members','p_shop'],'tm_register':['p_shop','p_phone','p_name'],'tm_license':['p_shop'],'tm_activate':['p_shop','p_code'],'tm_login':['p_code','p_member','p_pin'],
      'tm_sync':['p_token','p_changes','p_since'],'tm_photo':['p_token','p_id'],'tm_save_member':['p_token','p_member']}
DSN='host=127.0.0.1 dbname=taller user=postgres password=local'
def call(fn,body):
    keys=[k for k in ARGS[fn] if k in body]
    js={'p_members','p_changes'} | ({'p_member'} if fn=='tm_save_member' else set())
    sql='select public.%s(%s)'%(fn,', '.join(f'{k} => %s'+('::jsonb' if k in js else '') for k in keys))
    vals=[json.dumps(body[k]) if k in js else body[k] for k in keys]
    with psycopg.connect(DSN) as c:
        c.execute('set role anon')
        return c.execute(sql,vals).fetchone()[0]
