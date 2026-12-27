import test from "node:test";
import assert from "node:assert/strict";
import {registerCard,validateCard,digest,readCard,makeLimiter} from "../lib/card.js";
import {makeBlobStore} from "../lib/blob-store.js";
import {makeHandler} from "../api/register.js";
import {parseRequest,renderPage} from "../lib/share.js";
const original={id:"157428962",title:"СКИНЬ НОЖКИ",artist:"SQWOZ BAB, Satyr",cover:"https://avatars.yandex.net/get-music-content/17770778/df918c7f.a.44609282-2/m1000x1000"};
const fixture={id:"9876543210",title:"Fixture <script> & hello",artist:"Fixture \"Artist\"",cover:"https://avatars.yandex.net/get-music-content/1/test/400x400"};
function memory(){
 let version=0;const m=new Map();
 const read=async p=>m.get(p);
 const write=async(p,value,etag)=>{
   const old=m.get(p);if(old&&(!etag||old.etag!==etag)||!old&&etag)throw Error("CAS");
   const result={value,etag:String(++version)};m.set(p,result);return result;
 };
 return {store:makeBlobStore({readRecord:read,writeRecord:write}),m,read,write}
}
test("strict input, no private paths, URLs, credentials or arbitrary fields",()=>{
 for(const bad of [{...fixture,id:"u123"},{...fixture,cover:"blob:secret"},{...fixture,cover:"https://evil.example/x"},{...fixture,cover:"https://avatars.yandex.net/get-music-content/1/test/400x400?token=x"},{...fixture,token:"secret"},{...fixture,title:"a\u0000b"},{...fixture,title:"x".repeat(181)}])assert.equal(validateCard(bad),null);
 assert.deepEqual(validateCard(original),original);
});
test("immutable verified ID or short content-addressed hint for arbitrary tracks",async()=>{
 const {store,m}=memory();const lookup=async()=>null;
 const x=await registerCard(original,store,{lookup});
 assert.match(x.url,/\/t\/157428962\/[A-Za-z0-9_-]{12}$/);assert.equal(x.verified,false);assert.equal(x.url.includes("?"),false);
 const key=x.url.split("/").at(-1);assert.equal(key,digest(original));
 const found=await readCard(store,original.id,key);assert.equal(found.title,original.title);assert.equal(found.cover,original.cover);
 const altered=await registerCard({...original,title:"spoof"},store,{lookup});assert.notEqual(x.url,altered.url);

 assert.equal((await readCard(store,original.id,key)).title,original.title);
 assert.equal(await readCard(store,"123",key),null);
 const before=m.size;assert.deepEqual(await registerCard(original,store,{lookup}),x);assert.equal(m.size,before);
 const i=parseRequest(new URL(x.url).pathname+"?title=spoof&cover=https://evil.example");
 assert.equal(i.card,key);assert.equal(i.title,"");assert.equal(i.cover,"");
 const html=renderPage(i,found);assert.ok(html.includes('property="og:title" content="СКИНЬ НОЖКИ"'));assert.ok(html.includes('property="og:description" content="SQWOZ BAB, Satyr"'));assert.ok(html.includes('property="og:image" content="'+original.cover+'"'));assert.ok(html.includes('property="og:url" content="'+x.url+'"'));assert.ok(html.includes('href="ymm://track/157428962"'));
});
test("server authority produces canonical ID without spending write budget",async()=>{
 const {store}=memory();const x=await registerCard({...original,title:"spoof"},store,{lookup:async()=>({...original,source:"official"})});
 assert.deepEqual(x,{url:"https://ymm-share.vercel.app/t/157428962",verified:true});assert.equal((await store.read("verified/157428962.json")),undefined);
 const dup=await registerCard({...original,title:"different"},store,{lookup:async()=>({...original,source:"official"})});assert.deepEqual(dup,x);
});
test("shared CAS quota across concurrent calls, day/month rollover",async()=>{
 const {store,m}=memory();const now=new Date("2026-12-27T00:00:00Z");
 let successes=0;
 for(let i=0;i<40;i++){if(await store.reserve(now))successes++;}
 assert.equal(successes,35);assert.equal(await store.reserve(new Date("2026-12-28T00:00:00Z")),true);
 const month="quota/2026-12.json";m.set(month,{value:{month:"2026-12",day:"2026-12-28",daily:0,count:700},etag:"manual"});
 assert.equal(await store.reserve(new Date("2026-12-28T00:00:00Z")),false);
 assert.equal(await store.reserve(new Date("2027-01-01T00:00:00Z")),true);
 const another=memory();const calls=await Promise.allSettled(Array.from({length:5},()=>another.store.reserve(now)));
 const n=calls.filter(x=>x.status==="fulfilled"&&x.value===true).length;
 assert.equal(another.m.get(month).value.count,n);assert.ok(n<=5&&n>=1);
});
test("request rate limiter cannot be reset within window by many fake keys",()=>{
 const l=makeLimiter({max:2,maxKeys:2,windowMs:1000});assert.equal(l("one",0),true);assert.equal(l("one",0),true);assert.equal(l("one",0),false);
 assert.equal(l("two",0),true);assert.equal(l("three",0),false);assert.equal(l("one",1001),true);
});
test("real POST handler validates body, CORS, refusal, and return preview URL",async()=>{
 const {store}=memory();const handler=makeHandler({store,limiter:()=>true,register:(...args)=>registerCard(...args,{lookup:async()=>null})});
 const call=async(req)=>{let headers={},status=0,body="";const res={setHeader:(k,v)=>headers[k]=v,status(n){status=n;return this},send(v){body=v;return this},end(){return this}};await handler(req,res);return {status,body,headers}};
 const post=body=>call({method:"POST",headers:{"content-type":"application/json"},body});
 assert.equal((await call({method:"GET",headers:{}})).status,405);assert.equal((await call({method:"OPTIONS",headers:{}})).status,204);
 assert.equal((await post({...fixture,token:"x"})).status,400);
 const res=await post(fixture);assert.equal(res.status,200);assert.equal(res.headers["Access-Control-Allow-Origin"],"*");assert.equal(res.headers["Cache-Control"],"no-store");
 const path=new URL(JSON.parse(res.body).url).pathname;const input=parseRequest(path),meta=await readCard(store,input.id,input.card);
 const html=renderPage(input,meta);assert.ok(html.includes("&lt;script&gt;"));assert.ok(!html.includes("<script> & hello"));assert.ok(html.includes("&quot;Artist&quot;"));
});