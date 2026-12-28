import jpeg from "jpeg-js";

export const MAX_IMAGE_BYTES=48*1024;
export const MAX_IMAGE_DIMENSION=512;
export const MAX_REQUEST_BYTES=68*1024;
export const MAX_RECORD_BYTES=68*1024;
const PREFIX="data:image/jpeg;base64,";

// Permit only browser-encoded JPEG scan/quantization tables, frame, and the
// metadata-free JFIF APP0 header. In particular reject EXIF/GPS, XMP, comments,
// ICC profiles, embedded thumbnails, other APP segments and trailing bytes.
function inspectJpeg(bytes){
  if(bytes.length<20||bytes[0]!==0xff||bytes[1]!==0xd8)return null;
  let i=2,frame=null,scans=0,app0=false;
  while(i<bytes.length){
    if(bytes[i++]!==0xff)return null;
    while(bytes[i]===0xff)i++;
    const marker=bytes[i++];
    if(marker===0xd9)return frame&&scans&&i===bytes.length?frame:null;
    if(![0xe0,0xc0,0xc2,0xc4,0xdb,0xdd,0xda].includes(marker)||i+2>bytes.length)return null;
    const length=bytes.readUInt16BE(i),start=i+2,end=i+length;
    if(length<2||end>bytes.length)return null;
    if(marker===0xe0){
      if(app0||frame||length!==16||bytes.subarray(start,start+5).toString("ascii")!=="JFIF\0"||bytes[start+5]!==1||bytes[start+12]!==0||bytes[start+13]!==0)return null;
      app0=true;
    }
    if(marker===0xc0||marker===0xc2){
      if(frame||length<11||bytes[start]!==8)return null;
      const height=bytes.readUInt16BE(start+1),width=bytes.readUInt16BE(start+3),components=bytes[start+5];
      if(!width||!height||width>MAX_IMAGE_DIMENSION||height>MAX_IMAGE_DIMENSION||![1,3].includes(components)||length!==8+3*components)return null;
      frame={width,height};
    }
    i=end;
    if(marker===0xda){
      if(!frame||length<8)return null;
      ++scans; if(scans>10)return null;
      const scanStart=i;
      while(i<bytes.length){
        if(bytes[i]!==0xff){i++;continue}
        const markerStart=i++;
        while(bytes[i]===0xff)i++;
        const next=bytes[i];
        if(next===0||next>=0xd0&&next<=0xd7){i++;continue}
        i=markerStart;break;
      }
      if(i===scanStart||i>=bytes.length)return null;
    }
  }
  return null;
}

export function parseCoverImage(value){
  if(typeof value!=="string"||!value.startsWith(PREFIX)||value.length>PREFIX.length+Math.ceil(MAX_IMAGE_BYTES/3)*4)return null;
  const encoded=value.slice(PREFIX.length);
  if(!encoded||encoded.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))return null;
  try{
    const bytes=Buffer.from(encoded,"base64");
    if(bytes.length>MAX_IMAGE_BYTES||bytes.toString("base64")!==encoded)return null;
    const frame=inspectJpeg(bytes);if(!frame)return null;
    // Fully decode with bounded dimensions/memory rather than trusting magic
    // bytes, MIME declarations, or a superficially valid JPEG marker stream.
    const decoded=jpeg.decode(bytes,{useTArray:true,formatAsRGBA:false,tolerantDecoding:false,maxResolutionInMP:1,maxMemoryUsageInMB:16});
    if(decoded.width!==frame.width||decoded.height!==frame.height||decoded.data.length!==frame.width*frame.height*3)return null;
    return {value:PREFIX+encoded,bytes,width:frame.width,height:frame.height};
  }catch{return null}
}
