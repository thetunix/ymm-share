import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {makeTrackHandler} from "../api/track.js";
import {resolveTrack,parseRequest,renderPage,parseOfficialHead,previewComplete} from "../lib/share.js";
import {publicPreview,artworkParent,publicAlbumCover,publicTrackCover} from "../lib/library-preview.js";
import originalSnapshot from "../lib/original-snapshot.json" with {type:"json"};
const BASE="https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/main/";
// Real metadata records independently read from public custom_tracks.json.
// Fixtures are tests only; production fetches the complete live manifest.
const catalog={
 tracks:{
  "91340238":{title:"Дом Периньон",artist:"Пошлая Молли, Элджей",enabled:true},
  "76711318":{title:"Анапа",artist:"Lida, DK",enabled:true},
  "76711323":{title:"Слёзки",artist:"Lida",enabled:true},
  "60441406":{title:"Gang Bang",artist:"Lida",enabled:true},
  "u1789455513835868":{title:"ILD",artist:"CLONNEX",enabled:true},
 },
 renames:{"60441412":"Коля, Коля","103844892":"недоволен","u1789455513835868":"ILD"},
 covers:{"91340238":".png","u1789455513835868":".png"},
 albumCovers:{"13554341":".png","44899057":".jpg"},
 albumCoverVersions:{"13554341":1797805775455,"44899057":1797806938940},
 trackMetadata:{"103844892":{artists:[{id:"10065389",name:"Scally Milano"}]}},
 artistRenames:{"7883696":"Heroinwater","21029804":"LIL NAKUR","22838503":"GORILLA GLUE"},
 uploads:{"u1789455513835868":{title:"ILD",artistName:"CLONNEX",artists:[{id:"5801720",name:"CLONNEX"}]}}
};
const validProvider=id=>{
 const r=originalSnapshot[id];return r?{title:r.title,artist:r.artist,cover:r.cover,source:"official"}:null;
};
const get=async url=>url.endsWith("custom_tracks.json")?catalog:null;
const resolve=id=>resolveTrack({id},get,async tid=>validProvider(tid));
const resultCover=meta=>meta.cover;
test("real examples: ID-only shared direct and album covers, renamed title, credit override, original and custom",async()=>{
 const expected={
  "91340238":["Дом Периньон","Пошлая Молли, Элджей",BASE+"covers/91340238.png"],
  "76711318":["Анапа","DK, Lida",BASE+"covers/albums/13554341.png?v=1797805775455"],
  "76711323":["Слёзки","Lida",BASE+"covers/albums/13554341.png?v=1797805775455"],
  "60441412":["Коля, Коля","Lida",originalSnapshot["60441412"].cover],
  "103844892":["недоволен","Scally Milano",originalSnapshot["103844892"].cover],
  "60441406":["Гэнг бэнг","Lida",originalSnapshot["60441406"].cover],
  "u1789455513835868":["ILD","CLONNEX",BASE+"covers/u1789455513835868.png"],
 };
 for(const [id,fields] of Object.entries(expected)){
  const m=await resolve(id);assert.ok(previewComplete(m),id);assert.deepEqual([m.title,m.artist,m.cover],fields,id);
  const html=renderPage({id},m);
  assert.ok(html.includes('property="og:title" content="'+fields[0]+'"'));
  assert.ok(html.includes('property="og:description" content="'+fields[1]+'"'));
  assert.ok(html.includes('property="og:image" content="'+fields[2]+'"'));
  assert.ok(html.includes('property="og:url" content="https://ymm-share.vercel.app/t/'+id+'"'));
  assert.ok(html.includes('href="ymm://track/'+id+'"'));
  assert.ok(!html.includes("og:site_name"));assert.ok(!html.includes("data:image/"));
 }
});
test("no fabricated cover or artist; unknown public metadata returns incomplete, disabled/missing uploads are not public",async()=>{
 assert.equal(await resolve("999999999"),null);
 assert.equal(publicPreview({uploads:{u99:{title:"Private",artist:"A"}},covers:{u99:".png"}},null,"u99"),null);
 assert.equal(publicPreview({uploads:{u99:{title:"Private",artist:"A"}},tracks:{u99:{enabled:false}},covers:{u99:".png"}},null,"u99"),null);
 assert.equal(previewComplete(await resolveTrack({id:"19876"},async url=>url.endsWith("custom_tracks.json")?{renames:{19876:"Only title"}}:null)),false);
});
test("strict authoritative album relation beats artwork identifier, direct cover beats album, query album cannot spoof",async()=>{
 const original={title:"Provider",artist:"A",cover:"https://avatars.yandex.net/get-music-content/1/test.a.13554341-1/400x400",albumId:"888",source:"official"};
 assert.equal(artworkParent(original),"888");
 assert.equal(resultCover(publicPreview(catalog,null,"77",original)),original.cover);
 const match={...original,albumId:"13554341"};
 assert.equal(resultCover(publicPreview(catalog,null,"77",match)),BASE+"covers/albums/13554341.png?v=1797805775455");
 const direct={...catalog,covers:{"77":".webp"},trackCoverVersions:{"77":123}};
 assert.equal(resultCover(publicPreview(direct,null,"77",match)),BASE+"covers/77.webp?v=123");
 assert.equal(artworkParent({...original,albumId:undefined,source:"hint"}),"");
 const injected=await resolveTrack(parseRequest("/t/77?album=13554341"),async url=>url.endsWith("custom_tracks.json")?catalog:null,async()=>original);
 assert.equal(injected.cover,original.cover);
});
test("artist ID aliases apply only on verified provider IDs or explicit shared artist metadata",async()=>{
 const original={title:"Track",artist:"Old",cover:"https://avatars.yandex.net/get-music-content/1/test/400x400",artistList:[{id:"7883696",name:"Old"}],source:"official"};
 assert.equal(publicPreview(catalog,null,"77",original).artist,"Heroinwater");
 assert.equal(publicPreview(catalog,null,"77",{...original,artistList:[]}).artist,"Old");
 const edited={...catalog,trackMetadata:{"77":{artists:[{id:"22838503",name:"Original"}],title:"Public edit"}}};
 assert.equal(publicPreview(edited,null,"77",original).artist,"GORILLA GLUE");
 assert.equal(publicPreview(edited,null,"77",original).title,"Public edit");
});
test("public custom album membership is validated, no numeric track gains custom album jacket or unrelated albumTrackRef",()=>{
 const lib={tracks:{u1:{enabled:true},u2:{enabled:true}},uploads:{u1:{title:"One",artist:"A"},u2:{title:"Two",artist:"A",albumId:"a22"}},albums:{a11:{cover:".png",trackIds:["u1","u2","77"]},a22:{cover:".jpg",trackIds:[]}},albumCovers:{13554341:".png"},albumTrackRefs:{13554341:[{trackId:"77"}]}};
 assert.equal(publicPreview(lib,null,"u1").cover,BASE+"covers/albums/a11.png");
 assert.equal(publicPreview(lib,null,"u2").cover,BASE+"covers/albums/a22.jpg");
 const original={title:"T",artist:"A",cover:"https://avatars.yandex.net/get-music-content/1/test/400x400",source:"official"};
 assert.equal(publicPreview(lib,null,"77",original).cover,original.cover);
 assert.equal(publicPreview({...lib,albums:{...lib.albums,a33:{cover:".jpg",trackIds:["u1"]}}},null,"u1").cover,"");
});
test("album listing fallback is exact provider album + track membership, never arbitrary client album",async()=>{
 const lib={albumCovers:{13554341:".png",44899057:".png"}},track={id:123,title:"T",artists:[{id:7883696,name:"A"}],coverUri:"avatars.yandex.net/get-music-content/1/test/400x400"};
 const album=aid=>({result:{id:Number(aid),volumes:[[track]],coverUri:"avatars.yandex.net/get-music-content/1/test/400x400"}});
 const fake=async url=>url.endsWith("custom_tracks.json")?lib:url.endsWith("13554341/with-tracks")?album("13554341"):null;
 const m=await resolveTrack({id:"123",album:"44899057"},fake);assert.equal(m.cover,BASE+"covers/albums/13554341.png");
 const mismatch=async url=>url.endsWith("custom_tracks.json")?lib:url.endsWith("13554341/with-tracks")?album("44899057"):null;
 assert.equal(await resolveTrack({id:"123"},mismatch),null);
 const ambiguous=async url=>url.endsWith("custom_tracks.json")?lib:url.endsWith("/with-tracks")?album(url.split("/").at(-2)):null;
 assert.equal(await resolveTrack({id:"123"},ambiguous),null);
});
test("arbitrary/unsafe cover URL, path, malformed extension and version rejected; official head URL relationship exact id",()=>{
 assert.equal(publicTrackCover({covers:{"77":"https://evil.example/x"}},"77"),"");
 assert.equal(publicTrackCover({covers:{"../x":".png"}},"../x"),"");
 assert.equal(publicAlbumCover({albumCovers:{"77":".svg"}},"77"),"");
 assert.equal(publicTrackCover({covers:{"77":".png"},trackCoverVersions:{"77":"abc?evil"}},"77"),BASE+"covers/77.png");
 const head='<meta property="og:title" content="T"><meta property="og:description" content="A • Трек"><meta property="og:image" content="https://avatars.yandex.net/get-music-content/1/test/400x400"><meta property="og:url" content="https://music.yandex.ru/album/13554341/track/77">';
 assert.equal(parseOfficialHead(head,"77").albumId,"13554341");assert.equal(parseOfficialHead(head,"78").albumId,undefined);
 assert.equal(parseOfficialHead(head.replace("https://music.yandex.ru","https://evil.example"),"77").albumId,undefined);
});
test("raw HTTP TelegramBot canonical OG and lookup resolve server library (no register, no hash)",async()=>{
 const handler=makeTrackHandler({resolve:input=>resolve(input.id)});
 const server=createServer((req,res)=>{res.status=n=>{res.statusCode=n;return res};res.send=v=>res.end(v);req.query={};handler(req,res).catch(()=>{res.statusCode=500;res.end()})});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const origin="http://127.0.0.1:"+server.address().port;
 try{
  for(const id of ["91340238","76711318","76711323","60441412","103844892","60441406","u1789455513835868"]){
   const H={"user-agent":"TelegramBot (like TwitterBot)"};
   const lookup=await fetch(origin+"/api/lookup?id="+id,{headers:H});assert.equal(lookup.status,200);assert.deepEqual(await lookup.json(),{id,complete:true});
   const page=await fetch(origin+"/t/"+id,{headers:H});assert.equal(page.status,200);
   const html=await page.text(),meta=await resolve(id);assert.ok(html.includes('property="og:image" content="'+meta.cover+'"'));assert.ok(html.includes('property="og:url" content="https://ymm-share.vercel.app/t/'+id+'"'));
   assert.match(page.headers.get("cache-control"),/s-maxage=60/);
  }
  const unknown=await fetch(origin+"/api/lookup?id=999999999");assert.equal(unknown.status,200);assert.deepEqual(await unknown.json(),{id:"999999999",complete:false});
 }finally{await new Promise(resolve=>server.close(resolve))}
});

test("legacy unverified query fallback never claims the bare canonical OG URL",async()=>{
 const q=parseRequest("/t/123?title=Hint&artist=A&cover=avatars.yandex.net%2Fget-music-content%2F1%2Ftest%2F400x400");
 const m=await resolveTrack(q,async()=>null);const h=renderPage(q,m);
 assert.equal(m.source,"hint");
 assert.ok(!h.includes('property="og:url" content="https://ymm-share.vercel.app/t/123"'));
 assert.ok(h.includes('property="og:url" content="https://ymm-share.vercel.app/t/123?title=Hint'));
});
