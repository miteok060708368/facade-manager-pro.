/* FACADE MANAGER PRO v1.0 */
const DEFAULT_SETTINGS={incomeRate:280,crewRate:260,currency:"MDL",language:"ru",autoBackup:true};
const STAGES=["Монтаж/демонтаж лесов","Утепление","Дюбелирование","Шлифовка","Чернение","Армировка / сетка","Армировка / уголок","Выравнивание правилом","Финишный слой","Грунтовка","Декоративная штукатурка (тинк)","Мойка окон","Прочие работы"];
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const money=n=>new Intl.NumberFormat("ru-RU",{maximumFractionDigits:2}).format(Number(n)||0)+" MDL";
const num=n=>Math.max(0,Number(n)||0), id=()=>crypto.randomUUID(), today=()=>new Date().toISOString().slice(0,10);
let page="dashboard", cache={projects:[],workers:[],worklogs:[],payments:[],crews:[],attendance:[],settings:DEFAULT_SETTINGS};
function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function toast(s){const t=$("#toast");t.textContent=s;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2400);}
async function refresh(){
  for(const k of ["projects","workers","worklogs","payments","crews","attendance"]) cache[k]=await DB.all(k);
  const saved=await DB.get("settings","main");cache.settings={...DEFAULT_SETTINGS,...(saved?.value||{})};
  render();
}
async function persist(store,obj){await DB.put(store,obj);if(store!=="backups"&&cache.settings.autoBackup) await DB.autoBackup();await refresh();toast("Сохранено");}
function projectName(pid){return cache.projects.find(x=>x.id===pid)?.name||"Удалённый объект";}
function workerName(wid){return cache.workers.find(x=>x.id===wid)?.name||"Неизвестный работник";}
function crewName(cid){return cache.crews.find(x=>x.id===cid)?.name||(cid?"Удалённая бригада":"Без бригады");}
function workUnit(stage,stored){if(stored)return stored;return (stage||"").toLowerCase().includes("уголок")||(stage||"").toLowerCase().includes("погон")?"м.п.":"м²";}
function workerLink(id){return `<button class="worker-link" data-view-worker="${id}">${esc(workerName(id))}</button>`;}
function workerDays(wid,from="0000-00",to="9999-99"){
 const dates=new Set(cache.attendance.filter(a=>a.workerId===wid&&a.date>=from&&a.date<=to&&a.status==="Работал").map(a=>a.date));
 // Ручная отметка отсутствия имеет приоритет над автоматической записью работ.
 cache.worklogs.filter(w=>w.workerId===wid&&w.date>=from&&w.date<=to&&!cache.attendance.some(a=>a.workerId===wid&&a.date===w.date&&a.source==="manual"&&a.status!=="Работал")).forEach(w=>dates.add(w.date));
 return dates.size;
}
function attendanceStatusOptions(selected="Работал"){return ["Работал","Отсутствовал","Выходной","Больничный"].map(x=>`<option ${selected===x?"selected":""}>${x}</option>`).join("");}
// Посещаемость автоматически формируется по факту внесённых работ.
// Ручные отметки сохраняются; автоматические записи обновляются/удаляются вместе с журналом работ.
async function syncAttendanceForDay(workerId,date){
 if(!workerId||!date)return;
 const logs=cache.worklogs.filter(w=>w.workerId===workerId&&w.date===date);
 const existing=(await DB.all("attendance")).find(a=>a.workerId===workerId&&a.date===date);
 if(logs.length){
  if(existing?.source==="manual")return;
  const latest=logs[logs.length-1],worker=cache.workers.find(w=>w.id===workerId);
  const crewId=latest.crewId??worker?.crewId??null;
  await DB.put("attendance",{id:existing?.id||id(),date,workerId,crewId,crewName:latest.crewName||crewName(crewId),status:"Работал",source:"worklog",worklogIds:logs.map(w=>w.id),projectIds:[...new Set(logs.map(w=>w.projectId))],stages:[...new Set(logs.map(w=>w.stage))],totalArea:logs.reduce((sum,w)=>sum+num(w.area),0),workRecords:logs.length});
 }else if(existing?.source==="worklog"){
  await DB.remove("attendance",existing.id);
 }
}
async function syncAllAttendanceFromWorklogs(){
 const keys=new Set(cache.worklogs.map(w=>`${w.workerId}::${w.date}`));
 for(const key of keys){const [workerId,date]=key.split("::");await syncAttendanceForDay(workerId,date);}
 const autoRecords=(await DB.all("attendance")).filter(a=>a.source==="worklog");
 for(const a of autoRecords)if(!keys.has(`${a.workerId}::${a.date}`))await DB.remove("attendance",a.id);
}
const SCAFFOLD_STAGE="Монтаж/демонтаж лесов";
function stageArea(projectId,stage){return cache.worklogs.filter(w=>w.projectId===projectId&&w.stage===stage).reduce((s,w)=>s+num(w.area),0);}
function projectFacadeProgress(projectId){
  // Леса и погонные этапы не входят в готовую площадь фасада.
  return Math.max(0,...STAGES.filter(s=>s!==SCAFFOLD_STAGE&&!s.toLowerCase().includes("уголок")).map(s=>stageArea(projectId,s)));
}
function stageSummary(projectId){
  return STAGES.map(stage=>({stage,area:stageArea(projectId,stage),unit:workUnit(stage,cache.worklogs.find(w=>w.projectId===projectId&&w.stage===stage)?.unit)})).filter(x=>x.area>0);
}
function activePage(p){page=p;$$(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.page===p));$(".sidebar").classList.remove("open");render();}
function title(){return ({dashboard:"Обзор",projects:"Объекты",workers:"Работники",crews:"Бригады",attendance:"Посещаемость",work:"Выполнение работ",payments:"Выплаты",reports:"Отчёты",backup:"Резервная копия"})[page]||"Обзор";}
function totals(){
 const income=cache.projects.reduce((s,p)=>s+num(p.acceptedArea)*num(p.incomeRate??cache.settings.incomeRate),0);
 const accrued=cache.worklogs.reduce((s,w)=>s+w.amount,0);
 const paid=cache.payments.reduce((s,p)=>s+p.amount,0);
 const expenses=accrued;return {area:cache.worklogs.filter(w=>workUnit(w.stage,w.unit)==="м²").reduce((s,w)=>s+w.area,0),linear:cache.worklogs.filter(w=>workUnit(w.stage,w.unit)==="м.п.").reduce((s,w)=>s+w.area,0),income,accrued,paid,owed:accrued-paid,gross:income-expenses};
}
function render(){
 $("#pageTitle").textContent=title();
 const views={dashboard:dashboard,projects:projects,workers:workers,crews:crewsPage,attendance:attendancePage,work:workPage,payments:payments,reports:reports,backup:backup};
 $("#content").innerHTML=views[page]();
 bindPage();
}
function stat(label,value,note,cls=""){return `<div class="card"><div class="stat-label">${label}</div><div class="stat-value ${cls}">${value}</div><div class="stat-note">${note}</div></div>`;}
function dashboard(){
 const t=totals(),recent=[...cache.worklogs].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,6);
 const live=cache.projects.filter(p=>p.status!=="Завершён");
 return `<div class="grid stats">
 ${stat("ЗАРАБОТАНО ПО ОБЪЁМУ",money(t.income),`${cache.projects.reduce((s,p)=>s+num(p.acceptedArea),0).toLocaleString("ru-RU")} м² принято заказчиком`)}
 ${stat("НАЧИСЛЕНО БРИГАДЕ",money(t.accrued),"Фактические начисления")}
 ${stat("ВЫПЛАЧЕНО",money(t.paid),"Все зарегистрированные выплаты")}
 ${stat("ВАЛОВАЯ РАЗНИЦА",money(t.gross),"До прочих расходов и налогов",t.gross>=0?"green":"red")}
 </div>
 <div class="grid two-col">
  <div class="card"><div class="split"><div><b>Текущие объекты</b><div class="stat-note">Объекты, которые ещё не закрыты</div></div><button class="btn small" data-action="new-project">+ Объект</button></div>
  ${live.length?live.map(p=>{const done=projectFacadeProgress(p.id);const pct=p.area?Math.min(100,done/p.area*100):0;const stages=stageSummary(p.id);return `<div style="margin-top:18px"><div class="split"><b>${esc(p.name)}</b><span class="muted">${done} / ${p.area} м² по максимальному этапу</span></div><div class="progress" style="margin-top:9px"><span style="width:${pct}%"></span></div><div class="stat-note" style="margin-top:6px">${pct.toFixed(1)}% · ${esc(p.address||"Адрес не указан")}</div>${stages.length?`<div class="stage-summary">${stages.map(x=>`<div class="kpi-line"><span>${esc(x.stage)}</span><b>${x.area.toLocaleString("ru-RU")} ${x.unit}</b></div>`).join("")}</div>`:""}</div>`}).join(""):`<div class="empty">Пока нет объектов. Создай первый объект.</div>`}
  </div>
  <div class="card"><b>Финансовый контроль</b><div class="stat-note">Текущие настройки расчёта</div>
   <div class="kpi-line"><span>Цена заказчика</span><b>${cache.settings.incomeRate} MDL/м²</b></div>
   <div class="kpi-line"><span>План выплат бригаде</span><b>${cache.settings.crewRate} MDL/м²</b></div>
   <div class="kpi-line"><span>Разница</span><b class="green">${cache.settings.incomeRate-cache.settings.crewRate} MDL/м²</b></div>
   <div class="kpi-line"><span>Долг перед работниками</span><b>${money(t.owed)}</b></div>
   <div class="hint" style="margin-top:13px">Прогресс объекта считается по максимальному объёму одного фасадного этапа. Леса учитываются отдельно и не увеличивают готовую площадь фасада.</div>
  </div>
 </div>
 <div class="section-head"><div><h2>Последние выполненные работы</h2><p>Недавние записи по объектам и работникам</p></div><button class="btn secondary small" data-page="work">Все записи</button></div>
 ${table(recent,[["date","Дата"],["projectId","Объект",v=>esc(projectName(v))],["workerId","Работник",v=>workerLink(v)],["stage","Этап"],["area","Объём",(v,r)=>v+" "+workUnit(r.stage,r.unit)],["amount","Начислено",v=>money(v)]])}`;
}
function table(rows,cols){
 if(!rows.length)return `<div class="card empty">Нет данных для отображения</div>`;
 return `<div class="table-wrap"><table class="data-table"><thead><tr>${cols.map(c=>`<th>${c[1]}</th>`).join("")}</tr></thead><tbody>${rows.map(r=>`<tr>${cols.map(c=>`<td>${c[2]?c[2](r[c[0]],r):esc(r[c[0]]??"—")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function projects(){
 return `<div class="section-head"><div><h2>Реестр объектов</h2><p>Нажми на название или «Открыть», чтобы увидеть полную карточку объекта</p></div><button class="btn" data-action="new-project">+ Добавить объект</button></div>
 ${table(cache.projects,[["name","Название",(v,r)=>`<button class="worker-link" data-view-project="${r.id}">${esc(v)}</button>`],["address","Адрес"],["area","Площадь",v=>v+" м²"],["acceptedArea","Принято",v=>(v||0)+" м²"],["status","Статус",v=>`<span class="pill ${v==="Завершён"?"gray":""}">${esc(v)}</span>`],["startDate","Начало"],["id","Действия",(_,r)=>`<div class="actions"><button class="btn small" data-view-project="${r.id}">Открыть</button><button class="btn secondary small" data-edit-project="${r.id}">Изменить</button><button class="btn danger small" data-delete-project="${r.id}">Удалить</button></div>`]])}`;
}
function viewProject(projectId){
 const p=cache.projects.find(x=>x.id===projectId);if(!p)return;
 const logs=cache.worklogs.filter(w=>w.projectId===projectId).sort((a,b)=>(b.date||"").localeCompare(a.date||""));
 const attendance=cache.attendance.filter(a=>(a.projectIds||[]).includes(projectId)||logs.some(w=>w.workerId===a.workerId&&w.date===a.date));
 const stageTotals=STAGES.map(stage=>({stage,area:logs.filter(w=>w.stage===stage).reduce((n,w)=>n+num(w.area),0),unit:workUnit(stage,logs.find(w=>w.stage===stage)?.unit),amount:logs.filter(w=>w.stage===stage).reduce((n,w)=>n+num(w.amount),0)})).filter(x=>x.area||x.amount);
 const people=[...new Set(logs.map(w=>w.workerId))].map(wid=>({name:workerName(wid),crew:crewName(cache.workers.find(w=>w.id===wid)?.crewId),days:new Set(logs.filter(w=>w.workerId===wid).map(w=>w.date)).size,area:logs.filter(w=>w.workerId===wid).reduce((n,w)=>n+num(w.area),0)}));
 const sum=logs.reduce((n,w)=>n+num(w.amount),0),accepted=num(p.acceptedArea)*num(p.incomeRate??cache.settings.incomeRate);
 const workRows=logs.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Дата</th><th>Работник</th><th>Этап</th><th>Объём</th><th>Начислено</th><th>Комментарий</th></tr></thead><tbody>${logs.map(w=>`<tr><td>${esc(w.date)}</td><td>${workerLink(w.workerId)}</td><td>${esc(w.stage)}</td><td>${num(w.area)} ${workUnit(w.stage,w.unit)}</td><td>${money(w.amount)}</td><td>${esc(w.note||"—")}</td></tr>`).join("")}</tbody></table></div>`:`<div class="empty">По объекту пока нет записей работ.</div>`;
 modal(`Объект: ${esc(p.name)}`,`<div class="grid stats worker-stats">${stat("ПЛОЩАДЬ ОБЪЕКТА",num(p.area)+" м²","Общий объём")}${stat("ПРИНЯТО ЗАКАЗЧИКОМ",num(p.acceptedArea)+" м²","Подтверждённая площадь")}${stat("ДОХОД ПО ПРИНЯТОМУ",money(accepted),`${p.incomeRate??cache.settings.incomeRate} MDL/м²`)}${stat("НАЧИСЛЕНО РАБОТНИКАМ",money(sum),`${logs.length} записей работ`)}</div>
 <div class="kpi-line"><span>Адрес</span><b>${esc(p.address||"—")}</b></div><div class="kpi-line"><span>Заказчик</span><b>${esc(p.customer||"—")}</b></div><div class="kpi-line"><span>Плановое завершение</span><b>${esc(p.endDate||"—")}</b></div><div class="kpi-line"><span>Примечание</span><b>${esc(p.note||"—")}</b></div><div class="kpi-line"><span>Статус</span><b>${esc(p.status||"—")}</b></div><div class="kpi-line"><span>Дата начала</span><b>${esc(p.startDate||"—")}</b></div><div class="kpi-line"><span>Бригады / работники</span><b>${people.length}</b></div>
 <h3>Чертежи и фотографии</h3>${(p.attachments||[]).length?`<div class="attachment-list">${p.attachments.map(a=>`<a class="attachment-item" href="${a.data}" target="_blank" rel="noopener">${a.type?.startsWith("image/")?`<img src="${a.data}" alt="${esc(a.name)}">`:`<span class="file-icon">PDF</span>`}<span>${esc(a.name)}</span><span class="muted">Открыть</span></a>`).join("")}</div>`:`<div class="empty">Файлы пока не добавлены. Добавь чертежи через «Изменить объект».</div>`}<h3>Выполнение по этапам</h3>${table(stageTotals,[["stage","Этап"],["area","Объём",(v,r)=>v+" "+workUnit(r.stage,r.unit)],["amount","Начислено",v=>money(v)]])}
 <h3>Работники на объекте</h3>${table(people,[["name","Работник"],["crew","Бригада"],["days","Рабочих дней"],["area","Объём, м²",v=>v+" м²"]])}
 <h3>История работ и комментарии</h3>${workRows}`);
}
function workers(){
 return `<div class="section-head"><div><h2>Команда</h2><p>Персональный учёт объёма, начислений и выплат</p></div><button class="btn" data-action="new-worker">+ Добавить работника</button></div>
 ${table(cache.workers.map(w=>({...w,area:cache.worklogs.filter(x=>x.workerId===w.id&&workUnit(x.stage,x.unit)==="м²").reduce((s,x)=>s+x.area,0),linear:cache.worklogs.filter(x=>x.workerId===w.id&&workUnit(x.stage,x.unit)==="м.п.").reduce((s,x)=>s+x.area,0),accrued:cache.worklogs.filter(x=>x.workerId===w.id).reduce((s,x)=>s+x.amount,0),paid:cache.payments.filter(x=>x.workerId===w.id).reduce((s,x)=>s+x.amount,0)})),[["id","Работник",(_,r)=>`<button class="worker-link" data-view-worker="${r.id}">${esc(r.name)}</button>`],["crewId","Бригада",v=>esc(crewName(v))],["role","Специальность"],["phone","Телефон"],["id","Дни",(_,r)=>workerDays(r.id)],["area","Объём",(v,r)=>v+" м² · "+r.linear+" м.п."],["accrued","Начислено",v=>money(v)],["paid","Выплачено",v=>money(v)],["id","Долг",(_,r)=>`<b>${money(r.accrued-r.paid)}</b>`],["id","Действия",(_,r)=>`<div class="actions"><button class="btn secondary small" data-edit-worker="${r.id}">Изменить</button><button class="btn danger small" data-delete-worker="${r.id}">Удалить</button></div>`]])}`;
}
function crewsPage(){
 const rows=cache.crews.map(c=>({...c,people:cache.workers.filter(w=>w.crewId===c.id).length,days:cache.attendance.filter(a=>a.crewId===c.id&&a.status==="Работал").length}));
 return `<div class="section-head"><div><h2>Бригады</h2><p>Создавай дополнительные бригады и распределяй работников между ними</p></div><button class="btn" data-action="new-crew">+ Добавить бригаду</button></div>
 ${rows.length?table(rows,[["name","Название"],["foreman","Бригадир"],["people","Работников"],["days","Человеко-дней"],["id","Действия",(_,r)=>`<div class="actions"><button class="btn secondary small" data-edit-crew="${r.id}">Изменить</button><button class="btn danger small" data-delete-crew="${r.id}">Удалить</button></div>`]]):`<div class="card empty">Бригад пока нет. Создай первую бригаду, затем назначай работников через их карточки.</div>`}
 <div class="hint" style="margin-top:14px">Перевод работника в другую бригаду не меняет прошлые записи посещаемости: история сохраняет бригаду, в которой человек был отмечен в тот день.</div>`;
}
function attendancePage(){
 const month=(new Date()).toISOString().slice(0,7),crewFilter=$("#attendanceCrew")?.value||"all",monthFilter=$("#attendanceMonth")?.value||month,workerFilter=$("#attendanceWorker")?.value||"all";
 const from=monthFilter+"-01",to=monthFilter+"-31";
 const people=cache.workers.filter(w=>w.active!==false&&(crewFilter==="all"||w.crewId===crewFilter));
 const selected=people.find(w=>w.id===workerFilter)||people[0];
 const records=cache.attendance.filter(a=>a.date>=from&&a.date<=to&&(crewFilter==="all"||a.crewId===crewFilter));
 const daysInMonth=new Date(Number(monthFilter.slice(0,4)),Number(monthFilter.slice(5,7)),0).getDate();
 const firstDay=(new Date(monthFilter+"-01T12:00:00").getDay()+6)%7;
 const calendar=selected?`<div class="calendar-head"><div><b>${esc(selected.name)}</b><div class="stat-note">${esc(crewName(selected.crewId))} · ${monthFilter}</div></div><button class="btn small" data-mark-one="${selected.id}" data-mark-date="${today().startsWith(monthFilter)?today():monthFilter+"-01"}">Отметить день</button></div><div class="calendar-grid">${["Пн","Вт","Ср","Чт","Пт","Сб","Вс"].map(x=>`<div class="calendar-weekday">${x}</div>`).join("")}${Array.from({length:firstDay},()=>'<div class="calendar-empty"></div>').join("")}${Array.from({length:daysInMonth},(_,i)=>{const date=monthFilter+"-"+String(i+1).padStart(2,"0"),rec=cache.attendance.find(a=>a.workerId===selected.id&&a.date===date),log=cache.worklogs.some(w=>w.workerId===selected.id&&w.date===date),status=rec?.status||(log?"Работал":"Не отмечен"),cls=status==="Работал"?"present":status==="Отсутствовал"?"absent":status==="Больничный"?"sick":"unmarked";return `<button class="calendar-day ${cls}" data-mark-one="${selected.id}" data-mark-date="${date}" title="${esc(status)}"><b>${i+1}</b><small>${status==="Работал"?"Был":status==="Отсутствовал"?"Нет":status==="Больничный"?"Бол": "—"}</small></button>`}).join("")}</div><div class="calendar-legend"><span class="present-dot">● Был</span><span class="absent-dot">● Отсутствовал</span><span class="sick-dot">● Больничный</span><span>○ Не отмечен</span></div>`:`<div class="empty">Нет работников для выбранной бригады.</div>`;
 const summary=people.map(w=>{const own=records.filter(a=>a.workerId===w.id);return {id:w.id,name:w.name,crew:crewName(w.crewId),days:workerDays(w.id,from,to),absent:own.filter(a=>a.status==="Отсутствовал").length};});
 return `<div class="section-head"><div><h2>Посещаемость</h2><p>Отмечай каждого работника отдельно. Календарь показывает историю по дням.</p></div></div>
 <div class="filters attendance-filters"><select id="attendanceCrew"><option value="all" ${crewFilter==="all"?"selected":""}>Все бригады</option>${cache.crews.map(c=>`<option value="${c.id}" ${crewFilter===c.id?"selected":""}>${esc(c.name)}</option>`).join("")}</select><select id="attendanceWorker"><option value="all">Выбери работника</option>${people.map(w=>`<option value="${w.id}" ${selected?.id===w.id?"selected":""}>${esc(w.name)}</option>`).join("")}</select><input id="attendanceMonth" type="month" value="${monthFilter}"></div>
 <div class="grid stats">${stat("РАБОТНИКОВ",people.length,"В выбранной бригаде")}${stat("ОТМЕТОК",records.length,"За выбранный месяц")}${stat("ОТСУТСТВИЙ",records.filter(a=>a.status==="Отсутствовал").length,"За выбранный месяц")}${stat("БОЛЬНИЧНЫХ",records.filter(a=>a.status==="Больничный").length,"За выбранный месяц")}</div>
 <div class="card attendance-calendar-card">${calendar}</div>
 <div class="section-head"><div><h2>Работники</h2><p>Нажми на имя, чтобы открыть карточку; отметка дня — отдельной кнопкой</p></div></div>
 ${table(people.map(w=>({id:w.id,name:w.name,crew:crewName(w.crewId),days:workerDays(w.id,from,to),absent:records.filter(a=>a.workerId===w.id&&a.status==="Отсутствовал").length})),[["name","Работник",(v,r)=>workerLink(r.id)],["crew","Бригада"],["days","Отработано дней"],["absent","Отсутствий"],["id","Действия",(_,r)=>`<button class="btn small" data-mark-one="${r.id}" data-mark-date="${today().startsWith(monthFilter)?today():monthFilter+"-01"}">Отметить</button>`]])}
 <div class="section-head"><div><h2>История отметок</h2><p>Все сохранённые записи за месяц</p></div><button class="btn secondary small" data-action="export-attendance">Экспорт CSV</button></div>
 ${table(records.map(a=>({...a,worker:workerName(a.workerId),crew:a.crewName||crewName(a.crewId)})),[["date","Дата"],["worker","Работник",(v,r)=>workerLink(r.workerId)],["crew","Бригада"],["status","Статус"],["id","Действия",(_,r)=>`<button class="btn danger small" data-delete-attendance="${r.id}">Удалить</button>`]])}`;
}
async function markOneAttendance(workerId,date){
 const worker=cache.workers.find(w=>w.id===workerId);if(!worker)return;
 const existing=cache.attendance.find(a=>a.workerId===workerId&&a.date===date);
 modal(`Посещаемость: ${esc(worker.name)}`,`<div class="form-grid"><div class="field"><label>Дата</label><input name="date" type="date" value="${date}" required></div><div class="field"><label>Статус</label><select name="status">${attendanceStatusOptions(existing?.status|| (cache.worklogs.some(w=>w.workerId===workerId&&w.date===date)?"Работал":"Отсутствовал"))}</select></div><div class="field full"><label>Комментарий</label><input name="note" value="${esc(existing?.note||"")}" placeholder="Причина отсутствия или примечание"></div></div>`);
 $("#modalForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),newDate=f.get("date"),oldRec=cache.attendance.find(a=>a.workerId===workerId&&a.date===newDate);await DB.put("attendance",{id:oldRec?.id||existing?.id||id(),date:newDate,workerId,crewId:worker.crewId||null,crewName:crewName(worker.crewId),status:f.get("status"),note:f.get("note"),source:"manual"});if(cache.settings.autoBackup)await DB.autoBackup();closeModal();await refresh();toast("Отметка сохранена");};
}
function workPage(){
 return `<div class="section-head"><div><h2>Журнал выполнения</h2><p>Каждая запись создаёт начисление конкретному работнику</p></div><button class="btn" data-action="new-work">+ Внести работу</button></div>
 <div class="hint">Каждый этап ведётся отдельно: одинаковые квадратные метры могут быть записаны на разных этапах, но не суммируются как готовая площадь фасада. Монтаж/демонтаж лесов учитывается отдельно. Начисление работнику = объём этапа × ставка этого этапа.</div>
 <div style="height:14px"></div>
 ${table([...cache.worklogs].sort((a,b)=>b.date.localeCompare(a.date)),[["date","Дата"],["projectId","Объект",v=>esc(projectName(v))],["workerId","Работник",v=>workerLink(v)],["stage","Этап"],["area","Объём",(v,r)=>v+" "+workUnit(r.stage,r.unit)],["rate","Ставка",(v,r)=>money(v)+"/"+workUnit(r.stage,r.unit)],["amount","Начислено",v=>money(v)],["id","",(_,r)=>`<button class="btn danger small" data-delete-work="${r.id}">Удалить</button>`]])}`;
}
function payments(){
 return `<div class="section-head"><div><h2>Выплаты работникам</h2><p>Фиксация авансов и окончательных расчётов</p></div><button class="btn" data-action="new-payment">+ Зарегистрировать выплату</button></div>
 ${table([...cache.payments].sort((a,b)=>b.date.localeCompare(a.date)),[["date","Дата"],["workerId","Работник",v=>workerLink(v)],["amount","Сумма",v=>money(v)],["note","Комментарий"],["id","",(_,r)=>`<button class="btn danger small" data-delete-payment="${r.id}">Удалить</button>`]])}`;
}
function reports(){
 const t=totals(),workers=cache.workers.map(w=>{const logs=cache.worklogs.filter(x=>x.workerId===w.id),ac=logs.reduce((s,x)=>s+x.amount,0),pd=cache.payments.filter(x=>x.workerId===w.id).reduce((s,x)=>s+x.amount,0);return {id:w.id,name:w.name,area:logs.filter(x=>workUnit(x.stage,x.unit)==="м²").reduce((s,x)=>s+x.area,0),linear:logs.filter(x=>workUnit(x.stage,x.unit)==="м.п.").reduce((s,x)=>s+x.area,0),ac, pd, debt:ac-pd};});
 const months={};cache.worklogs.filter(w=>workUnit(w.stage,w.unit)==="м²").forEach(w=>{const m=(w.date||"").slice(0,7)||"Без даты";months[m]=(months[m]||0)+w.area;});
 const max=Math.max(1,...Object.values(months));
 return `<div class="grid stats">${stat("ОБЪЁМ ПО ЖУРНАЛУ",t.area.toLocaleString("ru-RU")+" м² · "+t.linear.toLocaleString("ru-RU")+" м.п.","Единицы измерения учитываются раздельно")}${stat("НАЧИСЛЕНИЯ",money(t.accrued),"Сумма работ")}${stat("ВЫПЛАТЫ",money(t.paid),"Деньги, выданные работникам")}${stat("НЕОПЛАЧЕНО",money(t.owed),"Начислено минус выплачено",t.owed>0?"red":"green")}</div>
 <div class="grid two-col"><div class="card"><b>Объём по месяцам (м²)</b><div class="chart-bars">${Object.entries(months).sort().slice(-8).map(([m,v])=>`<div class="bar-col"><div class="bar-track"><div class="bar-fill" style="height:${v/max*100}%"></div></div><div class="bar-label">${esc(m.slice(5))}</div><div class="bar-value">${v} м²</div></div>`).join("")||'<div class="empty">Нет данных</div>'}</div></div><div class="card"><b>Финансовая сводка</b><div class="kpi-line"><span>Доход по принятой площади</span><b>${money(t.income)}</b></div><div class="kpi-line"><span>Начислено бригаде</span><b>${money(t.accrued)}</b></div><div class="kpi-line"><span>Валовая разница</span><b class="${t.gross>=0?"green":"red"}">${money(t.gross)}</b></div><div class="kpi-line"><span>Фактически выплачено</span><b>${money(t.paid)}</b></div></div></div>
 <div class="section-head"><div><h2>Отчёт по работникам</h2><p>Персональная производительность и взаиморасчёты</p></div><button class="btn secondary small" data-action="export-csv">Экспорт CSV</button></div>
 ${table(workers,[["name","Работник",(v,r)=>workerLink(r.id)],["area","Объём",(v,r)=>v+" м² · "+r.linear+" м.п."],["ac","Начислено",v=>money(v)],["pd","Выплачено",v=>money(v)],["debt","Остаток",v=>money(v)]])}`;
}
function backup(){
 return `<div class="grid two-col"><div class="card"><h2 style="margin-top:0">Резервное копирование</h2><p class="muted">Автоматические локальные снимки базы создаются после изменений. Хранятся последние 20 снимков.</p><div class="hint">Автосохранение: <b>${cache.settings.autoBackup?"включено":"выключено"}</b>. Для защиты от потери телефона регулярно скачивай JSON-файл и храни его отдельно.</div><div class="btn-row" style="margin-top:16px"><button class="btn" data-action="export-json">Скачать резервную копию</button><button class="btn secondary" data-action="import-json">Восстановить из файла</button></div><input id="importFile" type="file" accept="application/json,.json" class="hide"></div>
 <div class="card"><h2 style="margin-top:0">Настройки расчёта</h2><div class="kpi-line"><span>Доход от заказчика</span><b>${cache.settings.incomeRate} MDL/м²</b></div><div class="kpi-line"><span>План выплат бригаде</span><b>${cache.settings.crewRate} MDL/м²</b></div><button class="btn secondary" style="margin-top:14px" data-action="settings">Изменить ставки</button><div class="hint danger-hint" style="margin-top:15px">Данные этой версии хранятся в браузере одного устройства. Очистка данных Safari может удалить базу. Не удаляй данные сайта без резервной копии.</div></div></div>
 <div class="section-head"><div><h2>Последние автоматические снимки</h2><p>Локальная история резервных копий</p></div></div>
 ${table((awaitBackupsCache||[]).slice(0,10),[["date","Дата снимка",v=>new Date(v).toLocaleString("ru-RU")],["id","Тип",v=>v.startsWith("auto-")?"Автоматический":"Ручной"]])}`;
}
let awaitBackupsCache=[];
async function refreshBackups(){awaitBackupsCache=(await DB.all("backups")).sort((a,b)=>b.date.localeCompare(a.date));}
function selectOptions(items,label){return items.map(x=>`<option value="${x.id}">${esc(x[label])}</option>`).join("");}
function modal(title,body,submitText="Сохранить"){
 $("#modalRoot").innerHTML=`<div class="modal-backdrop"><form class="modal" id="modalForm"><h2>${title}</h2>${body}<div class="modal-actions"><button type="button" class="btn secondary" data-close>Отмена</button><button class="btn" type="submit">${submitText}</button></div></form></div>`;
 $("[data-close]").onclick=closeModal;$(".modal-backdrop").onclick=e=>{if(e.target.classList.contains("modal-backdrop"))closeModal();};$("#modalForm").addEventListener("click",e=>{const volume=e.target.closest("[data-worker-volume]"),worker=e.target.closest("[data-view-worker]");if(volume){e.preventDefault();viewWorkerVolume(volume.dataset.workerVolume);}else if(worker){e.preventDefault();viewWorker(worker.dataset.viewWorker);}});
}
function closeModal(){$("#modalRoot").innerHTML="";}
function field(label,name,value="",type="text",extra=""){return `<div class="field"><label>${label}</label><input name="${name}" type="${type}" value="${esc(value)}" ${extra}></div>`;}
async function formProject(old){
 modal(old?"Изменить объект":"Новый объект",`<div class="form-grid">${field("Название объекта *","name",old?.name||"")}${field("Адрес","address",old?.address||"")}${field("Заказчик","customer",old?.customer||"")}${field("Плановая дата завершения","endDate",old?.endDate||"","date")} ${field("Площадь объекта, м² *","area",old?.area||"","number",'min="0.01" step="0.01" required')}${field("Принято заказчиком, м²","acceptedArea",old?.acceptedArea??0,"number",'min="0" step="0.01"')}${field("Дата начала","startDate",old?.startDate||today(),"date")}<div class="field"><label>Статус</label><select name="status"><option ${old?.status==="В работе"?"selected":""}>В работе</option><option ${old?.status==="Ожидает"?"selected":""}>Ожидает</option><option ${old?.status==="Завершён"?"selected":""}>Завершён</option></select></div>${field("Цена заказчика, MDL/м²","incomeRate",old?.incomeRate??cache.settings.incomeRate,"number",'min="0" step="0.01"')}<div class="field full"><label>Примечание по объекту</label><textarea name="note">${esc(old?.note||"")}</textarea></div><div class="field full"><label>Чертежи и фотографии объекта (PDF, JPG, PNG)</label><input name="projectFiles" id="projectFiles" type="file" accept="image/*,.pdf,application/pdf" multiple><div id="projectAttachments" class="attachment-list">${(old?.attachments||[]).map((a,i)=>`<div class="attachment-item">${a.type?.startsWith("image/")?`<img src="${a.data}" alt="${esc(a.name)}">`:`<span class="file-icon">PDF</span>`}<span>${esc(a.name)}</span><button type="button" class="btn danger small" data-remove-attachment="${i}">Удалить</button></div>`).join("")}</div><div class="stat-note">Файлы сохраняются внутри карточки объекта на этом устройстве.</div></div></div>`);
 $("#modalForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),attachments=[...(old?.attachments||[])];for(const file of (f.getAll("projectFiles")||[])){if(!file||!file.size)continue;const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(file);});attachments.push({id:id(),name:file.name,type:file.type,data,size:file.size});}await persist("projects",{id:old?.id||id(),name:f.get("name").trim(),address:f.get("address"),customer:f.get("customer"),endDate:f.get("endDate"),note:f.get("note"),area:num(f.get("area")),acceptedArea:num(f.get("acceptedArea")),startDate:f.get("startDate"),status:f.get("status"),incomeRate:num(f.get("incomeRate")),attachments});closeModal();};
 const filesEl=$("#projectFiles");if(filesEl)filesEl.onchange=()=>{const list=$("#projectAttachments");for(const file of filesEl.files){const item=document.createElement("div");item.className="attachment-item";item.textContent=`Будет добавлен: ${file.name}`;list.appendChild(item);}};
 $$ ("[data-remove-attachment]").forEach(b=>b.onclick=()=>{const at=Number(b.dataset.removeAttachment);const copy={...(old||{}),attachments:[...(old?.attachments||[])]};copy.attachments.splice(at,1);formProject(copy);});
}
async function formWorker(old){
 modal(old?"Изменить работника":"Новый работник",`<div class="form-grid">${field("ФИО *","name",old?.name||"")}${field("Телефон","phone",old?.phone||"")}${field("Специальность","role",old?.role||"Мастер")}<div class="field"><label>Бригада</label><select name="crewId"><option value="">Без бригады</option>${cache.crews.map(c=>`<option value="${c.id}" ${old?.crewId===c.id?"selected":""}>${esc(c.name)}</option>`).join("")}</select></div>${field("Индивидуальная ставка, MDL/м²","rate",old?.rate??cache.settings.crewRate,"number",'min="0" step="0.01"')}<div class="field full"><label>Комментарий</label><input name="note" value="${esc(old?.note||"")}"></div></div>`);
 $("#modalForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);await persist("workers",{id:old?.id||id(),name:f.get("name").trim(),phone:f.get("phone"),role:f.get("role"),crewId:f.get("crewId")||null,rate:num(f.get("rate")),note:f.get("note"),active:true});closeModal();};
}
async function formCrew(old){
 modal(old?"Изменить бригаду":"Новая бригада",`<div class="form-grid">${field("Название бригады *","name",old?.name||"Бригада №"+(cache.crews.length+1))}${field("Бригадир","foreman",old?.foreman||"")}</div>`);
 $("#modalForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);await persist("crews",{id:old?.id||id(),name:f.get("name").trim(),foreman:f.get("foreman").trim(),active:true});closeModal();};
}
async function formAttendance(){
 if(!cache.workers.length){toast("Сначала добавь работников");return;}
 const crewOptions=cache.crews.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join("");
 modal("Отметить посещаемость",`<div class="form-grid"><div class="field"><label>Дата</label><input name="date" type="date" value="${today()}" required></div><div class="field"><label>Бригада</label><select name="crewId" id="markCrew"><option value="all">Все работники</option>${crewOptions}</select></div></div><div class="hint" style="margin:12px 0">Если по работнику внесена выполненная работа за эту дату, программа автоматически поставит «Работал». Здесь можно вручную указать отсутствие, выходной или больничный для дней без записей работ.</div><div id="attendanceMarkRows"></div>`);
 const draw=()=>{const cid=$("#markCrew").value;const list=cache.workers.filter(w=>cid==="all"?(!!w.active||w.active===undefined):w.crewId===cid);$("#attendanceMarkRows").innerHTML=list.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Работник</th><th>Статус</th></tr></thead><tbody>${list.map(w=>{const existing=cache.attendance.find(a=>a.workerId===w.id&&a.date===$("#modalForm [name=date]").value);return `<tr><td>${esc(w.name)}<div class="stat-note">${esc(crewName(w.crewId))}</div></td><td><select name="status_${w.id}">${attendanceStatusOptions(existing?.status||"Работал")}</select></td></tr>`}).join("")}</tbody></table></div>`:`<div class="empty">В выбранной бригаде пока нет работников.</div>`;};
 $("#markCrew").onchange=draw;$("#modalForm [name=date]").onchange=draw;draw();
 $("#modalForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),date=f.get("date"),cid=f.get("crewId");const list=cache.workers.filter(w=>cid==="all"?(!!w.active||w.active===undefined):w.crewId===cid);for(const w of list){const status=f.get("status_"+w.id);if(!status)continue;const existing=cache.attendance.find(a=>a.workerId===w.id&&a.date===date);await DB.put("attendance",{id:existing?.id||id(),date,workerId:w.id,crewId:w.crewId||null,crewName:crewName(w.crewId),status,source:"manual"});}if(cache.settings.autoBackup)await DB.autoBackup();closeModal();await refresh();toast("Посещаемость сохранена");};
}
async function formWork(){
 if(!cache.projects.some(p=>p.status!=="Завершён")||!cache.workers.some(w=>w.active!==false)){toast("Сначала добавь объект и работников");return;}
 const crews=cache.crews.filter(c=>c.active!==false);
 const crewSelect=crews.length?`<div class="field"><label>Бригада *</label><select name="crewId" id="workCrew" required>${crews.map((c,i)=>`<option value="${c.id}" ${i===0?"selected":""}>${esc(c.name)}</option>`).join("")}</select></div>`:`<div class="field"><label>Бригада</label><input value="Бригады ещё не созданы" disabled></div>`;
 modal("Внести выполненную работу",`<div class="form-grid"><div class="field"><label>Дата</label><input name="date" type="date" value="${today()}" required></div><div class="field"><label>Объект</label><select name="projectId" required>${selectOptions(cache.projects.filter(p=>p.status!=="Завершён"),"name")}</select></div>${crewSelect}<div class="field"><label>Работник *</label><select name="workerId" id="workWorker" required></select></div><div class="field"><label>Этап</label><select name="stage">${STAGES.map(s=>`<option>${s}</option>`).join("")}</select></div>${field("Объём *","area","","number",'min="0.01" step="0.01" required')}<div class="field"><label>Единица измерения</label><select name="unit" id="workUnit"><option value="м²">м² — квадратные метры</option><option value="м.п.">м.п. — погонные метры</option></select></div>${field("Ставка за единицу, MDL","rate",0,"number",'min="0" step="0.01" required')}<div class="field full"><label>Комментарий к выполненной работе</label><textarea name="note" placeholder="Замечания, качество, участок, дополнительные детали"></textarea></div></div><div class="hint" style="margin-top:12px">После сохранения работы посещаемость выбранного мастера за эту дату автоматически отмечается как «Работал». Список работников ограничен выбранной бригадой.</div>`);
 const crewEl=$("#workCrew"),workerEl=$("#workWorker"),stageEl=$("#modalForm [name=stage]"),unitEl=$("#workUnit"),rateLabel=$("#modalForm [name=rate]")?.closest(".field")?.querySelector("label");
 const updateUnit=()=>{const unit=stageEl.value.toLowerCase().includes("уголок")?"м.п.":"м²";unitEl.value=unit;if(rateLabel)rateLabel.textContent=`Ставка за единицу, MDL/${unit}`;};stageEl.onchange=updateUnit;updateUnit();
 const drawWorkers=()=>{const cid=crewEl?.value;const list=cache.workers.filter(w=>w.active!==false&&(!crews.length||w.crewId===cid));workerEl.innerHTML=list.length?selectOptions(list,"name"):"<option value=\"\">В выбранной бригаде нет работников</option>";workerEl.disabled=!list.length;};
 if(crewEl)crewEl.onchange=drawWorkers;drawWorkers();
 $("#modalForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),area=num(f.get("area")),rate=num(f.get("rate")),worker=cache.workers.find(w=>w.id===f.get("workerId"));const project=cache.projects.find(p=>p.id===f.get("projectId"));if(!worker||!project){toast("Проверь выбранную бригаду и работника");return;}if(crews.length&&worker.crewId!==f.get("crewId")){toast("Работник не относится к выбранной бригаде");return;}const unit=f.get("unit")||"м²";const currentStageArea=cache.worklogs.filter(w=>w.projectId===project.id&&w.stage===f.get("stage")&&workUnit(w.stage,w.unit)===unit).reduce((s,w)=>s+w.area,0);if(unit==="м²"&&currentStageArea+area>project.area&&!confirm("Общий объём этого этапа превысит площадь объекта. Всё равно сохранить?"))return;const planned=cache.projects.reduce((s,p)=>s+num(p.acceptedArea)*cache.settings.crewRate,0),accrued=cache.worklogs.reduce((s,w)=>s+w.amount,0)+area*rate;if(accrued>planned&&!confirm("Начисления превысят общий плановый фонд выплат по принятой площади. Продолжить?"))return;
 const worklog={id:id(),date:f.get("date"),projectId:project.id,workerId:worker.id,crewId:worker.crewId||null,crewName:crewName(worker.crewId),stage:f.get("stage"),area,unit,rate,amount:area*rate,note:f.get("note")};
 await DB.put("worklogs",worklog);cache.worklogs.push(worklog);await syncAttendanceForDay(worker.id,worklog.date);
 if(cache.settings.autoBackup)await DB.autoBackup();closeModal();await refresh();toast("Работа сохранена. Рабочий день и посещаемость отмечены автоматически");};
}
function viewWorker(workerId){
  const worker=cache.workers.find(w=>w.id===workerId);if(!worker)return;
  const logs=cache.worklogs.filter(w=>w.workerId===workerId).sort((a,b)=>(b.date||"").localeCompare(a.date||""));
  const paymentsList=cache.payments.filter(p=>p.workerId===workerId).sort((a,b)=>(b.date||"").localeCompare(a.date||""));
  const accrued=logs.reduce((sum,w)=>sum+num(w.amount),0),paid=paymentsList.reduce((sum,p)=>sum+num(p.amount),0);
  const workRows=logs.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Дата</th><th>Объект</th><th>Этап</th><th>Объём</th><th>Ставка</th><th>Начислено</th></tr></thead><tbody>${logs.map(w=>`<tr><td>${esc(w.date||"—")}</td><td>${esc(projectName(w.projectId))}</td><td>${esc(w.stage)}</td><td>${num(w.area)} ${workUnit(w.stage,w.unit)}</td><td>${money(w.rate)}/${workUnit(w.stage,w.unit)}</td><td><b>${money(w.amount)}</b></td></tr>`).join("")}</tbody></table></div>`:`<div class="empty">Выполненных работ пока нет.</div>`;
  const paymentRows=paymentsList.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Дата</th><th>Сумма</th><th>Комментарий</th></tr></thead><tbody>${paymentsList.map(p=>`<tr><td>${esc(p.date||"—")}</td><td><b>${money(p.amount)}</b></td><td>${esc(p.note||"—")}</td></tr>`).join("")}</tbody></table></div>`:`<div class="empty">Выплат пока нет.</div>`;
  modal(`История работника: ${esc(worker.name)}`,`<div class="kpi-line"><span>Бригада / специальность</span><b>${esc(crewName(worker.crewId))} · ${esc(worker.role||"—")}</b></div><div class="kpi-line"><span>Телефон</span><b>${esc(worker.phone||"—")}</b></div><div class="kpi-line"><span>Комментарий</span><b>${esc(worker.note||"—")}</b></div><div class="grid stats worker-stats">${stat("НАЧИСЛЕНО",money(accrued),`${logs.length} записей работ`)}${stat("ВЫПЛАЧЕНО",money(paid),`${paymentsList.length} выплат`)}${stat("ОСТАТОК",money(accrued-paid),"Начислено минус выплачено",accrued-paid>=0?"green":"red")}${stat("ОТРАБОТАНО ДНЕЙ",workerDays(workerId),"По журналу посещаемости")}${`<button type="button" class="card stat-card-button" data-worker-volume="${workerId}"><div class="stat-label">ОБЪЁМ ЗАПИСЕЙ</div><div class="stat-value">${logs.filter(w=>workUnit(w.stage,w.unit)==="м²").reduce((sum,w)=>sum+num(w.area),0).toLocaleString("ru-RU")} м² · ${logs.filter(w=>workUnit(w.stage,w.unit)==="м.п.").reduce((sum,w)=>sum+num(w.area),0).toLocaleString("ru-RU")} м.п.</div><div class="stat-note">Нажми, чтобы открыть этапы, дни и комментарии</div></button>`}</div><h3>Выполненные работы</h3>${workRows}<h3 style="margin-top:22px">История выплат и авансов</h3>${paymentRows}`);
}
function viewWorkerVolume(workerId){
 const worker=cache.workers.find(w=>w.id===workerId);if(!worker)return;
 const logs=cache.worklogs.filter(w=>w.workerId===workerId).sort((a,b)=>(b.date||"").localeCompare(a.date||""));
 const byStage=STAGES.map(stage=>({stage,area:logs.filter(w=>w.stage===stage).reduce((n,w)=>n+num(w.area),0),amount:logs.filter(w=>w.stage===stage).reduce((n,w)=>n+num(w.amount),0),count:logs.filter(w=>w.stage===stage).length})).filter(x=>x.count);
 const attendance=cache.attendance.filter(a=>a.workerId===workerId).sort((a,b)=>(b.date||"").localeCompare(a.date||""));
 const days=[...new Set([...logs.map(w=>w.date),...attendance.map(a=>a.date)])].filter(Boolean).sort().reverse();
 modal(`Объёмы и рабочие дни: ${esc(worker.name)}`,`<div class="grid stats worker-stats">${stat("РАБОЧИХ ДНЕЙ",workerDays(workerId),"Уникальные даты с работами или отметкой")}${stat("ЗАПИСЕЙ РАБОТ",logs.length,"Все этапы")}${stat("ОБЪЁМЫ",logs.filter(w=>workUnit(w.stage,w.unit)==="м²").reduce((n,w)=>n+num(w.area),0)+" м² · "+logs.filter(w=>workUnit(w.stage,w.unit)==="м.п.").reduce((n,w)=>n+num(w.area),0)+" м.п.","Раздельный учёт единиц")}${stat("НАЧИСЛЕНО",money(logs.reduce((n,w)=>n+num(w.amount),0)),"По журналу работ")}</div><h3>Метраж по каждому этапу</h3>${table(byStage,[["stage","Этап"],["area","Метры",(v,r)=>v+" "+workUnit(r.stage,logs.find(w=>w.stage===r.stage)?.unit)],["count","Записей"],["amount","Начислено",v=>money(v)]])}<h3>Рабочие дни и посещаемость</h3>${table(days.map(date=>({date,projects:[...new Set(logs.filter(w=>w.date===date).map(w=>projectName(w.projectId)))].join(", "),stages:[...new Set(logs.filter(w=>w.date===date).map(w=>w.stage))].join(", "),status:attendance.find(a=>a.date===date)?.status||"Работал по журналу работ"})),[["date","Дата"],["projects","Объекты"],["stages","Этапы"],["status","Статус"]])}<h3>Комментарии к работам</h3>${table(logs.map(w=>({date:w.date,project:projectName(w.projectId),stage:w.stage,area:w.area,note:w.note||"—"})),[["date","Дата"],["project","Объект"],["stage","Этап"],["area","Объём",v=>v+" м²"],["note","Комментарий"]])}<h3>Все отметки посещаемости</h3>${table(attendance,[["date","Дата"],["status","Статус"],["crewName","Бригада"]])}`);
}
async function formPayment(){
 if(!cache.workers.length){toast("Сначала добавь работника");return;}
 modal("Зарегистрировать выплату",`<div class="form-grid"><div class="field"><label>Дата</label><input name="date" type="date" value="${today()}" required></div><div class="field"><label>Работник</label><select name="workerId">${selectOptions(cache.workers,"name")}</select></div>${field("Сумма, MDL *","amount","","number",'min="0.01" step="0.01" required')}<div class="field full"><label>Комментарий</label><input name="note" placeholder="Аванс, зарплата, окончательный расчёт"></div></div>`);
 $("#modalForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);const wid=f.get("workerId"),earned=cache.worklogs.filter(w=>w.workerId===wid).reduce((s,w)=>s+w.amount,0),already=cache.payments.filter(p=>p.workerId===wid).reduce((s,p)=>s+p.amount,0),amount=num(f.get("amount"));if(amount>earned-already&&!confirm("Выплата превышает начисленный остаток. Сохранить как аванс?"))return;await persist("payments",{id:id(),date:f.get("date"),workerId:wid,amount,note:f.get("note")});closeModal();};
}
async function formSettings(){
 modal("Настройки финансов",`<div class="form-grid">${field("Доход от заказчика, MDL/м²","incomeRate",cache.settings.incomeRate,"number",'min="0" step="0.01" required')}${field("План выплат бригаде, MDL/м²","crewRate",cache.settings.crewRate,"number",'min="0" step="0.01" required')}<div class="field full"><label><input type="checkbox" name="autoBackup" ${cache.settings.autoBackup?"checked":""} style="width:auto"> Автоматически создавать локальный снимок после изменений</label></div></div>`);
 $("#modalForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);await DB.put("settings",{id:"main",value:{incomeRate:num(f.get("incomeRate")),crewRate:num(f.get("crewRate")),currency:"MDL",language:"ru",autoBackup:f.has("autoBackup")}});closeModal();await refresh();toast("Настройки обновлены");};
}
function download(name,blob){const a=document.createElement("a"),url=URL.createObjectURL(blob);a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function exportJSON(){const data=await DB.snapshot();download("facade-manager-backup-"+today()+".json",new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));toast("Резервная копия подготовлена");}
async function importJSON(file){
 const data=JSON.parse(await file.text());
 if(data.app!=="FACADE MANAGER PRO"||!Array.isArray(data.projects)||!Array.isArray(data.workers))throw new Error("Неверный формат резервной копии");
 if(!confirm("Импорт заменит текущие данные. Перед продолжением скачай резервную копию. Продолжить?"))return;
 await DB.replaceAll(data);await refresh();await syncAllAttendanceFromWorklogs();await refresh();toast("Данные восстановлены");
}
function exportCSV(){
 const rows=[["Дата","Объект","Работник","Этап","Объём м²","Ставка MDL/м²","Начислено MDL"],...cache.worklogs.map(w=>[w.date,projectName(w.projectId),workerName(w.workerId),w.stage,w.area,w.rate,w.amount])];
 const csv="\uFEFF"+rows.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(";")).join("\n");
 download("facade-work-report-"+today()+".csv",new Blob([csv],{type:"text/csv;charset=utf-8"}));
}
function exportAttendanceCSV(){
 const rows=[["Дата","Бригада","Работник","Статус"],...cache.attendance.slice().sort((a,b)=>a.date.localeCompare(b.date)).map(a=>[a.date,a.crewName||crewName(a.crewId),workerName(a.workerId),a.status])];
 const csv="\uFEFF"+rows.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(";")).join("\n");
 download("facade-attendance-"+today()+".csv",new Blob([csv],{type:"text/csv;charset=utf-8"}));
}
function bindPage(){
 $$("[data-page]").forEach(b=>b.onclick=()=>activePage(b.dataset.page));
 $$("[data-action]").forEach(b=>b.onclick=async()=>{
  const a=b.dataset.action;
  if(a==="new-project")formProject();if(a==="new-worker")formWorker();if(a==="new-crew")formCrew();if(a==="mark-attendance")formAttendance();if(a==="export-attendance")exportAttendanceCSV();if(a==="new-work")formWork();if(a==="new-payment")formPayment();if(a==="settings")formSettings();if(a==="export-json")exportJSON();if(a==="import-json")$("#importFile").click();if(a==="export-csv")exportCSV();
 });
 $$("[data-edit-project]").forEach(b=>b.onclick=()=>formProject(cache.projects.find(x=>x.id===b.dataset.editProject)));
 $$ ("[data-edit-worker]").forEach(b=>b.onclick=()=>formWorker(cache.workers.find(x=>x.id===b.dataset.editWorker)));
 $$ ("[data-view-project]").forEach(b=>b.onclick=()=>viewProject(b.dataset.viewProject));

 $$ ("[data-mark-one]").forEach(b=>b.onclick=()=>markOneAttendance(b.dataset.markOne,b.dataset.markDate||today()));
 $$ ("[data-edit-crew]").forEach(b=>b.onclick=()=>formCrew(cache.crews.find(x=>x.id===b.dataset.editCrew)));
 $$ ("[data-delete-crew]").forEach(b=>b.onclick=async()=>{const cid=b.dataset.deleteCrew;if(cache.workers.some(w=>w.crewId===cid)){toast("Сначала переведи работников в другую бригаду");return;}if(cache.attendance.some(a=>a.crewId===cid)){toast("У бригады есть история посещаемости. Оставь её для сохранения истории.");return;}if(confirm("Удалить бригаду?")){await DB.remove("crews",cid);await refresh();}});
 $$ ("[data-delete-attendance]").forEach(b=>b.onclick=async()=>{if(confirm("Удалить отметку посещаемости?")){await DB.remove("attendance",b.dataset.deleteAttendance);await refresh();}});
 const af=$("#attendanceCrew"),am=$("#attendanceMonth"),aw=$("#attendanceWorker");if(af)af.onchange=()=>render();if(am)am.onchange=()=>render();if(aw)aw.onchange=()=>render();
 $$("[data-view-worker]").forEach(b=>b.onclick=()=>viewWorker(b.dataset.viewWorker));
 $$("[data-delete-project]").forEach(b=>b.onclick=async()=>{const pid=b.dataset.deleteProject;if(cache.worklogs.some(w=>w.projectId===pid)&&!confirm("У объекта есть работы. Удалить объект и связанные записи?"))return;if(!confirm("Удалить объект?"))return;for(const w of cache.worklogs.filter(x=>x.projectId===pid))await DB.remove("worklogs",w.id);await DB.remove("projects",pid);await refresh();});
 $$("[data-delete-worker]").forEach(b=>b.onclick=async()=>{const wid=b.dataset.deleteWorker;if(cache.worklogs.some(w=>w.workerId===wid)||cache.payments.some(p=>p.workerId===wid)||cache.attendance.some(a=>a.workerId===wid)){toast("Нельзя удалить работника с историей работ, выплат или посещаемости. Измени имя или оставь карточку.");return;}if(confirm("Удалить работника?")){await DB.remove("workers",wid);await refresh();}});
 $$("[data-delete-work]").forEach(b=>b.onclick=async()=>{if(confirm("Удалить запись и отменить начисление?")){const log=cache.worklogs.find(x=>x.id===b.dataset.deleteWork);await DB.remove("worklogs",b.dataset.deleteWork);cache.worklogs=cache.worklogs.filter(x=>x.id!==b.dataset.deleteWork);if(log)await syncAttendanceForDay(log.workerId,log.date);if(cache.settings.autoBackup)await DB.autoBackup();await refresh();}});
 $$("[data-delete-payment]").forEach(b=>b.onclick=async()=>{if(confirm("Удалить запись о выплате?")){await DB.remove("payments",b.dataset.deletePayment);await refresh();}});
 const imp=$("#importFile");if(imp)imp.onchange=async()=>{try{if(imp.files[0])await importJSON(imp.files[0]);}catch(e){alert("Ошибка импорта: "+e.message);}finally{imp.value="";}};
}
$("#nav").addEventListener("click",e=>{const b=e.target.closest("[data-page]");if(b)activePage(b.dataset.page);});
$("#mobileMenu").onclick=()=>$(".sidebar").classList.toggle("open");
(async()=>{
 try{await DB.open();await refreshBackups();const s=await DB.get("settings","main");if(!s)await DB.put("settings",{id:"main",value:DEFAULT_SETTINGS});await refresh();await syncAllAttendanceFromWorklogs();await refresh();if("serviceWorker"in navigator)navigator.serviceWorker.register("./service-worker.js").catch(console.warn);}
 catch(e){console.error(e);$("#content").innerHTML=`<div class="card"><h2>Не удалось открыть базу данных</h2><p>${esc(e.message)}</p><p>Открой приложение через HTTPS в поддерживаемом браузере.</p></div>`;}
})();