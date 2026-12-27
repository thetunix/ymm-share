const BASE="https://ymm-share.vercel.app";
const LIB="https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/main/";
const CATALOG="https://thetunix.github.io/ymm/metadata.json";
const INSTALL="https://github.com/thetunix/ymm/releases/latest";
const ID=/^(?:[1-9][0-9]{0,19}|u[1-9][0-9]{0,19})$/;
const NUM=/^[1-9][0-9]{0,19}$/;
const COVER_EXT=/^\.(?:png|jpe?g|webp)$/i;
const E=(v)=>String(v??"").replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]));
function safeText(value,max=180){if(typeof value!=="string"||value.length>max)return "";return value.replace(/[\x00-\x1f\x7f\u202A-\u202E\u2066-\u2069]/g," ").trim()}
function own(obj,key){return obj&&Object.prototype.hasOwnProperty.call(obj,key)?obj[key]:undefined}
export function normalizeYandexCover(raw){
  if(typeof raw!=="string"||raw.length>330)return "";
  raw=raw.replace(/%%$/,"400x400");
  if(!/^https:\/\//.test(raw))raw="https://"+raw;
  try{
    const u=new URL(raw);
    if(u.protocol!=="https:"||!["avatars.yandex.net","avatars.mds.yandex.net"].includes(u.hostname)||u.username||u.password||u.port||u.search||u.hash)return "";
    if(!/^\/get-music-content\/[A-Za-z0-9._~-]+\/[A-Za-z0-9._~-]+\/(?:m?[1-9][0-9]{1,3}x[1-9][0-9]{1,3}|orig)$/.test(u.pathname))return "";
    return u.href
  }catch{return ""}
}
export function parseRequest(url,query={}){
  if(typeof url!=="string"||url.length>3000)return null;
  let u=new URL(url,BASE);
  const path=/^\/t\/([^/]+)\/?$/.exec(u.pathname);
  const q=(key)=>{const a=u.searchParams.getAll(key);if(a.length>1)throw Error("duplicate");const v=a[0]??query?.[key];return typeof v==="string"?v:""};
  const id=path?.[1]??q("id");if(!ID.test(id))return null;
  const album=q("album");if(album&&!NUM.test(album))return null;
  return {id,album,title:NUM.test(id)?safeText(q("title")):"",artist:NUM.test(id)?safeText(q("artist")):"",cover:NUM.test(id)?normalizeYandexCover(q("cover")):""};
}
async function json(url){
  try{const r=await fetch(url,{signal:AbortSignal.timeout(2400),redirect:"error",headers:{accept:"application/json"}});if(!r.ok)return null;const length=Number(r.headers.get("content-length"));if(length>2_000_000)return null;const t=await r.text();return t.length<2_000_000?JSON.parse(t):null}catch{return null}
}
export function parseOfficialHead(head){
  if(typeof head!=="string"||head.length>524288)return null;
  const decode=s=>s.replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi,entity=>{const map={"&amp;":"&","&quot;":String.fromCharCode(34),"&apos;":"\'","&lt;":"<","&gt;":">"};if(map[entity.toLowerCase()]!==undefined)return map[entity.toLowerCase()];try{return String.fromCodePoint(entity[2].toLowerCase()==="x"?parseInt(entity.slice(3,-1),16):parseInt(entity.slice(2,-1),10))}catch{return ""}});
  const og={};for(const tag of head.match(/<meta\b[^>]{0,4096}>/gi)||[]){const key=tag.match(/\bproperty\s*=\s*["\'](og:title|og:description|og:image)["\']/i)?.[1];const value=tag.match(/\bcontent\s*=\s*(["\'])(.*?)\1/i)?.[2];if(key&&value)og[key.toLowerCase()]=decode(value)}
  const title=safeText(og["og:title"]),desc=og["og:description"]||"",m=/^(.+?)\s*•\s*(?:Трек|Track)(?:\s*•.*)?$/i.exec(desc),artist=safeText(m?.[1]),cover=normalizeYandexCover(og["og:image"]);if(!title||!artist)return null;return {title,artist,cover,source:"official"};
}
async function getTrackPage(id){
  try {const response=await fetch("https://music.yandex.ru/track/"+id,{signal:AbortSignal.timeout(2400),redirect:"error",headers:{accept:"text/html","user-agent":"YMMShare/1.0 (+https://github.com/thetunix/ymm-share)"}});if(!response.ok||!response.body)return null;const reader=response.body.getReader(),decoder=new TextDecoder();let head="",total=0;try{while(total<524288){let {done,value}=await reader.read();if(done)break;total+=value.byteLength;head+=decoder.decode(value,{stream:true});const end=head.toLowerCase().indexOf("</head>");if(end>=0){head=head.slice(0,end+7);break}}}finally{await reader.cancel().catch(()=>{})}return parseOfficialHead(head)}catch{return null}
}
function artists(rec){return safeText(Array.isArray(rec?.artists)?rec.artists.map(a=>a?.name||"").filter(Boolean).join(", "):rec?.artistName||rec?.artist||"")}
export function libraryRecord(lib,snapshot,id){
  const upload=own(lib?.uploads,id),row=own(lib?.tracks,id),snap=own(snapshot,id);
  const custom=id.startsWith("u"),rec=custom?upload:row;
  if(custom&&!rec)return null;
  if(!rec&&!snap)return null;
  const ext=own(lib?.covers,id);
  let cover=COVER_EXT.test(ext||"")?LIB+"covers/"+id+ext:"";
  if(!cover&&custom){
    for(const [aid,a] of Object.entries(lib?.albums||{})){
      if(/^a[0-9]{1,20}$/.test(aid)&&Array.isArray(a.trackIds)&&a.trackIds.map(String).includes(id)&&COVER_EXT.test(a.cover||"")){cover=LIB+"covers/albums/"+aid+a.cover;break}
    }
  }
  if(!cover&&snap?.embedded===true)cover="https://thetunix.github.io/ymm/covers/"+id+".webp";
  return {title:safeText(rec?.title)||safeText(snap?.title),artist:artists(rec)||artists(snap),cover,source:"library"}
}
export async function resolveTrack(input,get=json,pageGet=get===json?getTrackPage:async()=>null){
  const {id}=input,custom=id.startsWith("u");
  const [lib,snapshot,ym,web]=await Promise.all([get(LIB+"custom_tracks.json"),get(CATALOG),custom?null:get("https://api.music.yandex.net/tracks/"+id),custom?null:pageGet(id)]);
  const local=libraryRecord(lib,snapshot,id);
  if(custom)return local;
  const track=Array.isArray(ym?.result)?ym.result.find(t=>String(t?.id)===id):null;
  if(track){
    const fromApi={title:safeText(track.title),artist:artists(track),cover:normalizeYandexCover(track.coverUri||track.albums?.[0]?.coverUri),source:"official"};
    return {title:fromApi.title||input.title||local?.title,artist:fromApi.artist||input.artist||local?.artist,cover:fromApi.cover||web?.cover||input.cover||"",source:"official"};
  }
  if(web)return {title:web.title||input.title,artist:web.artist||input.artist,cover:web.cover||input.cover||"",source:"official"};
  if(input.title)return {title:input.title,artist:input.artist||local?.artist||"",cover:input.cover||"",source:"hint"};
  if(local?.title)return {title:local.title,artist:input.artist||local.artist,cover:input.cover||"",source:input.cover?"hint":"library"};
  return null;
}
export function renderPage(input,meta){
  const custom=input?.id?.startsWith("u");
  const title=meta?.title||(!input?"Некорректная ссылка":custom?"Трек недоступен":"Трек YMM"),artist=meta?.artist||(!input?"Проверьте ссылку.":custom&&!meta?"Этого трека пока нет в публичном каталоге.":"");
  const cover=meta?.cover||"",link=input?BASE+"/t/"+input.id+(input.album?"?album="+input.album:""):BASE;
  const uri=input?"ymm://track/"+input.id+(input.album?"?album="+input.album:""):"";
  const og='<meta property="og:type" content="website"><meta property="og:site_name" content="YMM Music"><meta property="og:title" content="'+E(title)+'"><meta property="og:description" content="'+E(artist)+'"><meta name="twitter:card" content="'+(cover?"summary_large_image":"summary")+'"><meta name="twitter:title" content="'+E(title)+'"><meta name="twitter:description" content="'+E(artist)+'">'+(cover?'<meta property="og:image" content="'+E(cover)+'"><meta property="og:image:alt" content="'+E(title)+'"><meta name="twitter:image" content="'+E(cover)+'">':"");
  const button=uri&&(!custom||meta)?'<a class="open" id="open-app" href="'+E(uri)+'">Открыть в YMM</a>':"";
  const official=input&&!custom?"https://music.yandex.ru/"+(input.album?"album/"+input.album+"/":"")+"track/"+input.id:"";
  const hint=meta?.source==="hint"?'Подпись и обложка переданы в ссылке.':button?"Если приложение не открылось, нажмите кнопку ещё раз.":"";
  return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+E(title)+'</title><meta name="description" content="'+E(artist)+'"><meta name="robots" content="noindex, nofollow"><link rel="stylesheet" href="/style.css">'+og+'</head><body><main>'+(cover?'<img src="'+E(cover)+'" alt="" width="400">':'')+'<h1>'+E(title)+'</h1><p>'+E(artist)+'</p>'+button+'<div class="links"><a href="'+INSTALL+'">Скачать YMM</a>'+(official?'<a href="'+E(official)+'">Открыть в Яндекс Музыке</a>':"")+'</div><p class="hint">'+E(hint)+'</p></main>'+(button?'<script defer src="/open.js"></script>':"")+'</body></html>';
}