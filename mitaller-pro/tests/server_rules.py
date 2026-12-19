# Las reglas de seguridad, probadas directamente
import sys, psycopg, hashlib, uuid
sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent)); from mockapi import call, DSN
C='PRUEBA-1234'; h=lambda p: hashlib.sha256(('conexiones:'+p).encode()).hexdigest()
def m(i,n,role,w,s=False): return {'id':i,'name':n,'role':role,'weights':w,'sales':s,'pin':h(i*4)}
assert call('tm_connect',{'p_code':'mala'})=={'ok':False,'error':'codigo'}
assert call('tm_connect',{'p_code':'prueba 1234'})['members']==[]
r=call('tm_setup',{'p_code':C,'p_members':[m('a','Ana','admin',[1,1,1]),m('b','Luis','tecnico',[1,1,1],True),m('c','Pedro','tecnico',[50,25,25])]}); assert r['ok'] and [x['serie'] for x in r['members']]==['A','B','C']
assert call('tm_setup',{'p_code':C,'p_members':[m('z','Zed','admin',[1,1,1])]})['error']=='ya_existe'
for _ in range(5): assert call('tm_login',{'p_code':C,'p_member':'c','p_pin':h('0000')})['error']=='pin'
assert call('tm_login',{'p_code':C,'p_member':'c','p_pin':h('cccc')})['error']=='bloqueado'
with psycopg.connect(DSN) as db: db.execute('update app.members set locked_until=null')
A,B,P=[call('tm_login',{'p_code':C,'p_member':i,'p_pin':h(i*4)})['token'] for i in 'abc']
assert call('tm_sync',{'p_token':'falso'})['error']=='sesion'
def sync(t,ch=(),since=0): return call('tm_sync',{'p_token':t,'p_changes':list(ch),'p_since':since})
ch=lambda s,i,d,base=0,dele=False: {'store':s,'id':i,'data':d,'base_rev':base,'deleted':dele}
r=sync(A,[ch('movements','m1',{'fund':'capital','type':'aporte','amountCents':100000}),ch('movements','m2',{'fund':'sueldo','type':'pago','userId':'c','amountCents':-500}),ch('log','l1',{'text':'x'})]); assert len(r['applied'])==3
r=sync(P); got={(x['store'],x['id']) for x in r['rows']}; assert got=={('movements','m2')}, got   # técnico: ni capital ni actividad
r=sync(P,[ch('movements','m9',{'fund':'sueldo','type':'pago','userId':'c','amountCents':99999}),ch('movements','m8',{'fund':'capital','type':'compra','amountCents':-100}),ch('log','l2',{'text':'hecho','by':'Ana','userId':'a'})])
assert [x['id'] for x in r['rejected']]==['m9'] and {x['id'] for x in r['applied']}=={'m8','l2'}
o=sync(P,[ch('orders','o1',{'priceCents':2000})])['applied'][0]
r=sync(P,[ch('orders','o1',None,o['rev'],True)]); assert r['rejected'] and r['rejected'][0]['data']=={'priceCents':2000}  # no puede borrar
r=sync(B,[ch('orders','o1',{'priceCents':2500},0)]); assert r['conflicts'][0]['data']=={'priceCents':2000}
r=sync(B,[ch('orders','o1',{'priceCents':2500},o['rev'])]); assert r['applied']
r=sync(A,[ch('log','l2',None,0,True),ch('log','l1',{'text':'cambiado'},0)]); 
rows={x['id']:x['data'] for x in sync(A)['rows'] if x['store']=='log'}
assert rows['l1']['text']=='x' and rows['l2']['by']=='Pedro' and rows['l2']['userId']=='c', rows  # nadie altera la actividad ni firma por otro
assert call('tm_save_member',{'p_token':P,'p_member':{'id':'c','name':'Pedro','role':'admin','weights':[100,0,0],'pin':h('5555')}})['ok']
assert [x for x in sync(P)['members'] if x['id']=='c'][0]['role']=='tecnico'   # solo cambió el PIN
assert call('tm_save_member',{'p_token':A,'p_member':{'id':'c','name':'Pedro','role':'tecnico','weights':[50,25,25],'active':False}})['ok']
assert sync(P)['error']=='sesion'
with psycopg.connect(DSN) as db:
    db.execute('set role anon')
    for t in ['app.records','app.members','app.team']:
        try: db.execute('select * from '+t); raise SystemExit('LEE '+t)
        except psycopg.errors.InsufficientPrivilege: db.rollback(); db.execute('set role anon')
print('REGLAS OK')
