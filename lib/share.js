import ORIGINAL_SNAPSHOT from "./original-snapshot.json" with { type: "json" };
import {publicPreview,publicTrackCover,publicUploadAlbum,publicAlbumCover,coveredAlbumIds,artworkParent,creditList} from "./library-preview.js";
const BASE="https://ymm-share.vercel.app";
const LIB="https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/main/";
const CATALOG="https://thetunix.github.io/ymm/metadata.json";
const INSTALL="https://github.com/thetunix/ymm/releases/latest";
const ID=/^(?:[1-9][0-9]{0,19}|u[1-9][0-9]{0,19})$/;
const NUM=/^[1-9][0-9]{0,19}$/;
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
  // Fixed HTTPS public metadata URLs only; limit decoded bytes while streaming.
  const limit=2_000_000;
  try{
    const r=await fetch(url,{signal:AbortSignal.timeout(budget),redirect:"error",credentials:"omit",headers:{accept:"application/json"}});
    if(!r.ok||!r.body||Number(r.headers.get("content-length"))>limit)return null;
    const reader=r.body.getReader(),decoder=new TextDecoder();let total=0,t="";
    try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit)return null;t+=decoder.decode(value,{stream:true})}t+=decoder.decode()}
    finally{await reader.cancel().catch(()=>{})}
    const data=JSON.parse(t);return data&&typeof data==="object"&&!Array.isArray(data)?data:null;
  }catch{return null}
}
export function parseOfficialHead(head,id=""){
  if(typeof head!=="string"||head.length>524288)return null;
  const decode=s=>s.replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi,entity=>{const map={"&amp;":"&","&quot;":String.fromCharCode(34),"&apos;":"\'","&lt;":"<","&gt;":">"};if(map[entity.toLowerCase()]!==undefined)return map[entity.toLowerCase()];try{return String.fromCodePoint(entity[2].toLowerCase()==="x"?parseInt(entity.slice(3,-1),16):parseInt(entity.slice(2,-1),10))}catch{return ""}});
  const og={};for(const tag of head.match(/<meta\b[^>]{0,4096}>/gi)||[]){const key=tag.match(/\bproperty\s*=\s*["\'](og:title|og:description|og:image|og:url)["\']/i)?.[1];const value=tag.match(/\bcontent\s*=\s*(["\'])(.*?)\1/i)?.[2];if(key&&value)og[key.toLowerCase()]=decode(value)}
  const title=safeText(og["og:title"]),desc=og["og:description"]||"",m=/^(.+?)\s*•\s*(?:Трек|Track)(?:\s*•.*)?$/i.exec(desc),artist=safeText(m?.[1]),cover=normalizeYandexCover(og["og:image"]);if(!title||!artist)return null;
  let albumId="";
  if(NUM.test(id)){try{const u=new URL(og["og:url"]||"");const p=/^\/album\/([1-9][0-9]{0,19})\/track\/([1-9][0-9]{0,19})\/?$/.exec(u.pathname);if(u.origin==="https://music.yandex.ru"&&p?.[2]===id)albumId=p[1]}catch{}}
  return {title,artist,cover,source:"official",...(albumId?{albumId}:{})};
}
async function getTrackPage(id,budget=2400){
  try {const response=await fetch("https://music.yandex.ru/track/"+id,{signal:AbortSignal.timeout(budget),redirect:"error",headers:{accept:"text/html","user-agent":"YMMShare/1.0 (+https://github.com/thetunix/ymm-share)"}});if(!response.ok||!response.body)return null;const reader=response.body.getReader(),decoder=new TextDecoder();let head="",total=0;try{while(total<524288){let {done,value}=await reader.read();if(done)break;total+=value.byteLength;head+=decoder.decode(value,{stream:true});const end=head.toLowerCase().indexOf("</head>");if(end>=0){head=head.slice(0,end+7);break}}}finally{await reader.cancel().catch(()=>{})}return parseOfficialHead(head,id)}catch{return null}
}
function artists(rec){return safeText(Array.isArray(rec?.artists)?rec.artists.map(a=>a?.name||"").filter(Boolean).join(", "):rec?.artistName||rec?.artist||"")}
export function libraryRecord(lib,snapshot,id){return publicPreview(lib,snapshot,id)}
const verifiedCache=new Map(),unavailableCache=new Map(),albumCache=new Map();
const publicFiles=new Map(),publicInflight=new Map(),albumInflight=new Map();
const COMPLETE=m=>!!(m?.title&&m?.artist&&m?.cover&&m.source==="official");
export const previewComplete=m=>!!(m?.title&&m?.artist&&m?.cover);
function remember(cache,id,value,ttl,max=256){
  cache.delete(id);cache.set(id,{value,until:Date.now()+ttl});
  if(cache.size>max)cache.delete(cache.keys().next().value);
}
function stored(cache,id){const c=cache.get(id);if(!c||c.until<Date.now()){cache.delete(id);return undefined}return c.value}
function object(v){return v&&typeof v==="object"&&!Array.isArray(v)?v:null}
function publicFile(url,get){
  if(get!==json)return Promise.resolve(get(url,2000)).then(object).catch(()=>null);
  const current=publicFiles.get(url),now=Date.now();
  if(current&&now<current.until)return Promise.resolve(current.value);
  const pending=publicInflight.get(url);if(pending)return pending;
  const task=(async()=>{
    const requestUrl=url===LIB+"custom_tracks.json"?url+"?v="+Math.floor(Date.now()/30000):url;
    const value=object(await get(requestUrl,2000).catch(()=>null));
    if(value){publicFiles.set(url,{value,until:Date.now()+30000,staleUntil:Date.now()+15*60*1000});return value}
    // Keep last good public metadata through a brief upstream outage.
    if(current&&Date.now()<current.staleUntil){current.until=Date.now()+5000;return current.value}
    publicFiles.set(url,{value:null,until:Date.now()+5000,staleUntil:0});return null;
  })().finally(()=>publicInflight.delete(url));
  publicInflight.set(url,task);return task;
}
function numeric(value){return typeof value==="string"&&NUM.test(value)||Number.isSafeInteger(value)&&value>0?String(value):""}
function trackRecord(track,album){
  const baseTitle=typeof track.title==="string"?track.title:"";
  const title=safeText(baseTitle+(baseTitle&&typeof track.version==="string"&&track.version?" ("+track.version+")":""));
  const artistList=creditList(track),artist=artists(track),albumId=numeric(track.albums?.[0]?.id)||numeric(album?.id);
  const cover=normalizeYandexCover(track.coverUri)||normalizeYandexCover(track.albums?.[0]?.coverUri)||normalizeYandexCover(album?.coverUri)||normalizeYandexCover(track.ogImage)||normalizeYandexCover(track.albums?.[0]?.ogImage);
  return {title,artist,cover,source:"official",...(albumId?{albumId}:{}),...(artistList.length?{artistList}:{})};
}
function snapshotOriginal(id){
  const m=own(ORIGINAL_SNAPSHOT,id);
  if(!m||m.provenance!=="https://music.yandex.ru/track/"+id||!Number.isFinite(Date.parse(m.checkedAt))||Date.now()-Date.parse(m.checkedAt)>30*24*3600*1000||Date.parse(m.checkedAt)>Date.now()+5*60000)return null;
  const artistList=creditList(m),albumId=numeric(m.albumId);
  const meta={title:safeText(m.title),artist:safeText(m.artist),cover:normalizeYandexCover(m.cover),source:"official",...(albumId?{albumId}:{}),...(artistList.length?{artistList}:{})};
  return COMPLETE(meta)?meta:null
}
export async function lookupOriginal(id,{budget=750,get=json,pageGet=getTrackPage,probe=false,preferLive=false,useStored=get===json&&pageGet===getTrackPage}={}){
  if(!NUM.test(id))return null;
  const snapshot=useStored?snapshotOriginal(id):null,cached=useStored?stored(verifiedCache,id):null;
  if(cached)return cached;
  if(snapshot&&(!preferLive||stored(unavailableCache,id)))return snapshot;
  if(useStored&&stored(unavailableCache,id))return snapshot;
  const [ym,web]=await Promise.all([Promise.resolve(get("https://api.music.yandex.net/tracks/"+id,budget)).catch(()=>null),Promise.resolve(pageGet(id,budget)).catch(()=>null)]);
  const track=Array.isArray(ym?.result)?ym.result.find(t=>numeric(t?.id)===id):null;
  const fromApi=track?trackRecord(track):null,primary=fromApi||web||snapshot;
  const m=primary?{title:safeText(primary.title)||safeText(web?.title)||snapshot?.title||"",artist:safeText(primary.artist)||safeText(web?.artist)||snapshot?.artist||"",cover:normalizeYandexCover(primary.cover)||normalizeYandexCover(web?.cover)||snapshot?.cover||"",source:"official",...(primary.albumId||web?.albumId?{albumId:primary.albumId||web?.albumId}:{}),...(primary.artistList?.length?{artistList:primary.artistList}:{})}:null;
  if(useStored){if(m&&(fromApi||web))remember(verifiedCache,id,m,COMPLETE(m)?600000:60000);else remember(unavailableCache,id,true,probe?10000:60000)}
  return m;
}
export async function probeTrack(id,options={}){
  if(!NUM.test(id))return false;
  return COMPLETE(await lookupOriginal(id,{...options,budget:750,probe:true}));
}
// An official album listing is a second trusted relationship source.
// Only current replacement albums from the public manifest, not caller IDs.
async function albumTracks(aid,get){
  if(!NUM.test(aid))return null;
  if(get===json){
    const cached=stored(albumCache,aid);if(cached!==undefined)return cached;
    if(albumInflight.has(aid))return albumInflight.get(aid);
  }
  const task=(async()=>{
    const data=await Promise.resolve(get("https://api.music.yandex.net/albums/"+aid+"/with-tracks",1200)).catch(()=>null);
    const album=object(data?.result);let result=null;
    if(album&&numeric(album.id)===aid&&Array.isArray(album.volumes)){
      const tracks=new Map();
      for(const volume of album.volumes.slice(0,30))if(Array.isArray(volume))for(const t of volume.slice(0,1000)){
        const tid=numeric(t?.id);if(!tid||tracks.size>=1000||tracks.has(tid))continue;
        const m=trackRecord(t,album);if(m.albumId===aid)tracks.set(tid,m);
      }
      result=tracks;
    }
    if(get===json)remember(albumCache,aid,result,result?15*60*1000:60000,16);
    return result;
  })().finally(()=>{if(get===json)albumInflight.delete(aid)});
  if(get===json)albumInflight.set(aid,task);return task;
}
async function fromCoveredAlbum(lib,id,get){
  const albums=coveredAlbumIds(lib);
  const entries=(await Promise.all(albums.map(aid=>albumTracks(aid,get)))).flatMap(m=>m?.has(id)?[m.get(id)]:[]);
  return entries.length===1?entries[0]:null; // ambiguous membership must not choose arbitrary cover
}
async function uploadAlbumArtwork(id,get){
  if(!NUM.test(id))return null;
  const data=await Promise.resolve(get("https://api.music.yandex.net/albums/"+id,1200)).catch(()=>null),a=object(data?.result);
  const cover=a&&numeric(a.id)===id?normalizeYandexCover(a.coverUri):"";
  return cover?{cover,source:"official"}:null;
}
export async function resolveTrack(input,get=json,pageGet=get===json?getTrackPage:async()=>null){
  const {id}=input;if(typeof id!=="string"||!ID.test(id))return null;
  const custom=id.startsWith("u");
  const [lib,initial]=await Promise.all([publicFile(LIB+"custom_tracks.json",get),custom?null:lookupOriginal(id,{budget:2400,get,pageGet,preferLive:true})]);
  let original=initial,meta=publicPreview(lib,null,id,original);
  if(custom&&!meta)return null;
  // Only consult official album listings when no recording relationship
  // is known and no direct track override exists.
  if(!custom&&!publicTrackCover(lib,id)&&!artworkParent(original)){
    const alternate=await fromCoveredAlbum(lib,id,get);
    if(alternate)original={...alternate,...(original||{}),title:original?.title||alternate.title,artist:original?.artist||alternate.artist,cover:original?.cover||alternate.cover,albumId:alternate.albumId};
  }else if(custom&&!meta?.cover){
    const aid=publicUploadAlbum(lib,id);
    if(aid&&!publicAlbumCover(lib,aid))original=await uploadAlbumArtwork(aid,get);
  }
  meta=publicPreview(lib,null,id,original);
  if(!previewComplete(meta)){
    const snapshot=await publicFile(CATALOG,get);
    meta=publicPreview(lib,snapshot,id,original);
  }
  // Old query-bearing shares retain their labeled fallback if no trustworthy
  // public metadata exists; ordinary canonical /t/id links need no hints.
  if(!custom&&input.title&&!previewComplete(meta)){
    const title=meta?.title||input.title,artist=meta?.artist||input.artist,cover=meta?.cover||input.cover||"";
    const usesHint=!meta?.title||(!meta?.artist&&!!input.artist)||(!meta?.cover&&!!input.cover);
    meta={title,artist,cover,source:usesHint?"hint":meta?.source||"official"};
  }
  return meta?{...meta,catalogAvailable:!!lib}:null;
}
export function renderPage(input,meta){
  const custom=input?.id?.startsWith("u");
  const title=meta?.title||(!input?"Некорректная ссылка":custom?"Трек недоступен":"Трек YMM"),artist=meta?.artist||(!input?"Проверьте ссылку.":custom&&!meta?"Этого трека пока нет в публичном каталоге.":"");
  const cover=meta?.cover||"";
  const url=input?new URL(BASE+"/t/"+input.id+(input.card?"/"+input.card:"")):new URL(BASE);
  if(input?.album)url.searchParams.set("album",input.album);
  // Legacy query hints must never advertise an unverified preview as the
  // canonical bare ID. Keep old links working, but isolate their OG URL.
  if(input&&!input.card&&meta?.source==="hint"){for(const k of ["title","artist","cover"])if(input[k])url.searchParams.set(k,input[k])}
  const link=url.href;
  const uri=input?"ymm://track/"+input.id+(input.album?"?album="+input.album:""):"";
  const og='<meta property="og:type" content="website"><meta property="og:url" content="'+E(link)+'"><meta property="og:title" content="'+E(title)+'"><meta property="og:description" content="'+E(artist)+'"><meta name="twitter:card" content="'+(cover?"summary_large_image":"summary")+'"><meta name="twitter:title" content="'+E(title)+'"><meta name="twitter:description" content="'+E(artist)+'">'+(cover?'<meta property="og:image" content="'+E(cover)+'"><meta property="og:image:alt" content="'+E(title)+'"><meta name="twitter:image" content="'+E(cover)+'">'+(meta?.source==="replacement"?'<meta property="og:image:type" content="image/jpeg">':''):"");
  const button=uri&&(!custom||meta)?'<a class="open" id="open-app" href="'+E(uri)+'">Открыть в YMM</a>':"";
  const official=input&&!custom?"https://music.yandex.ru/"+(input.album?"album/"+input.album+"/":"")+"track/"+input.id:"";
  const hint=meta?.source==="replacement"?'Обложка выбрана отправителем для этой ссылки.':meta?.source==="hint"?'Подпись и обложка переданы в ссылке.':button?"Если приложение не открылось, нажмите кнопку ещё раз.":"";
  return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+E(title)+'</title><meta name="description" content="'+E(artist)+'"><meta name="robots" content="noindex, nofollow"><link rel="stylesheet" href="/style.css">'+og+'</head><body><main>'+(cover?'<img src="'+E(cover)+'" alt="" width="400">':'')+'<h1>'+E(title)+'</h1><p>'+E(artist)+'</p>'+button+'<div class="links"><a href="'+INSTALL+'">Скачать YMM</a>'+(official?'<a href="'+E(official)+'">Открыть в Яндекс Музыке</a>':"")+'</div><p class="hint">'+E(hint)+'</p></main>'+(button?'<script defer src="/open.js"></script>':"")+'</body></html>';
}