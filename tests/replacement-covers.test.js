import test from "node:test";
import assert from "node:assert/strict";
import jpeg from "jpeg-js";
import {registerCard,validateCard,readCard,digest} from "../lib/card.js";
import {makeBlobStore,MONTHLY_IMAGE_RECORD_BYTES} from "../lib/blob-store.js";
import {MAX_IMAGE_BYTES,MAX_REQUEST_BYTES,parseCoverImage} from "../lib/cover-image.js";
import {makeHandler} from "../api/register.js";
import {makeImageHandler} from "../api/image.js";
import {parseRequest,renderPage} from "../lib/share.js";
const id="60441406",uid="u1789455513835868",prefix="data:image/jpeg;base64,";
const original={id,title:"Original",artist:"Catalog artist",cover:"https://avatars.yandex.net/get-music-content/1/test/400x400",source:"official"};
const custom={title:"ILD",artist:"CLONNEX",cover:"https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/main/covers/u1789455513835868.png",source:"library"};
const toUri=b=>prefix+b.toString("base64");
function image(r,g,b,w=24,h=20){
 const rgba=Buffer.alloc(w*h*4);
 for(let i=0;i<rgba.length;i+=4){rgba[i]=r;rgba[i+1]=g;rgba[i+2]=b;rgba[i+3]=255}
 return jpeg.encode({data:rgba,width:w,height:h},85).data;
}
const img1=image(255,1,1),img2=image(1,1,255);
const fixture={id,replacement:true,coverImage:toUri(img1)};
function memory(){
 let version=0;const m=new Map();const read=async p=>m.get(p);
 const write=async(p,value,etag)=>{const old=m.get(p);if(old&&(!etag||old.etag!==etag)||!old&&etag)throw Error("CAS");const result={value,etag:String(++version)};m.set(p,result);return result};
 return {store:makeBlobStore({readRecord:read,writeRecord:write}),m,read,write}
}
function fakeCall(handler,req){
 return new Promise((resolve,reject)=>{
  const headers={};let status=0;
  const res={setHeader:(k,v)=>headers[k.toLowerCase()]=v,status(n){status=n;return this},send(v){resolve({status,body:v,headers});return this},end(){resolve({status,body:null,headers});return this}};
  Promise.resolve(handler({...req,headers:req.headers||{},query:req.query||{}},res)).catch(reject)
 })
}
function handlerFor(store,opts){return makeHandler({store,limiter:()=>true,register:(...args)=>registerCard(...args,opts)})}
function post(handler,body){return fakeCall(handler,{method:"POST",headers:{"content-type":"application/json"},body})}
test("strict JPEG validation: decoder, dimensions, metadata, trailing data and payload cap",()=>{
 assert.equal(parseCoverImage(toUri(img1)).width,24);assert.equal(parseCoverImage(toUri(img1)).height,20);
 assert.deepEqual(parseCoverImage(toUri(img2)).bytes,img2);
 const app1=Buffer.from([0xff,0xe1,0x00,0x08,0x45,0x78,0x69,0x66,0,0]);
 const withExif=Buffer.concat([img1.subarray(0,2),app1,img1.subarray(2)]);
 const comment=Buffer.from([0xff,0xfe,0,5,0x61,0x62,0x63]);
 const withComment=Buffer.concat([img1.subarray(0,2),comment,img1.subarray(2)]);
 const fake=Buffer.concat([Buffer.from([0xff,0xd8]),Buffer.from("not jpeg"),Buffer.from([0xff,0xd9])]);
 const malformed=Buffer.from(img1);const sof=malformed.indexOf(Buffer.from([0xff,0xc0]));malformed[sof+11]=0; // invalid component sampling factor, decoder rejects
 for(const value of [toUri(withExif),toUri(withComment),toUri(fake),toUri(malformed),toUri(Buffer.concat([img1,Buffer.from("tail")])),toUri(img1.subarray(0,img1.length-2)),toUri(image(2,3,4,513,10)),toUri(Buffer.alloc(MAX_IMAGE_BYTES+1)),toUri(img1).replace(/=$/,""),"data:image/png;base64,AAAA","https://evil.example/cover.jpg","data:image/svg+xml;base64,PHN2Zz4="]){
   if(value!==toUri(img1))assert.equal(parseCoverImage(value),null,value.slice(0,100));
 }
 assert.equal(validateCard({...fixture,cover:"https://evil.example/"}),null);
 assert.equal(validateCard({...fixture,token:"secret"}),null);
 assert.equal(validateCard({...fixture,id:"private"}),null);
 assert.equal(validateCard({...fixture,title:"Private title"}),null);
});
test("different replacement bytes produce independent immutable variants even when public original exists",async()=>{
 const {store,m}=memory();const handler=handlerFor(store,{lookup:async()=>original});
 const a=await post(handler,fixture),b=await post(handler,{...fixture,coverImage:toUri(img2)});
 assert.equal(a.status,200);assert.equal(b.status,200);
 const A=JSON.parse(a.body),B=JSON.parse(b.body);assert.notEqual(A.url,B.url);assert.equal(A.replacement,true);
 assert.match(A.url,/\/t\/60441406\/[A-Za-z0-9_-]{12}$/);
 const key=A.url.split("/").at(-1),keyB=B.url.split("/").at(-1);
 const first=await readCard(store,id,key),second=await readCard(store,id,keyB);
 assert.equal(first.title,original.title);assert.equal(first.source,"replacement");
 const h1=renderPage(parseRequest(new URL(A.url).pathname),first),h2=renderPage(parseRequest(new URL(B.url).pathname),second);
 assert.ok(h1.includes('property="og:image" content="https://ymm-share.vercel.app/image/'+id+'/'+key+'.jpg"'));
 assert.ok(h2.includes('property="og:image" content="https://ymm-share.vercel.app/image/'+id+'/'+keyB+'.jpg"'));
 assert.ok(h1.includes('property="og:image:type" content="image/jpeg"'));assert.ok(h1.includes('href="ymm://track/'+id+'"'));
 assert.ok(!h1.includes(prefix));assert.ok(!h1.includes(original.cover));assert.ok(!h1.includes(keyB));
 assert.equal((await readCard(store,id,key)).coverImage,toUri(img1));
 const before=JSON.stringify([...m]);assert.deepEqual(JSON.parse((await post(handler,fixture)).body),A);assert.equal(JSON.stringify([...m]),before);
 const canon=await registerCard({id,title:"Original",artist:"Catalog artist",cover:original.cover},store,{lookup:async()=>original});assert.equal(canon.url,"https://ymm-share.vercel.app/t/"+id);
 assert.equal(JSON.stringify([...m]),before);
});
test("real variant image endpoint sends only exact immutable image/jpeg bytes, validates keys and methods",async()=>{
 const {store}=memory();const result=await registerCard(fixture,store,{lookup:async()=>original}),key=result.url.split("/").at(-1);
 const handler=makeImageHandler({store}),path="/image/"+id+"/"+key+".jpg";
 const get=await fakeCall(handler,{method:"GET",url:path});assert.equal(get.status,200);assert.deepEqual(get.body,img1);
 assert.equal(get.headers["content-type"],"image/jpeg");assert.equal(get.headers["x-content-type-options"],"nosniff");
 assert.equal(get.headers["content-length"],img1.length);assert.match(get.headers["cache-control"],/immutable/);
 const head=await fakeCall(handler,{method:"HEAD",url:path});assert.equal(head.status,200);assert.equal(head.body,null);
 const rewritten=await fakeCall(handler,{method:"GET",url:"/api/image",query:{id,card:key}});assert.deepEqual(rewritten.body,img1);
 for(const url of ["/image/"+uid+"/"+key+".jpg","/image/"+id+"/bad.jpg","/image/../"+key+".jpg","/api/image?id="+id+"&id="+id+"&card="+key]){
  const missing=await fakeCall(handler,{method:"GET",url});assert.ok([400,404].includes(missing.status));assert.equal(missing.headers["cache-control"],"no-store");
 }
 assert.equal((await fakeCall(handler,{method:"POST",url:path})).status,405);
});
test("public custom variant without metadata hints succeeds; unlisted private custom refused",async()=>{
 const {store,m}=memory();const handler=handlerFor(store,{lookupCustom:async chosen=>chosen===uid?custom:null,lookup:async()=>null});
 const body={id:uid,replacement:true,coverImage:toUri(img2)},res=await post(handler,body);assert.equal(res.status,200);
 const result=JSON.parse(res.body),key=result.url.split("/").at(-1);assert.match(result.url,/\/t\/u1789455513835868\/[A-Za-z0-9_-]{12}$/);
 const input=parseRequest(new URL(result.url).pathname),meta=await readCard(store,uid,key);
 assert.equal(meta.title,custom.title);assert.equal(meta.artist,custom.artist);
 const html=renderPage(input,meta);assert.ok(html.includes('href="ymm://track/'+uid+'"'));assert.ok(!html.includes("music.yandex.ru"));assert.ok(html.includes('/image/'+uid+'/'+key+'.jpg'));
 const before=JSON.stringify([...m]);assert.equal((await post(handler,{...body,id:"u9999999"})).status,422);assert.equal(JSON.stringify([...m]),before);
});
test("numeric no catalog metadata refuses absent hints, permits safe submitted public hints; oversize quota fails closed",async()=>{
 const {store,m}=memory();const h=handlerFor(store,{lookup:async()=>null});
 assert.equal((await post(h,fixture)).status,422);assert.equal(m.size,0);
 const body={...fixture,title:"Canonical title",artist:"Canonical artist"};
 assert.equal((await post(h,body)).status,200);
 const tooLarge=await fakeCall(h,{method:"POST",headers:{"content-type":"application/json","content-length":String(MAX_REQUEST_BYTES+1)},body});
 assert.equal(tooLarge.status,413);
 const quota=[...m.keys()].find(k=>k.startsWith("quota/")),entry=m.get(quota);
 assert.ok(entry.value.imageBytes>0);
 m.set(quota,{etag:entry.etag,value:{...entry.value,imageBytes:MONTHLY_IMAGE_RECORD_BYTES}});
 const refusal=await post(h,{...body,coverImage:toUri(img2)});assert.equal(refusal.status,429);
 const prior=await post(h,body);assert.equal(prior.status,200);
});

test("raw HTTP TelegramBot crawl: replacement and canonical track OG, JPEG download, old link unchanged",async()=>{
 const {createServer}=await import("node:http");
 const {makeTrackHandler}=await import("../api/track.js");
 const {store}=memory();
 const registerHandler=handlerFor(store,{lookup:async()=>original,lookupCustom:async()=>custom});
 const trackHandler=makeTrackHandler({store,resolve:async input=>input.id===id?original:input.id===uid?custom:null,probe:async()=>true});
 const imageHandler=makeImageHandler({store});
 const server=createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  req.body=Buffer.concat(chunks).toString();req.query={};
  res.status=n=>{res.statusCode=n;return res};
  res.send=value=>res.end(value);
  let fn=req.url.startsWith("/api/register")?registerHandler:req.url.startsWith("/image/")?imageHandler:trackHandler;
  try{await fn(req,res)}catch{res.statusCode=500;res.end()}
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const base="http://127.0.0.1:"+server.address().port;
 const crawled=async path=>fetch(base+path,{headers:{"user-agent":"TelegramBot (like TwitterBot)"}});
 try{
  const variants=[];
  for(const body of [fixture,{...fixture,coverImage:toUri(img2)},{id:uid,replacement:true,coverImage:toUri(img1)}]){
   const res=await fetch(base+"/api/register",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
   assert.equal(res.status,200);variants.push(await res.json())
  }
  for(const [i,variant] of variants.entries()){
   const page=await crawled(new URL(variant.url).pathname),raw=await page.text();
   assert.equal(page.status,200);assert.ok(raw.includes('og:title'));assert.ok(raw.includes('og:description'));
   const url=raw.match(/property="og:image" content="([^"]+)"/)[1];
   const imageRes=await crawled(new URL(url).pathname);assert.equal(imageRes.status,200);
   assert.equal(imageRes.headers.get("content-type"),"image/jpeg");
   assert.deepEqual(Buffer.from(await imageRes.arrayBuffer()),i===1?img2:img1)
  }
  for(const [track,cover] of [[id,original.cover],[uid,custom.cover]]){
   const canonical=await crawled("/t/"+track),raw=await canonical.text();
   assert.equal(canonical.status,200);assert.ok(raw.includes('property="og:image" content="'+cover+'"'));assert.ok(!raw.includes("/image/"));
  }
  const gone=await crawled("/t/"+id+"/aaaaaaaaaaaa");assert.equal(gone.status,404);
 }finally{await new Promise(resolve=>server.close(resolve))}
});
