"""Create a local administrator; optionally place unattributed legacy material in private custody.

Requires local Docker database access. No public HTTP bootstrap endpoint is installed.
Credentials are written only to the caller's private output file.
"""
from pathlib import Path
import argparse,hashlib,json,re,secrets,subprocess,unicodedata,urllib.request,urllib.parse,uuid

PROJECT=Path(__file__).resolve().parents[1]
ROOT=PROJECT.parent
parser=argparse.ArgumentParser()
parser.add_argument('--origin',default='http://172.17.187.10')
parser.add_argument('--proxy',default='http://127.0.0.1:18888')
parser.add_argument('--output',type=Path,default=ROOT/'.local/knowledge-admin.private.json')
parser.add_argument('--env-file',type=Path,default=ROOT/'.local/runtime.env')
parser.add_argument('--claim-legacy',action='store_true')
args=parser.parse_args()
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
token=None
def api(method,path,data=None):
    headers={'Content-Type':'application/json'}
    if token:headers['Authorization']='Bearer '+token
    request=urllib.request.Request(args.origin.rstrip('/')+'/api/xunzhi/v1'+path,data=None if data is None else json.dumps(data).encode(),headers=headers,method=method)
    if args.proxy:
        proxy=urllib.parse.urlsplit(args.proxy)
        request.set_proxy(proxy.netloc,proxy.scheme or 'http')
    with opener.open(request,timeout=60) as response:result=json.load(response)
    if result.get('code')!='0':raise RuntimeError(result.get('message','Request refused'))
    return result.get('data')
def sql(query):
    command=['docker','compose','--env-file',str(args.env_file.resolve()),'-f','compose.local.yml','-f','compose.course.yml','ps','-q','mysql']
    container=subprocess.run(command,cwd=PROJECT/'deploy',capture_output=True,text=True,check=True).stdout.strip()
    result=subprocess.run(['docker','exec','-i',container,'sh','-c','MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql --default-character-set=utf8mb4 -N -B -uroot "$MYSQL_DATABASE"'],input=query,text=True,encoding='utf-8',capture_output=True,check=False)
    if result.returncode:raise RuntimeError('Database operation failed; check the migration and local Docker configuration.')
    return result.stdout.strip()
def literal(value):return "'"+value.replace('\\','\\\\').replace("'","''")+"'"
if args.output.exists():
    credentials=json.loads(args.output.read_text(encoding='utf-8'))['credentials']
else:
    credentials={'username':'interview-admin-'+uuid.uuid4().hex[:6],'password':secrets.token_urlsafe(24)}
    api('POST','/users/register',credentials)
    username=literal(credentials['username'])
    sql(f"INSERT INTO admin_permission(user_id,username,is_admin,is_reviewer,del_flag) SELECT id,username,1,1,0 FROM t_user WHERE username={username} ON DUPLICATE KEY UPDATE is_admin=1,is_reviewer=1,del_flag=0;")
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps({'credentials':credentials},indent=2),encoding='utf-8')
token=api('POST','/users/login',credentials)['token']
assert api('GET','/users/me/roles')['admin']
claimed=[]
if args.claim_legacy:
    owner=api('GET','/users/me')['id']
    libraries=api('GET','/interview/knowledge/libraries')
    target=next((lib for lib in libraries if lib['ownerId']==owner and lib['name']=='存量课程资料（私有保管）'),None)
    if target is None:target=api('POST','/interview/knowledge/libraries',{'name':'存量课程资料（私有保管）','description':'保留原来源说明；按实际授权核查后再决定是否投稿共享。'})
    rows=sql("SELECT JSON_OBJECT('id',id,'hash',content_hash) FROM knowledge_document WHERE owner_id IS NULL AND source_document_id IS NULL AND del_flag=0;")
    def clean(value):
        value=unicodedata.normalize('NFC',value or '').replace('\uFEFF','').replace('\u200B','').replace('\u00A0',' ').replace('\r\n','\n').replace('\r','\n')
        value=''.join(c for c in value if unicodedata.category(c)!='Cc' or c in '\n\t')
        return re.sub('\n{3,}','\n\n',re.sub(' *\n *','\n',re.sub('[ \t]+',' ',value))).strip(' \t\n\v\f\r')
    for row in rows.splitlines():
        item=json.loads(row);doc_id=int(item['id']);digest=item['hash']
        if not digest:
            chunks=[json.loads(line) for line in sql(f"SELECT JSON_OBJECT('content',content) FROM knowledge_chunk WHERE document_id={doc_id} AND del_flag=0 ORDER BY chunk_seq;").splitlines()]
            canonical=list(dict.fromkeys(re.sub('[ \t\n\v\f\r]+','',clean(c['content'])) for c in chunks if clean(c['content'])))
            digest=hashlib.sha256('\n'.join(canonical).encode()).hexdigest()
        scope='LIB:'+str(target['id'])
        duplicate=sql(f"SELECT COUNT(*) FROM knowledge_document WHERE dedup_scope={literal(scope)} AND active_hash={literal(digest)} AND del_flag=0;")!='0'
        active='NULL' if duplicate else literal(digest)
        sql(f"UPDATE knowledge_document SET owner_id={int(owner)},library_id={int(target['id'])},visibility='PRIVATE',review_status='NONE',content_hash={literal(digest)},active_hash={active},dedup_scope={literal(scope)} WHERE id={doc_id} AND owner_id IS NULL AND source_document_id IS NULL;")
        claimed.append(doc_id)
    proof={'legacyDocumentsMoved':len(claimed),'sourceDocumentIdsPreserved':claimed,'destinationLibraryId':target['id'],'visibility':'PRIVATE','contentAndSourceNotesUnchanged':True}
    evidence=ROOT/'.research/knowledge-governance-20261029';evidence.mkdir(parents=True,exist_ok=True)
    (evidence/'legacy-custody.json').write_text(json.dumps(proof,indent=2),encoding='utf-8')
print(json.dumps({'credentialsFile':str(args.output.resolve()),'legacyDocumentsMoved':len(claimed)},ensure_ascii=False))
