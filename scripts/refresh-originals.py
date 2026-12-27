import json,urllib.request,pathlib,time,re,html,datetime
p=pathlib.Path(__file__).resolve().parents[1]/'lib'/'original-snapshot.json'
cat=json.load(urllib.request.urlopen('https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/main/custom_tracks.json',timeout=10))
ids=[k for k in cat['tracks'] if re.fullmatch('[1-9][0-9]{0,19}',k)]
ids=['60441406']+[k for k in ids if k!='60441406']
try: data=json.loads(p.read_text(encoding='utf-8'))
except: data={}
for id in [i for i in ids if i not in data][:30]:
 if id in data: continue
 url='https://music.yandex.ru/track/'+id
 try:
  r=urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'TelegramBot (like TwitterBot)','Accept':'text/html'}),timeout=7)
  if r.url!=url: print(id,'redirect',flush=True);continue
  b=r.read(524288).decode('utf-8','replace').split('</head>',1)[0]
  tags={k:html.unescape(v) for k,v in re.findall(r'<meta property="og:(title|description|image)" content="([^"]*)"[^>]*>',b)}
  desc=re.fullmatch(r'(.+?)\s*•\s*(?:Трек|Track)(?:\s*•.*)?',tags.get('description',''),re.I)
  cov=tags.get('image','')
  title=tags.get('title','').strip()
  if title and len(title)<=180 and desc and len(desc.group(1))<=180 and re.fullmatch(r'https://avatars\.(?:mds\.)?yandex\.net/get-music-content/[A-Za-z0-9._~-]+/[A-Za-z0-9._~-]+/(?:m?[1-9][0-9]{1,3}x[1-9][0-9]{1,3}|orig)',cov):
   data[id]={'title':title,'artist':desc.group(1),'cover':cov,'provenance':url,'checkedAt':datetime.datetime.now(datetime.timezone.utc).isoformat()}
   p.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
   print(id,'ok',flush=True)
  else: print(id,'incomplete',flush=True)
 except urllib.error.HTTPError as e:
  print(id,e.code,flush=True)
  if e.code in (403,429,451):break
 except Exception as e: print(id,type(e).__name__,flush=True)
 finally: time.sleep(1.0)
print('TOTAL',len(data))