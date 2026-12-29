/* ================= конфиг ================= */
const { SUPABASE_URL, SUPABASE_ANON_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_API_BASE } = window.APP_CONFIG || {};
const USE_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
const sb = USE_SUPABASE ? supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

/* ================= утилиты ================= */
const app = document.getElementById('app');
const toastEl = document.getElementById('toast');
function toast(msg){ toastEl.textContent=msg; toastEl.classList.add('show'); setTimeout(()=>toastEl.classList.remove('show'),2200); }
function escapeHtml(s){ return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function b64encode(o){ return btoa(unescape(encodeURIComponent(JSON.stringify(o)))); }
function b64decode(s){ return JSON.parse(decodeURIComponent(escape(atob(s)))); }
function parseRoute(){ const hash=location.hash.replace(/^#\/?/,''); const [page,query]=hash.split('?'); return {page:page||'home', params:new URLSearchParams(query||'')}; }
function topbar(active){
  return `<div class="topbar"><div class="logo"><span class="dot"></span>Свидание</div>
    <nav class="nav">
      <a href="#/home" class="${active==='home'?'active':''}">Главная</a>
      <a href="#/how" class="${active==='how'?'active':''}">Как это работает</a>
      <a href="#/create" class="${active==='create'?'active':''}">Создать</a>
    </nav></div>`;
}

/* ================= слой данных ================= */
const DB = {
  async createInvite(payload){
    if(USE_SUPABASE){ const {data,error}=await sb.from('invites').insert([{payload}]).select('id').single(); if(error) throw error; return data.id; }
    return b64encode(payload);
  },
  async getInvite(id){
    if(USE_SUPABASE){ const {data,error}=await sb.from('invites').select('payload').eq('id',id).single(); if(error) throw error; return data.payload; }
    try{ return b64decode(id); }catch{ return null; }
  },
  async updateInvite(id,payload){
    if(USE_SUPABASE){ const {error}=await sb.from('invites').update({payload}).eq('id',id); if(error) throw error; return; }
    return;
  }
};

/* ================= уведомление отправителю ================= */
// NEW: отправка уведомления в Telegram, если заданы токен и chat_id
async function notifySender(inv, eventType){
  if(!TELEGRAM_BOT_TOKEN || !inv.fromChatId) return;
  const texts = {
    confirmed: `💖 ${inv.to} ответила «Да»!\nДата: ${formatSlot(inv.chosenSlot)}\nПрограмма: ${inv.chosenProgram}\nИдеи: ${(inv.herIdeas||[]).join(', ') || '—'}`,
    declined: `🌙 ${inv.to} ответила «Не сейчас». Но она может передумать — ссылка осталась активной.`
  };
  const text = texts[eventType];
  if(!text) return;
  try{
    await fetch(`${TELEGRAM_API_BASE}/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ chat_id: inv.fromChatId, text })
    });
  }catch(e){ console.warn('Telegram notify failed', e); }
}

/* ================= 1. ЛЕНДИНГ ================= */
function renderHome(){
  app.innerHTML = `<div class="page">${topbar('home')}
    <div class="hero"><div class="emoji">💌</div><h1>Приглашение, которое хочется сохранить</h1>
      <p>Создай красивое приглашение на свидание. Она откроет конверт с сюрпризом, выберет дату и время, добавит свою идею — а вы получите общую страницу плана.</p>
      <div class="hero-actions"><a href="#/create" class="btn btn-primary">Создать приглашение →</a><a href="#/how" class="btn btn-ghost">Как это работает</a></div></div>
    <div class="features">
      <div class="feat"><div class="ico">✨</div><h3>Сюрприз</h3><p>Конверт с печатью, конфетти и анимация открытия.</p></div>
      <div class="feat"><div class="ico">🗓️</div><h3>Дата и время</h3><p>Предложи несколько слотов — она выберет удобный.</p></div>
      <div class="feat"><div class="ico">💡</div><h3>Её идея</h3><p>После «Да» она может дописать свою идею в план.</p></div>
      <div class="feat"><div class="ico">📌</div><h3>Не исчезает</h3><p>Страница плана остаётся — можно сохранить в закладки.</p></div>
    </div></div>`;
}

/* ================= 2. ИНСТРУКЦИЯ ================= */
let howStep = 0, howTimer = null;
const HOW_STEPS = [
  {ico:'📝', title:'Заполни приглашение', text:'Укажи её имя, свой вопрос, предложи несколько вариантов даты и времени, выбери программы.'},
  {ico:'🔒', title:'Оплати и получи ссылку', text:'Предпросмотр бесплатный. Чтобы ссылка заработала и её можно было отправить — оплати создание.'},
  {ico:'✨', title:'Она открывает сюрприз', text:'Получатель видит конверт с печатью, кликает — конфетти, письмо, «Да».'},
  {ico:'🗺️', title:'Общий план', text:'Вы получаете постоянную страницу плана — дата, время, программа и её идеи.'}
];
function renderHow(){
  app.innerHTML = `<div class="page">${topbar('how')}
    <div class="card steps-wrap"><div class="step-dots" id="dots"></div><div id="stepBox"></div>
      <div class="step-nav"><button class="btn btn-ghost btn-sm" id="prevStep">← Назад</button>
      <span class="muted" id="stepCounter"></span><button class="btn btn-soft btn-sm" id="nextStep">Далее →</button></div></div>
    <div style="text-align:center;margin-top:22px;"><a href="#/create" class="btn btn-primary">Попробовать →</a></div></div>`;
  renderHowStep();
  document.getElementById('dots').onclick = e=>{ const s=e.target.closest('span'); if(!s) return; howStep=+s.dataset.i; renderHowStep(); resetHowTimer(); };
  document.getElementById('prevStep').onclick = ()=>{ howStep=(howStep-1+HOW_STEPS.length)%HOW_STEPS.length; renderHowStep(); resetHowTimer(); };
  document.getElementById('nextStep').onclick = ()=>{ howStep=(howStep+1)%HOW_STEPS.length; renderHowStep(); resetHowTimer(); };
  resetHowTimer();
}
function renderHowStep(){
  const s = HOW_STEPS[howStep];
  document.getElementById('stepBox').innerHTML = `<div class="step active"><div class="visual">${s.ico}</div><h2>${s.title}</h2><p>${s.text}</p></div>`;
  document.getElementById('dots').innerHTML = HOW_STEPS.map((_,i)=>`<span data-i="${i}" class="${i===howStep?'active':''}"></span>`).join('');
  document.getElementById('stepCounter').textContent = `${howStep+1} / ${HOW_STEPS.length}`;
}
function resetHowTimer(){ clearInterval(howTimer); howTimer = setInterval(()=>{ if(!location.hash.startsWith('#/how')){ clearInterval(howTimer); return; } howStep=(howStep+1)%HOW_STEPS.length; renderHowStep(); }, 4000); }

/* ================= 3. СОЗДАНИЕ ================= */
let draftSlots = [];
function renderCreate(){
  draftSlots = [{date:'',time:''}];
  const state = { activeProg:0, programs:['Кофе и прогулка','Кино','Ужин в ресторане','Пикник в парке'] };
  app.innerHTML = `<div class="page">${topbar('create')}<div class="card">
    <span class="badge">Новое приглашение</span><h1 style="margin-top:12px">Пригласи её на свидание 💌</h1>
    <p class="sub">Заполни детали. Предпросмотр — бесплатно, ссылка — после оплаты.</p>
    <label>Как её зовут?</label><input id="toName" placeholder="Например, Аня" maxlength="40">
    <label>Твой вопрос</label><textarea id="question" maxlength="200">Пойдём со мной на свидание?</textarea>
    <label>Варианты даты и времени</label><div id="slots"></div><button class="add-slot" id="addSlot">+ Добавить ещё вариант</button>
    <label>Программа</label><div class="chips" id="progChips"></div><input id="progInput" placeholder="Свой вариант + Enter" style="margin-top:8px">
    <label>Твоё имя (для неё)</label><input id="fromName" placeholder="Например, Максим" maxlength="40">
    <label>Куда прислать уведомление, когда она ответит? (необязательно)</label>
    <input id="fromChatId" placeholder="Telegram chat_id, например 123456789">
    <input id="fromEmail" type="email" placeholder="или email" style="margin-top:8px">
    <label>Фото (необязательно, апселл +99 ₽)</label><input type="file" id="photoInput" accept="image/*"><div class="photo-preview hidden" id="photoPreview"></div>
    <button class="btn btn-primary btn-block" id="previewBtn" style="margin-top:22px;">Показать предпросмотр →</button>
  </div></div>`;

  let photoData = null;
  document.getElementById('photoInput').onchange = e=>{
    const f=e.target.files[0]; if(!f) return;
    if(f.size>800*1024){ toast('Фото больше 800 КБ'); return; }
    const r=new FileReader(); r.onload=()=>{ photoData=r.result; const pv=document.getElementById('photoPreview'); pv.classList.remove('hidden'); pv.innerHTML=`<img src="${photoData}" alt="">`; };
    r.readAsDataURL(f);
  };

  function renderSlots(){
    document.getElementById('slots').innerHTML = draftSlots.map((s,i)=>`
      <div class="slot-row"><input type="date" data-i="${i}" data-k="date" value="${s.date}">
      <input type="time" data-i="${i}" data-k="time" value="${s.time}">
      ${draftSlots.length>1?`<button class="del" data-del="${i}">✕</button>`:''}</div>`).join('');
  }
  renderSlots();
  document.getElementById('slots').oninput = e=>{ const el=e.target; if(!el.dataset.k) return; draftSlots[+el.dataset.i][el.dataset.k]=el.value; };
  document.getElementById('slots').onclick = e=>{ const b=e.target.closest('[data-del]'); if(!b) return; draftSlots.splice(+b.dataset.del,1); renderSlots(); };
  document.getElementById('addSlot').onclick = ()=>{ draftSlots.push({date:'',time:''}); renderSlots(); };

  function renderChips(){ document.getElementById('progChips').innerHTML = state.programs.map((p,i)=>`<span class="chip ${i===state.activeProg?'active':''}" data-i="${i}">${escapeHtml(p)}</span>`).join(''); }
  renderChips();
  document.getElementById('progChips').onclick = e=>{ const c=e.target.closest('.chip'); if(!c) return; state.activeProg=+c.dataset.i; renderChips(); };
  document.getElementById('progInput').onkeydown = e=>{ if(e.key==='Enter' && e.target.value.trim()){ e.preventDefault(); state.programs.push(e.target.value.trim()); state.activeProg=state.programs.length-1; renderChips(); e.target.value=''; } };

  document.getElementById('previewBtn').onclick = ()=>{
    const to=document.getElementById('toName').value.trim();
    const from=document.getElementById('fromName').value.trim();
    if(!to||!from){ toast('Заполни имена'); return; }
    const slots=draftSlots.filter(s=>s.date||s.time).map(s=>({date:s.date,time:s.time}));
    if(!slots.length){ toast('Добавь хотя бы один вариант даты'); return; }
    const payload = { to, from, question: document.getElementById('question').value.trim() || 'Пойдём на свидание?',
      slots, programs: state.programs.slice(0,3), photo: photoData,
      fromChatId: document.getElementById('fromChatId').value.trim() || null,
      fromEmail: document.getElementById('fromEmail').value.trim() || null,
      chosenSlot:null, chosenProgram:null, herIdeas:[], status:'pending', paid:false,
      upsells:{photo:false,music:false,reminder:false}, createdAt: Date.now() };
    renderPreview(payload);
  };
}

/* ================= 4. ПРЕВЬЮ + ОПЛАТА ================= */
const BASE_PRICE = 299;
const UPSELL_PRICES = { photo: 99, music: 149, reminder: 199 };
function renderPreview(payload){
  app.innerHTML = `<div class="page">${topbar('create')}<div class="card">
    <span class="badge">Предпросмотр</span><h1 style="margin-top:12px">Так она увидит приглашение</h1>
    <p class="sub">Бесплатно. Чтобы получить рабочую ссылку — разблокируй отправку.</p>
    <div class="preview-wrap"><div class="preview-to">${escapeHtml(payload.from)} → ${escapeHtml(payload.to)}</div>
      <div class="preview-q">${escapeHtml(payload.question)}</div>
      <div class="chips" style="justify-content:center;">${payload.slots.map(s=>`<span class="chip">${escapeHtml(formatSlot(s))}</span>`).join('')}</div>
      <div class="chips" style="justify-content:center;margin-top:10px;">${payload.programs.map(p=>`<span class="chip">${escapeHtml(p)}</span>`).join('')}</div></div>
    <div class="paywall">
      <div class="price"><span class="now" id="priceNow">${BASE_PRICE} ₽</span><span class="old">499 ₽</span></div>
      <div class="price-sub">Один платёж · ссылка навсегда · без подписки</div>
      <div class="upsells" id="upsells">
        <div class="upsell" data-u="photo"><span class="ico">🖼️</span><div class="txt">Добавить фото<small>Покажется на конверте и в письме</small></div><span class="price-tag">+${UPSELL_PRICES.photo} ₽</span><span class="check">✓</span></div>
        <div class="upsell" data-u="music"><span class="ico">🎵</span><div class="txt">Фоновая музыка<small>Тихий романтичный трек</small></div><span class="price-tag">+${UPSELL_PRICES.music} ₽</span><span class="check">✓</span></div>
        <div class="upsell" data-u="reminder"><span class="ico">⏰</span><div class="txt">Напоминание в день свидания<small>Мы напомним ей, если подтвердила</small></div><span class="price-tag">+${UPSELL_PRICES.reminder} ₽</span><span class="check">✓</span></div>
      </div>
      <div class="pay-methods" id="payMethods">
        <div class="pm active" data-m="card">💳 Карта</div><div class="pm" data-m="sbp">⚡ СБП</div><div class="pm" data-m="wallet">👛 Кошелёк</div>
      </div>
      <button class="btn btn-primary btn-block" id="payBtn">Оплатить ${BASE_PRICE} ₽ и получить ссылку</button>
      <p class="muted" style="text-align:center;margin-top:12px;">Демо-режим: платёж имитируется.</p>
    </div></div></div>`;

  let method='card'; const chosen={photo:false,music:false,reminder:false};
  if(payload.photo){ chosen.photo=true; document.querySelector('.upsell[data-u="photo"]').classList.add('active'); }
  function total(){ return BASE_PRICE + Object.keys(chosen).reduce((s,k)=> s+(chosen[k]?UPSELL_PRICES[k]:0),0); }
  function refresh(){ const t=total(); document.getElementById('priceNow').textContent=t+' ₽'; document.getElementById('payBtn').textContent=`Оплатить ${t} ₽ и получить ссылку`; }
  refresh();
  document.getElementById('upsells').onclick = e=>{ const u=e.target.closest('.upsell'); if(!u) return; const k=u.dataset.u; chosen[k]=!chosen[k]; u.classList.toggle('active',chosen[k]); refresh(); };
  document.getElementById('payMethods').onclick = e=>{ const p=e.target.closest('.pm'); if(!p) return; method=p.dataset.m; document.querySelectorAll('.pm').forEach(x=>x.classList.toggle('active',x===p)); };
  document.getElementById('payBtn').onclick = async ()=>{
    const btn=document.getElementById('payBtn'); btn.disabled=true; btn.textContent='Обработка платежа…';
    await new Promise(r=>setTimeout(r,1200));
    payload.paid=true; payload.paidAt=Date.now(); payload.payMethod=method; payload.upsells={...chosen};
    if(!chosen.photo) payload.photo=null;
    try{ const id=await DB.createInvite(payload); payload._id=id; renderSendDone(payload,id); }
    catch(err){ console.error(err); toast('Ошибка сохранения'); btn.disabled=false; refresh(); }
  };
}

/* ================= 5. ССЫЛКА ГОТОВА + СТАТУС ================= */
function renderSendDone(payload, id){
  const link = `${location.origin}${location.pathname}#/receive?id=${encodeURIComponent(id)}`;
  const statusLink = `${location.origin}${location.pathname}#/status?id=${encodeURIComponent(id)}`;
  app.innerHTML = `<div class="page">${topbar('create')}<div class="card success">
    <div class="big">🎉</div><span class="badge badge-paid">Оплачено</span>
    <h1 style="margin-top:12px">Ссылка готова</h1>
    <p class="sub">Отправь её ей — она откроет конверт с сюрпризом.</p>
    <div class="link-box"><input id="linkOut" value="${link}" readonly><button class="btn btn-sm btn-primary" id="copyLink">Копировать</button></div>
    <div class="divider"></div>
    <p class="muted" style="margin-bottom:6px;">Страница статуса (для тебя):</p>
    <div class="link-box"><input id="statusOut" value="${statusLink}" readonly><button class="btn btn-sm btn-soft" id="copyStatus">Копировать</button></div>
    <p class="muted" style="margin-top:8px;">Открой её, чтобы увидеть, ответила ли она. Обновляется по кнопке.</p>
    <div style="text-align:left;margin-top:18px;"><p class="muted" style="margin-bottom:6px;">Что дальше:</p>
    <p class="muted">1. Скопируй ссылку и отправь в мессенджере.<br>2. Она откроет конверт и нажмёт «Да».<br>3. Ты увидишь ответ на странице статуса.</p></div>
    <p class="muted" style="margin-top:12px;">Режим: ${USE_SUPABASE?'Supabase':'демо (в этом браузере)'}.</p>
    <button class="btn btn-ghost btn-block" style="margin-top:18px;" onclick="location.hash='#/create'">Создать ещё одну</button>
  </div></div>`;
  document.getElementById('copyLink').onclick = ()=>{ const i=document.getElementById('linkOut'); i.select(); document.execCommand('copy'); toast('Скопировано'); };
  document.getElementById('copyStatus').onclick = ()=>{ const i=document.getElementById('statusOut'); i.select(); document.execCommand('copy'); toast('Скопировано'); };
}

/* ================= 5b. СТРАНИЦА СТАТУСА ================= */
async function renderStatus(id){
  app.innerHTML = `<div class="page"><div class="loader"><div class="spinner"></div><div>Загружаем статус…</div></div></div>`;
  let inv;
  try{ inv = await DB.getInvite(id); }catch(e){ console.error(e); }
  if(!inv){ app.innerHTML = `<div class="page">${topbar('')}<div class="card"><h1>Ссылка не найдена</h1></div></div>`; return; }

  const statusMap = {
    pending: {cls:'status-pending', text:'Ожидает ответа', dot:true},
    confirmed: {cls:'status-confirmed', text:'Ответила: Да 💖'},
    declined: {cls:'status-declined', text:'Ответила: Не сейчас 🌙'}
  };
  const st = statusMap[inv.status] || statusMap.pending;
  const details = inv.status === 'confirmed' ? `
    <div class="plan-box">
      <div class="plan-row"><span class="k">Дата и время</span><span class="v">${escapeHtml(formatSlot(inv.chosenSlot))}</span></div>
      <div class="plan-row"><span class="k">Программа</span><span class="v">${escapeHtml(inv.chosenProgram||'—')}</span></div>
      <div class="plan-row"><span class="k">Её идеи</span><span class="v">${(inv.herIdeas||[]).map(i=>'💡 '+escapeHtml(i)).join('<br>') || '—'}</span></div>
    </div>` : inv.status === 'declined' ? `
    <div class="reconsider" style="margin-top:18px;">
      <h3>Она ответила «Не сейчас»</h3>
      <p>Но ссылка осталась активной. Если она передумает — сможет вернуться и выбрать дату.</p>
    </div>` : `
    <p class="muted" style="margin-top:16px;">Пока она не открыла приглашение или не ответила. Обнови страницу позже.</p>`;

  app.innerHTML = `<div class="page">${topbar('')}<div class="card">
    <span class="badge">Статус приглашения</span>
    <h1 style="margin-top:12px">${escapeHtml(inv.from)} → ${escapeHtml(inv.to)}</h1>
    <p class="sub">${escapeHtml(inv.question)}</p>
    <div style="text-align:center;margin:8px 0 18px;">
      <span class="status-pill ${st.cls}">${st.dot?'<span class="status-dot"></span>':''}${st.text}</span>
    </div>
    ${details}
    <div class="link-box" style="margin-top:18px;"><input id="statusLinkOut" value="${location.href}" readonly><button class="btn btn-sm btn-soft" id="copyStatusLink">Копировать</button></div>
    <div class="row" style="margin-top:16px;">
      <button class="btn btn-primary" id="refreshStatus">Обновить</button>
      <button class="btn btn-ghost" onclick="location.hash='#/home'">На главную</button>
    </div>
  </div></div>`;
  document.getElementById('refreshStatus').onclick = ()=> renderStatus(id);
  document.getElementById('copyStatusLink').onclick = ()=>{ const i=document.getElementById('statusLinkOut'); i.select(); document.execCommand('copy'); toast('Скопировано'); };
}

/* ================= 6. ПОЛУЧАТЕЛЬ: ЗАГРУЗКА ================= */
async function renderReceiveById(id){
  app.innerHTML = `<div class="page"><div class="loader"><div class="spinner"></div><div>Открываем конверт…</div></div></div>`;
  let inv;
  try{ inv = await DB.getInvite(id); }catch(e){ console.error(e); }
  if(!inv){ app.innerHTML = `<div class="page">${topbar('')}<div class="card"><h1>Ссылка не найдена</h1><p class="sub">Попроси прислать заново.</p></div></div>`; return; }
  inv._id = id;
  if(inv.status==='confirmed'){ renderPlan(inv, buildPlanLink(inv), false); }
  else if(inv.status==='declined'){ renderDeclinedFinal(inv); }
  else { renderSurprise(inv); }
}
function buildPlanLink(inv){ return `${location.origin}${location.pathname}#/plan?id=${encodeURIComponent(inv._id)}`; }

/* ================= 7. СЮРПРИЗ: КОНВЕРТ ================= */
function renderSurprise(inv){
  const stars = Array.from({length:28}).map(()=>{
    const x=Math.random()*100, y=Math.random()*100, d=(Math.random()*2.5).toFixed(2), s=(Math.random()*.6+.4).toFixed(2);
    return `<span style="left:${x}%;top:${y}%;animation-delay:${d}s;font-size:${s}rem;">✦</span>`;
  }).join('');

  app.innerHTML = `
  <div class="surprise-stage" id="stage">
    <div class="stars">${stars}</div>
    <div class="stage-inner">
      <div class="surprise-title">${escapeHtml(inv.from)} отправил(а) тебе кое-что…</div>
      <div class="env-wrap" id="envWrap">
        <div class="env-back"></div>
        <div class="env-letter">💌</div>
        <div class="env-flap"><div class="seal">💖</div></div>
        <div class="env-body-front"></div>
      </div>
      <div class="surprise-hint" id="hint">Нажми, чтобы открыть</div>
    </div>
  </div>`;

  const wrap = document.getElementById('envWrap');
  wrap.onclick = ()=>{
    if(wrap.classList.contains('open')) return;
    wrap.classList.add('open');
    burstConfetti();
    document.getElementById('hint').textContent = 'Открываем…';
    setTimeout(()=> renderLetterStage(inv), 900);
  };
}

/* ================= 8. ПИСЬМО ================= */
function renderLetterStage(inv){
  app.innerHTML = `
  <div class="letter-stage">
    <div class="letter">
      <div class="from">От ${escapeHtml(inv.from)} для ${escapeHtml(inv.to)}</div>
      <h2>Тебе письмо 💕</h2>
      ${inv.photo?`<div class="photo"><img src="${inv.photo}" alt=""></div>`:''}
      <div class="q">${escapeHtml(inv.question)}</div>
      <p class="muted" style="margin-bottom:18px;text-align:center;">Если нажмёшь «Да» — выберешь удобную дату, время и программу, а также сможешь дописать свою идею.</p>
      <div class="actions">
        <button class="btn btn-ok yes-pulse" id="yesBtn">Да 💖</button>
        <button class="btn btn-ghost" id="noBtn">Не сейчас</button>
      </div>
    </div>
  </div>`;
  document.getElementById('yesBtn').onclick = ()=>{
    burstConfetti();
    setTimeout(()=> renderChoose(inv), 250);
  };
  document.getElementById('noBtn').onclick = ()=> renderDeclineConfirm(inv);
}

/* ================= 8b. УТОЧНЕНИЕ ОТКАЗА ================= */
function renderDeclineConfirm(inv){
  app.innerHTML = `
  <div class="decline-stage">
    <div class="decline-card">
      <div class="big">🌙</div>
      <h2>Точно уверена, что не получится?</h2>
      <p>Ты можешь вернуться к приглашению в любой момент — ссылка останется. Но ${escapeHtml(inv.from)} увидит, что ты ответила «Не сейчас».</p>
      <div class="actions">
        <button class="btn btn-ghost" id="confirmDecline">Да, точно</button>
        <button class="btn btn-ok" id="reconsiderBtn">Я передумала →</button>
      </div>
    </div>
  </div>`;
  document.getElementById('reconsiderBtn').onclick = ()=> renderLetterStage(inv);
  document.getElementById('confirmDecline').onclick = async ()=>{
    const btn=document.getElementById('confirmDecline'); btn.disabled=true; btn.textContent='Сохраняем…';
    inv.status='declined'; inv.declinedAt=Date.now();
    try{ await DB.updateInvite(inv._id, inv); }catch(e){ console.error(e); }
    if(!USE_SUPABASE){ inv._id = b64encode(inv); }
    notifySender(inv, 'declined');
    renderDeclinedFinal(inv);
  };
}

/* ================= 8c. ФИНАЛ ОТКАЗА (С ВОЗМОЖНОСТЬЮ ПЕРЕДУМАТЬ) ================= */
function renderDeclinedFinal(inv){
  app.innerHTML = `
  <div class="decline-stage">
    <div class="decline-card">
      <div class="big">🌙</div>
      <h2>Понятно</h2>
      <p>Спасибо, что ответила. Если передумаешь — сможешь вернуться к приглашению.</p>
      <button class="btn btn-primary btn-block" id="reconsiderAgain">Я передумала — выбрать дату 💫</button>
    </div>
  </div>`;
  document.getElementById('reconsiderAgain').onclick = ()=> renderChoose(inv);
}

/* ================= 9. ВЫБОР ================= */
function renderChoose(inv){
  app.innerHTML = `<div class="page">${topbar('')}<div class="card">
    <span class="badge">Почти всё</span><h1 style="margin-top:12px">Отлично! 💫</h1>
    <p class="sub">Выбери удобный вариант, программу и, если хочешь, добавь свою идею.</p>
    <label>Дата и время</label>
    <div class="chips" id="slotChips">${inv.slots.map((s,i)=>`<span class="chip ${i===0?'active':''}" data-i="${i}">${escapeHtml(formatSlot(s))}</span>`).join('')}</div>
    <label>Программа</label>
    <div class="chips" id="progChips">${inv.programs.map((p,i)=>`<span class="chip ${i===0?'active':''}" data-i="${i}">${escapeHtml(p)}</span>`).join('')}</div>
    <label>Твоя идея (необязательно)</label>
    <div class="row"><input id="ideaInput" placeholder="Например, «давай в парк с кофе»" maxlength="120">
      <button class="btn btn-soft btn-sm" id="addIdea" style="flex:0 0 auto;">+</button></div>
    <div id="ideasList"></div>
    <button class="btn btn-primary btn-block" id="confirmBtn" style="margin-top:22px;">Подтвердить план →</button>
  </div></div>`;

  let chosenSlot=0, chosenProg=0; const ideas=[...(inv.herIdeas||[])];
  function bind(sel, setter){ const w=document.querySelector(sel); w.onclick = e=>{ const c=e.target.closest('.chip'); if(!c) return; setter(+c.dataset.i); w.querySelectorAll('.chip').forEach(x=>x.classList.toggle('active',x===c)); }; }
  bind('#slotChips', i=>chosenSlot=i); bind('#progChips', i=>chosenProg=i);

  function renderIdeas(){ document.getElementById('ideasList').innerHTML = ideas.map((id,idx)=>`<div class="idea-item"><span>💡 ${escapeHtml(id)}</span><button data-idx="${idx}">✕</button></div>`).join(''); }
  renderIdeas();
  document.getElementById('ideasList').onclick = e=>{ const b=e.target.closest('button'); if(!b) return; ideas.splice(+b.dataset.idx,1); renderIdeas(); };
  document.getElementById('addIdea').onclick = ()=>{ const v=document.getElementById('ideaInput').value.trim(); if(!v) return; ideas.push(v); document.getElementById('ideaInput').value=''; renderIdeas(); };
  document.getElementById('ideaInput').onkeydown = e=>{ if(e.key==='Enter'){ e.preventDefault(); document.getElementById('addIdea').click(); } };

  document.getElementById('confirmBtn').onclick = async ()=>{
    const btn=document.getElementById('confirmBtn'); btn.disabled=true; btn.textContent='Сохраняем…';
    inv.chosenSlot = inv.slots[chosenSlot]; inv.chosenProgram = inv.programs[chosenProg]; inv.herIdeas = ideas;
    inv.status='confirmed'; inv.confirmedAt=Date.now();
    try{ await DB.updateInvite(inv._id, inv); }catch(e){ console.error(e); }
    if(!USE_SUPABASE){ inv._id = b64encode(inv); }
    notifySender(inv, 'confirmed');
    renderPlan(inv, buildPlanLink(inv), true);
  };
}

/* ================= 10. ПЛАН ================= */
function renderPlan(inv, link, justConfirmed){
  const ideasHtml = inv.herIdeas?.length ? inv.herIdeas.map(i=>`<div class="idea-item"><span>💡 ${escapeHtml(i)}</span></div>`).join('') : '<div class="muted">Пока нет дополнительных идей</div>';
  app.innerHTML = `<div class="page">${topbar('')}<div class="card">
    ${justConfirmed?'<div class="success"><div class="big">🎉</div></div>':''}
    <span class="badge">План свидания</span>
    <h1 style="margin-top:12px">${escapeHtml(inv.from)} + ${escapeHtml(inv.to)}</h1>
    <p class="sub">${escapeHtml(inv.question)}</p>
    <div class="plan-box">
      <div class="plan-row"><span class="k">Дата и время</span><span class="v">${escapeHtml(formatSlot(inv.chosenSlot))}</span></div>
      <div class="plan-row"><span class="k">Программа</span><span class="v">${escapeHtml(inv.chosenProgram||'—')}</span></div>
      <div class="plan-row"><span class="k">Её идеи</span><span class="v">${ideasHtml}</span></div>
    </div>
    <div class="link-box" style="margin-top:18px;"><input id="planLink" value="${link}" readonly><button class="btn btn-sm btn-primary" id="copyPlan">Копировать</button></div>
    <p class="muted" style="margin-top:10px;">Эта ссылка — постоянная страница плана. Сохрани в закладки.</p>
    <button class="btn btn-ghost btn-block" style="margin-top:16px;" onclick="location.hash='#/create'">Создать новое</button>
  </div></div>`;
  document.getElementById('copyPlan').onclick = ()=>{ const i=document.getElementById('planLink'); i.select(); document.execCommand('copy'); toast('Скопировано'); };
}

/* ================= форматирование ================= */
function formatSlot(s){
  if(!s) return '—';
  const d = s.date ? new Date(s.date+'T00:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'long',weekday:'short'}) : 'дата не выбрана';
  return s.time ? `${d}, ${s.time}` : d;
}

/* ================= КОНФЕТТИ ================= */
const confettiCanvas = document.getElementById('confetti-canvas');
const ctx = confettiCanvas.getContext('2d');
let confettiParticles = [];
let confettiRaf = null;
function resizeConfetti(){ confettiCanvas.width = innerWidth; confettiCanvas.height = innerHeight; }
resizeConfetti();
addEventListener('resize', resizeConfetti);

const CONFETTI_COLORS = ['#f4a6bb','#b79ce8','#8fc9a4','#f5c97a','#ffd6e0','#e8d5ff','#fff'];
const CONFETTI_SHAPES = ['♥','★','✦','●','❀'];

function burstConfetti(){
  const cx = innerWidth/2, cy = innerHeight/2 - 80;
  const count = 130;
  for(let i=0;i<count;i++){
    const angle = Math.random()*Math.PI*2;
    const speed = Math.random()*9 + 3;
    confettiParticles.push({
      x: cx, y: cy,
      vx: Math.cos(angle)*speed,
      vy: Math.sin(angle)*speed - 3,
      gravity: 0.18 + Math.random()*0.12,
      drag: 0.992,
      size: Math.random()*10 + 8,
      color: CONFETTI_COLORS[Math.floor(Math.random()*CONFETTI_COLORS.length)],
      shape: CONFETTI_SHAPES[Math.floor(Math.random()*CONFETTI_SHAPES.length)],
      rot: Math.random()*Math.PI*2,
      vr: (Math.random()-0.5)*0.3,
      life: 1
    });
  }
  if(!confettiRaf) confettiLoop();
}

function confettiLoop(){
  ctx.clearRect(0,0,confettiCanvas.width,confettiCanvas.height);
  confettiParticles.forEach(p=>{
    p.vy += p.gravity;
    p.vx *= p.drag; p.vy *= p.drag;
    p.x += p.vx; p.y += p.vy;
    p.rot += p.vr;
    p.life -= 0.006;
    if(p.life <= 0 || p.y > innerHeight + 40){ p.dead = true; return; }
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    ctx.font = `${p.size}px serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.shape, 0, 0);
    ctx.restore();
  });
  confettiParticles = confettiParticles.filter(p=>!p.dead);
  if(confettiParticles.length){ confettiRaf = requestAnimationFrame(confettiLoop); }
  else { ctx.clearRect(0,0,confettiCanvas.width,confettiCanvas.height); confettiRaf = null; }
}

/* ================= РОУТЕР ================= */
function router(){
  const { page, params } = parseRoute();
  clearInterval(howTimer);
  const id = params.get('id');
  switch(page){
    case 'home': renderHome(); break;
    case 'how': renderHow(); break;
    case 'create': renderCreate(); break;
    case 'status':
      if(!id){ app.innerHTML=`<div class="page">${topbar('')}<div class="card"><h1>Нет ссылки</h1></div></div>`; break; }
      renderStatus(id); break;
    case 'receive':
      if(!id){ app.innerHTML=`<div class="page">${topbar('')}<div class="card"><h1>Нет ссылки</h1><p class="sub">Попроси прислать заново.</p></div></div>`; break; }
      renderReceiveById(id); break;
    case 'plan':
      if(!id){ app.innerHTML=`<div class="page">${topbar('')}<div class="card"><h1>Нет ссылки</h1></div></div>`; break; }
      (async ()=>{
        app.innerHTML = `<div class="page"><div class="loader"><div class="spinner"></div><div>Загружаем план…</div></div></div>`;
        try{ const inv=await DB.getInvite(id); inv._id=id; renderPlan(inv, buildPlanLink(inv), false); }
        catch(e){ app.innerHTML = `<div class="page">${topbar('')}<div class="card"><h1>Ссылка не найдена</h1></div></div>`; }
      })(); break;
    default: renderHome();
  }
  window.scrollTo({top:0,behavior:'instant'});
}
addEventListener('hashchange', router);
if(!location.hash) location.hash='#/home';
router();
