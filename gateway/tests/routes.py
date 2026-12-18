import subprocess,json
p=subprocess.Popen(['build/host/server'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
lan='192.168.77.1'
token='0123456789abcdef'*2
n=0
def req(uri='/',status=200,body=None,host=lan,key=token,fail=0):
    global n
    b=body if isinstance(body,str) else json.dumps(body,ensure_ascii=False) if body is not None else None
    print(json.dumps(dict(uri=uri,host=host,key=key,body=b,fail=fail)),file=p.stdin,flush=True)
    r=json.loads(p.stdout.readline())
    assert r.get('status',200)==status,(uri,r)
    n+=1
    return r
def put(code=200,fail=0,**kwargs):
    data=dict(id=16,name='入口 <img>',url='https://example.org/a?b=1&c=2',host='go.example.org',path='/start',enabled=1,authorized=1)
    data.update(kwargs)
    req('/api/site',code,data,fail=fail)
for x in ('status','sites','entry','site','delete','scan','sta','ap','check','reboot'):
    req('/api/'+x,401,None if x in ('status','sites','entry') else {},key='')
req('/api/status',401,key='x'*32)
req('/api/status',404,host='not-local.example')
req('/api/site',400,'{"a":'+'['*1000+'}')
req('/api/site',400,'x'*1600)
req('/api/site',400,'{}xxx')
req('/api/site',400,r'{"name":"a\u0000b"}')
assert token not in req('/admin')['body'] and token not in req('/api/status')['body']
# The fixed tablet entry is independent of the editable site catalogue.
default_entry=json.loads(req('/api/entry')['body'])
assert default_entry=={'entry':{'url':'https://www.sparklight.cn/','enabled':1,
                                'host':'www.iflytek.com','path':'/'}},default_entry
assert json.loads(req('/api/status')['body'])['entry']==default_entry['entry']
assert json.loads(req('/api/sites')['body'])['entry']==default_entry['entry']
def fixed(path='/',code=302,host='www.iflytek.com',location='https://www.sparklight.cn/'):
    r=req(path,code,host=host)
    if code==302:
        assert r['Location']==location,r
        assert r['Cache-Control']=='no-store',r
    return r
fixed()
fixed(host='WWW.IFLYTEK.COM:80')
for bad in ('/x','/admin','/?x=1','/start'):
    fixed(bad,404)
req('/api/status',404,host='www.iflytek.com')
for bad in ({'url':'javascript:void(0)','enabled':1},
            {'url':'https://www.iflytek.com/','enabled':1},
            {'url':'https://WWW.IFLYTEK.COM:443/','enabled':1},
            {'url':'https://example.org/\r\nX: y','enabled':1},
            {'url':'https://example.org/','enabled':2},
            {'enabled':1},
            {'url':'https://example.org/'}):
    req('/api/entry',400,bad)
new_entry='https://example.org/starlight?from=gateway&ok=1'
req('/api/entry',200,{'url':new_entry,'enabled':1})
fixed(location=new_entry)
req('/api/entry',200,{'url':new_entry,'enabled':0})
fixed(code=404)
req('/api/entry',200,{'url':default_entry['entry']['url'],'enabled':1})
fixed()
req('/api/entry',500,{'url':new_entry,'enabled':1},fail=1)
fixed()
assert json.loads(req('/api/entry')['body'])['entry']['url']=='https://www.sparklight.cn/'
put(400,authorized=0)
put(400,url='javascript:void(0)')
put(400,url='https://a.b/\r\nBad: x')
put(400,url='http://go.example.org/start')
put(400,url='https://me@a.b')
put(400,host='*.test')
put(400,host=lan)
put(400,host='a..b')
put(400,path='/x?y')
put(400,name='界'*17)
put(400,enabled=2)
put()
put(400)
put(400,host='a.b',url='http://go.example.org/')
assert '入口 &lt;img&gt;' in req()['body'] and 'b=1&amp;c=2' in req()['body']
def go(path='/start',code=302,host='Go.Example.org:80'):
    return req(path,code,host=host)
assert go()['Location']=='https://example.org/a?b=1&c=2'
go('/start?x',404)
go('/Start',404)
go('/start/',404)
go(code=404,host='sub.go.example.org')
req('/start',404,{},'go.example.org')
put(500,id=0,enabled=0,fail=1)
go()
put(id=0,enabled=0)
go(code=404)
assert '入口' not in req()['body']
put(id=0,url='http://192.168.77.1/')
assert go()['Location']=='http://192.168.77.1/'
req('/api/delete',200,{'id':0})
go(code=404)
for i in range(16):put(name='界'*16,host='',path='',url='https://example.org/'+'&'*360)
put(409)
assert len(json.loads(req('/api/sites')['body'])['sites'])==16
assert req()['body'].count('<a href=')==16
req('/api/reboot',400,'{"confirm":1,"confirm":0}')
req('/api/status',404,host='www.iflytek.com')
fixed()
new='aa55'*8
req('/api/key',400,{'confirm':1,'newKey':'x'})
req('/api/key',500,{'confirm':1,'newKey':new},fail=1)
req('/api/status')
req('/api/key',200,{'confirm':1,'newKey':new})
req('/api/status',401)
req('/api/status',key=new)
for i in range(1000):
    r=req('/api/sites' if i%2 else '/api/status',key=new)
    assert len(json.loads(r['body'])['sites'])==16 if i%2 else json.loads(r['body'])['online']==1
for i in range(12):req('/api/status',401,key='0'*32)
req('/api/status',429,key=new)
p.stdin.close()
assert p.wait()==0
print(n,'route checks passed')
