import {createHash} from "node:crypto";
import {normalizeYandexCover,lookupOriginal} from "./share.js";

export const CARD_KEY=/^[A-Za-z0-9_-]{12}$/;
const ID=/^[1-9][0-9]{0,19}$/;
const BASE="https://ymm-share.vercel.app";
const text=v=>typeof v==="string"&&v.length<=360&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(v)&&Array.from(v.trim()).length<=180?v.trim():"";
export function validateCard(value){
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).some(k=>!["id","title","artist","cover"].includes(k)))return null;
  const {id}=value; if(typeof id!=="string"||!ID.test(id))return null;
  const title=text(value.title),artist=text(value.artist);
  const cover=normalizeYandexCover(value.cover);
  if(!title||!artist||!cover)return null;
  return {id,title,artist,cover};
}
export function digest(card){return createHash("sha256").update(JSON.stringify(card)).digest("base64url").slice(0,12);}
export function cardPath(id,key){return ID.test(id)&&CARD_KEY.test(key)?'cards/'+id+'/'+key+'.json':null}
export async function readCard(store,id,key){
  const path=cardPath(id,key);if(!path)return null;
  const card=validateCard((await store.read(path))?.value);
  return card&&card.id===id&&digest(card)===key?{...card,source:"hint"}:null;
}
// Only the authoritative provider can produce the ID-only namespace.
// Unverified, client-provided catalog snapshots are immutable and content-addressed.
export async function registerCard(card,store,{lookup=lookupOriginal,now=()=>new Date()}={}){
  const valid=validateCard(card);if(!valid)throw Object.assign(Error("invalid_card"),{status:400});
  const key=digest(valid),path=cardPath(valid.id,key);
  const original=await lookup(valid.id,{budget:1200});
  const authoritative=original?.source==="official"?validateCard({id:valid.id,title:original.title,artist:original.artist,cover:original.cover}):null;
  // Verified live metadata produces a bare canonical URL, no storage write/quota.
  // Existing official snapshots and live lookups keep serving the canonical route.
  if(authoritative)return {url:BASE+"/t/"+valid.id,verified:true};
  const existing=await readCard(store,valid.id,key).catch(()=>null);
  if(existing)return {url:BASE+"/t/"+valid.id+"/"+key,verified:false};
  const destination=BASE+"/t/"+valid.id+"/"+key;
  // Reserve one durable, atomic budget slot before any new insert, even if requests
  // race across instances. Failed writes consume a slot (safe conservative cap).
  if(!await store.reserve(now()))throw Object.assign(Error("card_quota"),{status:429});
  try {await store.insert(path,valid);}
  catch(err){
    const raced=await readCard(store,valid.id,key);
    if(!raced)throw err;
  }
  return {url:destination,verified:false};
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