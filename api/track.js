import {parseRequest,resolveTrack,renderPage} from "../lib/share.js";
const csp="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https://avatars.yandex.net https://avatars.mds.yandex.net https://raw.githubusercontent.com https://thetunix.github.io; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
export default async function handler(req,res) {
  res.setHeader("Content-Type","text/html; charset=utf-8");res.setHeader("Content-Security-Policy",csp);res.setHeader("Referrer-Policy","no-referrer");res.setHeader("X-Content-Type-Options","nosniff");
  if(req.method!=="GET"&&req.method!=="HEAD"){res.status(405).end();return}
  let input;
  try { input=parseRequest(req.url,req.query) } catch { res.status(400).send(renderPage(null,null));return }
  if(!input){res.status(400).send(renderPage(null,null));return}
  let metadata=null;
  try{metadata=await resolveTrack(input)}catch{}
  const unknownCustom=input.id.startsWith("u")&&!metadata;
  const status=unknownCustom?404:200;
  res.setHeader("Cache-Control",metadata?"public, max-age=120, s-maxage=600, stale-while-revalidate=1200":"public,max-age=60,s-maxage=60");
  res.status(status).send(renderPage(input,metadata));
}