import {readCard,CARD_KEY} from "../lib/card.js";
import {blobStore} from "../lib/blob-store.js";
import {parseCoverImage} from "../lib/cover-image.js";

const ID=/^u?[1-9][0-9]{0,19}$/;
export function makeImageHandler({store=blobStore}={}){
  return async function handler(req,res){
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Content-Security-Policy","default-src 'none'; sandbox");
    res.setHeader("Referrer-Policy","no-referrer");
    const miss=status=>{res.setHeader("Cache-Control","no-store");res.status(status).end()};
    if(req.method!=="GET"&&req.method!=="HEAD"){miss(405);return}
    let id,key;
    try{
      const url=new URL(req.url,"https://ymm-share.vercel.app");
      const path=/^\/image\/([^/]+)\/([^/]+)\.jpg$/.exec(url.pathname);
      const q=field=>{const values=url.searchParams.getAll(field);if(values.length>1)throw Error("duplicate");const v=values[0]??req.query?.[field];return typeof v==="string"?v:""};
      id=path?.[1]??q("id");key=path?.[2]??q("card");
    }catch{miss(400);return}
    if(!ID.test(id)||!CARD_KEY.test(key)){miss(404);return}
    let record;
    try{record=await readCard(store,id,key)}catch{miss(503);return}
    if(!record?.replacement){miss(404);return}
    const image=parseCoverImage(record.coverImage);if(!image){miss(404);return}
    res.setHeader("Content-Type","image/jpeg");
    res.setHeader("Content-Length",image.bytes.length);
    res.setHeader("Cache-Control","public, max-age=31536000, immutable");
    if(req.method==="HEAD"){res.status(200).end();return}
    res.status(200).send(image.bytes);
  };
}
export default makeImageHandler();
