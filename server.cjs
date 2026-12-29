const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),{randomBytes}=require('node:crypto')
const rooms=new Map(),id=()=>randomBytes(18).toString('hex')
const lan=Object.values(os.networkInterfaces()).flat().filter(a=>!a.internal&&a.family==='IPv4').map(a=>a.address)
function check(ok,msg='Действие недоступно'){if(!ok)throw Error(msg)}
function update(r,token,a,x){
 const host=token===r.host,p=r.players,me=p.findIndex(v=>v.token===token),stage=r.stage
 const player=i=>{check(Number.isInteger(i)&&p[i]);return p[i]}
 const start=()=>{r.stage='play';r.readyAt=Date.now()+(r.final||r.q.kind?0:r.rules.delay*1000);r.until=r.readyAt+1000*(r.final?r.rules.final:r.rules.time)}
 const reveal=()=>{r.stage='answer';r.until=0}
 if(a==='join'||a==='add'){
 check(stage==='lobby'&&p.length<16,'Вход закрыт')
 check(a==='join'||host)
 const name=String(x).trim().slice(0,24)
 check(name&&!p.some(v=>v.name===name),'Введите уникальное имя')
 const key=id()
 p.push({name,score:0,token:key,local:a==='add'})
 return {token:key}
 }
 if(a==='choose'){
 check(stage==='board'&&me===r.chooser&&me>=0&&r.pending==null)
 const t=r.rounds[r.round],q=t.items[x]
 check(!t.final&&Number.isInteger(x)&&q&&!q.used)
 if([...q.front,...q.back].some(v=>v.ref)){r.pending=x;return}
 return update(r,r.host,'pick',{i:x,links:{}})
 }
 if(a==='buzz'){
 const i=host?x:me
 check(stage==='play'&&!r.final&&r.turn===null&&Date.now()<r.until&&!player(i).miss)
 const now=Date.now(),v=player(i)
 check(!(v.lock>now),'Фальстарт. Дождитесь разблокировки')
 if(now<r.readyAt){v.lock=r.readyAt+r.rules.lockSeconds*1000;return}
 r.left=r.until-now;r.until=0;r.turn=i;return
 }
 if(a==='wager'||a==='write'){
 const v=player(host?x.i:me)
 check(r.final&&v.score>0)
 if(a==='wager'){
 check(stage==='bets'&&Number.isInteger(x.value)&&x.value>0&&x.value<=v.score,'Проверьте размер ставки')
 v.bet=x.value
 }else{
 check(stage==='play'&&Date.now()<r.until)
 v.reply=String(x.value).slice(0,300)
 }
 return
 }
 check(host||(a==='next'&&stage==='answer'&&!r.final&&me>=0&&me===r.chooser))
 switch(a){
 case 'pass':check(stage==='board'&&r.pending==null);player(x);r.chooser=x;break
 case 'remove':check(stage==='lobby');player(x);p.splice(x,1);break
 case 'score':check(Number.isInteger(x.value)&&Math.abs(x.value)<=1e7&&!r.final);player(x.i).score=x.value;break
 case 'start':
 check(stage==='lobby'&&p.length&&x.rounds?.length)
 for(const n of [x.rules.time,x.rules.final])check(Number.isInteger(n)&&n>=5&&n<=300)
 check(x.rounds.every(t=>t.items?.length&&t.items.every(q=>Array.isArray(q.front)&&Array.isArray(q.back)&&Number.isFinite(+q.price))))
 x.rules.delay??=3
 x.rules.lockSeconds??=2
 check(Number.isInteger(x.rules.lockSeconds)&&x.rules.lockSeconds>=0&&x.rules.lockSeconds<=30,'Блокировка после фальстарта — от 0 до 30 целых секунд')
 check(Number.isInteger(x.rules.delay)&&x.rules.delay>=0&&x.rules.delay<=30,'Задержка от 0 до 30 секунд')
 Object.assign(r,{chooser:0,pending:null,rounds:x.rounds,rules:x.rules,name:x.name,round:0,stage:'board'});break
 case 'advance':
 check(stage==='board'&&r.pending==null)
 if(++r.round>=r.rounds.length)r.stage='end'
 break
 case 'pick':{
 check(stage==='board')
 check(r.pending==null||r.pending===x.i);r.pending=null;const links=x.links; x=x.i; const t=r.rounds[r.round],q=t.items[x]
 check(Number.isInteger(x)&&q&&!q.used)
 const final=!!t.final
 check(!final||p.some(v=>v.score>0),'Для финала нужен положительный счёт')
 for(const v of p){v.miss=false;v.lock=0;delete v.bet;delete v.reply;delete v.result}
 Object.assign(r,{questionId:id(),q,final,turn:null,cost:+q.price,until:0})
 q.used=true;for(const part of [...q.front,...q.back])if(part.ref)part.url=links[part.ref]
 if(final)r.stage='bets'
 else if(q.kind)r.stage='special'
 else start()
 break}
 case 'assign':
 check(stage==='special'&&Number.isInteger(x.value)&&x.value>0&&x.value<=1e7)
 player(x.i);r.cost=x.value;r.turn=x.i;start();break
 case 'begin':check(stage==='bets'&&p.every(v=>v.score<=0||v.bet));start();break
 case 'judge':{
 check(stage==='play'&&!r.final&&r.turn!==null)
 const v=player(r.turn)
 if(x){v.score+=r.cost;r.chooser=r.turn}
 else{v.miss=true;if(r.rules.penalty)v.score-=r.cost}
 if(x||r.q.kind||p.every(v=>v.miss))reveal()
 else{r.questionId=id();r.turn=null;r.until=Date.now()+Math.max(3000,r.left)}
 break}
 case 'resume':
 check(stage==='play'&&!r.final&&!r.q.kind&&r.turn!==null)
 r.questionId=id();r.turn=null;r.until=Date.now()+Math.max(3000,r.left);break
 case 'reveal':check(stage==='play'&&(r.final||r.turn===null||r.q.kind));reveal();break
 case 'mark':{
 const v=player(x.i)
 check(stage==='answer'&&r.final&&v.bet&&!v.result)
 v.result=x.ok?1:-1;v.score+=v.result*v.bet;break}
 case 'next':
 check(stage==='answer'&&(!r.final||p.every(v=>!v.bet||v.result)))
 for(const v of p){v.miss=false;v.lock=0}r.stage=r.final?'end':'board';r.q=null;r.turn=null;r.final=false;r.media.clear();break
 case 'reset':check(stage==='end');r.rounds=null;r.stage='lobby';r.name=''
 for(const v of p)Object.assign(v,{score:0,miss:false,bet:null,result:null,reply:null})
 break
 default:check(false)
 }
}
function state(r,k){
 const host=k===r.host,t=r.rounds?.[r.round],open=r.stage==='answer',q=r.q
 const safe=parts=>parts.map(v=>v.ref?{ref:true,url:v.url,type:v.type}:v);return {chooser:r.chooser,pending:r.pending,readyAt:r.readyAt,questionId:r.questionId,rev:r.rev,host,lan:host?lan:[],stage:r.stage,name:r.name,round:t?.name,final:r.final,turn:r.turn,until:r.until,now:Date.now(),cost:r.cost,
 roundIndex:r.round,needsMedia:t?.items.some(q=>[...q.front,...q.back].some(a=>a.ref)),board:r.stage==='board'?t.items.map(({theme,price,used})=>({theme,price,used,final:t.final})):null,
 question:q&&{theme:q.theme,kind:q.kind,front:['play','answer'].includes(r.stage)?safe(q.front):[],back:host||open?safe(q.back):[]},
 players:r.players.map(({token,name,local,score,miss,lock,bet,reply,result})=>({name,local,score,miss,lock,result,me:k===token,ready:!!bet,written:!!reply,...(host||open||token===k?{bet,reply}:{})}))}
}
async function body(req,max){
 const parts=[];let n=0
 for await(const b of req){n+=b.length;check(n<=max,'Слишком большой файл');parts.push(b)}
 return Buffer.concat(parts)
}
const port=Number(process.env.PORT||3210)
http.createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'")
 const send=o=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(o))}
 try{
 const u=new URL(req.url,'http://localhost'),path=u.pathname
 if(['/','/app.js','/pack.js','/style.css'].includes(path)){
 res.setHeader('Content-Type',(path==='/'?'text/html':path.endsWith('.js')?'text/javascript':'text/css')+';charset=utf-8')
 return res.end(fs.readFileSync(__dirname+(path==='/'?'/index.html':path)))
 }
 const k=req.headers['x-key'],code=u.searchParams.get('c'),r=rooms.get(code)
 if(path==='/media'){
 const m=r?.media.get(u.searchParams.get('id'));check(m)
 res.setHeader('Content-Type',m.type);res.setHeader('Accept-Ranges','bytes')
 const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'')
 if(range){const n=m.buf.length,s=+range[1],e=Math.min(n-1,+range[2]||n-1);check(s<=e);res.writeHead(206,{'Content-Range':'bytes '+s+'-'+e+'/'+n,'Content-Length':e-s+1});return res.end(m.buf.subarray(s,e+1))}
 return res.end(m.buf)
 }
 check(k)
 if(path==='/state'){check(r,'Комната не найдена');if(k===r.host)r.last=Date.now()
 if(r.stage==='play'&&!r.final&&!r.q.kind&&r.turn===null&&Date.now()>=r.until){
  r.stage='answer';r.until=0;r.rev++
 }
 return send(String(r.rev)===u.searchParams.get('v')?{}:state(r,k))}
 check(req.method==='POST')
 if(path==='/create'){
 check(rooms.size<50,'Слишком много комнат')
 let c;do{c=randomBytes(3).toString('hex').toUpperCase()}while(rooms.has(c))
 const token=id();rooms.set(c,{host:token,players:[],stage:'lobby',rev:1,last:Date.now(),media:new Map()})
 return send({code:c,token})
 }
 check(r,'Комната не найдена')
 if(path==='/upload'){
 check(r.host===k)
 const type=req.headers['content-type'];check(/^(audio|video|image)\/(png|jpeg|gif|webp|mpeg|ogg|mp4|webm|wav|flac|avif)$/.test(type))
 const buf=await body(req,128*1024*1024),key=id()
 check([...r.media.values()].reduce((s,m)=>s+m.buf.length,buf.length)<=300*1024*1024)
 r.media.set(key,{buf,type});return send({key})
 }
 const {a,x,v,questionId}=JSON.parse(await body(req,12000000))
 if(['buzz','write','wager'].includes(a))check(questionId===r.questionId);if(!['join','buzz','write','wager'].includes(a))check(v===r.rev,'Состояние изменилось, повторите действие')
 check(k!=='guest'||a==='join','Наблюдатели не участвуют в игре')
 const out=update(r,k,a,x);r.rev++;send(out||{})
 }catch(e){if(!res.headersSent){res.statusCode=400;send({error:e.message})}else res.end()}
}).listen(port,'0.0.0.0',()=>console.log('http://localhost:'+port,...lan.map(ip=>'http://'+ip+':'+port)))
setInterval(()=>{for(const [c,r] of rooms)if(Date.now()-r.last>7200000)rooms.delete(c)},60000)



