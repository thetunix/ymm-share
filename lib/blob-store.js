import {get,put} from "@vercel/blob";
import {MAX_RECORD_BYTES} from "./cover-image.js";
const OPTIONS={access:"private"};
// Free Hobby hard cap: 2,000 advanced operations/month; each new card reserves
// a durable counter slot and then writes one record. Limit 700 reservations/month,
// 35/day to leave headroom for races and setup. No automatic billing upgrade.
const DAILY=35, MONTHLY=700;
export const MONTHLY_IMAGE_RECORD_BYTES=24*1024*1024;
const quotaKey=now=>"quota/"+now.toISOString().slice(0,7)+".json";
function validCount(v,month){
  return v&&typeof v==="object"&&v.month===month&&typeof v.day==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v.day)&&Number.isSafeInteger(v.count)&&v.count>=0&&Number.isSafeInteger(v.daily)&&v.daily>=0&&(v.imageBytes===undefined||Number.isSafeInteger(v.imageBytes)&&v.imageBytes>=0&&v.imageBytes<=MONTHLY_IMAGE_RECORD_BYTES);
}
async function read(path,{fresh=false}={}){
  const r=await get(path,{...OPTIONS,useCache:!fresh,abortSignal:AbortSignal.timeout(1800)});
  if(!r)return null;
  if(r.statusCode!==200||!r.stream||r.blob.size>MAX_RECORD_BYTES)throw Error("bad_record");
  const body=await new Response(r.stream).text();if(Buffer.byteLength(body)>MAX_RECORD_BYTES)throw Error("bad_record");
  return {value:JSON.parse(body),etag:r.blob.etag};
}
async function write(path,value,oldEtag){
  const body=JSON.stringify(value);if(Buffer.byteLength(body)>MAX_RECORD_BYTES)throw Error("record_size");
  return put(path,body,{...OPTIONS,contentType:"application/json",addRandomSuffix:false,allowOverwrite:!!oldEtag,...(oldEtag?{ifMatch:oldEtag}:{}),cacheControlMaxAge:60,abortSignal:AbortSignal.timeout(2200)});
}
export function makeBlobStore({readRecord=read,writeRecord=write}={}){
  return {
    read:readRecord,
    insert:(path,value)=>writeRecord(path,value),
    async reserve(now,imageBytes=0){
      if(!Number.isSafeInteger(imageBytes)||imageBytes<0||imageBytes>MAX_RECORD_BYTES)return false;
      const iso=now.toISOString(),month=iso.slice(0,7),day=iso.slice(0,10),path=quotaKey(now);
      for(let attempt=0;attempt<3;attempt++){
        const old=await readRecord(path,{fresh:true});let state=old?.value;
        if(!state)state={month,day,daily:0,count:0};
        else if(!validCount(state,month)||!old.etag)throw Error("invalid_quota_counter");
        const daily=state.day===day?state.daily:0;if(state.count>=MONTHLY||daily>=DAILY||(state.imageBytes||0)+imageBytes>MONTHLY_IMAGE_RECORD_BYTES)return false;
        try{await writeRecord(path,{month,day,daily:daily+1,count:state.count+1,...((state.imageBytes||imageBytes)?{imageBytes:(state.imageBytes||0)+imageBytes}:{})},old?.etag);return true;}
        catch(e){if(attempt===2)throw e;/* re-read CAS conflict or fail closed */}
      }
      return false;
    }
  };
}
export const blobStore=makeBlobStore();