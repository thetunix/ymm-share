import {registerCard,validateCard,makeLimiter} from "../lib/card.js";
import {blobStore} from "../lib/blob-store.js";
import {MAX_REQUEST_BYTES} from "../lib/cover-image.js";
const limit=makeLimiter();
export function makeHandler({store=blobStore,limiter=limit,register=registerCard}={}){
  return async function handler(req,res){
    res.setHeader("Access-Control-Allow-Origin","*");res.setHeader("Access-Control-Allow-Methods","POST, OPTIONS");res.setHeader("Access-Control-Allow-Headers","Content-Type");res.setHeader("Access-Control-Max-Age","600");res.setHeader("Cache-Control","no-store");res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("X-Content-Type-Options","nosniff");
    if(req.method==="OPTIONS"){res.status(204).end();return}
    const send=(status,body)=>res.status(status).send(JSON.stringify(body));
    if(req.method!=="POST"){send(405,{error:"method"});return}
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"]||"")){send(415,{error:"type"});return}
    const length=Number(req.headers["content-length"]||0);if(!Number.isFinite(length)||length>MAX_REQUEST_BYTES){send(413,{error:"size"});return}
    // Vercel overwrites x-vercel-forwarded-for; never rely on user x-forwarded-for.
    // No persistent IP records, account identifiers, auth tokens or cookies.
    const ip=String(req.headers["x-vercel-forwarded-for"]||"unknown").split(",")[0].trim();
    if(!limiter(ip)){res.setHeader("Retry-After","60");send(429,{error:"rate_limit"});return}
    let body;
    try{body=typeof req.body==="string"?JSON.parse(req.body):req.body;if(Buffer.byteLength(JSON.stringify(body||null))>MAX_REQUEST_BYTES){send(413,{error:"size"});return}}catch{send(400,{error:"json"});return}
    const card=validateCard(body);if(!card){send(400,{error:"invalid_card"});return}
    try{send(200,await register(card,store));}
    catch(e){const status=[400,413,422,429].includes(e?.status)?e.status:503;if(status===429)res.setHeader("Retry-After","3600");send(status,{error:status===429?"card_quota":status===422?"metadata_unavailable":status===413?"size":status===400?"invalid_card":"storage_unavailable"})}
  }
}
export default makeHandler();