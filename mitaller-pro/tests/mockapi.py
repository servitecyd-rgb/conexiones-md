# Imita la API REST de Supabase (/rest/v1/rpc/...) contra la base local, con el rol "anon" como en la nube
import json, psycopg
ARGS={'tm_register':['p_shop','p_phone','p_name','p_email','p_pass'],'tm_sign_in':['p_email','p_pass'],'tm_change_pass':['p_email','p_old','p_new'],'tm_admin_reset_pass':['p_shop'],'tm_license':['p_shop'],'tm_activate':['p_shop','p_code'],
      'tm_create_team':['p_shop','p_members'],'tm_connect':['p_code'],'tm_login':['p_code','p_member','p_pin'],'tm_new_code':['p_token'],
      'tm_sync':['p_token','p_changes','p_since'],'tm_photo':['p_token','p_id'],'tm_save_member':['p_token','p_member'],
      'tm_admin_list':[],'tm_admin_shop':['p_shop'],'tm_admin_gift':['p_shop','p_days','p_note'],'tm_admin_lifetime':['p_shop','p_on','p_note'],
      'tm_admin_unblock':['p_shop'],'tm_admin_new_code':['p_days','p_kind','p_note'],'tm_admin_codes':[],
      'tm_pay_info':[],'tm_pay_status':['p_shop'],'tm_pay_submit':['p_shop','p_days','p_price','p_method','p_reference','p_proof'],'tm_delete_account':['p_email','p_pass'],
      'tm_admin_payments':['p_status'],'tm_admin_payment':['p_id'],'tm_admin_pay_review':['p_id','p_ok','p_note'],'tm_admin_pay_methods':[],
      'tm_admin_pay_method_save':['p_id','p_name','p_details','p_active'],'tm_admin_pay_method_delete':['p_id'],'tm_admin_delete':['p_shop']}
JSONB={'p_members','p_changes'}
DSN='host=127.0.0.1 dbname=taller user=postgres password=local'
def call(fn,body,user=None):
    """user=None: como la app (anon). user='uuid': como alguien con sesión iniciada (authenticated), igual que PostgREST."""
    keys=[k for k in ARGS[fn] if k in body]; js=JSONB|({'p_member'} if fn=='tm_save_member' else set())
    sql='select public.%s(%s)'%(fn,', '.join(f'{k} => %s'+('::jsonb' if k in js else '') for k in keys))
    vals=[json.dumps(body[k]) if k in js else body[k] for k in keys]
    with psycopg.connect(DSN) as c:
        if user:
            c.execute("select set_config('request.jwt.claims', %s, false)", [json.dumps({'role':'authenticated','sub':user})])
            c.execute('set role authenticated')
        else: c.execute('set role anon')
        return c.execute(sql,vals).fetchone()[0]
def new_team(shop, members, phone=None):
    """Registra el taller (como al crearlo en el teléfono) y lo sube a la nube. Devuelve su código."""
    call('tm_register',{'p_shop':shop,'p_phone':phone or '57300'+str(abs(hash(shop)))[:7].rjust(7,'0'),'p_name':shop})
    r=call('tm_create_team',{'p_shop':shop,'p_members':members}); assert r['ok'], r
    return r['code']
