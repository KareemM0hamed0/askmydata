process.env.ASKMYDATA_DATA='/tmp/askmydata-test-'+Date.now()+'.json';
const assert=require('assert');const app=require('./api/app');const T=app._test;let n=0;const ok=(c,m)=>{assert(c,m);n++;console.log('✓',m)};
// parse + types + quality
const csv='date,product,city,revenue\n2026-11-03,Ultra,Riyadh,1199\n2026-11-09,Ultra,Riyadh,2398\n2026-11-05,Eagle,Jeddah,899\n2026-12-02,Ultra,Jeddah,3597\n2026-12-10,Eagle,Dammam,899\n2026-12-10,Eagle,Dammam,899';
const {headers,rows}=T.parseDelimited(csv);ok(rows.length===6,'parse CSV 6 rows');
const types=T.detectTypes(headers,rows);ok(types.revenue==='number'&&types.date==='date'&&types.product==='text','type detection');
const q=T.qualityReport(headers,rows,types);ok(q.duplicateRows===1,'quality duplicate=1');
const ds={headers,rows,types};
// hand totals: Ultra=1199+2398+3597=7194, Eagle=899*3=2697, Nov=4496, Dec=5395, total=9891
let r=T.answerQuestion(ds,'ما أعلى منتج مبيعًا؟');ok(r.top.label==='Ultra'&&r.value===7194,'top product Ultra 7194 (hand total)');
r=T.answerQuestion(ds,'المبيعات الشهرية');ok(r.entries.length===2&&r.entries[0].value===4496&&r.entries[1].value===5395,'monthly Nov 4496 Dec 5395 (hand totals)');
r=T.answerQuestion(ds,'إجمالي المبيعات');ok(r.value===9891,'total 9891');
r=T.answerQuestion(ds,'ما نسبة رضا العملاء؟');ok(!r.ok&&r.missingColumn==='satisfaction'&&/لا يوجد عمود/.test(r.answer),'missing satisfaction column honest');
ok(r.spec&&r.sourceColumns.length>0,'answer carries spec + source columns');
const tsv=T.parseDelimited('a\tb\n1\t2');ok(tsv.rows[0].b==='2','TSV parse');
const inj=T.exportCSV({headers:['x'],rows:[{x:'=SUM(A1:A9)'}]});ok(inj.includes("'=SUM"),'CSV formula-injection escaped');
// HTTP: auth, tenant isolation, plan limit
async function call(method,path,body,token){let status,data;const req={method,url:path,headers:token?{authorization:'Bearer '+token}:{},async*[Symbol.asyncIterator](){if(body)yield Buffer.from(JSON.stringify(body))}};
 const res={writeHead(s){status=s},end(d){try{data=JSON.parse(d)}catch(e){data=d}}};await app(req,res);return{status,data}}
(async()=>{
 let a=await call('POST','/api/register',{name:'Kareem',email:'k@test',password:'secret1'});ok(a.data.user.role==='superadmin','first user Super Admin');
 let b=await call('POST','/api/register',{name:'Other',email:'o@test',password:'secret1'});ok(b.data.user.role==='user','second user normal');
 const wsA=a.data.workspace.id;
 let up=await call('POST','/api/datasets',{workspaceId:wsA,name:'sales',text:csv},a.data.token);ok(up.status===200&&up.data.dataset.rowCount===6,'upload dataset');
 const dsId=up.data.dataset.id;
 let ask=await call('POST','/api/ask',{datasetId:dsId,question:'ما أعلى منتج مبيعًا؟'},a.data.token);ok(ask.data.result.value===7194,'HTTP ask top product');
 let iso=await call('POST','/api/ask',{datasetId:dsId,question:'إجمالي المبيعات'},b.data.token);ok(iso.status===403,'tenant isolation: outsider denied');
 let big='x\n'+Array.from({length:1001},(_,i)=>i).join('\n');
 let lim=await call('POST','/api/datasets',{workspaceId:wsA,name:'big',text:big},a.data.token);ok(lim.status===402,'free plan row limit enforced server-side');
 let smp=await call('POST','/api/datasets',{workspaceId:wsA,sample:true},a.data.token);ok(smp.status===200&&/تجريبية/.test(smp.data.dataset.name),'labelled sample data');
 console.log('LOGIC OK',n,'checks');
})().catch(e=>{console.error(e);process.exit(1)});
