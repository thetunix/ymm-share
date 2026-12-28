import {createHash} from "node:crypto";
import {normalizeYandexCover,lookupOriginal,resolveTrack} from "./share.js";
import {parseCoverImage,MAX_RECORD_BYTES} from "./cover-image.js";

export const CARD_KEY=/^[A-Za-z0-9_-]{12}$/;
const ID=/^[1-9][0-9]{0,19}$/;
const PUBLIC_ID=/^u?[1-9][0-9]{0,19}$/;
const BASE="https://ymm-share.vercel.app";
const text=v=>typeof v==="string"&&v.length<=360&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(v)&&Array.from(v.trim()).length<=180?v.trim():"";
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
export function validateCard(value){
  if(!value||typeof value!=="object"||Array.isArray(value))return null;
  const {id}=value; if(typeof id!=="string"||!PUBLIC_ID.test(id))return null;
  const title=text(value.title),artist=text(value.artist);
  if(value.replacement===true){
    if(Object.keys(value).some(k=>!["id","title","artist","replacement","coverImage"].includes(k)))return null;
    if(own(value,"title")||own(value,"artist")){if(!title||!artist)return null}
    const image=parseCoverImage(value.coverImage);if(!image)return null;
    return {id,...(title&&artist?{title,artist}:{}),replacement:true,coverImage:image.value};
  }
  if(!ID.test(id)||Object.keys(value).some(k=>!["id","title","artist","cover"].includes(k)))return null;
  const cover=normalizeYandexCover(value.cover);
  if(!title||!artist||!cover)return null;
  return {id,title,artist,cover};
}
export function digest(card){return createHash("sha256").update(JSON.stringify(card)).digest("base64url").slice(0,12);}
export function cardPath(id,key){return PUBLIC_ID.test(id)&&CARD_KEY.test(key)?'cards/'+id+'/'+key+'.json':null}
export function imageUrl(id,key){return BASE+"/image/"+id+"/"+key+".jpg"}
export async function readCard(store,id,key){
  const path=cardPath(id,key);if(!path)return null;
  const card=validateCard((await store.read(path))?.value);
  if(!card||card.id!==id||digest(card)!==key||!card.title||!card.artist)return null;
  return card.replacement?{...card,cover:imageUrl(id,key),source:"replacement"}:{...card,source:"hint"};
}
// Canonical routes are unchanged. Replacement cards never modify the
// canonical namespace, even on a successful authoritative provider lookup.
export async function registerCard(card,store,{lookup=lookupOriginal,lookupCustom=id=>resolveTrack({id}),now=()=>new Date()}={}){
  let valid=validateCard(card);if(!valid)throw Object.assign(Error("invalid_card"),{status:400});
  if(valid.replacement){
    const custom=valid.id.startsWith("u");
    const original=custom?await lookupCustom(valid.id):await lookup(valid.id,{budget:1200});
    // Custom IDs must exist in the public shared catalogue; never publish
    // a local-only title or a private upload. For official numeric tracks,
    // use public sender title/artist only when original lookup is unavailable.
    if(custom&&(!original||original.source!=="library"))throw Object.assign(Error("unknown_track"),{status:422});
    const trusted=custom?original:original?.source==="official"?original:null;
    const title=text(trusted?.title)||(!custom?valid.title:"");
    const artist=text(trusted?.artist)||(!custom?valid.artist:"");
    if(!title||!artist)throw Object.assign(Error("metadata_unavailable"),{status:422});
    valid={id:valid.id,title,artist,replacement:true,coverImage:valid.coverImage};
  }else{
    const original=await lookup(valid.id,{budget:1200});
    const authoritative=original?.source==="official"?validateCard({id:valid.id,title:original.title,artist:original.artist,cover:original.cover}):null;
    // Verified live metadata produces a bare canonical URL, no storage write/quota.
    if(authoritative)return {url:BASE+"/t/"+valid.id,verified:true};
  }
  const key=digest(valid),path=cardPath(valid.id,key);
  const existing=await readCard(store,valid.id,key).catch(()=>null);
  const destination=BASE+"/t/"+valid.id+"/"+key;
  const result={url:destination,verified:false,...(valid.replacement?{replacement:true}:{})};
  if(existing)return result;
  const bytes=Buffer.byteLength(JSON.stringify(valid));
  if(bytes>MAX_RECORD_BYTES)throw Object.assign(Error("card_size"),{status:413});
  // Reserve one durable, atomic budget slot before any new insert, even if requests
  // race across instances. Failed writes consume a slot (safe conservative cap).
  if(!await store.reserve(now(),valid.replacement?bytes:0))throw Object.assign(Error("card_quota"),{status:429});
  try {await store.insert(path,valid);}
  catch(err){
    const raced=await readCard(store,valid.id,key);
    if(!raced)throw err;
  }
  return result;
}
export function makeLimiter({max=8,windowMs=60000,maxKeys=512}={}){
  const map=new Map();
  return (key,now=Date.now())=>{
    if(typeof key!=="string"||key.length>100)key="unknown";
    for(const [k,v] of map)if(v.until<=now)map.delete(k);
    let entry=map.get(key);if(!entry){if(map.size>=maxKeys)return false;entry={count:0,until:now+windowMs};map.set(key,entry)}
    if(entry.count>=max)return false;entry.count++;return true;
  };
}
