globalThis.dashboardWorkbenchBenchmark = async page => {
 const session=await page.context().newCDPSession(page);
 await session.send('Emulation.setCPUThrottlingRate',{rate:4});
 await session.send('Performance.enable');
 const results=[];
 let mode='admin';
 const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
 const daily=Array.from({length:365},(_,i)=>{const date=new Date(Date.parse(today+'T00:00:00Z')-(364-i)*86400000).toISOString().slice(0,10);return {date,practice_users:25+i%40,practice_answers:300+i%160,practice_correct:240+i%100,users_new:2+i%4,questions_new:10,imports_new:1,audits_total:3};});
 const trends=daily.map(p=>({date:p.date,questions:p.practice_answers,correct:p.practice_correct,accuracy:p.practice_correct/p.practice_answers,duration_sec:600}));
 const overview={total_questions:12500,total_correct:10000,total_wrong:2500,accuracy:.8,today_questions:48,today_correct:40,today_accuracy:.8333,today_duration_sec:1800,consecutive_days:16,due_review_count:24,wrong_question_count:160,mastered_wrong_count:80,mastery_rate:.5};
 const learnerData={overview,recommendation:{priority:'normal',title:'继续练习',desc:'保持今天的练习节奏。',tags:[],cta_text:'开始刷题',cta_type:'practice'},trends:{days:7,points:trends.slice(-7),previous_points:trends.slice(-14,-7),total_questions:3000,active_days:7,avg_accuracy:.8,previous_total_questions:2500,previous_active_days:6,previous_avg_accuracy:.75,summary:''},subjects:{items:[],strongest:null,weakest:null,total_questions:12500},review_risk:{high_forget_count:0,stuck_questions:0,pseudo_mastered_count:0,top_topics:[]},growth:{level:8,level_title:'Lv.8',level_progress_pct:40,streak_title:'',featured_badges:[]},adaptive:null,yearly_summary:null};
 const user={id:7,nickname:'性能测试',email:'perf@example.test',email_verified:true,profile_completed:true,is_admin:false};
 const auth={access_token:'perf-fixture',token_type:'bearer',user:{id:1,username:'perf',display_name:'性能测试',is_active:true,role_id:1,email_verified:true},role:{id:1,name:'super_admin',display_name:'超级管理员',is_system:true},permissions:['dashboard:read','system:read','ai_setting:read','question:read','question:review','import:read','audit:read']};
 const ai={today_calls:123,monthly_calls:4200,success_rate:98.5,avg_latency_ms:420,total_tokens:1250000,daily_trends:daily.slice(-30).map(p=>({date:p.date,calls:123,tokens:50000,success_rate:98.5,avg_latency_ms:420}))};
 let requests=[];
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.route('**/api/**',async route=>{
  const path=new URL(route.request().url()).pathname; requests.push(path);
  let body={};let status=200;
  if(path.includes('/admin/v1/')){
   if(mode==='user')status=401;
   else if(path.endsWith('/auth/refresh')||path.endsWith('/auth/me'))body=auth;
   else if(path.endsWith('/dashboard/overview'))body={users_total:120000,users_new_today:48,questions_total:50000,questions_pending_review:123,imports_total:600,imports_pending:9,audit_critical_today:2,cache:{}};
   else if(path.endsWith('/dashboard/daily'))body=daily;
   else if(path.endsWith('/dashboard/questions-stats'))body={by_subject:[{name:'数据结构',count:18000},{name:'计算机组成原理',count:12000},{name:'操作系统',count:11000},{name:'计算机网络',count:9000}],by_review_status:[{name:'published',count:45000},{name:'pending',count:5000}],by_difficulty:[{name:'easy',count:20000},{name:'medium',count:20000},{name:'hard',count:10000}]};
   else if(path.endsWith('/health/ready'))body={status:'ok',db:'ok',redis:'ok'};
   else if(path.endsWith('/tasks/diagnostics'))body={redis:{configured:true,available:true,totals:{ready:1,processing:2,retry:0,dead:0,corrupt:0},queues:[]},health:{ok:true,issues:[]},outbox:{counts:{},unpublished:0},projection:{unprojected:0},trend:[]};
   else if(path.includes('/stats')||path.endsWith('/dashboard/ai-stats'))body=ai;
  }else{
   if(path.endsWith('/auth/web/refresh'))body={access_token:'learner-perf-fixture',token_type:'bearer',user};
   else if(path.endsWith('/users/me'))body=user;
   else if(path.endsWith('/stats/dashboard-v2'))body=learnerData;
   else if(path.endsWith('/stats/trends'))body=trends;
   else if(path.endsWith('/stats/dashboard-insights'))body={weak_topic_ranking:{items:[]}};
   else if(path.endsWith('/notifications/unread-count'))body={unread_count:3};
   else body={items:[],total:0,page:1,page_size:30};
  }
  await route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
 });
 await page.addInitScript(()=>{
  if(location.protocol==='http:'){localStorage.clear();sessionStorage.clear();} const perf=window.__dashboardPerf={long:[],frames:[],rects:0,fills:0,rolled:new Set()};
  document.addEventListener('animationsstart',event=>perf.rolled.add(event.target),true); new PerformanceObserver(list=>list.getEntries().forEach(e=>perf.long.push({start:e.startTime,duration:e.duration}))).observe({entryTypes:['longtask']});
  const rect=Element.prototype.getBoundingClientRect;Element.prototype.getBoundingClientRect=function(...args){perf.rects++;return rect.apply(this,args);};
  const fill=CanvasRenderingContext2D.prototype.fill;CanvasRenderingContext2D.prototype.fill=function(...args){perf.fills++;return fill.apply(this,args);};
  let previous=0;function frame(now){if(previous)perf.frames.push(now-previous);previous=now;requestAnimationFrame(frame);}requestAnimationFrame(frame);
 });
 await page.setViewportSize({width:1440,height:1000});
 const metrics=async()=>Object.fromEntries((await session.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]));
 const sample=async(label,action)=>{const before=await metrics();await page.evaluate(()=>{const p=window.__dashboardPerf;p.long=[];p.frames=[];p.rects=0;p.fills=0;});await action();const after=await metrics();return {label,...await page.evaluate(()=>{const p=window.__dashboardPerf;const f=[...p.frames].sort((a,b)=>a-b);return {longTasks:p.long.length,longMs:p.long.reduce((s,e)=>s+e.duration,0),maxFrameMs:Math.max(0,...f),p95FrameMs:f[Math.floor(f.length*.95)]??0,rects:p.rects,fills:p.fills,rolled:[...document.querySelectorAll('number-flow-react')].filter(e=>p.rolled.has(e)).length,numberFlows:document.querySelectorAll('number-flow-react').length,dom:document.querySelectorAll('*').length};}),taskMs:(after.TaskDuration-before.TaskDuration)*1000,scriptMs:(after.ScriptDuration-before.ScriptDuration)*1000,layoutMs:(after.LayoutDuration-before.LayoutDuration)*1000};};
 for(const nextMode of ['admin','user']){
  mode=nextMode;
  for(let run=0;run<3;run++){ for(const variant of ['baseline','optimized']){
   await page.goto('about:blank');requests=[];
   const load=await sample('load',async()=>{await page.goto('http://localhost:'+(variant==='baseline'?'3014':'3013')+'/dashboard',{waitUntil:'networkidle'});await page.locator('canvas').waitFor();await page.waitForTimeout(1800);});
   if(variant==='optimized'&&load.rolled!==4)throw new Error('Expected every core metric to roll: '+mode+' '+load.rolled); const canvas=page.locator('canvas').first();await canvas.scrollIntoViewIfNeeded();await page.waitForTimeout(150);
   const bounds=await canvas.boundingBox();
   const hover=await sample('hover',async()=>{for(let i=0;i<36;i++){await page.mouse.move(bounds.x+20+i/35*(bounds.width-40),bounds.y+bounds.height*.55);await page.waitForTimeout(18);}await page.waitForTimeout(150);});
   const rotate=await sample('rotate',async()=>{await page.mouse.move(bounds.x+bounds.width*.5,bounds.y+bounds.height*.5);await page.mouse.down();await page.mouse.move(bounds.x+bounds.width*.75,bounds.y+bounds.height*.7,{steps:24});await page.mouse.up();await page.waitForTimeout(350);});
   results.push({mode,run,variant,load,hover,rotate,requests:[...new Set(requests)]});
  }
 }
 } return {cpu:4,viewport:[1440,1000],results,errors};
}
