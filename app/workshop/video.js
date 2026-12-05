// Each canvas frame is a VP8 keyframe. WebM uses the same VP8 payload as lossy WebP.
const text=s=>new TextEncoder().encode(s);
function integer(n){
  const bytes=[];do{bytes.unshift(n%256);n=Math.floor(n/256);}while(n);
  return Uint8Array.from(bytes);
}
function sizeField(size){
  let bytes=1;
  while(size>=2**(bytes*7)-1)bytes++;
  const result=new Uint8Array(bytes);
  for(let i=bytes-1;i>=0;i--){result[i]=size%256;size=Math.floor(size/256);}
  result[0]|=1<<(8-bytes);return result;
}
const element=(id,data)=>{
  const body=new Blob(Array.isArray(data)?data:[data]);
  return new Blob([integer(id),sizeField(body.size),body]);
};
const number=(id,n)=>element(id,integer(n));
const string=(id,s)=>element(id,text(s));
function float(n){const data=new Uint8Array(8);new DataView(data.buffer).setFloat64(0,n);return data;}

export function vp8(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const tag=i=>String.fromCharCode(...bytes.subarray(i,i+4));
  if(tag(0)==='RIFF'&&tag(8)==='WEBP'){
    for(let i=12;i+8<=bytes.length;){
      const size=view.getUint32(i+4,true);
      if(i+8+size>bytes.length)break;
      if(tag(i)==='VP8 ')return bytes.subarray(i+8,i+8+size);
      i+=8+size+(size%2);
    }
  }
  throw Error('VP8 frame unavailable');
}
export function webm(frames,w,h,fps){
  const header=element(0x1a45dfa3,[number(0x4286,1),number(0x42f7,1),number(0x42f2,4),number(0x42f3,8),
    string(0x4282,'webm'),number(0x4287,2),number(0x4285,2)]);
  const info=element(0x1549a966,[number(0x2ad7b1,1000000),element(0x4489,float(frames.length*1000/fps)),
    string(0x4d80,'3D Studio'),string(0x5741,'3D Studio')]);
  const video=element(0xe0,[number(0xb0,w),number(0xba,h)]);
  const tracks=element(0x1654ae6b,element(0xae,[number(0xd7,1),number(0x73c5,1),number(0x83,1),
    number(0x23e383,Math.round(1e9/fps)),string(0x86,'V_VP8'),video]));
  const blocks=frames.map((frame,i)=>{
    const ms=Math.round(1000*i/fps);
    return element(0xa3,[Uint8Array.of(0x81,ms>>8,ms&255,0x80),frame]);
  });
  const cluster=element(0x1f43b675,[number(0xe7,0),...blocks]);
  return new Blob([header,element(0x18538067,[info,tracks,cluster])],{type:'video/webm'});
}

export async function film(canvas,paintFrame,signal,progress){
  const frames=[],fps=24,count=fps*4;
  for(let i=0;i<count;i++){
    if(signal.aborted)return null;
    paintFrame(.65+2*Math.PI*i/count);
    const image=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.84));
    if(!image)throw Error('WebP frame unavailable');
    frames.push(vp8(new Uint8Array(await image.arrayBuffer())));
    if(i%8===0)progress(Math.round((i+1)/count*100));
  }
  return webm(frames,canvas.width,canvas.height,fps);
}
