import ORIGINAL_SNAPSHOT from "./original-snapshot.json" with { type: "json" };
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
function compactCover(value){if(typeof value!=="string"||!value||value.length>240)return "";const mds=value.startsWith("mds:");const path=mds?value.slice(4):value;if(!/^[A-Za-z0-9._~-]+\/[A-Za-z0-9._~-]+\/(?:m?[1-9][0-9]{1,3}x[1-9][0-9]{1,3}|orig)$/.test(path))return "";return normalizeYandexCover("https://avatars."+(mds?"mds.":"")+"yandex.net/get-music-content/"+path)}
export function parseRequest(url,query={}){
  if(typeof url!=="string"||url.length>3000)return null;
  let u=new URL(url,BASE);
  const path=/^\/t\/([^/]+)(?:\/([A-Za-z0-9_-]{12}))?\/?$/.exec(u.pathname);
  const q=(key)=>{const a=u.searchParams.getAll(key);if(a.length>1)throw Error("duplicate");const v=a[0]??query?.[key];return typeof v==="string"?v:""};
  const id=path?.[1]??q("id");if(!ID.test(id))return null;
  const card=path?.[2]??q("card");if(card&&! /^[A-Za-z0-9_-]{12}$/.test(card))return null;
  const album=q("album");if(album&&!NUM.test(album))return null;
  const numeric=NUM.test(id);const combined=(long,short)=>{const a=q(long),b=q(short);if(a&&b)throw Error("duplicate alias");return a||b};
  return {id,album,card,title:numeric&&!card?safeText(combined("title","n")):"",artist:numeric&&!card?safeText(combined("artist","a")):"",cover:numeric&&!card?(q("cover")?(q("c")?(()=>{throw Error("duplicate cover")})():normalizeYandexCover(q("cover"))):compactCover(q("c"))):""};
}
async function json(url,budget=2400){
  try{const r=await fetch(url,{signal:AbortSignal.timeout(budget),redirect:"error",headers:{accept:"application/json"}});if(!r.ok)return null;const length=Number(r.headers.get("content-length"));if(length>2_000_000)return null;const t=await r.text();return t.length<2_000_000?JSON.parse(t):null}catch{return null}
}
export function parseOfficialHead(head){
  if(typeof head!=="string"||head.length>524288)return null;
  const decode=s=>s.replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi,entity=>{const map={"&amp;":"&","&quot;":String.fromCharCode(34),"&apos;":"\'","&lt;":"<","&gt;":">"};if(map[entity.toLowerCase()]!==undefined)return map[entity.toLowerCase()];try{return String.fromCodePoint(entity[2].toLowerCase()==="x"?parseInt(entity.slice(3,-1),16):parseInt(entity.slice(2,-1),10))}catch{return ""}});
  const og={};for(const tag of head.match(/<meta\b[^>]{0,4096}>/gi)||[]){const key=tag.match(/\bproperty\s*=\s*["\'](og:title|og:description|og:image)["\']/i)?.[1];const value=tag.match(/\bcontent\s*=\s*(["\'])(.*?)\1/i)?.[2];if(key&&value)og[key.toLowerCase()]=decode(value)}
  const title=safeText(og["og:title"]),desc=og["og:description"]||"",m=/^(.+?)\s*•\s*(?:Трек|Track)(?:\s*•.*)?$/i.exec(desc),artist=safeText(m?.[1]),cover=normalizeYandexCover(og["og:image"]);if(!title||!artist)return null;return {title,artist,cover,source:"official"};
}
async function getTrackPage(id,budget=2400){
  try {const response=await fetch("https://music.yandex.ru/track/"+id,{signal:AbortSignal.timeout(budget),redirect:"error",headers:{accept:"text/html","user-agent":"YMMShare/1.0 (+https://github.com/thetunix/ymm-share)"}});if(!response.ok||!response.body)return null;const reader=response.body.getReader(),decoder=new TextDecoder();let head="",total=0;try{while(total<524288){let {done,value}=await reader.read();if(done)break;total+=value.byteLength;head+=decoder.decode(value,{stream:true});const end=head.toLowerCase().indexOf("</head>");if(end>=0){head=head.slice(0,end+7);break}}}finally{await reader.cancel().catch(()=>{})}return parseOfficialHead(head)}catch{return null}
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
const verifiedCache=new Map();
const unavailableCache=new Map();
const COMPLETE=m=>!!(m?.title&&m?.artist&&m?.cover&&m.source==="official");
function remember(cache,id,value,ttl){
  cache.delete(id);cache.set(id,{value,until:Date.now()+ttl});
  if(cache.size>256)cache.delete(cache.keys().next().value);
}
function stored(cache,id){const c=cache.get(id);if(!c||c.until<Date.now()){cache.delete(id);return undefined}return c.value}
function snapshotOriginal(id){
  const m=own(ORIGINAL_SNAPSHOT,id);
  if(!m||m.provenance!=="https://music.yandex.ru/track/"+id||!Number.isFinite(Date.parse(m.checkedAt))||Date.now()-Date.parse(m.checkedAt)>30*24*3600*1000||Date.parse(m.checkedAt)>Date.now()+5*60000)return null;
  const meta={title:safeText(m.title),artist:safeText(m.artist),cover:normalizeYandexCover(m.cover),source:"official"};
  return COMPLETE(meta)?meta:null
}
export async function lookupOriginal(id,{budget=750,get=json,pageGet=getTrackPage,probe=false,useStored=get===json&&pageGet===getTrackPage}={}){
  if(!NUM.test(id))return null;
  if(useStored){const m=snapshotOriginal(id)||stored(verifiedCache,id);if(m)return m;if(probe&&stored(unavailableCache,id))return null}
  const [ym,web]=await Promise.all([get("https://api.music.yandex.net/tracks/"+id,budget),pageGet(id,budget)]);
  const track=Array.isArray(ym?.result)?ym.result.find(t=>String(t?.id)===id):null;
  const fromApi=track?{title:safeText(track.title),artist:artists(track),cover:normalizeYandexCover(track.coverUri||track.albums?.[0]?.coverUri),source:"official"}:null;
  const m=fromApi?{title:fromApi.title||web?.title||"",artist:fromApi.artist||web?.artist||"",cover:fromApi.cover||normalizeYandexCover(web?.cover)||"",source:"official"}:web?{title:safeText(web.title),artist:safeText(web.artist),cover:normalizeYandexCover(web.cover),source:"official"}:null;
  if(useStored){if(COMPLETE(m))remember(verifiedCache,id,m,600000);else if(probe)remember(unavailableCache,id,true,10000)}
  return m;
}
export async function probeTrack(id,options={}){
  if(!NUM.test(id))return false;
  return COMPLETE(await lookupOriginal(id,{...options,budget:750,probe:true}));
}
export async function resolveTrack(input,get=json,pageGet=get===json?getTrackPage:async()=>null){
  const {id}=input,custom=id.startsWith("u");
  if(custom){const [lib,snapshot]=await Promise.all([get(LIB+"custom_tracks.json"),get(CATALOG)]);return libraryRecord(lib,snapshot,id)}
  const original=await lookupOriginal(id,{budget:2400,get,pageGet});
  if(COMPLETE(original))return original;
  if(input.title){const usesHint=!original?.title||(!original?.artist&&!!input.artist)||(!original?.cover&&!!input.cover);return {title:original?.title||input.title,artist:original?.artist||input.artist,cover:original?.cover||input.cover||"",source:usesHint?"hint":"official"}}
  return original?.title?original:null;
}
export function renderPage(input,meta){
  const custom=input?.id?.startsWith("u");
  const title=meta?.title||(!input?"Некорректная ссылка":custom?"Трек недоступен":"Трек YMM"),artist=meta?.artist||(!input?"Проверьте ссылку.":custom&&!meta?"Этого трека пока нет в публичном каталоге.":"");
  const cover=meta?.cover||"",link=input?BASE+"/t/"+input.id+(input.card?"/"+input.card:"")+(input.album?"?album="+input.album:""):BASE;
  const uri=input?"ymm://track/"+input.id+(input.album?"?album="+input.album:""):"";
  const og='<meta property="og:type" content="website"><meta property="og:url" content="'+E(link)+'"><meta property="og:site_name" content="YMM Music"><meta property="og:title" content="'+E(title)+'"><meta property="og:description" content="'+E(artist)+'"><meta name="twitter:card" content="'+(cover?"summary_large_image":"summary")+'"><meta name="twitter:title" content="'+E(title)+'"><meta name="twitter:description" content="'+E(artist)+'">'+(cover?'<meta property="og:image" content="'+E(cover)+'"><meta property="og:image:alt" content="'+E(title)+'"><meta name="twitter:image" content="'+E(cover)+'">'+(meta?.source==="replacement"?'<meta property="og:image:type" content="image/jpeg">':''):"");
  const button=uri&&(!custom||meta)?'<a class="open" id="open-app" href="'+E(uri)+'">Открыть в YMM</a>':"";
  const official=input&&!custom?"https://music.yandex.ru/"+(input.album?"album/"+input.album+"/":"")+"track/"+input.id:"";
  const hint=meta?.source==="replacement"?'Обложка выбрана отправителем для этой ссылки.':meta?.source==="hint"?'Подпись и обложка переданы в ссылке.':button?"Если приложение не открылось, нажмите кнопку ещё раз.":"";
  return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+E(title)+'</title><meta name="description" content="'+E(artist)+'"><meta name="robots" content="noindex, nofollow"><link rel="stylesheet" href="/style.css">'+og+'</head><body><main>'+(cover?'<img src="'+E(cover)+'" alt="" width="400">':'')+'<h1>'+E(title)+'</h1><p>'+E(artist)+'</p>'+button+'<div class="links"><a href="'+INSTALL+'">Скачать YMM</a>'+(official?'<a href="'+E(official)+'">Открыть в Яндекс Музыке</a>':"")+'</div><p class="hint">'+E(hint)+'</p></main>'+(button?'<script defer src="/open.js"></script>':"")+'</body></html>';
}