// AskMyData — conversational BI, deterministic query engine (never AI-generated SQL).
// Node, zero dependencies. Runs locally via server.js and on Vercel as a serverless function.
// State is in-memory + data.json locally; for production persistence connect Vercel Blob / a database.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const DATA_FILE=process.env.ASKMYDATA_DATA||path.join(__dirname,'..','data.json');
const PLANS={free:{name:'Free',maxRows:1000,maxDatasets:2,maxMembers:2,price:0},starter:{name:'Starter',maxRows:20000,maxDatasets:10,maxMembers:5,price:199},pro:{name:'Pro',maxRows:200000,maxDatasets:50,maxMembers:20,price:499}};
let S={users:[],workspaces:[],datasets:[],dashboards:[],sessions:{},seq:1};
try{if(fs.existsSync(DATA_FILE))S=Object.assign(S,JSON.parse(fs.readFileSync(DATA_FILE,'utf8')))}catch(e){}
const save=()=>{try{fs.writeFileSync(DATA_FILE,JSON.stringify(S))}catch(e){}};
const id=()=>'id'+(S.seq++);
const hash=p=>{const s=crypto.randomBytes(8).toString('hex');return s+':'+crypto.scryptSync(p,s,32).toString('hex')};
const verify=(p,h)=>{const[s,x]=h.split(':');return crypto.timingSafeEqual(Buffer.from(x,'hex'),crypto.scryptSync(p,s,32))};

// ---------- CSV / TSV parsing ----------
function parseDelimited(text){
  text=String(text||'').replace(/^\uFEFF/,'');
  const first=text.split(/\r?\n/)[0]||'';
  const delim=first.includes('\t')?'\t':(first.split(';').length>first.split(',').length?';':',');
  const rows=[];let row=[],cell='',q=false;
  for(let i=0;i<text.length;i++){const c=text[i];
    if(q){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++}else q=false}else cell+=c}
    else if(c==='"')q=true;
    else if(c===delim){row.push(cell);cell=''}
    else if(c==='\n'){row.push(cell);rows.push(row);row=[];cell=''}
    else if(c!=='\r')cell+=c;
  }
  if(cell!==''||row.length){row.push(cell);rows.push(row)}
  const clean=rows.filter(r=>r.some(c=>String(c).trim()!==''));
  if(!clean.length)return{headers:[],rows:[]};
  const headers=clean[0].map((h,i)=>String(h).trim()||('column_'+(i+1)));
  const out=clean.slice(1).map(r=>{const o={};headers.forEach((h,i)=>o[h]=(r[i]??'').toString().trim());return o});
  return{headers,rows:out,delimiter:delim};
}
const num=v=>{if(v==null)return NaN;const n=Number(String(v).replace(/[,٬\s]/g,'').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)));return n};
const isDate=v=>/^\d{4}-\d{2}-\d{2}/.test(String(v))||/^\d{1,2}[\/]\d{1,2}[\/]\d{4}/.test(String(v));
function detectTypes(headers,rows){const t={};for(const h of headers){const vals=rows.map(r=>r[h]).filter(v=>v!=='');const n=vals.filter(v=>!isNaN(num(v))).length,d=vals.filter(isDate).length;t[h]=vals.length&&d/vals.length>.7?'date':vals.length&&n/vals.length>.7?'number':'text'}return t}
function qualityReport(headers,rows,types){const cols={};let dup=0;const seen=new Set();
  for(const r of rows){const k=JSON.stringify(r);if(seen.has(k))dup++;seen.add(k)}
  for(const h of headers){const vals=rows.map(r=>r[h]);const missing=vals.filter(v=>v==='').length;const uniq=new Set(vals.filter(v=>v!=='')).size;
    cols[h]={type:types[h],missing,missingPct:rows.length?Math.round(missing/rows.length*1000)/10:0,unique:uniq,
      ...(types[h]==='number'?{min:Math.min(...vals.filter(v=>v!=='').map(num)),max:Math.max(...vals.filter(v=>v!=='').map(num))}:{})}}
  return{rowCount:rows.length,columnCount:headers.length,duplicateRows:dup,columns:cols};
}

// ---------- Arabic question -> validated structured spec -> deterministic compute ----------
const SYN={product:['منتج','المنتج','صنف','product','item'],revenue:['مبيعات','إيراد','ايراد','دخل','revenue','sales','amount','المبلغ','قيمة'],quantity:['كمية','عدد الوحدات','quantity','qty'],date:['تاريخ','date','يوم'],city:['مدينة','city','محافظة'],customer:['عميل','customer','زبون'],price:['سعر','price'],satisfaction:['رضا','satisfaction','تقييم العملاء'],profit:['ربح','أرباح','profit','هامش']};
function findCol(headers,types,kind,wantType){const syns=SYN[kind]||[];
  let h=headers.find(x=>syns.some(s=>x.toLowerCase().includes(s.toLowerCase())));
  if(h)return h;
  if(wantType)h=headers.find(x=>types[x]===wantType);
  return h||null}
function monthKey(v){const m=String(v).match(/(\d{4})-(\d{2})/);if(m)return m[1]+'-'+m[2];const d=new Date(v);return isNaN(d)?String(v):d.toISOString().slice(0,7)}
function answerQuestion(ds,question){
  const q=String(question||'').toLowerCase();const{headers,rows,types}=ds;
  const spec={question,operation:null,measure:null,dimension:null,filters:[],method:''};
  // honest missing-column checks first
  for(const kind of['satisfaction','profit']){if((SYN[kind]||[]).some(s=>q.includes(s))&&!findCol(headers,types,kind))
    return{ok:false,missingColumn:kind,spec,answer:`لا أستطيع الإجابة: لا يوجد عمود يمثل «${kind==='satisfaction'?'رضا العملاء':'الربح'}» في هذه البيانات. الأعمدة المتاحة: ${headers.join('، ')}.`,sourceColumns:headers}}
  const measure=findCol(headers,types,'revenue','number');
  const wantsMonth=/شهر|شهري|monthly|month/.test(q);
  const wantsTop=/أعلى|اكبر|أكبر|الأكثر|اكثر|أفضل|top|best|highest/.test(q);
  const wantsLow=/أقل|اقل|الأدنى|lowest|worst/.test(q);
  const wantsAvg=/متوسط|average|avg/.test(q);
  const wantsCount=/عدد الصفوف|عدد الطلبات|كم طلب|كم صف|count/.test(q);
  if(wantsCount&&!/منتج/.test(q)){spec.operation='count';spec.method='عدّ الصفوف';
    return{ok:true,spec,value:rows.length,answer:`عدد الصفوف ${rows.length}.`,sourceColumns:headers,chart:{type:'kpi',labels:['الصفوف'],values:[rows.length]}}}
  if(!measure)return{ok:false,missingColumn:'measure',spec,answer:`لا يوجد عمود رقمي للمبيعات/القيمة. الأعمدة: ${headers.join('، ')}`,sourceColumns:headers};
  spec.measure=measure;
  let dim=null;
  if(wantsMonth){dim=findCol(headers,types,'date','date');if(!dim)return{ok:false,missingColumn:'date',spec,answer:'لا يوجد عمود تاريخ لحساب المبيعات الشهرية.',sourceColumns:headers};spec.dimension=dim+' (شهر)'}
  else if(/مدينة|محافظة|city/.test(q)){dim=findCol(headers,types,'city');spec.dimension=dim}
  else if(/منتج|صنف|product/.test(q)||wantsTop||wantsLow){dim=findCol(headers,types,'product');if(!dim)dim=headers.find(h=>types[h]==='text');spec.dimension=dim}
  if(dim){
    const groups={};
    for(const r of rows){const k=wantsMonth?monthKey(r[dim]):(r[dim]||'(فارغ)');groups[k]=(groups[k]||0)+(num(r[measure])||0)}
    let entries=Object.entries(groups).map(([label,value])=>({label,value:Math.round(value*100)/100}));
    entries.sort((a,b)=>wantsMonth?a.label.localeCompare(b.label):b.value-a.value);
    spec.operation=wantsMonth?'sum_by_month':(wantsLow?'min_by_group':'sum_by_group');
    spec.method=`تجميع مجموع «${measure}» حسب «${spec.dimension}» من ${rows.length} صف`;
    const top=wantsLow?entries[entries.length-1]:entries[0];
    const answer=wantsMonth?`المبيعات الشهرية (${measure}): `+entries.map(e=>`${e.label} = ${e.value.toLocaleString('ar-EG')}`).join('، ')
      :`${wantsLow?'الأقل':'الأعلى'} حسب ${spec.dimension}: ${top.label} بقيمة ${top.value.toLocaleString('ar-EG')} (${measure}).`;
    return{ok:true,spec,value:top.value,top,entries,answer,sourceColumns:[dim,measure],chart:{type:wantsMonth?'line':'bar',labels:entries.map(e=>e.label),values:entries.map(e=>e.value)}};
  }
  const vals=rows.map(r=>num(r[measure])).filter(v=>!isNaN(v));
  const total=vals.reduce((a,b)=>a+b,0);
  if(wantsAvg){spec.operation='average';spec.method=`متوسط «${measure}» على ${vals.length} قيمة`;
    const v=Math.round(total/vals.length*100)/100;return{ok:true,spec,value:v,answer:`متوسط ${measure} = ${v.toLocaleString('ar-EG')}.`,sourceColumns:[measure],chart:{type:'kpi',labels:['المتوسط'],values:[v]}}}
  spec.operation='sum';spec.method=`مجموع «${measure}» على ${vals.length} صف`;
  const v=Math.round(total*100)/100;
  return{ok:true,spec,value:v,answer:`إجمالي ${measure} = ${v.toLocaleString('ar-EG')}.`,sourceColumns:[measure],chart:{type:'kpi',labels:['الإجمالي'],values:[v]}};
}
function insights(ds){const{headers,rows,types}=ds;const out=[];const measure=findCol(headers,types,'revenue','number');const date=findCol(headers,types,'date','date');
  if(measure&&date){const g={};for(const r of rows)g[monthKey(r[date])]=(g[monthKey(r[date])]||0)+(num(r[measure])||0);
    const e=Object.entries(g).sort((a,b)=>a[0].localeCompare(b[0]));
    if(e.length>1){const[pm,pv]=e[e.length-2],[cm,cv]=e[e.length-1];const pct=pv?Math.round((cv-pv)/pv*1000)/10:0;
      out.push({type:'trend',text:`اتجاه ${cm} مقابل ${pm}: ${pct>=0?'+':''}${pct}% (${cv.toLocaleString('ar-EG')} مقابل ${pv.toLocaleString('ar-EG')})`})}
    const vals=e.map(x=>x[1]);const mean=vals.reduce((a,b)=>a+b,0)/(vals.length||1);const sd=Math.sqrt(vals.reduce((a,b)=>a+(b-mean)**2,0)/(vals.length||1));
    e.forEach(([m,v])=>{if(sd&&Math.abs(v-mean)>2*sd)out.push({type:'anomaly',text:`شهر شاذ إحصائيًا: ${m} بقيمة ${v.toLocaleString('ar-EG')} (المتوسط ${Math.round(mean).toLocaleString('ar-EG')})`})})}
  return out}
const escCSV=v=>{let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};
const exportCSV=ds=>[ds.headers.map(escCSV).join(','),...ds.rows.map(r=>ds.headers.map(h=>escCSV(r[h])).join(','))].join('\n');

const SAMPLE=`date,product,city,revenue,quantity
2026-11-03,Dash Cam Ultra,Riyadh,1199,1
2026-11-05,Birdie Eagle,Jeddah,899,1
2026-11-09,Dash Cam Ultra,Riyadh,2398,2
2026-11-14,Dash Cam Pro,Dammam,1150,1
2026-11-20,Birdie Eagle,Riyadh,1798,2
2026-12-02,Dash Cam Ultra,Jeddah,3597,3
2026-12-06,Dash Cam Pro,Riyadh,1150,1
2026-12-10,Birdie Eagle,Dammam,899,1`;

// ---------- HTTP API ----------
function json(res,code,obj){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(obj))}
const pubUser=u=>({id:u.id,name:u.name,email:u.email,role:u.role});
function memberOf(ws,userId){return ws.members.find(m=>m.userId===userId)}
async function handler(req,res){
  const url=new URL(req.url,'http://x');const p=url.pathname;
  let body='';for await(const c of req)body+=c;let b={};try{b=body?JSON.parse(body):{}}catch(e){return json(res,400,{error:'JSON غير صالح'})}
  const token=(req.headers.authorization||'').replace('Bearer ','');const me=S.users.find(u=>u.id===S.sessions[token]);
  const need=()=>{if(!me){json(res,401,{error:'سجّل الدخول أولًا'});return false}return true};
  try{
  if(p==='/api/register'&&req.method==='POST'){if(S.users.some(u=>u.email===b.email))return json(res,409,{error:'الإيميل مسجل'});
    const u={id:id(),name:b.name||'مستخدم',email:b.email,pass:hash(b.password||''),role:S.users.length===0?'superadmin':'user'};S.users.push(u);
    const ws={id:id(),name:b.workspace||'مساحة عملي',ownerId:u.id,plan:'free',members:[{userId:u.id,role:'owner'}]};S.workspaces.push(ws);
    const t=crypto.randomBytes(16).toString('hex');S.sessions[t]=u.id;save();return json(res,200,{token:t,user:pubUser(u),workspace:ws})}
  if(p==='/api/login'&&req.method==='POST'){const u=S.users.find(x=>x.email===b.email);if(!u||!verify(b.password||'',u.pass))return json(res,401,{error:'بيانات دخول غير صحيحة'});
    const t=crypto.randomBytes(16).toString('hex');S.sessions[t]=u.id;save();return json(res,200,{token:t,user:pubUser(u)})}
  if(!need())return;
  if(p==='/api/bootstrap'){const wss=S.workspaces.filter(w=>memberOf(w,me.id));
    return json(res,200,{user:pubUser(me),workspaces:wss,plans:PLANS,datasets:S.datasets.filter(d=>wss.some(w=>w.id===d.workspaceId)).map(d=>({id:d.id,name:d.name,workspaceId:d.workspaceId,headers:d.headers,types:d.types,rowCount:d.rows.length,sample:!!d.sample,quality:d.quality})),dashboards:S.dashboards.filter(d=>wss.some(w=>w.id===d.workspaceId))})}
  if(p==='/api/workspaces'&&req.method==='POST'){const ws={id:id(),name:b.name||'مساحة جديدة',ownerId:me.id,plan:'free',members:[{userId:me.id,role:'owner'}]};S.workspaces.push(ws);save();return json(res,200,{workspace:ws})}
  if(p==='/api/workspaces/invite'&&req.method==='POST'){const ws=S.workspaces.find(w=>w.id===b.workspaceId);if(!ws||!memberOf(ws,me.id))return json(res,403,{error:'غير مصرح'});
    if(ws.members.length>=PLANS[ws.plan].maxMembers)return json(res,402,{error:'وصلت لحد أعضاء الخطة (وضع تجريبي للدفع)'});
    const u=S.users.find(x=>x.email===b.email);if(!u)return json(res,404,{error:'لا يوجد مستخدم بهذا الإيميل'});
    if(!memberOf(ws,u.id))ws.members.push({userId:u.id,role:b.role||'viewer'});save();return json(res,200,{workspace:ws})}
  if(p==='/api/plan'&&req.method==='POST'){const ws=S.workspaces.find(w=>w.id===b.workspaceId);if(!ws||ws.ownerId!==me.id)return json(res,403,{error:'المالك فقط'});
    if(!PLANS[b.plan])return json(res,400,{error:'خطة غير معروفة'});ws.plan=b.plan;save();return json(res,200,{workspace:ws,note:'تم التفعيل في وضع الدفع التجريبي، بدون بطاقة حقيقية'})}
  const wsOf=d=>S.workspaces.find(w=>w.id===d.workspaceId);
  if(p==='/api/datasets'&&req.method==='POST'){const ws=S.workspaces.find(w=>w.id===b.workspaceId);if(!ws||!memberOf(ws,me.id))return json(res,403,{error:'غير مصرح'});
    const m=memberOf(ws,me.id);if(m.role==='viewer')return json(res,403,{error:'المشاهد لا يرفع بيانات'});
    const text=b.sample?SAMPLE:(b.text||'');const{headers,rows}=parseDelimited(text);
    if(!headers.length||!rows.length)return json(res,400,{error:'لم نجد بيانات صالحة'});
    if(rows.length>PLANS[ws.plan].maxRows)return json(res,402,{error:`عدد الصفوف ${rows.length} يتجاوز حد خطة ${PLANS[ws.plan].name} (${PLANS[ws.plan].maxRows})`});
    if(S.datasets.filter(d=>d.workspaceId===ws.id).length>=PLANS[ws.plan].maxDatasets)return json(res,402,{error:'وصلت لحد مجموعات البيانات في الخطة'});
    const types=detectTypes(headers,rows);
    const ds={id:id(),workspaceId:ws.id,name:b.sample?'🧪 بيانات تجريبية (قابلة للحذف)':(b.name||'مجموعة بيانات'),headers,rows,types,quality:qualityReport(headers,rows,types),sample:!!b.sample};
    S.datasets.push(ds);save();return json(res,200,{dataset:{id:ds.id,name:ds.name,headers,types,rowCount:rows.length,quality:ds.quality,preview:rows.slice(0,5)}})}
  const ds=S.datasets.find(d=>d.id===(b.datasetId||url.searchParams.get('datasetId')));
  if(p==='/api/ask'&&req.method==='POST'){if(!ds||!memberOf(wsOf(ds),me.id))return json(res,403,{error:'غير مصرح'});
    return json(res,200,{result:answerQuestion(ds,b.question),insights:insights(ds)})}
  if(p==='/api/datasets/delete'&&req.method==='POST'){if(!ds||!memberOf(wsOf(ds),me.id))return json(res,403,{error:'غير مصرح'});
    S.datasets=S.datasets.filter(d=>d.id!==ds.id);save();return json(res,200,{ok:true})}
  if(p==='/api/export'){if(!ds||!memberOf(wsOf(ds),me.id))return json(res,403,{error:'غير مصرح'});
    res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="export.csv"'});return res.end(exportCSV(ds))}
  if(p==='/api/dashboards'&&req.method==='POST'){const ws=S.workspaces.find(w=>w.id===b.workspaceId);if(!ws||!memberOf(ws,me.id))return json(res,403,{error:'غير مصرح'});
    const d={id:id(),workspaceId:ws.id,name:b.name||'لوحة محفوظة',cards:b.cards||[]};S.dashboards.push(d);save();return json(res,200,{dashboard:d})}
  return json(res,404,{error:'غير موجود'});
  }catch(e){return json(res,500,{error:String(e.message||e)})}
}
module.exports=handler;module.exports._test={parseDelimited,detectTypes,qualityReport,answerQuestion,exportCSV,insights,SAMPLE,PLANS,getState:()=>S};
