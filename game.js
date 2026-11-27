'use strict';

(() => {
  const $ = id => document.getElementById(id);
  // Мир полностью рисуется модулем Three.js в WebGL.
  const state = {
    ws: null,
    reconnectTimer: null,
    reconnectDelay: 1000,
    authPayload: null,
    authenticated: false,
    me: null,
    players: [],
    houses: [],
    locations: [],
    worldSize: { width: 2080, height: 1300 },
    world: { day: 1, date: '2026-01-01', hour: 8, minute: 0, progress: 0 },
    nearby: null,
    taxiOrder: null,
    blackjack: null,
    casinoResult: null,
    casinoSpinning: false,
    keys: Object.create(null),
    joystick: { active: false, x: 0, y: 0, pointerId: null },
    currentPanel: null,
    mini: null,
    miniTimer: null,
    lastInputSend: 0,
    lastHudUpdate: 0,
    chatOpen: false,
    lastChatRender: 0
  };

  function sync3D() {
    if (window.City3D) window.City3D.setState({ me: state.me, players: state.players, taxiOrder: state.taxiOrder, houses: state.houses });
  }
  window.addEventListener('city3d-ready', sync3D);

  const LOCATION_LIST = [
    { id: 'labour', name: 'Биржа труда', x: 260, y: 286, icon: '▣', color: '#6b95d3' },
    { id: 'hotel', name: 'Отель', x: 253.5, y: 650, icon: 'H', color: '#bb8de2' },
    { id: 'market', name: 'Супермаркет', x: 988, y: 286, icon: '₽', color: '#70c99c' },
    { id: 'cityhall', name: 'Мэрия / Автошкола', x: 1560, y: 286, icon: '★', color: '#edbd61' },
    { id: 'clinic', name: 'Поликлиника', x: 975, y: 650, icon: '+', color: '#e77b80' },
    { id: 'agency', name: 'Недвижимость', x: 1813.5, y: 650, icon: '⌂', color: '#d2a86d' },
    { id: 'academy', name: 'IT-Академия', x: 1560, y: 1014, icon: '</>', color: '#67b7e8' },
    { id: 'taxi', name: 'Таксопарк', x: 1114.1, y: 1248, icon: 'T', color: '#e0c34d' },
    { id: 'park', name: 'Городской парк', x: 494, y: 933.4, icon: '♣', color: '#72c17f' },
    { id: 'university', name: 'Университет', x: 188.5, y: 1014, icon: '🎓', color: '#e1c48b' },
    { id: 'warehouse', name: 'Склад', x: 968.5, y: 1014, icon: '▣', color: '#b8c4d0' },
    { id: 'casino', name: 'Казино', x: 1820, y: 1014, icon: '♠', color: '#e8a2d5' }
  ];
  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
  function money(value) { return `${Math.round(value).toLocaleString('ru-RU')} ₽`; }
  function send(data) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN && state.authenticated) {
      try { state.ws.send(JSON.stringify(data)); } catch { /* reconnect handler will recover */ }
    }
  }
  function connect(payload) {
    state.authPayload = payload;
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      if (!state.authenticated) state.ws.send(JSON.stringify({ type: 'auth', ...payload }));
      return;
    }
    if (state.ws && state.ws.readyState === WebSocket.CONNECTING) return;
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${location.host}`);
    state.ws = ws;
    setConnection('● подключение', '');
    ws.addEventListener('open', () => {
      state.reconnectDelay = 1000;
      ws.send(JSON.stringify({ type: 'auth', ...(state.authPayload || payload) }));
    });
    ws.addEventListener('message', event => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      handleMessage(msg);
    });
    ws.addEventListener('close', () => {
      if (state.ws !== ws) return;
      state.authenticated = false;
      setConnection('● нет связи', 'offline');
      if (state.mini) {
        clearInterval(state.miniTimer);
        state.miniTimer = null;
        state.mini = null;
        $('gameOverlay').classList.add('hidden');
      }
      if (state.me) {
        const delay = state.reconnectDelay;
        state.reconnectDelay = Math.min(8000, state.reconnectDelay * 1.7);
        clearTimeout(state.reconnectTimer);
        state.reconnectTimer = setTimeout(() => connect(state.authPayload), delay);
      }
    });
    ws.addEventListener('error', () => setConnection('● ошибка соединения', 'offline'));
  }
  function setConnection(text, cls) {
    const el = $('connectionState');
    el.textContent = text;
    el.className = `connection ${cls}`;
  }
  function handleMessage(msg) {
    switch (msg.type) {
      case 'auth_ok': {
        state.authenticated = true;
        state.me = msg.player;
        state.locations = msg.locations || LOCATION_LIST;
        state.worldSize = msg.worldSize || state.worldSize;
        state.world = msg.world || state.world;
        state.taxiOrder = null;
        updateTaxiBanner();
        localStorage.setItem('cityrp-auth', JSON.stringify({ nickname: msg.player.nickname, playerId: msg.playerId, token: msg.token }));
        $('authScreen').classList.add('hidden');
        $('authError').textContent = '';
        setConnection('● онлайн', 'online');
        updateHUD();
        sync3D();
        toast(`Вы вошли в город, ${msg.player.nickname}!`, 'success');
        break;
      }
      case 'auth_error':
        state.authenticated = false;
        $('authScreen').classList.remove('hidden');
        $('authError').textContent = msg.message || 'Не удалось войти.';
        setConnection('● требуется вход', 'offline');
        break;
      case 'player_update':
        if (msg.player) {
          state.me = msg.player;
          updateHUD();
          sync3D();
          if (state.currentPanel) renderPanel(state.currentPanel.location, state.me, state.me.properties || []);
        }
        break;
      case 'world':
        state.players = msg.players || [];
        state.houses = Array.isArray(msg.houses) ? msg.houses : state.houses;
        if (msg.world) state.world = msg.world;
        const local = state.players.find(p => p.id === state.me?.id);
        if (local && state.me) { Object.assign(state.me, { x: local.x, y: local.y, health: local.health, hunger: local.hunger, job: local.job, sick: local.sick, interior: local.interior || null }); }
        $('onlineCount').textContent = `${state.players.length} игроков онлайн`;
        sync3D();
        updateInteraction();
        break;
      case 'chat':
        addChatLine(msg.item);
        break;
      case 'chat_history':
        $('chatLog').innerHTML = '';
        (msg.items || []).forEach(addChatLine);
        break;
      case 'panel':
        state.currentPanel = { location: msg.location, title: msg.title };
        renderPanel(msg.location, msg.player || state.me, msg.properties || []);
        $('panelOverlay').classList.remove('hidden');
        break;
      case 'toast':
        toast(msg.message, msg.tone);
        break;
      case 'notice':
        toast(msg.message || 'Соединение заменено другим окном.', 'error');
        break;
      case 'game_start':
        startMiniGame(msg);
        break;
      case 'game_round':
        renderGameRound(msg);
        break;
      case 'game_feedback':
        gameFeedback(msg);
        break;
      case 'game_end':
        endMiniGame(msg);
        break;
      case 'university_question':
        renderUniversityQuestion(msg);
        break;
      case 'university_progress':
        updateMiniProgress(msg.progress, msg.target);
        break;
      case 'programmer_course_round':
        renderProgrammerCourseRound(msg);
        break;
      case 'porter_status':
        if(state.me){state.me.carrying=!!msg.carrying;sync3D();}
        $('porterBanner').classList.toggle('hidden', false);
        $('porterBanner').textContent = msg.carrying ? `📦 Коробка у вас • доставлено ${msg.progress}/50` : `🚚 Грузчик • ${msg.progress}/50 • идите к столу за коробкой`;
        break;
      case 'casino_result':
        state.casinoResult = msg;
        setTimeout(()=>{state.casinoSpinning=false;if(state.currentPanel?.location==='casino')renderPanel('casino',state.me,state.me?.properties||[]);},2100);
        toast(msg.multiplier ? `🎰 ${msg.symbols.join(' ')} — выигрыш ${money(msg.win)}!` : `🎰 ${msg.symbols.join(' ')} — ставка ${money(msg.bet)} проиграна.`, msg.multiplier ? 'success' : 'info');
        if(state.currentPanel?.location==='casino') renderPanel('casino',state.me,state.me?.properties||[]);
        break;
      case 'casino_state':
        state.blackjack = msg;
        if(state.currentPanel?.location==='casino') renderPanel('casino',state.me,state.me?.properties||[]);
        break;
      case 'player_dead':
        localStorage.removeItem('cityrp-auth');
        state.authenticated=false;state.me=null;state.players=[];state.taxiOrder=null;state.blackjack=null;
        clearInterval(state.miniTimer);state.mini=null;$('gameOverlay').classList.add('hidden');$('panelOverlay').classList.add('hidden');
        $('authScreen').classList.remove('hidden');$('authError').textContent='';
        $('porterBanner').classList.add('hidden');$('taxiBanner').classList.add('hidden');
        toast(msg.message||'Персонаж погиб. Создайте нового персонажа.','error');
        break;
      case 'taxi_order':
        state.taxiOrder = msg.order || null;
        updateTaxiBanner();
        sync3D();
        break;
      case 'pong':
        break;
    }
  }

  function updateHUD() {
    if (!state.me) return;
    $('bankValue').textContent = money(state.me.bank);
    $('cashValue').textContent = money(state.me.cash);
    $('healthValue').textContent = `${Math.round(state.me.health)}%`;
    $('hungerValue').textContent = `${Math.round(state.me.hunger)}%`;
    $('healthBar').style.width = `${Math.max(0, Math.min(100, state.me.health))}%`;
    $('hungerBar').style.width = `${Math.max(0, Math.min(100, state.me.hunger))}%`;
    $('dateLabel').textContent = state.world.date ? new Date(`${state.world.date}T00:00:00Z`).toLocaleDateString('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'}) : '01.01.2026';
    $('dayLabel').textContent = `День ${state.world.day || 1}`;
    $('clockLabel').textContent = `${String(state.world.hour ?? 8).padStart(2, '0')}:${String(state.world.minute ?? 0).padStart(2, '0')}`;
    $('clockLabel').title = state.world.workOpen ? 'Рабочее время: можно начинать смену' : 'Обычные смены закрыты с 20:00 до 08:00; такси работает круглосуточно';
    $('clockLabel').classList.toggle('closed-hours', !state.world.workOpen);
    renderInventory();
  }
  const FOOD_VIEW={sandwich:{name:'Бутерброд',icon:'🥪'},burger:{name:'Бургер',icon:'🍔'},salad:{name:'Салат',icon:'🥗'},fries:{name:'Жареная картошка',icon:'🍟'}};
  function renderInventory(){
    const bar=$('inventoryBar');if(!bar||!state.me)return;
    const items=Array.isArray(state.me.inventory)?state.me.inventory:[];
    bar.innerHTML=Array.from({length:5},(_,i)=>{const item=items[i],food=item&&FOOD_VIEW[item.id];return `<button class="inventory-slot ${item?'filled':''}" data-slot="${i}" ${!item||state.me.hunger<=0?'disabled':''} title="${item?`${food?.name||'Еда'} ×${item.qty}. Нажмите, чтобы съесть.`:'Пустая ячейка'}"><small>${i+1}</small><strong>${food?.icon||'＋'}</strong><b>${item?item.qty:''}</b></button>`;}).join('');
  }
  function addChatLine(item) {
    if (!item) return;
    const wrap = document.createElement('div');
    wrap.className = 'chat-line';
    const time = new Date(item.time || Date.now()).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const name = document.createElement('span');
    name.className = 'chat-name';
    name.textContent = item.nickname || 'Игрок';
    const text = document.createElement('span');
    text.textContent = item.text || '';
    const stamp = document.createElement('span');
    stamp.className = 'chat-time';
    stamp.textContent = time;
    wrap.append(name, text, stamp);
    $('chatLog').appendChild(wrap);
    while ($('chatLog').children.length > 80) $('chatLog').removeChild($('chatLog').firstChild);
    $('chatLog').scrollTop = $('chatLog').scrollHeight;
  }
  function toast(message, tone = 'info') {
    if (!message) return;
    const el = document.createElement('div');
    el.className = `toast ${tone || ''}`;
    el.textContent = message;
    $('toastArea').appendChild(el);
    setTimeout(() => el.remove(), 3600);
  }

  function panelButton(action, label, title, description, price = '') {
    return `<button class="game-action" data-action="${escapeHtml(action)}" ${title ? `data-title="${escapeHtml(title)}"` : ''}><strong>${label}</strong><small>${description}</small>${price ? `<span class="price">${price}</span>` : ''}</button>`;
  }
  function renderPanel(location, player, properties) {
    state.currentPanel={location,title:$('panelTitle').textContent};
    $('panelTitle').textContent=(LOCATION_LIST.find(l=>l.id===location)?.name)||'Городская служба';
    $('panelKicker').textContent='ГОРОДСКАЯ СЛУЖБА';
    const p=player||state.me||{};const totalOwned=properties.length;let html='';
    if(location==='labour'){
      html=`<p class="panel-intro">Выберите работу. Зарплата выплачивается только после выполнения полного задания.</p><div class="action-grid"><div class="game-action"><strong>🧹 Дворник</strong><small>Убрать 50 загрязнений в парке</small><span class="price">500 ₽</span></div><div class="game-action"><strong>🛒 Кассир</strong><small>Просканировать 50 коробок на конвейере</small><span class="price">500 ₽</span></div><div class="game-action"><strong>📦 Грузчик</strong><small>Перенести 50 коробок со стола в фуру</small><span class="price">1 000 ₽</span></div><div class="game-action"><strong>💻 Программист</strong><small>Нужны диплом университета и 10-дневный курс</small><span class="price">5 000 ₽</span></div><div class="game-action"><strong>🚕 Таксист</strong><small>Права и лицензия • 50 контрольных кругов</small><span class="price">3 000 ₽</span></div></div><h3 class="section-title">Текущая работа</h3><div class="notice-strip">${escapeHtml(p.job||'Безработный')}</div><h3 class="section-title">Последние операции</h3>${(p.transactions||[]).length?(p.transactions.slice(0,6).map(t=>`<div class="property-card"><strong>${escapeHtml(t.description)}</strong><b>${t.amount>0?'+':''}${money(t.amount)}</b></div>`).join('')):'<p class="panel-intro">Операций пока нет.</p>'}`;
    } else if(location==='park'){
      html=`<p class="panel-intro">На территории парка появляются загрязнения. Используйте лопату-курсор и уберите все 50 точек.</p><div class="action-grid">${panelButton('start_shift','🧹 Начать смену дворника','','Убрать 50 загрязнений','500 ₽')}</div>`;
    } else if(location==='market'){
      const food=[['sandwich','🥪 Бутерброд','5% голода','50 ₽'],['burger','🍔 Бургер','15% голода','100 ₽'],['salad','🥗 Салат','25% голода','150 ₽'],['fries','🍟 Жареная картошка','35% голода','250 ₽']];
      html=`<p class="panel-intro">Еда покупается в инвентарь. Покупать можно даже при нулевом голоде. Съесть её получится только когда появится голод. Еда восстанавливает только сытость, не здоровье.</p><label class="qty-label">Количество <input id="foodQty" type="number" min="1" max="99" value="1"></label><div class="action-grid">${food.map(([id,name,effect,price])=>panelButton('buy_food',name,id,effect,price)).join('')}</div><div class="notice-strip">Голод сейчас: <b>${p.hunger||0}%</b>. В инвентаре 5 ячеек.</div><div class="action-grid">${panelButton('start_shift','🧾 Работа кассиром','','Просканировать 50 коробок','500 ₽')}</div>`;
    } else if(location==='cityhall'){
      html=`<p class="panel-intro">Для такси нужны водительские права и отдельная лицензия перевозчика.</p><div class="action-grid">${panelButton('buy_license','🚗 Водительские права','driver',p.driverLicense?'Уже оформлены':'Стоимость документа','3 000 ₽')}${panelButton('buy_license','🚕 Лицензия такси','taxi',p.taxiLicense?'Уже оформлена':'Нужны водительские права','2 000 ₽')}</div><div class="notice-strip">Права: <b>${p.driverLicense?'есть':'нет'}</b> • Лицензия такси: <b>${p.taxiLicense?'есть':'нет'}</b></div>`;
    } else if(location==='academy'){
      let course='';
      if(!p.universityDiploma) course='<div class="notice-strip">Для обучения программистом сначала получите диплом университета.</div>';
      else if(p.programmerFired) course='<div class="notice-strip">Вы уволены за три пропуска и больше не можете работать программистом.</div>';
      else if(p.programmerCertified) course='<div class="notice-strip">✅ Квалификация программиста получена. Ежедневный приход к 08:00.</div>';
      else if(p.programmerCourseEnrolled) course=`<div class="notice-strip">Курс: ${p.programmerCourseDays}/10 учебных дней. Приходите в 08:00 и выполните 10 цифровых комбинаций.</div>${panelButton('programmer_course_start','⌨️ Начать занятие','','10 комбинаций по 10 цифр • 10 секунд на каждую','08:00')}`;
      else course=panelButton('start_programmer_course','🎓 Оплатить курс программиста','','Требуется диплом университета • 10 игровых дней','5 000 ₽');
      html=`<p class="panel-intro">Здесь проходит 10-дневный профессиональный курс. Каждый учебный день — 10 десятизначных комбинаций, на каждую даётся 10 секунд. Ошибка перезапускает набор.</p>${course}${p.programmerCertified?`<div class="action-grid">${panelButton('start_shift','💻 Начать работу программистом','','Разложить 150 конвертов по цветным корзинам','5 000 ₽')}</div>`:''}`;
    } else if(location==='taxi'){
      html=`<p class="panel-intro">Получите жёлтое такси у входа в таксопарк. Нужно проехать 50 контрольных кругов по дорогам и вернуться на стоянку.</p><div class="notice-strip">Водительские права: <b>${p.driverLicense?'есть':'нет'}</b> • Лицензия такси: <b>${p.taxiLicense?'есть':'нет'}</b><br>Оплата за 50 точек: <b>3 000 ₽</b>.</div>${state.taxiOrder?'<div class="notice-strip">Смена уже идёт. Следуйте за жёлтым маркером в городе.</div>':`<div class="action-grid">${panelButton('start_shift','🚕 Получить машину и начать смену','','50 контрольных кругов, затем возврат в таксопарк','3 000 ₽')}</div>`}`;
    } else if(location==='clinic'){
      const needs=Number(p.health)<100||p.sick;
      html=needs?`<p class="panel-intro">Можно восстановить здоровье и вылечить болезнь. Еда здоровье не восстанавливает.</p><div class="action-grid">${panelButton('clinic_treat','🩺 Лечение','','Полное восстановление здоровья','280 ₽')}</div>`:`<p class="panel-intro">Вы полностью здоровы. Лечение сейчас не требуется.</p><div class="notice-strip">Деньги не будут списаны за ненужное лечение.</div>`;
    } else if(location==='hotel'){
      html=`<p class="panel-intro">Если у вас нет свободного собственного дома, вы живёте в отеле. Стоимость проживания — 350 ₽ за игровой день.</p><div class="notice-strip">${p.selectedHomeId?'Вы живёте в собственном доме.':'Вы проживаете в отеле.'}</div>`;
    } else if(location==='agency'){
      html=`<p class="panel-intro">Все дома одинаковые. Наличная покупка — 30 000 ₽. Кредит: первый взнос 5 000 ₽, затем 45 платежей по 1 000 ₽. Налог — 150 ₽ в день за каждый дом. Сдача боту приносит 300 ₽ в день.</p><div class="purchase-grid"><div class="purchase-card"><strong>🏠 Дом</strong><small>Налог: 150 ₽/день<br>Аренда боту: 300 ₽/день<br>Кредит: 45 × 1 000 ₽</small><span class="price">30 000 ₽</span><div class="purchase-buttons"><button data-action="buy_property" data-mode="cash">Купить</button><button data-action="buy_property" data-mode="credit">Кредит</button></div></div></div><h3 class="section-title">Мои дома (${totalOwned})</h3>${totalOwned?`<div class="property-list">${properties.map(propertyCard).join('')}</div>`:'<p class="panel-intro">Пока нет недвижимости. После покупки вы автоматически переедете из отеля.</p>'}`;
    } else if(location==='university'){
      html=`<p class="panel-intro">Обучение длится 30 игровых дней. Каждый день в 08:00 нужно прийти в университет и решить 15 примеров. Для зачёта требуется минимум 10 правильных ответов.</p>${p.universityDiploma?'<div class="notice-strip">🎓 Диплом получен! Теперь доступен курс программиста.</div>':p.universityEnrolled?`<div class="notice-strip">Вы студент. Пройдено ${p.universityDays}/30 дней. Пропуски: ${p.universityAbsences}/3.</div>${panelButton('university_start','📝 Сдать ежедневный тест','','15 примеров • нужно 10 правильных','08:00')}`:panelButton('university_enroll','🎓 Поступление в университет','','30 игровых дней обучения, ежедневно в 08:00','10 000 ₽')}`;
    } else if(location==='warehouse'){
      html=`<p class="panel-intro">Работа грузчика проходит внутри отдельного складского ангара. Вы войдёте в помещение, возьмёте коробку со стола и отнесёте её в грузовик. Нужно сделать 50 рейсов.</p><div class="notice-strip">Стол и фура находятся внутри закрытого склада, не на городской улице.</div><div class="action-grid">${panelButton('start_shift','📦 Начать смену грузчика','','Перенести 50 коробок','1 000 ₽')}</div>`;
    } else if(location==='casino'){
      const cards=state.blackjack;
      const symbols=['🍒','🍋','🔔','🍀','💎','7️⃣','⭐','🍇'];
      const slotFaces=state.casinoResult?.symbols||['🍒','🔔','7️⃣'];
      const spinClass=state.casinoSpinning?' spinning':'';
      const blackjackMarkup=cards?`<h3 class="section-title">Блэкджек • ставка ${money(cards.bet)}</h3><div class="blackjack-table"><div class="bj-side"><small>ДИЛЕР • ${cards.finished?cards.dealerValue:'?'}</small><div class="bj-cards">${cards.dealer.map((c,i)=>`<div class="playing-card deal-card ${i===1&&!cards.finished?'card-back':''}" style="--deal:${i*100}ms">${i===1&&!cards.finished?'♠':`${c.rank}<span>${c.suit}</span>`}</div>`).join('')}</div></div><div class="bj-divider">BLACKJACK 21</div><div class="bj-side"><small>ВАШИ КАРТЫ • ${cards.playerValue}</small><div class="bj-cards">${cards.player.map((c,i)=>`<div class="playing-card deal-card ${['♥','♦'].includes(c.suit)?'red-suit':''}" style="--deal:${i*100}ms">${c.rank}<span>${c.suit}</span></div>`).join('')}</div></div><div class="bj-message">${escapeHtml(cards.message||'')}</div></div>${!cards.finished?`<div class="action-grid"><button class="game-action" data-action="casino_blackjack_hit">Взять карту</button><button class="game-action" data-action="casino_blackjack_stand">Остановиться</button></div>`:''}`:'';
      html=`<p class="panel-intro">Игровое казино. Слоты: редкие комбинации с крупными выплатами. Блэкджек: дилер добирает до 17, туз считается за 1 или 11. Блэкджек с первых двух карт оплачивается 2,5×, обычная победа — 2×, ничья возвращает ставку.</p><label class="qty-label">Ставка <select id="casinoBet"><option value="50">50 ₽</option><option value="100">100 ₽</option><option value="200">200 ₽</option><option value="500">500 ₽</option><option value="custom">Своя сумма</option></select><input id="casinoCustomBet" type="number" min="50" max="50000" step="1" placeholder="Своя сумма (50–50 000)" /></label><section class="slot-machine${spinClass}"><div class="slot-header">ROYAL CITY SLOTS</div><div class="slot-reels">${slotFaces.map((face,i)=>{const reel=[...Array.from({length:9},()=>symbols[Math.floor(Math.random()*symbols.length)]),face];return `<div class="slot-window"><div class="slot-reel${state.casinoSpinning?' spinning':''}" style="--reel-delay:${i*180}ms">${reel.map(symbol=>`<span class="slot-symbol">${symbol}</span>`).join('')}</div></div>`;}).join('')}</div><div class="slot-foot">${state.casinoSpinning?'УДАЧИ! БАРАБАНЫ КРУТЯТСЯ':state.casinoResult?(state.casinoResult.win?`ВЫИГРЫШ ${money(state.casinoResult.win)}`:`СТАВКА ${money(state.casinoResult.bet)} • ПОПРОБУЙТЕ ЕЩЁ`):'ТРИ БАРАБАНА • ТРИ СИМВОЛА'}</div></section><div class="action-grid casino-actions"><button class="game-action" data-action="casino_slots" ${state.casinoSpinning?'disabled':''}><strong>🎰 Крутить барабаны</strong><small>Три одинаковых символа дают выигрыш</small></button><button class="game-action" data-action="casino_blackjack_start"><strong>🂡 Играть в блэкджек</strong><small>Игрок против дилера</small></button></div>${blackjackMarkup}`;

    }
    $('panelContent').innerHTML=html;
  }
  function propertyCard(property) {
    const tags=[property.isHome?'<span class="tag active">Ваш дом</span>':'',property.tenant?'<span class="tag active">Сдан за 300 ₽/день</span>':'<span class="tag">Свободен</span>',property.loanRemaining>0?`<span class="tag">Остаток кредита ${money(property.loanRemaining)}</span>`:'<span class="tag">Без кредита</span>'].join('');
    const controls=[];
    if(!property.isHome&&!property.tenant)controls.push(`<button data-action="property_manage" data-title="${escapeHtml(property.id)}" data-command="home">Переехать</button>`);
    if(!property.tenant)controls.push(`<button data-action="property_manage" data-title="${escapeHtml(property.id)}" data-command="rent">Сдать за 300 ₽/день</button>`);
    if(property.tenant)controls.push(`<button data-action="property_manage" data-title="${escapeHtml(property.id)}" data-command="stop_rent">Вернуть себе</button>`);
    return `<div class="property-card"><div class="property-top"><strong>${escapeHtml(property.title)}</strong><small>Налог 150 ₽/день</small></div><div class="property-tags">${tags}</div>${property.loanRemaining?`<small>Платёж 1 000 ₽ за игровой день</small>`:''}<div class="property-controls">${controls.join('')}</div></div>`;
  }
  $('panelContent').addEventListener('click',event=>{
    const button=event.target.closest('[data-action]');if(!button)return;
    const action=button.dataset.action,title=button.dataset.title;
    if(action==='buy_food')send({type:'action',action,item:title,qty:Math.max(1,Math.min(99,Number($('foodQty')?.value)||1))});
    else if(action==='buy_license')send({type:'action',action,license:title});
    else if(action==='buy_property')send({type:'action',action,mode:button.dataset.mode});
    else if(action==='property_manage')send({type:'action',action,id:title,command:button.dataset.command});
    else if(action.startsWith('casino_')){
      const select=$('casinoBet');let bet=select?.value==='custom'?Number($('casinoCustomBet')?.value):Number(select?.value||50);
      if(action==='casino_slots'){state.casinoSpinning=true;renderPanel('casino',state.me,state.me?.properties||[]);setTimeout(()=>{if(state.casinoSpinning){state.casinoSpinning=false;if(state.currentPanel?.location==='casino')renderPanel('casino',state.me,state.me?.properties||[]);}},5000);}
      send({type:'action',action,bet});
    } else if(action==='university_enroll'||action==='university_start'||action==='start_programmer_course'||action==='programmer_course_start')send({type:'action',action});
    else if(action==='start_shift'){
      const location=state.currentPanel.location;
      const job=location==='park'?'janitor':location==='market'?'cashier':location==='academy'?'programmer':location==='warehouse'?'porter':'taxi';
      send({type:'action',action,job});$('panelOverlay').classList.add('hidden');
    }
  });
  $('inventoryBar').addEventListener('click',event=>{const slot=event.target.closest('[data-slot]');if(slot&&!slot.disabled)send({type:'action',action:'eat_food',slot:Number(slot.dataset.slot)});});

  function nearestLocation(radius = 100) {
    if (!state.me) return null;
    let best = null;
    let dist = radius;
    for (const loc of LOCATION_LIST) {
      const d = Math.hypot(state.me.x - loc.x, state.me.y - loc.y);
      if (d < dist) { best = loc; dist = d; }
    }
    return best;
  }
  function taxiTarget(){return state.taxiOrder?.target||null;}
  function doInteraction(){
    if(!state.me)return;const target=taxiTarget();
    if(state.taxiOrder?.stage==='return'&&target&&Math.hypot(state.me.x-target.x,state.me.y-target.y)<=85){send({type:'action',action:'taxi_end'});return;}
    if(state.taxiOrder){toast(state.taxiOrder.stage==='route'?'Контрольные круги засчитываются автоматически, когда машина проезжает через них.':'Вернитесь на стоянку такси.');return;}
    const loc=nearestLocation(135);if(loc)send({type:'action',action:'interact',location:loc.id});
  }
  function updateInteraction(){
    if(!state.me)return;const target=taxiTarget();const targetNear=!!(target&&Math.hypot(state.me.x-target.x,state.me.y-target.y)<=85);const loc=nearestLocation(118);let text='';
    if(state.taxiOrder?.stage==='return')text=targetNear?'Завершить смену в таксопарке':'Вернуться в таксопарк';
    else if(state.taxiOrder)text=`Ехать через круг ${state.taxiOrder.index+1}/50 — засчитывается автоматически`;
    else if(loc)text=`${loc.name} • Взаимодействовать`;
    const show=!!(targetNear||loc||state.taxiOrder);$('interactionHint').classList.toggle('hidden',!show||window.innerWidth<=650);$('interactionText').textContent=text;
    const actionAvailable=!state.taxiOrder || state.taxiOrder.stage==='return'&&targetNear;
    $('actionButton').classList.toggle('hidden',!show||!actionAvailable);$('actionButton').textContent=state.taxiOrder?.stage==='return'?'Завершить смену':'Взаимодействовать';
  }
  function updateTaxiBanner(){
    if(!state.taxiOrder){$('taxiBanner').classList.add('hidden');if(!state.mini)$('cancelWorkWorldButton').classList.add('hidden');return;}
    const o=state.taxiOrder;$('taxiBanner').textContent=o.stage==='return'?'🚕 50/50 кругов пройдены • вернитесь в таксопарк':`🚕 Такси • контрольный круг ${o.index+1}/50`;$('taxiBanner').classList.remove('hidden');$('cancelWorkWorldButton').classList.remove('hidden');
  }

  // Управление относительно направления камеры: W/S вперёд/назад, A/D влево/вправо.
  function currentMovement() {
    let x = 0, y = 0;
    if (state.keys.KeyA || state.keys.ArrowLeft) x -= 1;
    if (state.keys.KeyD || state.keys.ArrowRight) x += 1;
    if (state.keys.KeyW || state.keys.ArrowUp) y -= 1;
    if (state.keys.KeyS || state.keys.ArrowDown) y += 1;
    if (state.joystick.active) { x = state.joystick.x; y = state.joystick.y; }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    if (state.taxiOrder) {
      // Vehicle controls are independent of camera yaw: W/S throttle, A/D steering.
      const steer = state.joystick.active ? state.joystick.x : x;
      const throttle = state.joystick.active ? -state.joystick.y :
        ((state.keys.KeyW || state.keys.ArrowUp) ? 1 : 0) - ((state.keys.KeyS || state.keys.ArrowDown) ? 1 : 0);
      return { x: steer, y: throttle, mode: 'vehicle' };
    }
    const mapped = window.City3D?.mapMovement ? window.City3D.mapMovement(x, y) : { x, z: y };
    const run = !!(state.keys.ShiftLeft || state.keys.ShiftRight);
    return { x: mapped.x, y: mapped.z, mode: 'walk', run };
  }
  window.addEventListener('keydown', event => {
    const tag = document.activeElement?.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA';
    if (typing) {
      if (event.key === 'Escape') document.activeElement.blur();
      return;
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
    state.keys[event.code] = true;
    if (event.code === 'KeyE' && !event.repeat) doInteraction();
    if (event.code === 'Escape') {
      $('panelOverlay').classList.add('hidden');
      if (state.mini) toast('Завершите текущую смену или дождитесь таймера.');
    }
  });
  window.addEventListener('keyup', event => { state.keys[event.code] = false; });
  window.addEventListener('blur', () => { state.keys = Object.create(null); state.joystick.active = false; window.City3D?.setLocalInput?.({x:0,y:0,mode:state.taxiOrder?'vehicle':'walk'}); send({ type: 'input', x: 0, y: 0 }); });
  const joystick = $('joystick');
  const knob = $('joystickKnob');
  joystick.addEventListener('pointerdown', event => {
    joystick.setPointerCapture(event.pointerId);
    state.joystick.active = true;
    state.joystick.pointerId = event.pointerId;
    updateJoystick(event);
  });
  joystick.addEventListener('pointermove', event => { if (state.joystick.active && state.joystick.pointerId === event.pointerId) updateJoystick(event); });
  function resetJoystick() {
    state.joystick.active = false; state.joystick.x = 0; state.joystick.y = 0; state.joystick.pointerId = null;
    knob.style.transform = 'translate(0,0)';
  }
  joystick.addEventListener('pointerup', resetJoystick);
  joystick.addEventListener('pointercancel', resetJoystick);
  joystick.addEventListener('lostpointercapture', resetJoystick);
  function updateJoystick(event) {
    const rect = joystick.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = event.clientX - cx, dy = event.clientY - cy;
    const max = rect.width * .34;
    const len = Math.hypot(dx, dy);
    if (len > max) { dx = dx / len * max; dy = dy / len * max; }
    state.joystick.x = dx / max;
    state.joystick.y = dy / max;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }
  $('actionButton').addEventListener('click', doInteraction);
  $('closePanel').addEventListener('click', () => $('panelOverlay').classList.add('hidden'));
  $('panelOverlay').addEventListener('click', e => { if (e.target === $('panelOverlay')) $('panelOverlay').classList.add('hidden'); });

  $('chatForm').addEventListener('submit', event => {
    event.preventDefault();
    const input = $('chatInput');
    const text = input.value.trim();
    if (text) send({ type: 'chat', text });
    input.value = '';
  });
  document.querySelectorAll('[data-emoji]').forEach(button => button.addEventListener('click', () => send({ type: 'emoji', emoji: button.dataset.emoji })));
  function toggleChat(force) {
    state.chatOpen = typeof force === 'boolean' ? force : !state.chatOpen;
    $('chatPanel').classList.toggle('open', state.chatOpen);
  }
  $('chatToggle').addEventListener('click', () => toggleChat());
  $('closeChat').addEventListener('click', () => toggleChat(false));

  // Мини-игры. Раунды и результаты сверяются сервером.
  const GAME_NAMES = { janitor: 'Дворник — уборка парка', cashier: 'Кассир — касса супермаркета', programmer_work: 'Программист — сортировка конвертов', university: 'Университет — ежедневный тест', programmer_course: 'Курс программиста — цифровой диктант' };
  function startMiniGame(msg) {
    if(msg.game==='porter'){state.mini={game:'porter',progress:0,target:50};$('panelOverlay').classList.add('hidden');$('porterBanner').classList.remove('hidden');$('porterBanner').textContent='📦 Склад • идите к столу за коробкой';$('cancelWorkWorldButton').classList.remove('hidden');return;}
    state.mini = { game: msg.game, duration: msg.duration || 45, startedAt: Date.now(), target: msg.target || 8, progress: 0, leaves: msg.objects || [] };
    $('cancelWorkButton').classList.toggle('hidden', msg.game==='university' || msg.game==='programmer_course');
    $('gameTitle').textContent = GAME_NAMES[msg.game] || 'Рабочая смена';
    $('gameKicker').textContent = 'РАБОЧАЯ СМЕНА';
    $('gameProgressText').textContent = `0 / ${state.mini.target}`;
    $('gameProgressBar').style.width = '0%';
    $('gameContent').innerHTML = '';
    $('gameOverlay').classList.remove('hidden');
    if (msg.game === 'janitor') renderLeaves();
    clearInterval(state.miniTimer);
    state.miniTimer = setInterval(updateMiniTimer, 250);
    updateMiniTimer();
  }
  function updateMiniTimer() {
    if (!state.mini) return;
    const remain = state.mini.roundEndsAt ? Math.max(0,Math.ceil((state.mini.roundEndsAt-Date.now())/1000)) : Math.max(0, Math.ceil((state.mini.duration * 1000 - (Date.now() - state.mini.startedAt)) / 1000));
    $('gameTimer').textContent = `${remain} сек`;
    if (remain <= 10) $('gameTimer').style.color = '#ff8589';
    else $('gameTimer').style.color = '';
  }
  function updateMiniProgress(progress, target) {
    if (!state.mini) return;
    state.mini.progress = progress;
    if (target) state.mini.target = target;
    $('gameProgressText').textContent = `${progress} / ${state.mini.target}`;
    $('gameProgressBar').style.width = `${Math.min(100, progress / state.mini.target * 100)}%`;
  }
  function renderLeaves(){
    const objects=state.mini?.leaves||[];
    $('gameContent').innerHTML=`<p class="panel-intro">Выберите 50 загрязнений и уберите их лопатой. Курсор меняется на лопату.</p><div class="leaf-board poop-board">${objects.map(o=>`<button class="leaf-item poop-item" style="left:${o.x}%;top:${o.y}%" data-poop="${escapeHtml(o.id)}" aria-label="Убрать">💩</button>`).join('')}</div><div class="feedback-text" id="gameFeedbackText">Убрано: 0/50</div>`;
  }
  function renderGameRound(msg){
    if(!state.mini)return;updateMiniProgress(state.mini.progress||0,msg.total||state.mini.target);
    if(msg.game==='cashier'){
      $('gameContent').innerHTML=`<p class="panel-intro">Коробка движется по конвейеру справа налево. Наведите сканер и нажмите на штрихкод. Всего нужно просканировать 50 коробок.</p><div class="barcode-target"><small>ТОВАР ${msg.index}/${msg.total} • ${escapeHtml(msg.name||'Товар')}</small><strong>${escapeHtml(msg.target)}</strong></div><div class="conveyor"><button class="conveyor-box" data-scan="${escapeHtml(msg.target)}"><span class="box-name">${escapeHtml(msg.name||'Коробка')}</span><span class="barcode-lines"></span><small>${escapeHtml(msg.target)}</small></button></div><div class="feedback-text" id="gameFeedbackText">Нажмите на код, чтобы просканировать.</div>`;
    } else if(msg.game==='programmer_work'){
      const colors={red:'красный',blue:'синий',green:'зелёный'};
      const left=8+Math.random()*72,top=8+Math.random()*42;
      $('gameContent').innerHTML=`<p class="panel-intro">Перетащите конверт из случайного места в корзину соответствующего цвета. На телефоне нажмите конверт, затем нужную корзину. Всего 150 конвертов — по 50 каждого цвета.</p><div class="envelope-task"><div class="envelope" draggable="true" data-envelope="${msg.color}" style="--env:${msg.color};left:${left}%;top:${top}%">✉<small>${colors[msg.color]}</small></div></div><div class="basket-row"><button class="basket basket-red" data-sort="red">🔴 Красная<br>корзина</button><button class="basket basket-blue" data-sort="blue">🔵 Синяя<br>корзина</button><button class="basket basket-green" data-sort="green">🟢 Зелёная<br>корзина</button></div><div class="feedback-text" id="gameFeedbackText">Конверт ${msg.index}/${msg.total}</div>`;
    }
  }
  function renderUniversityQuestion(msg){
    if(!state.mini||state.mini.game!=='university')startMiniGame({game:'university',duration:1800,target:15});
    updateMiniProgress(msg.index-1,15);
    $('gameContent').innerHTML=`<p class="panel-intro">Решите 15 примеров. Для сдачи нужно не менее 10 правильных ответов.</p><div class="math-question">${escapeHtml(msg.equation)} = ?</div><form id="universityAnswerForm" class="code-answer"><input id="universityAnswer" type="number" inputmode="numeric" placeholder="Ответ" required><button type="submit">Ответить</button></form><div class="feedback-text" id="gameFeedbackText">Вопрос ${msg.index}/15</div>`;
    $('universityAnswer').focus({preventScroll:true});
  }
  function renderProgrammerCourseRound(msg){
    if(!state.mini||state.mini.game!=='programmer_course')startMiniGame({game:'programmer_course',duration:10,target:10});
    state.mini.roundEndsAt=Date.now()+10_000;updateMiniProgress(msg.index-1,10);
    $('gameContent').innerHTML=`<p class="panel-intro">Перепишите все десять цифр точно. На ответ есть 10 секунд. Ошибка или опоздание перезапустит набор.</p><div class="code-prompt digit-prompt">${escapeHtml(msg.code)}</div><form id="programmerCourseForm" class="code-answer"><input id="programmerCourseAnswer" maxlength="10" inputmode="numeric" pattern="[0-9]{10}" placeholder="10 цифр" required><button type="submit">Проверить</button></form><div class="feedback-text" id="gameFeedbackText">Комбинация ${msg.index}/10</div>`;
    $('programmerCourseAnswer').focus({preventScroll:true});
  }
  $('gameContent').addEventListener('click',event=>{
    const poop=event.target.closest('[data-poop]');if(poop&&state.mini?.game==='janitor'){send({type:'action',action:'game_hit',id:poop.dataset.poop});poop.remove();return;}
    const scan=event.target.closest('[data-scan]');if(scan&&state.mini?.game==='cashier'){send({type:'action',action:'game_answer',answer:scan.dataset.scan});return;}
    const envelope=event.target.closest('[data-envelope]');if(envelope){state.mini.selectedColor=envelope.dataset.envelope;toast('Теперь перетащите конверт или нажмите нужную корзину.');return;}
    const basket=event.target.closest('[data-sort]');if(basket&&state.mini?.game==='programmer_work'){if(state.mini.justDroppedAt&&Date.now()-state.mini.justDroppedAt<500)return;const color=state.mini.selectedColor;if(!color){toast('Сначала выберите конверт.');return;}state.mini.selectedColor=null;send({type:'action',action:'game_answer',answer:basket.dataset.sort,itemColor:color});}
  });
  $('gameContent').addEventListener('dragstart',event=>{const envelope=event.target.closest('[data-envelope]');if(envelope&&event.dataTransfer)event.dataTransfer.setData('text/plain',envelope.dataset.envelope);});
  $('gameContent').addEventListener('dragover',event=>{if(event.target.closest('[data-sort]'))event.preventDefault();});
  $('gameContent').addEventListener('drop',event=>{const basket=event.target.closest('[data-sort]');if(!basket)return;event.preventDefault();const color=event.dataTransfer?.getData('text/plain')||state.mini?.selectedColor;if(color){state.mini.selectedColor=null;state.mini.justDroppedAt=Date.now();send({type:'action',action:'game_answer',answer:basket.dataset.sort,itemColor:color});}});
  $('cancelWorkButton').addEventListener('click',()=>send({type:'action',action:'work_cancel'}));
  $('cancelWorkWorldButton').addEventListener('click',()=>send({type:'action',action:'work_cancel'}));
  $('gameContent').addEventListener('submit',event=>{
    if(event.target.id==='codeAnswerForm'){event.preventDefault();const input=$('codeAnswerInput');send({type:'action',action:'game_answer',answer:input.value});input.disabled=true;}
    else if(event.target.id==='universityAnswerForm'){event.preventDefault();send({type:'action',action:'university_answer',answer:$('universityAnswer').value});$('universityAnswer').disabled=true;}
    else if(event.target.id==='programmerCourseForm'){event.preventDefault();send({type:'action',action:'programmer_code_answer',answer:$('programmerCourseAnswer').value});$('programmerCourseAnswer').disabled=true;}
  });
  function gameFeedback(msg) {
    if (!state.mini) return;
    updateMiniProgress(msg.progress || 0, msg.target || state.mini.target);
    const label = $('gameFeedbackText');
    if (label) {
      label.textContent = msg.message || (msg.correct === false ? 'Неверно — попробуйте ещё раз.' : msg.hit ? `Собрано: ${msg.progress}` : 'Верно!');
      label.style.color = msg.correct === false ? '#ff9699' : '#82e1ac';
    }
    if (state.mini.game === 'porter') { $('porterBanner').textContent = `📦 Грузчик • доставлено ${msg.progress}/50`; }
    if (state.mini.game === 'programmer' && msg.correct === false) {
      const input = $('codeAnswerInput');
      if (input) { input.disabled = false; input.focus({ preventScroll: true }); }
    }
  }
  function endMiniGame(msg) {
    clearInterval(state.miniTimer);
    state.miniTimer = null;
    if(state.mini?.game==='porter')$('porterBanner').classList.add('hidden');
    $('cancelWorkButton').classList.add('hidden');$('cancelWorkWorldButton').classList.add('hidden');
    state.mini = null;
    $('gameOverlay').classList.add('hidden');
    if (msg.message) toast(msg.message, msg.payout > 0 ? 'success' : 'info');
  }

  function refreshWorldUI() {
    if (!state.authenticated) return;
    updateInteraction();
    updateHUD();
  }


  // Отправляем ввод 60 раз в секунду: так руль и газ меньше ждут сетевого тика.
  setInterval(() => {
    if (!state.authenticated) return;
    const now = Date.now();
    if (now - state.lastInputSend < 16) return;
    state.lastInputSend = now;
    const movement = currentMovement();
    // Local 3D vehicle prediction is updated at 60 Hz and reconciled with 30 Hz snapshots.
    window.City3D?.setLocalInput?.(movement);
    send({ type: 'input', ...movement });
  }, 1000/60);
  setInterval(() => send({ type: 'ping' }), 15_000);

  $('authForm').addEventListener('submit', event => {
    event.preventDefault();
    const nickname = $('nicknameInput').value.trim();
    const pin = $('pinInput').value.trim();
    $('authError').textContent = '';
    const old = JSON.parse(localStorage.getItem('cityrp-auth') || '{}');
    connect({ nickname, pin, playerId: old.nickname?.toLowerCase() === nickname.toLowerCase() ? old.playerId : '', token: old.nickname?.toLowerCase() === nickname.toLowerCase() ? old.token : '' });
  });

  // Автоматический вход по сохранённому ID и токену; PIN хранится только в голове игрока.
  try {
    const saved = JSON.parse(localStorage.getItem('cityrp-auth') || '{}');
    if (saved.nickname && saved.playerId && saved.token) {
      $('nicknameInput').value = saved.nickname;
      connect({ nickname: saved.nickname, playerId: saved.playerId, token: saved.token, pin: '' });
    } else {
      $('authScreen').classList.remove('hidden');
    }
  } catch {
    $('authScreen').classList.remove('hidden');
  }
  setInterval(refreshWorldUI, 180);
  sync3D();
  setTimeout(() => { if (!window.City3D) $('world3dError').classList.remove('hidden'); }, 8000);
})();
