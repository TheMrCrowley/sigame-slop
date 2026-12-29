const dec=new TextDecoder()
function key(s){try{s=decodeURIComponent(s)}catch{}return s.normalize().toLowerCase().replaceAll('\\','/')}
async function archive(f){
 async function read(start,n){return new DataView(await f.slice(start,start+n).arrayBuffer())}
 const tail=await read(Math.max(0,f.size-65557),65557)
 let i=tail.byteLength-22
 while(i>=0&&tail.getUint32(i,true)!==0x06054b50)i--
 if(i<0)throw Error('Не удалось прочитать ZIP. Проверьте, полностью ли скачан пакет.')
 const size=tail.getUint32(i+12,true)
 if(size>32000000)throw Error('Слишком большой каталог ZIP или ZIP64.')
 const dir=await read(tail.getUint32(i+16,true),size), files=new Map()
 for(let p=0;p<size;){
  if(dir.getUint32(p,true)!==0x02014b50)throw Error('Повреждён каталог ZIP.')
  const u=n=>dir.getUint16(p+n,true),v=n=>dir.getUint32(p+n,true)
  const name=dec.decode(new Uint8Array(dir.buffer,p+46,u(28)))
  const offset=v(42),length=v(20),method=u(10),raw=v(24)
  files.set(key(name),async()=>{
   const h=await read(offset,30),start=offset+30+h.getUint16(26,true)+h.getUint16(28,true)
   const blob=f.slice(start,start+length)
   if(method===0)return blob
   if(method!==8||raw>536870912)throw Error('Неподдерживаемое сжатие или размер файла.')
   return new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob()
  })
  p+=46+u(28)+u(30)+u(32)
 }
 return files
}
const attr=(e,k)=>e.getAttribute(k)||'', val=e=>e.textContent.trim()
function parse(xml){
 const doc=new DOMParser().parseFromString(xml,'application/xml')
 if(doc.querySelector('parsererror'))throw Error('Ошибка разметки content.xml')
 const rounds=[...doc.querySelectorAll('round')].map((r,i)=>({
 final:attr(r,'type')==='final',name:attr(r,'name')||'Раунд '+(i+1),items:[...r.querySelectorAll('theme')].flatMap(t=>
 [...t.querySelectorAll('question')].map((q,j)=>{
 const front=[],back=[]
 let target=front
 for(const a of q.querySelectorAll('scenario atom, params param item')){
  const type=attr(a,'type')||'text',s=val(a)
  if(type==='marker'){target=back;continue}
  const param=a.closest('param')
  if(param){
   const role=attr(param,'name')
   if(!['question','answer'].includes(role))continue
   target=role==='answer'?back:front
  }
  if(s)target.push({type,s})
 }
 const answers=[...q.querySelectorAll('right answer')].map(val)
 for(const s of answers)if(!back.some(x=>x.s===s))back.push({s})
 const note=q.querySelector('info comments')
 if(note&&val(note))back.push({s:'Комментарий — '+val(note)})
  const type=attr(q,'type')||q.querySelector('type')?.getAttribute('name')||''
 const kind=/auction|stake/i.test(type)?'Ставка':/cat|secret/i.test(type)?'Секрет':''
 return {kind,theme:attr(t,'name')||'Без темы',price:attr(q,'price')||String(j+1),front,back}
 }))})).filter(r=>r.items.length)
 if(!rounds.length)throw Error('В пакете не найдено вопросов.')
 return {name:attr(doc.documentElement,'name'),rounds}
}
let rounds=[],index=0,list=[],files,urls=[],current,generation=0

