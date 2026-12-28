import {parseRequest,resolveTrack,renderPage,probeTrack} from "../lib/share.js";
import {readCard} from "../lib/card.js";
import {blobStore} from "../lib/blob-store.js";
const csp="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https://avatars.yandex.net https://avatars.mds.yandex.net https://raw.githubusercontent.com https://thetunix.github.io; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
export function makeTrackHandler({store=blobStore,resolve=resolveTrack,probe=probeTrack}={}){
 return async function handler(req,res) {
  res.setHeader("Content-Type","text/html; charset=utf-8");res.setHeader("Content-Security-Policy",csp);res.setHeader("Referrer-Policy","no-referrer");res.setHeader("X-Content-Type-Options","nosniff");
  if(req.method!=="GET"&&req.method!=="HEAD"){res.status(405).end();return}
  const rawUrl=new URL(req.url,"https://ymm-share.vercel.app");
  if(rawUrl.pathname==="/api/lookup"||rawUrl.searchParams.get("probe")==="1"||req.query?.probe==="1"){
    const ids=rawUrl.searchParams.getAll("id");const id=ids.length===1?ids[0]:ids.length===0&&typeof req.query?.id==="string"?req.query.id:"";
    res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Access-Control-Allow-Origin","*");res.setHeader("Vary","Origin");
    if(!/^u?[1-9][0-9]{0,19}$/.test(id)){res.setHeader("Cache-Control","no-store");res.status(400).send(JSON.stringify({id:"",complete:false}));return}
    let complete=false;try{if(id.startsWith("u")){const m=await resolve({id});complete=!!(m?.title&&m?.artist);}else complete=await probe(id)}catch{}
    res.setHeader("Cache-Control",complete?"public,max-age=60,s-maxage=300":"public,max-age=0,s-maxage=10");res.status(200).send(JSON.stringify({id,complete}));return
  }
  let input;
  try { input=parseRequest(req.url,req.query) } catch { res.status(400).send(renderPage(null,null));return }
  if(!input){res.status(400).send(renderPage(null,null));return}
  let metadata=null,cardReadFailed=false;
  try{if(input.card){metadata=await readCard(store,input.id,input.card)}else{metadata=await resolve(input);}}catch{cardReadFailed=!!input.card}
  const unknownCustom=input.id.startsWith("u")&&!metadata;
  const status=cardReadFailed?503:unknownCustom||input.card&&!metadata?404:200;
  const reliable=metadata&&(input.id.startsWith("u")||metadata.source==="hint"||metadata.source==="replacement"||(metadata.source==="official"&&metadata.title&&metadata.artist&&metadata.cover));
  res.setHeader("Cache-Control",cardReadFailed?"no-store":reliable?"public,max-age=120,s-maxage=600,stale-while-revalidate=1200":"public,max-age=0,s-maxage=10");
  res.status(status).send(renderPage(input,metadata));
}
}
export default makeTrackHandler();
