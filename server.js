'use strict';

const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const WebSocket = require('ws');
const Database = require('better-sqlite3');
const { isOnRoad, roadPenaltyStep, isOwnerNickname, isInsideWarehouse, vehicleSteeringAngle, advanceVehicle, createDeck, handValue, rollSlots, isWorkOpen, gameDateFromDay } = require('./game-rules');

// Один игровой день длится ровно 5 реальных минут.
const DAY_DURATION_MS = 300_000;
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const CITY_SCALE = 1.3;
const WORLD = { width: 1600 * CITY_SCALE, height: 1000 * CITY_SCALE };
const PLAYER_SPEED = 145;
const INTERACT_RADIUS = 92;
const DB_PATH = path.join(__dirname, 'game.db');

const LOCATIONS = {
  labour: { id: 'labour', name: 'Биржа труда', x: 200, y: 220, kind: 'office' },
  hotel: { id: 'hotel', name: 'Отель', x: 195, y: 500, kind: 'hotel' },
  market: { id: 'market', name: 'Супермаркет', x: 760, y: 220, kind: 'market' },
  cityhall: { id: 'cityhall', name: 'Мэрия / Автошкола', x: 1200, y: 220, kind: 'cityhall' },
  clinic: { id: 'clinic', name: 'Поликлиника', x: 750, y: 500, kind: 'clinic' },
  agency: { id: 'agency', name: 'Недвижимость', x: 1395, y: 500, kind: 'agency' },
  academy: { id: 'academy', name: 'IT-Академия', x: 1200, y: 780, kind: 'academy' },
  taxi: { id: 'taxi', name: 'Таксопарк', x: 857, y: 960, kind: 'taxi' },
  park: { id: 'park', name: 'Городской парк', x: 380, y: 718, kind: 'park' },
  university: { id: 'university', name: 'Университет', x: 145, y: 780, kind: 'university' },
  warehouse: { id: 'warehouse', name: 'Склад', x: 745, y: 780, kind: 'warehouse' },
  casino: { id: 'casino', name: 'Казино', x: 1400, y: 780, kind: 'casino' }
};

const BUILDINGS = [
  { x: 110, y: 100, w: 180, h: 108 },
  { x: 105, y: 402, w: 180, h: 82 },
  { x: 660, y: 100, w: 200, h: 108 },
  { x: 1095, y: 100, w: 210, h: 108 },
  { x: 660, y: 402, w: 180, h: 82 },
  { x: 1300, y: 402, w: 190, h: 82 },
  { x: 1100, y: 665, w: 200, h: 95 },
  { x: 60, y: 665, w: 170, h: 95 },
  { x: 665, y: 665, w: 160, h: 95 },
  { x: 1320, y: 665, w: 220, h: 95 }
];

// Scale location and collision coordinates together; Three.js applies the same visual scale to the city scene.
for (const loc of Object.values(LOCATIONS)) { loc.x *= CITY_SCALE; loc.y *= CITY_SCALE; }
for (const b of BUILDINGS) { b.x *= CITY_SCALE; b.y *= CITY_SCALE; b.w *= CITY_SCALE; b.h *= CITY_SCALE; }

const FOOD = {
  sandwich: { title: 'Бутерброд', price: 50, hunger: 5, emoji: '🥪' },
  burger: { title: 'Бургер', price: 100, hunger: 15, emoji: '🍔' },
  salad: { title: 'Салат', price: 150, hunger: 25, emoji: '🥗' },
  fries: { title: 'Жареная картошка', price: 250, hunger: 35, emoji: '🍟' }
};
const HOME_PRICE = 30_000;
const HOME_TAX = 150;
const HOME_RENT = 300;
const HOTEL_DAILY = 350;
const STUDY_FEE = 10_000;
const PROGRAMMER_COURSE_FEE = 5_000;

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS players (
    id TEXT PRIMARY KEY,
    nickname TEXT NOT NULL COLLATE NOCASE UNIQUE,
    pin_salt TEXT NOT NULL,
    pin_hash TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    cash INTEGER NOT NULL DEFAULT 250,
    bank INTEGER NOT NULL DEFAULT 1250,
    hunger REAL NOT NULL DEFAULT 0,
    health REAL NOT NULL DEFAULT 100,
    sick_until_day INTEGER NOT NULL DEFAULT 0,
    next_illness_day INTEGER NOT NULL DEFAULT 5,
    job TEXT NOT NULL DEFAULT 'Безработный',
    programmer_unlocked INTEGER NOT NULL DEFAULT 0,
    driver_license INTEGER NOT NULL DEFAULT 0,
    taxi_license INTEGER NOT NULL DEFAULT 0,
    selected_home_id TEXT,
    x REAL NOT NULL DEFAULT 611,
    y REAL NOT NULL DEFAULT 611,
    last_seen INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS properties (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    price INTEGER NOT NULL,
    tax_daily INTEGER NOT NULL,
    rent_daily INTEGER NOT NULL,
    loan_remaining INTEGER NOT NULL DEFAULT 0,
    loan_daily INTEGER NOT NULL DEFAULT 0,
    tenant INTEGER NOT NULL DEFAULT 0,
    purchased_day INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_properties_owner ON properties(owner_id);
  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    day INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    description TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_transactions_player ON transactions(player_id, id DESC);
`);


// Safe schema migrations keep existing CITY RP 2.0 databases and player IDs.
const playerColumns = [
  ['inventory_json', "TEXT NOT NULL DEFAULT '[null,null,null,null,null]'"],
  ['hunger_tick_at', 'INTEGER NOT NULL DEFAULT 0'],
  ['starvation_tick_at', 'INTEGER NOT NULL DEFAULT 0'],
  ['road_penalty_tick', 'INTEGER NOT NULL DEFAULT 0'],
  ['university_enrolled', 'INTEGER NOT NULL DEFAULT 0'],
  ['university_days', 'INTEGER NOT NULL DEFAULT 0'],
  ['university_absences', 'INTEGER NOT NULL DEFAULT 0'],
  ['university_attended_day', 'INTEGER NOT NULL DEFAULT 0'],
  ['university_checked_day', 'INTEGER NOT NULL DEFAULT 0'],
  ['university_diploma', 'INTEGER NOT NULL DEFAULT 0'],
  ['programmer_course_enrolled', 'INTEGER NOT NULL DEFAULT 0'],
  ['programmer_course_days', 'INTEGER NOT NULL DEFAULT 0'],
  ['programmer_course_checked_day', 'INTEGER NOT NULL DEFAULT 0'],
  ['programmer_absences', 'INTEGER NOT NULL DEFAULT 0'],
  ['programmer_attended_day', 'INTEGER NOT NULL DEFAULT 0'],
  ['programmer_certified', 'INTEGER NOT NULL DEFAULT 0'],
  ['programmer_fired', 'INTEGER NOT NULL DEFAULT 0'],
  ['admin_bonus_granted', 'INTEGER NOT NULL DEFAULT 0']
];
const existingColumns = new Set(db.prepare('PRAGMA table_info(players)').all().map(c => c.name));
for (const [name, definition] of playerColumns) {
  if (!existingColumns.has(name)) db.exec(`ALTER TABLE players ADD COLUMN ${name} ${definition}`);
}
// Existing accounts begin the new hunger clock now, not with an accidental offline penalty.
db.prepare('UPDATE players SET hunger_tick_at=? WHERE hunger_tick_at=0').run(Date.now());
// The old default spawn (520,470) lies inside the vertical road. Move only that untouched spawn to the sidewalk.
db.prepare('UPDATE players SET x=470 WHERE x=520 AND y=470').run();
// Normalize old properties to the current single-home economy.
db.prepare("UPDATE properties SET kind='home', price=?, tax_daily=?, rent_daily=?").run(HOME_PRICE, HOME_TAX, HOME_RENT);

const settingGet = db.prepare('SELECT value FROM settings WHERE key=?');
const settingSet = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
// One-time migration: expand the city block coordinates without changing relative gameplay systems.
if (!settingGet.get('city_coordinate_scale_1_2')) {
  // Databases created before the 1.2 expansion still contain base map coordinates.
  db.prepare('UPDATE players SET x=x*?, y=y*?').run(1.2, 1.2);
  settingSet.run('city_coordinate_scale_1_2', '1');
}
if (!settingGet.get('city_coordinate_scale_1_3')) {
  // Expand the city a little further while preserving all saved player locations.
  db.prepare('UPDATE players SET x=x*?, y=y*?').run(1.3 / 1.2, 1.3 / 1.2);
  settingSet.run('city_coordinate_scale_1_3', '1');
}
const storedEpoch = settingGet.get('world_epoch_ms');
const storedDuration = settingGet.get('day_duration_ms');
if (!storedEpoch) {
  settingSet.run('world_epoch_ms', String(Date.now()));
  settingSet.run('day_duration_ms', String(DAY_DURATION_MS));
}
let epochValue = Number(settingGet.get('world_epoch_ms').value);
const previousDuration = Number(settingGet.get('day_duration_ms')?.value || DAY_DURATION_MS);
if (previousDuration !== DAY_DURATION_MS) {
  // При смене длительности дня сохраняем номер дня и долю уже прошедших суток.
  const elapsed = Math.max(0, Date.now() - epochValue);
  const oldDayIndex = Math.floor(elapsed / previousDuration);
  const oldProgress = (elapsed % previousDuration) / previousDuration;
  const adjustedElapsed = (oldDayIndex + oldProgress) * DAY_DURATION_MS;
  epochValue = Date.now() - adjustedElapsed;
  settingSet.run('world_epoch_ms', String(epochValue));
  settingSet.run('day_duration_ms', String(DAY_DURATION_MS));
}
const WORLD_EPOCH_MS = epochValue;

const q = {
  playerById: db.prepare('SELECT * FROM players WHERE id=?'),
  playerByName: db.prepare('SELECT * FROM players WHERE nickname=? COLLATE NOCASE'),
  insertPlayer: db.prepare(`INSERT INTO players(id,nickname,pin_salt,pin_hash,token_hash,x,y,created_at) VALUES(@id,@nickname,@pin_salt,@pin_hash,@token_hash,@x,@y,@created_at)`),
  updatePlayer: db.prepare(`UPDATE players SET cash=@cash, bank=@bank, hunger=@hunger, health=@health, sick_until_day=@sick_until_day, next_illness_day=@next_illness_day, job=@job, programmer_unlocked=@programmer_unlocked, driver_license=@driver_license, taxi_license=@taxi_license, selected_home_id=@selected_home_id, x=@x, y=@y, inventory_json=@inventory_json, hunger_tick_at=@hunger_tick_at, starvation_tick_at=@starvation_tick_at, road_penalty_tick=@road_penalty_tick, university_enrolled=@university_enrolled, university_days=@university_days, university_absences=@university_absences, university_attended_day=@university_attended_day, university_checked_day=@university_checked_day, university_diploma=@university_diploma, programmer_course_enrolled=@programmer_course_enrolled, programmer_course_days=@programmer_course_days, programmer_course_checked_day=@programmer_course_checked_day, programmer_absences=@programmer_absences, programmer_attended_day=@programmer_attended_day, programmer_certified=@programmer_certified, programmer_fired=@programmer_fired, admin_bonus_granted=@admin_bonus_granted, last_seen=@last_seen WHERE id=@id`),
  setToken: db.prepare('UPDATE players SET token_hash=? WHERE id=?'),
  properties: db.prepare('SELECT * FROM properties WHERE owner_id=? ORDER BY created_at DESC'),
  ownedHomes: db.prepare(`SELECT pr.id, pr.created_at AS createdAt, pr.tenant, pl.nickname FROM properties pr JOIN players pl ON pl.id=pr.owner_id ORDER BY pr.created_at ASC, pr.id ASC`),
  propertyById: db.prepare('SELECT * FROM properties WHERE id=? AND owner_id=?'),
  insertProperty: db.prepare(`INSERT INTO properties(id,owner_id,kind,title,price,tax_daily,rent_daily,loan_remaining,loan_daily,tenant,purchased_day,created_at) VALUES(@id,@owner_id,@kind,@title,@price,@tax_daily,@rent_daily,@loan_remaining,@loan_daily,@tenant,@purchased_day,@created_at)`),
  updateProperty: db.prepare('UPDATE properties SET tenant=?, loan_remaining=? WHERE id=? AND owner_id=?'),
  deleteProperty: db.prepare('DELETE FROM properties WHERE id=? AND owner_id=?'),
  transactions: db.prepare('SELECT id,day,amount,description,created_at FROM transactions WHERE player_id=? ORDER BY id DESC LIMIT 15'),
  insertTransaction: db.prepare('INSERT INTO transactions(player_id,day,amount,description,created_at) VALUES(?,?,?,?,?)'),
  allPlayers: db.prepare('SELECT * FROM players'),
  deletePlayer: db.prepare('DELETE FROM players WHERE id=?')
};

function worldDay() {
  return Math.max(1, Math.floor((Date.now() - WORLD_EPOCH_MS) / DAY_DURATION_MS) + 1);
}
function worldClock() {
  const elapsed = Math.max(0, Date.now() - WORLD_EPOCH_MS);
  const fraction = (elapsed % DAY_DURATION_MS) / DAY_DURATION_MS;
  const minutes = Math.floor(fraction * 24 * 60);
  const day=worldDay();
  return { day, date: gameDateFromDay(day), hour: Math.floor(minutes / 60), minute: minutes % 60, progress: fraction, workOpen: minutes >= 8*60 && minutes < 20*60 };
}
function pinDigest(pin, salt) {
  return crypto.scryptSync(String(pin), salt, 32).toString('hex');
}
function safeEqual(a, b) {
  try {
    const aa = Buffer.from(String(a), 'hex');
    const bb = Buffer.from(String(b), 'hex');
    return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
  } catch { return false; }
}
function record(playerId, amount, description, day = worldDay()) {
  q.insertTransaction.run(playerId, day, Math.round(amount), String(description).slice(0, 140), Date.now());
}
function chargeBank(player, amount, description, day = worldDay()) {
  amount = Math.max(0, Math.round(amount));
  if (!amount) return;
  player.bank -= amount;
  record(player.id, -amount, description, day);
}
function creditBank(player, amount, description, day = worldDay()) {
  amount = Math.max(0, Math.round(amount));
  if (!amount) return;
  player.bank += amount;
  record(player.id, amount, description, day);
}

function safeInventory(raw) {
  try {
    const parsed = Array.isArray(raw) ? raw : JSON.parse(raw || '[]');
    return Array.from({length:5}, (_, i) => {
      const item = parsed[i];
      return item && FOOD[item.id] && Number(item.qty) > 0 ? {id:item.id, qty:Math.max(1,Math.floor(Number(item.qty)))} : null;
    });
  } catch { return [null,null,null,null,null]; }
}
function walletHas(player, amount) { return Math.max(0, Number(player.cash || 0)) + Math.max(0, Number(player.bank || 0)) >= amount; }
function walletPay(player, amount) {
  amount = Math.max(0, Math.round(amount));
  if (!walletHas(player, amount)) return false;
  const fromBank = Math.min(Math.max(0, player.bank), amount);
  player.bank -= fromBank;
  player.cash -= amount - fromBank;
  return true;
}
function chooseHome(player) {
  const free = q.properties.all(player.id).find(p => !p.tenant);
  player.selected_home_id = free?.id || null;
}
function dayTimeSeconds(clock = worldClock()) { return clock.progress * DAY_DURATION_MS / 1000; }
function playerDbParams(player) {
  return {
    id: player.id, cash: Math.round(player.cash), bank: Math.round(player.bank),
    hunger: Number(player.hunger), health: Number(player.health),
    sick_until_day: Number(player.sick_until_day), next_illness_day: Number(player.next_illness_day),
    job: player.job, programmer_unlocked: player.programmer_unlocked ? 1 : 0,
    driver_license: player.driver_license ? 1 : 0, taxi_license: player.taxi_license ? 1 : 0,
    selected_home_id: player.selected_home_id || null, x: Number(player.x), y: Number(player.y),
    inventory_json: JSON.stringify(Array.isArray(player.inventory) ? player.inventory : safeInventory(player.inventory_json)),
    hunger_tick_at: Number(player.hunger_tick_at || Date.now()), starvation_tick_at: Number(player.starvation_tick_at || 0),
    road_penalty_tick: Number(player.road_penalty_tick || 0),
    university_enrolled: Number(player.university_enrolled || 0), university_days: Number(player.university_days || 0),
    university_absences: Number(player.university_absences || 0), university_attended_day: Number(player.university_attended_day || 0), university_checked_day: Number(player.university_checked_day || 0),
    university_diploma: Number(player.university_diploma || 0),
    programmer_course_enrolled: Number(player.programmer_course_enrolled || 0), programmer_course_days: Number(player.programmer_course_days || 0), programmer_course_checked_day: Number(player.programmer_course_checked_day || 0),
    programmer_absences: Number(player.programmer_absences || 0), programmer_attended_day: Number(player.programmer_attended_day || 0),
    programmer_certified: Number(player.programmer_certified || 0), programmer_fired: Number(player.programmer_fired || 0),
    admin_bonus_granted: Number(player.admin_bonus_granted || 0), last_seen: Date.now()
  };
}
function persistPlayer(player) {
  player.last_seen = Date.now();
  q.updatePlayer.run(playerDbParams(player));
}
function propertiesFor(id) {
  return q.properties.all(id).map(p => ({
    id: p.id, kind: p.kind, title: p.title, price: p.price,
    taxDaily: p.tax_daily, rentDaily: p.rent_daily,
    loanRemaining: p.loan_remaining, loanDaily: p.loan_daily,
    tenant: !!p.tenant, isHome: false
  }));
}
function ownedHomes() {
  return q.ownedHomes.all().map(row => ({
      id: row.id, nickname: row.nickname, title: `${row.nickname} ДОМ`, tenant: !!row.tenant, createdAt: row.createdAt
    }));
}

function publicPlayer(player) {
  const props = propertiesFor(player.id);
  for (const p of props) p.isHome = p.id === player.selected_home_id;
  return {
    id: player.id,
    nickname: player.nickname,
    cash: player.cash,
    bank: player.bank,
    hunger: Math.round(player.hunger),
    health: Math.round(player.health),
    sick: player.sick_until_day >= worldDay(),
    job: player.job,
    programmerUnlocked: !!player.programmer_unlocked,
    driverLicense: !!player.driver_license,
    taxiLicense: !!player.taxi_license,
    inventory: safeInventory(player.inventory || player.inventory_json),
    selectedHomeId: player.selected_home_id,
    universityEnrolled: !!player.university_enrolled, universityDays: Number(player.university_days || 0), universityAbsences: Number(player.university_absences || 0), universityDiploma: !!player.university_diploma,
    programmerCourseEnrolled: !!player.programmer_course_enrolled, programmerCourseDays: Number(player.programmer_course_days || 0), programmerCertified: !!player.programmer_certified, programmerFired: !!player.programmer_fired, programmerAbsences: Number(player.programmer_absences || 0),
    isAdmin: !!player.admin_bonus_granted, interior: sessions.get(player.id)?.type === 'porter' ? 'warehouse' : null,
    carrying: sessions.get(player.id)?.type === 'porter' ? !!sessions.get(player.id).carrying : false,
    properties: props,
    transactions: q.transactions.all(player.id).map(t => ({ day: t.day, amount: t.amount, description: t.description })),
    x: positions.get(player.id)?.x ?? player.x, y: positions.get(player.id)?.y ?? player.y
  };
}

function processOneDay(day) {
  const players = q.allPlayers.all();
  const tx = db.transaction(() => {
    for (const row of players) {
      const p = { ...row };
      const owned = db.prepare('SELECT * FROM properties WHERE owner_id=?').all(p.id);
      for (const property of owned) {
        chargeBank(p, HOME_TAX, `Налог за дом: ${property.title}`, day);
        if (property.tenant) creditBank(p, HOME_RENT, `Аренда дома: ${property.title}`, day);
        if (property.loan_remaining > 0) {
          const payment = Math.min(1000, property.loan_remaining);
          chargeBank(p, payment, `Платёж по кредиту: ${property.title}`, day);
          const remaining = Math.max(0, property.loan_remaining - payment);
          db.prepare('UPDATE properties SET loan_remaining=?, loan_daily=? WHERE id=?').run(remaining, remaining > 0 ? 1000 : 0, property.id);
        }
      }
      let home = p.selected_home_id && owned.find(h => h.id === p.selected_home_id && !h.tenant);
      if (!home) {
        const free = owned.find(h => !h.tenant);
        p.selected_home_id = free?.id || null;
        home = free;
      }
      if (!home) chargeBank(p, HOTEL_DAILY, 'Проживание в отеле', day);
      q.updatePlayer.run(playerDbParams(p));
    }
    settingSet.run('last_processed_day', String(day));
  });
  tx();
}

function processDays() {
  const current = worldDay();
  let last = Number(settingGet.get('last_processed_day')?.value || '1');
  if (!Number.isFinite(last) || last < 1) last = 1;
  // День 1 — стартовый; списания начинаются при переходе ко 2-му дню.
  while (last < current) {
    last += 1;
    processOneDay(last);
  }
}


const online = new Map();

const positions = new Map();
const inputs = new Map();
const sessions = new Map();
const taxiOrders = new Map();
const taxiVehicleStates = new Map(); // { yaw, speed, steer } — server-authoritative vehicle state
const studyTests = new Map();
const programmerTests = new Map();
const casinoHands = new Map();
const scheduledDays = new Map();
const lastSaved = new Map();

function forgetPlayer(playerId, ws, reason='Персонаж погиб. Прогресс удалён.') {
  const active = ws || online.get(playerId)?.ws;
  if (active) send(active, 'player_dead', {message:reason});
  online.delete(playerId); positions.delete(playerId); inputs.delete(playerId); sessions.delete(playerId);
  taxiOrders.delete(playerId); taxiVehicleStates.delete(playerId); studyTests.delete(playerId); programmerTests.delete(playerId); casinoHands.delete(playerId);
  scheduledDays.delete(playerId); lastSaved.delete(playerId);
  q.deletePlayer.run(playerId);
  if (active) { active.playerId = null; }
}
function processSurvivalPlayer(row, now=Date.now()) {
  const p={...row};let changed=false;
  if (!p.hunger_tick_at) { p.hunger_tick_at=now; changed=true; }
  const hungerTicks=Math.floor(Math.max(0,now-p.hunger_tick_at)/60000);
  if (hungerTicks>0) {
    const before=Number(p.hunger);
    p.hunger=Math.min(100,before+hungerTicks*15);
    const ticksToFull=before>=100?0:Math.max(1,Math.ceil((100-before)/15));
    if (p.hunger>=100 && !p.starvation_tick_at) p.starvation_tick_at=p.hunger_tick_at+ticksToFull*60000;
    p.hunger_tick_at+=hungerTicks*60000;changed=true;
  }
  if (p.hunger<100 && p.starvation_tick_at) { p.starvation_tick_at=0;changed=true; }
  if (p.hunger>=100) {
    if (!p.starvation_tick_at) { p.starvation_tick_at=now;changed=true; }
    const damageTicks=Math.floor(Math.max(0,now-p.starvation_tick_at)/30000);
    if (damageTicks>0) {
      p.health=Math.max(0,Number(p.health)-damageTicks*5);
      p.starvation_tick_at+=damageTicks*30000;changed=true;
    }
  }
  if (p.health<=0) { forgetPlayer(p.id, online.get(p.id)?.ws); return null; }
  if(changed)q.updatePlayer.run(playerDbParams(p));
  p._survivalChanged=changed;
  return p;
}
function makeMathQuestions() {
  return Array.from({length:15},()=>{const a=10+Math.floor(Math.random()*91),b=10+Math.floor(Math.random()*41);return {a,b,answer:a+b};});
}
function scheduledCheck() {
  const clock=worldClock(), day=clock.day;
  // Warnings and programmer-job absence depend on the player being online.
  for (const [id,entry] of online) {
    const p=q.playerById.get(id); if(!p) continue;
    const already=scheduledDays.get(id)||{};
    if(clock.hour===6 && clock.minute>=24 && already.warned!==day) {
      if(p.university_enrolled && !p.university_diploma) toast(entry.ws,'Через 20 секунд начинается учёба в университете. Поторопитесь!','error');
      if(p.programmer_course_enrolled && !p.programmer_certified) toast(entry.ws,'Через 20 секунд начинается курс программирования. Поторопитесь!','error');
      if(p.programmer_certified && !p.programmer_fired) toast(entry.ws,'Через 20 секунд начинается рабочий день программиста. Поторопитесь!','error');
      already.warned=day; scheduledDays.set(id,already);
    }
    if(clock.hour===8 && already.marked!==day) {
      already.marked=day; already.onlineAtEight=true; scheduledDays.set(id,already);
    }
    if(clock.hour>=9 && already.checked!==day) {
      already.checked=day;
      if(already.onlineAtEight && p.programmer_certified && !p.programmer_fired && Number(p.programmer_attended_day)!==day && sessions.get(id)?.type!=='programmer') {
        p.programmer_absences++;
        if(p.programmer_absences>=3) { p.programmer_fired=1; p.job='Уволен (программист)'; toast(entry.ws,'Вы уволены за три пропуска. Повторно устроиться программистом нельзя.','error'); }
        else toast(entry.ws,`Пропуск работы программистом: ${p.programmer_absences}/3.`,'error');
        persistPlayer(p);send(entry.ws,'player_update',{player:publicPlayer(p)});
      }
      // Logging out means the programmer job is not counted as a missed workday.
      already.onlineAtEight=false;scheduledDays.set(id,already);
    }
  }
  // University and paid course absences are calendar-day rules: the player need not be online
  // for a missed attendance day to count. This is stored in SQLite to survive server restarts.
  if(clock.hour>=9) {
    for(const row of q.allPlayers.all()) {
      const p={...row};let changed=false;const entry=online.get(p.id);
      if(p.university_enrolled && !p.university_diploma && Number(p.university_checked_day||0)<day) {
        let checkDay=Number(p.university_checked_day||0)+1;
        while(checkDay<=day && p.university_enrolled) {
          p.university_checked_day=checkDay;changed=true;
          const examStillRunning=checkDay===day&&studyTests.has(p.id);
          if(Number(p.university_attended_day)!==checkDay && !examStillRunning) {
            p.university_absences++;
            if(p.university_absences>=3){p.university_enrolled=0;p.university_days=0;p.university_absences=0;if(entry)toast(entry.ws,'Вы отчислены за три пропуска. Для повторного поступления нужно заплатить 10 000 ₽.','error');}
            else if(entry)toast(entry.ws,`Пропуск университета: ${p.university_absences}/3.`,'error');
          }
          checkDay++;
        }
        if(!p.university_enrolled)p.university_checked_day=day;
      }
      if(p.programmer_course_enrolled && !p.programmer_certified && Number(p.programmer_course_checked_day||0)<day) {
        // A missed course day does not count toward the ten completed lessons; no expulsion rule was specified.
        p.programmer_course_checked_day=day;changed=true;
        if(Number(p.programmer_attended_day)!==day && entry) toast(entry.ws,'Сегодняшнее занятие курса пропущено. Прогресс не увеличен; приходите завтра к 08:00.','error');
      }
      if(changed){persistPlayer(p);if(entry)send(entry.ws,'player_update',{player:publicPlayer(p)});}
    }
  }
}
function survivalTick() {
  const now=Date.now();
  for (const row of q.allPlayers.all()) {
    const updated=processSurvivalPlayer(row,now);
    if(updated && updated._survivalChanged && online.has(updated.id)) send(online.get(updated.id).ws,'player_update',{player:publicPlayer(updated)});
  }
  scheduledCheck();
}
const app = express();
app.disable('x-powered-by');
// Three.js core and official addons are served locally; clients need no external CDN.
app.use('/vendor/addons', express.static(path.join(__dirname, 'node_modules', 'three', 'examples', 'jsm'), { fallthrough: false, maxAge: '7d' }));
app.use('/vendor', express.static(path.join(__dirname, 'node_modules', 'three', 'build'), { fallthrough: false, maxAge: '7d' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.get('/health', (_req, res) => res.json({ ok: true, day: worldDay() }));
const server = http.createServer(app);
const wss = new WebSocket.Server({ server, maxPayload: 16 * 1024 });

function send(ws, type, data = {}) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type, ...data }));
}
function toast(ws, message, tone = 'info') { send(ws, 'toast', { message, tone }); }
function getPlayer(ws) {
  if (!ws.playerId) return null;
  const row = q.playerById.get(ws.playerId);
  const pos = positions.get(ws.playerId);
  return row ? { ...row, ...(pos || {}) } : null;
}
function nearLocation(player, locationId, radius = INTERACT_RADIUS) {
  const loc = LOCATIONS[locationId];
  return !!loc && Math.hypot(player.x - loc.x, player.y - loc.y) <= radius;
}
function setPanel(ws, player, locationId) {
  const loc = LOCATIONS[locationId];
  if (!loc || !nearLocation(player, locationId, 125)) return toast(ws, 'Подойдите ближе к зданию.');
  const data = { location: locationId, title: loc.name, player: publicPlayer(player), properties: propertiesFor(player.id) };
  send(ws, 'panel', data);
}
function getSession(ws) { return ws.playerId ? sessions.get(ws.playerId) : null; }
function finishSession(playerId, message) {
  const session = sessions.get(playerId);
  if (!session) return;
  const ws = online.get(playerId)?.ws;
  const row = q.playerById.get(playerId);
  if (!row) { sessions.delete(playerId); return; }
  const player = { ...row };
  if (session.type === 'porter' && session.returnPosition) {
    positions.set(playerId, { ...session.returnPosition });
    player.x = session.returnPosition.x; player.y = session.returnPosition.y;
    db.prepare('UPDATE players SET x=?,y=? WHERE id=?').run(player.x, player.y, playerId);
  }
  sessions.delete(playerId);
  let payout = 0;
  if (session.type === 'janitor' && session.progress >= 50) payout = 500;
  if (session.type === 'cashier' && session.progress >= 50) payout = 500;
  if (session.type === 'programmer' && session.progress >= 150) payout = 5000;
  if (session.type === 'porter' && session.progress >= 50) payout = 1000;
  if (payout > 0) {
    creditBank(player, payout, `Зарплата: ${session.job}`);
    persistPlayer(player);
  }
  send(ws, 'game_end', { payout, progress: session.progress, message: message || (payout ? `Смена завершена. Начислено ${payout} ₽.` : 'Смена завершена без оплаты.') });
  if (ws) send(ws, 'player_update', { player: publicPlayer(q.playerById.get(playerId)) });
}
const WORK_RETURN_POINTS = Object.fromEntries(Object.entries({
  janitor: {x:380,y:790},
  cashier: {x:760,y:230},
  programmer: {x:1200,y:790},
  porter: {x:745,y:780},
  taxi: {x:857,y:960}
}).map(([key,p])=>[key,{x:p.x*CITY_SCALE,y:p.y*CITY_SCALE}]));
function cancelWork(playerId, ws) {
  const session=sessions.get(playerId);
  const taxi=taxiOrders.has(playerId);
  if(!session && !taxi) return toast(ws,'Сейчас у вас нет активной работы.');
  const type=taxi?'taxi':session.type;
  const target=WORK_RETURN_POINTS[type] || WORK_RETURN_POINTS.market;
  positions.set(playerId,{...target});
  db.prepare('UPDATE players SET x=?,y=?,last_seen=? WHERE id=?').run(target.x,target.y,Date.now(),playerId);
  sessions.delete(playerId);
  taxiOrders.delete(playerId);
  taxiVehicleStates.delete(playerId);
  inputs.set(playerId,{x:0,y:0,mode:'walk'});
  const row=q.playerById.get(playerId);
  if(row) send(ws,'player_update',{player:publicPlayer({...row,x:target.x,y:target.y})});
  send(ws,'taxi_order',{order:null});
  send(ws,'game_end',{payout:0,progress:session?.progress||0,message:'Работа завершена досрочно. Вы вернулись ко входу на место работы. Зарплата за незавершённую смену не начислена.'});
  toast(ws,'Смена отменена. Вы находитесь у здания работы.','info');
}

function barcodeString() { return String(4600000000000 + Math.floor(Math.random() * 900000000)); }
function startMiniGame(player, type, ws) {
  if (sessions.has(player.id)) return toast(ws, 'Сначала закончите текущую смену.');
  const now = Date.now();
  if (type === 'janitor') {
    const objects = Array.from({length:50},(_,i)=>({id:`dirt-${i}-${crypto.randomBytes(2).toString('hex')}`,x:5+Math.random()*90,y:8+Math.random()*84}));
    sessions.set(player.id,{type,job:'Дворник',startedAt:now,endsAt:now+30*60_000,progress:0,target:50,objects:new Set(objects.map(v=>v.id))});
    send(ws,'game_start',{game:type,duration:1800,target:50,objects});
  } else if (type === 'cashier') {
    const session={type,job:'Кассир',startedAt:now,endsAt:now+30*60_000,progress:0,target:50,tasks:[]};
    for(let i=0;i<50;i++) session.tasks.push({barcode:barcodeString(),name:['Молоко','Сок','Хлеб','Сыр','Яблоки','Печенье'][i%6]});
    sessions.set(player.id,session);send(ws,'game_start',{game:type,duration:1800,target:50});sendCashierRound(ws,session);
  } else if (type === 'programmer') {
    const session={type,job:'Программист',startedAt:now,endsAt:now+60*60_000,progress:0,target:150,tasks:(()=>{const a=[...Array(50).fill('red'),...Array(50).fill('blue'),...Array(50).fill('green')];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;})()};
    sessions.set(player.id,session);send(ws,'game_start',{game:'programmer_work',duration:3600,target:150});sendProgrammerWorkRound(ws,session);
  } else if (type === 'porter') {
    const returnPosition = { x: positions.get(player.id)?.x ?? player.x, y: positions.get(player.id)?.y ?? player.y };
    sessions.set(player.id,{type,job:'Грузчик',startedAt:now,endsAt:now+60*60_000,progress:0,target:50,carrying:false,returnPosition});
    const interiorSpawn = {x:45,y:105};
    positions.set(player.id, interiorSpawn);
    send(ws,'game_start',{game:'porter',duration:3600,target:50,interior:'warehouse'});
    toast(ws,'Вы вошли на склад. Подойдите к столу за коробкой, затем отнесите её к грузовику.');
  }
}
function sendCashierRound(ws, session) {
  const task=session.tasks[session.progress];if(!task)return;
  send(ws,'game_round',{game:'cashier',index:session.progress+1,total:session.target,target:task.barcode,name:task.name});
}
function sendProgrammerWorkRound(ws, session) {
  const color=session.tasks[session.progress];if(!color)return;
  send(ws,'game_round',{game:'programmer_work',index:session.progress+1,total:session.target,color});
}
function makeDigitCode(){return String(Math.floor(Math.random()*10_000_000_000)).padStart(10,'0');}
function startProgrammerDailyTest(playerId,ws) {
  const test={index:0,codes:Array.from({length:10},makeDigitCode),startedAt:Date.now(),expiresAt:Date.now()+10_000};
  programmerTests.set(playerId,test);
  send(ws,'programmer_course_round',{index:1,total:10,code:test.codes[0],seconds:10});
}
function startUniversityTest(playerId,ws) {
  const questions=Array.from({length:15},()=>{const a=10+Math.floor(Math.random()*91),b=10+Math.floor(Math.random()*41);return {a,b,answer:a+b};});
  studyTests.set(playerId,{questions,index:0,correct:0,startedAt:Date.now()});
  send(ws,'game_start',{game:'university',duration:1800,target:15});
  send(ws,'university_question',{index:1,total:15,equation:`${questions[0].a} + ${questions[0].b}`});
}
function startTaxiShift(player,ws) {
  const spawn={x:857*CITY_SCALE,y:960*CITY_SCALE};
  positions.set(player.id,spawn);
  db.prepare('UPDATE players SET x=?, y=? WHERE id=?').run(spawn.x,spawn.y,player.id);
  const points=[];
  const add=(x,y)=>points.push({x,y});
  for(let x=140;x<=1460;x+=110)add(x,310);
  for(let y=380;y<=830;y+=75)add(1000,y);
  for(let x=920;x>=120;x-=100)add(x,845);
  for(let y=780;y>=100;y-=85)add(550,y);
  for(let x=620;x<=950;x+=55)add(x,575);
  for(let y=650;y<=830;y+=45)add(1000,y);
  while(points.length<50) points.push({x:Math.max(100,Math.min(1500,180+(points.length*83)%1280)),y:[310,575,845][points.length%3]});
  const route=points.slice(0,50).map(p=>({x:p.x*CITY_SCALE,y:p.y*CITY_SCALE}));
  const order={stage:'route',index:0,total:50,target:route[0],route,startedAt:Date.now()};
  taxiOrders.set(player.id,order);
  taxiVehicleStates.set(player.id,{yaw:0,speed:0,steer:0});
  inputs.set(player.id,{x:0,y:0,mode:'vehicle'});
  send(ws,'taxi_order',{order});
  toast(ws,'Смена началась. Садитесь в жёлтое такси и последовательно проезжайте 50 контрольных кругов.','success');
}
function cardValue(card){return Math.min(card,10);}
function drawCard(deck){return deck.pop();}
function blackjackState(ws,hand,message='') { send(ws,'casino_state',{game:'blackjack',player:hand.player,dealer:hand.dealer,bet:hand.bet,finished:!!hand.finished,message,playerValue:handValue(hand.player),dealerValue:hand.finished?handValue(hand.dealer):null}); }
function startCasinoBlackjack(player,ws,bet){
  if(!walletPay(player,bet))return toast(ws,'Недостаточно денег для ставки.','error');
  record(player.id,-bet,'Казино: блэкджек');persistPlayer(player);
  const deck=createDeck();const hand={bet,deck,player:[drawCard(deck),drawCard(deck)],dealer:[drawCard(deck),drawCard(deck)],finished:false};casinoHands.set(player.id,hand);
  const pv=handValue(hand.player),dv=handValue(hand.dealer);
  if(pv===21||dv===21){hand.finished=true;if(pv===21&&dv!==21)creditBank(player,Math.floor(bet*2.5),'Выигрыш в блэкджек');else if(pv===dv)creditBank(player,bet,'Возврат ставки в блэкджек');casinoHands.delete(player.id);persistPlayer(player);send(ws,'player_update',{player:publicPlayer(player)});}
  blackjackState(ws,hand,pv===21||dv===21?'Раунд завершён.': 'Ваш ход: возьмите карту или остановитесь.');
  send(ws,'player_update',{player:publicPlayer(q.playerById.get(player.id))});
}
function handleCasino(ws,player,action,msg){
  const bet=Number(msg.bet);
  if(!Number.isInteger(bet)||bet<50||bet>50000)return toast(ws,'Ставка должна быть от 50 до 50 000 ₽.','error');
  if(action==='casino_slots'){
    if(casinoHands.has(player.id))return toast(ws,'Сначала завершите текущую раздачу блэкджека.','error');
    if(!walletPay(player,bet))return toast(ws,'Недостаточно денег для ставки.','error');
    const result=rollSlots(bet);
    if(result.multiplier)creditBank(player,result.win,'Выигрыш в казино: слоты');
    record(player.id,-bet,'Ставка в казино: слоты');persistPlayer(player);
    send(ws,'casino_result',{game:'slots',...result,bet});
    send(ws,'player_update',{player:publicPlayer(player)});return;
  }
  if(action==='casino_blackjack_start'){if(casinoHands.has(player.id))return toast(ws,'Сначала завершите текущую раздачу блэкджека.','error');return startCasinoBlackjack(player,ws,bet);}
  const hand=casinoHands.get(player.id);if(!hand)return toast(ws,'Сначала начните раунд блэкджека.');
  if(action==='casino_blackjack_hit'){
    hand.player.push(drawCard(hand.deck));
    if(handValue(hand.player)>21){
      hand.finished=true;casinoHands.delete(player.id);blackjackState(ws,hand,'Перебор. Вы проиграли.');send(ws,'player_update',{player:publicPlayer(q.playerById.get(player.id))});
    } else if(handValue(hand.player)===21){
      while(handValue(hand.dealer)<17)hand.dealer.push(drawCard(hand.deck));
      const pv=handValue(hand.player),dv=handValue(hand.dealer);hand.finished=true;casinoHands.delete(player.id);
      if(dv>21||pv>dv)creditBank(player,hand.bet*2,'Выигрыш в блэкджек');else if(pv===dv)creditBank(player,hand.bet,'Возврат ставки в блэкджек');
      persistPlayer(player);send(ws,'player_update',{player:publicPlayer(player)});
      blackjackState(ws,hand,dv>21?'У дилера перебор — вы выиграли!':pv>dv?'21 очко — вы выиграли!':pv===dv?'Ничья — ставка возвращена.':'У дилера 21 — вы проиграли.');
    } else blackjackState(ws,hand,'Выберите: взять ещё карту или остановиться.');
    return;
  }
  if(action==='casino_blackjack_stand'){
    while(handValue(hand.dealer)<17)hand.dealer.push(drawCard(hand.deck));
    const pv=handValue(hand.player),dv=handValue(hand.dealer);hand.finished=true;casinoHands.delete(player.id);
    if(pv<=21&&(dv>21||pv>dv))creditBank(player,hand.bet*2,'Выигрыш в блэкджек');else if(pv===dv)creditBank(player,hand.bet,'Возврат ставки в блэкджек');
    persistPlayer(player);send(ws,'player_update',{player:publicPlayer(player)});
    blackjackState(ws,hand,pv>21?'Перебор — проигрыш.':dv>21?'У дилера перебор — вы выиграли!':pv>dv?'Вы выиграли!':pv===dv?'Ничья — ставка возвращена.':'Дилер выиграл.');return;
  }
}
function handleAction(ws,msg){
  const row=getPlayer(ws);if(!row)return;
  const player={...row};player.inventory=safeInventory(row.inventory_json);const day=worldDay();const clock=worldClock();const action=String(msg.action||'');
  if(action==='interact'){
    const loc=String(msg.location||'');
    if(loc==='university'&&player.university_enrolled&&!player.university_diploma){
      if(clock.hour!==8)return toast(ws,'Университет принимает студентов в 08:00 игрового времени.');
      if(studyTests.has(player.id))return toast(ws,'Сначала завершите текущий тест.');
      return startUniversityTest(player.id,ws);
    }
    if(loc==='academy'&&player.university_diploma&&!player.programmer_course_enrolled&&!player.programmer_certified&&!player.programmer_fired) return setPanel(ws,player,loc);
    return setPanel(ws,player,loc);
  }
  if(action==='buy_food'){
    if(!nearLocation(player,'market',150))return toast(ws,'Еду можно купить только в супермаркете.','error');
    const item=FOOD[String(msg.item||'')];if(!item)return;
    const qty=Math.max(1,Math.min(99,Math.floor(Number(msg.qty)||1)));
    const slot=player.inventory.findIndex(v=>v&&v.id===msg.item);
    const empty=player.inventory.findIndex(v=>!v);
    const target=slot>=0?slot:empty;
    if(target<0)return toast(ws,'Инвентарь заполнен. Освободите ячейку.','error');
    const cost=item.price*qty;if(!walletPay(player,cost))return toast(ws,`Недостаточно денег. Нужно ${cost} ₽.`,'error');
    if(player.inventory[target])player.inventory[target].qty+=qty;else player.inventory[target]={id:String(msg.item),qty};
    player.inventory_json=JSON.stringify(player.inventory);record(player.id,-cost,`Покупка: ${item.title} ×${qty}`);persistPlayer(player);
    send(ws,'player_update',{player:publicPlayer(player)});toast(ws,`Куплено: ${item.title} ×${qty}. Предмет добавлен в инвентарь.`,'success');return setPanel(ws,player,'market');
  }
  if(action==='eat_food'){
    const slot=Math.max(0,Math.min(4,Math.floor(Number(msg.slot)||0)));
    if(player.hunger<=0)return toast(ws,'Вы не голодны. Сейчас есть не нужно.','error');
    const itemStack=player.inventory[slot];if(!itemStack)return toast(ws,'В этой ячейке нет еды.','error');
    const item=FOOD[itemStack.id];if(!item)return;
    player.hunger=Math.max(0,player.hunger-item.hunger);itemStack.qty--;
    if(itemStack.qty<=0)player.inventory[slot]=null;
    if(player.hunger<100)player.starvation_tick_at=0;
    player.inventory_json=JSON.stringify(player.inventory);player.hunger_tick_at=Date.now();persistPlayer(player);
    send(ws,'player_update',{player:publicPlayer(player)});toast(ws,`${item.title} съеден. Голод уменьшен на ${item.hunger}%.`,'success');return;
  }
  if(action==='buy_license'){
    if(!nearLocation(player,'cityhall',145))return toast(ws,'Подойдите к мэрии.','error');
    const type=String(msg.license||'');const cost=type==='driver'?3000:type==='taxi'?2000:0;if(!cost)return;
    if(type==='taxi'&&!player.driver_license)return toast(ws,'Сначала получите водительские права.','error');
    if(type==='driver'&&player.driver_license||type==='taxi'&&player.taxi_license)return toast(ws,'Документ уже получен.');
    if(!walletPay(player,cost))return toast(ws,'Недостаточно денег.','error');
    if(type==='driver')player.driver_license=1;else player.taxi_license=1;
    record(player.id,-cost,type==='driver'?'Водительские права':'Лицензия такси');persistPlayer(player);send(ws,'player_update',{player:publicPlayer(player)});toast(ws,'Документ оформлен.','success');return setPanel(ws,player,'cityhall');
  }
  if(action==='university_enroll'){
    if(!nearLocation(player,'university',150))return toast(ws,'Подойдите к университету.','error');
    if(player.university_diploma||player.university_enrolled)return toast(ws,'Вы уже учитесь или получили диплом.');
    if(!walletPay(player,STUDY_FEE))return toast(ws,'Поступление стоит 10 000 ₽.','error');
    player.university_enrolled=1;player.university_days=0;player.university_absences=0;player.university_attended_day=0;player.university_checked_day=clock.hour>=9?day:day-1;record(player.id,-STUDY_FEE,'Оплата обучения в университете');persistPlayer(player);send(ws,'player_update',{player:publicPlayer(player)});toast(ws,'Вы зачислены. Приходите каждый игровой день к 08:00.','success');return setPanel(ws,player,'university');
  }
  if(action==='university_start'){
    if(!nearLocation(player,'university',150)||!player.university_enrolled||player.university_diploma)return toast(ws,'Вы не являетесь студентом этого университета.','error');
    if(clock.hour!==8)return toast(ws,'Тест проводится в 08:00 игрового времени.','error');
    if(studyTests.has(player.id))return;
    return startUniversityTest(player.id,ws);
  }
  if(action==='university_answer'){
    const test=studyTests.get(player.id);if(!test)return;
    const qn=test.questions[test.index];if(!qn)return;
    if(Number(msg.answer)===qn.answer)test.correct++;
    test.index++;
    if(test.index>=15){
      studyTests.delete(player.id);
      if(test.correct>=10){
        player.university_days++ ;player.university_attended_day=day;
        if(player.university_days>=30){player.university_diploma=1;player.university_enrolled=0;toast(ws,'Поздравляем! Вы закончили университет и получили диплом.','success');}
        else toast(ws,`Тест сдан: ${test.correct}/15. Учебный день ${player.university_days}/30.`,'success');
        persistPlayer(player);send(ws,'player_update',{player:publicPlayer(player)});send(ws,'game_end',{payout:0,message:`Результат: ${test.correct}/15. ${player.university_diploma?'Диплом получен!':'Вы свободны до следующего учебного дня.'}`});
      }else{toast(ws,`Правильных ответов ${test.correct}/15. Нужно минимум 10. Тест начинается заново.`,'error');startUniversityTest(player.id,ws);}
      return;
    }
    send(ws,'university_progress',{progress:test.index,target:15,correct:test.correct});
    const next=test.questions[test.index];send(ws,'university_question',{index:test.index+1,total:15,equation:`${next.a} + ${next.b}`});return;
  }
  if(action==='start_programmer_course'){
    if(!nearLocation(player,'academy',150))return toast(ws,'Подойдите к IT-Академии.','error');
    if(!player.university_diploma)return toast(ws,'Для курса нужен диплом университета.','error');
    if(player.programmer_fired||player.programmer_certified||player.programmer_course_enrolled)return toast(ws,'Курс уже завершён, идёт или недоступен.');
    if(!walletPay(player,PROGRAMMER_COURSE_FEE))return toast(ws,'Курс стоит 5 000 ₽.','error');
    player.programmer_course_enrolled=1;player.programmer_course_days=0;player.programmer_absences=0;player.programmer_attended_day=0;player.programmer_course_checked_day=clock.hour>=9?day:day-1;record(player.id,-PROGRAMMER_COURSE_FEE,'Оплата курса программирования');persistPlayer(player);send(ws,'player_update',{player:publicPlayer(player)});toast(ws,'Курс оплачен. Приходите в IT-Академию к 08:00 каждый игровой день.','success');return setPanel(ws,player,'academy');
  }
  if(action==='programmer_course_start'){
    if(!nearLocation(player,'academy',150)||!player.programmer_course_enrolled||clock.hour!==8)return toast(ws,'Курс проводится в IT-Академии в 08:00.','error');
    if(programmerTests.has(player.id))return;
    return startProgrammerDailyTest(player.id,ws);
  }
  if(action==='programmer_code_answer'){
    const test=programmerTests.get(player.id);if(!test)return;
    if(Date.now()>test.expiresAt||String(msg.answer||'')!==test.codes[test.index]){
      programmerTests.delete(player.id);toast(ws,'Ошибка или время вышло. Все 10 комбинаций начинаются заново.','error');return startProgrammerDailyTest(player.id,ws);
    }
    test.index++;
    if(test.index>=10){programmerTests.delete(player.id);player.programmer_course_days++;player.programmer_attended_day=day;
      if(player.programmer_course_days>=10){player.programmer_course_enrolled=0;player.programmer_certified=1;player.programmer_unlocked=1;player.programmer_absences=0;toast(ws,'Курс завершён! Вы получили квалификацию программиста.','success');}
      else toast(ws,`Учебный день курса завершён: ${player.programmer_course_days}/10.`,'success');
      persistPlayer(player);send(ws,'player_update',{player:publicPlayer(player)});send(ws,'game_end',{payout:0,message:player.programmer_certified?'Вы получили квалификацию программиста!':`Код принят. День ${player.programmer_course_days}/10 завершён.`});return;
    }
    test.expiresAt=Date.now()+10_000;send(ws,'programmer_course_round',{index:test.index+1,total:10,code:test.codes[test.index],seconds:10});return;
  }
  if(action==='start_shift'){
    const type=String(msg.job||'');
    // Taxi is a 24/7 service. Daytime restrictions remain for janitor, cashier and porter.
    if(type==='janitor'||type==='cashier'||type==='porter'){
      if(!isWorkOpen(clock)) return toast(ws,clock.hour<8?'Работа начинается в 08:00. Приходите позже.':'Рабочий день окончен в 20:00. Новые смены доступны завтра с 08:00.','error');
    }
    if(type==='janitor'||type==='cashier'||type==='porter'){
      const place=type==='janitor'?'park':type==='cashier'?'market':'warehouse';
      if(!nearLocation(player,place,150))return toast(ws,'Подойдите к месту работы.','error');
      player.job=type==='janitor'?'Дворник':type==='cashier'?'Кассир':'Грузчик';persistPlayer(player);startMiniGame(player,type,ws);send(ws,'player_update',{player:publicPlayer(player)});return;
    }
    if(type==='programmer'){
      if(!nearLocation(player,'academy',150))return toast(ws,'Подойдите к IT-Академии.','error');
      if(!player.programmer_certified)return toast(ws,'Сначала получите диплом университета и завершите курс программиста.','error');
      if(clock.hour!==8)return toast(ws,'Рабочая смена программиста начинается в 08:00 игрового времени.','error');
      if(player.programmer_fired)return toast(ws,'Вы уволены за пропуски. Эта должность больше недоступна.','error');
      player.programmer_attended_day=day;player.job='Программист';persistPlayer(player);startMiniGame(player,'programmer',ws);send(ws,'player_update',{player:publicPlayer(player)});return;
    }
    if(type==='taxi'){
      if(!nearLocation(player,'taxi',150))return toast(ws,'Подойдите к таксопарку.','error');
      if(!player.driver_license||!player.taxi_license)return toast(ws,'Нужны водительские права за 3 000 ₽ и лицензия такси за 2 000 ₽.','error');
      if(taxiOrders.has(player.id))return toast(ws,'Смена уже началась.');
      player.job='Таксист';persistPlayer(player);send(ws,'player_update',{player:publicPlayer(player)});startTaxiShift(player,ws);return;
    }
  }
  if(action==='game_hit'){
    const s=sessions.get(player.id);if(!s||s.type!=='janitor')return;
    const id=String(msg.id||'');if(!s.objects.has(id))return;s.objects.delete(id);s.progress++;
    send(ws,'game_feedback',{game:'janitor',progress:s.progress,target:50,hit:true});if(s.progress>=50)finishSession(player.id,'Участок убран. Зарплата 500 ₽ начислена.');return;
  }
  if(action==='game_answer'){
    const s=sessions.get(player.id);if(!s)return;
    if(s.type==='cashier'){
      const task=s.tasks[s.progress];if(!task||String(msg.answer||'')!==task.barcode)return toast(ws,'Штрихкод не совпал. Наведите сканер на правильную коробку.','error');
      s.progress++;send(ws,'game_feedback',{game:'cashier',progress:s.progress,target:50,correct:true});if(s.progress>=50)return finishSession(player.id,'Все 50 товаров просканированы. Зарплата 500 ₽.');sendCashierRound(ws,s);return;
    }
    if(s.type==='programmer'){
      const expected=s.tasks[s.progress];if(!expected||String(msg.answer||'')!==expected||String(msg.itemColor||'')!==expected)return toast(ws,'Перетащите конверт именно в корзину соответствующего цвета.','error');
      s.progress++;send(ws,'game_feedback',{game:'programmer_work',progress:s.progress,target:150,correct:true});if(s.progress>=150)return finishSession(player.id,'Все 150 конвертов рассортированы. Зарплата 5 000 ₽.');sendProgrammerWorkRound(ws,s);return;
    }
  }
  if(action==='work_cancel' || action==='porter_cancel') { cancelWork(player.id,ws); return; }
  if(action==='taxi_step'){
    const order=taxiOrders.get(player.id);if(!order||order.stage!=='route')return;
    const target=order.target;if(Math.hypot(player.x-target.x,player.y-target.y)>25)return toast(ws,'Круг засчитывается только при проезде через него.','error');
    order.index++;
    if(order.index>=50){order.stage='return';order.target={x:857*CITY_SCALE,y:960*CITY_SCALE};toast(ws,'Все 50 кругов пройдены! Вернитесь в таксопарк, чтобы получить 3 000 ₽ и завершить смену.','success');}
    else order.target=order.route[order.index];
    send(ws,'taxi_order',{order});return;
  }
  if(action==='taxi_end'){
    const order=taxiOrders.get(player.id);if(!order||order.stage!=='return')return;
    if(Math.hypot(player.x-857*CITY_SCALE,player.y-960*CITY_SCALE)>100*CITY_SCALE)return toast(ws,'Вернитесь на стоянку такси, чтобы закончить смену.','error');
    creditBank(player,3000,'Зарплата таксиста за 50 контрольных точек');persistPlayer(player);
    taxiOrders.delete(player.id);taxiVehicleStates.delete(player.id);inputs.set(player.id,{x:0,y:0,mode:'walk'});send(ws,'taxi_order',{order:null});send(ws,'player_update',{player:publicPlayer(q.playerById.get(player.id))});toast(ws,'Смена закончена. +3 000 ₽. Машина возвращена в таксопарк.','success');return;
  }
  if(action==='casino_slots'||action==='casino_blackjack_start'||action==='casino_blackjack_hit'||action==='casino_blackjack_stand'){
    if(!nearLocation(player,'casino',155))return toast(ws,'Подойдите к казино.','error');
    return handleCasino(ws,player,action,msg);
  }
  if(action==='buy_property'){
    if(!nearLocation(player,'agency',155))return toast(ws,'Подойдите к агентству недвижимости.','error');
    const mode=msg.mode==='credit'?'credit':'cash';const down=mode==='credit'?5000:HOME_PRICE;
    if(!walletPay(player,down))return toast(ws,mode==='credit'?'Для кредита нужен первый взнос 5 000 ₽.':'Покупка дома стоит 30 000 ₽.','error');
    const id=crypto.randomUUID();q.insertProperty.run({id,owner_id:player.id,kind:'home',title:`${player.nickname} ДОМ`,price:HOME_PRICE,tax_daily:HOME_TAX,rent_daily:HOME_RENT,loan_remaining:mode==='credit'?45000:0,loan_daily:mode==='credit'?1000:0,tenant:0,purchased_day:day,created_at:Date.now()});
    player.selected_home_id=id;record(player.id,-down,mode==='credit'?'Первый взнос за дом':'Покупка дома');persistPlayer(player);send(ws,'player_update',{player:publicPlayer(player)});toast(ws,mode==='credit'?'Дом куплен в кредит: ещё 45 платежей по 1 000 ₽. Вы переехали из отеля.':'Дом куплен за 30 000 ₽. Вы автоматически переехали.', 'success');return setPanel(ws,player,'agency');
  }
  if(action==='property_manage'){
    if(!nearLocation(player,'agency',170))return toast(ws,'Управлять домами можно в агентстве недвижимости.','error');
    const id=String(msg.id||''),command=String(msg.command||'');const property=q.propertyById.get(id,player.id);if(!property)return toast(ws,'Дом не найден.','error');
    if(command==='home'){if(property.tenant)return toast(ws,'Нельзя жить в доме, который сдан.');player.selected_home_id=property.id;persistPlayer(player);}
    else if(command==='rent'){
      if(property.tenant)return toast(ws,'Дом уже сдан.');
      q.updateProperty.run(1,property.loan_remaining,property.id,player.id);
      if(player.selected_home_id===property.id){player.selected_home_id=null;chooseHome(player);}
      persistPlayer(player);toast(ws,player.selected_home_id?'Дом сдан. Вы автоматически переехали в другой свой дом.':'Дом сдан. Вы автоматически переехали в отель.','success');
    } else if(command==='stop_rent'){
      q.updateProperty.run(0,property.loan_remaining,property.id,player.id);if(!player.selected_home_id)player.selected_home_id=property.id;persistPlayer(player);toast(ws,'Аренда остановлена. Вы можете жить в этом доме.');
    } else if(command==='sell'){
      if(property.tenant)return toast(ws,'Сначала остановите аренду.');
      const wasHome=player.selected_home_id===property.id;
      const net=Math.max(0,Math.floor(property.price*0.55)-property.loan_remaining);
      q.deleteProperty.run(property.id,player.id);
      if(wasHome){player.selected_home_id=null;chooseHome(player);}
      creditBank(player,net,`Продажа ${property.title}`);persistPlayer(player);toast(ws,`Дом продан. Возвращено ${net} ₽.`);
    }
    send(ws,'player_update',{player:publicPlayer(q.playerById.get(player.id))});return setPanel(ws,player,'agency');
  }
  if(action==='clinic_treat'){
    if(!nearLocation(player,'clinic',145))return toast(ws,'Подойдите к поликлинике.','error');
    const needs=player.health<100||player.sick_until_day>=day;if(!needs)return toast(ws,'Вы полностью здоровы. Лечение не требуется, деньги не списаны.');
    const cost=280;if(!walletPay(player,cost))return toast(ws,`Лечение стоит ${cost} ₽.`,'error');player.sick_until_day=0;player.health=100;record(player.id,-cost,'Лечение в поликлинике');persistPlayer(player);send(ws,'player_update',{player:publicPlayer(player)});toast(ws,'Здоровье восстановлено.','success');return setPanel(ws,player,'clinic');
  }
}
function handleChat(ws, message, emoji = false) {
  const player = getPlayer(ws);
  if (!player) return;
  const text = String(message || '').trim().slice(0, 180);
  if (!text) return;
  const now = Date.now();
  if (ws.lastChatAt && now - ws.lastChatAt < 650) return;
  ws.lastChatAt = now;
  const item = { nickname: player.nickname, playerId: player.id, text, emoji, time: now };
  chatHistory.push(item);
  if (chatHistory.length > 80) chatHistory.shift();
  const pObj = online.get(player.id);
  if (pObj) pObj.bubble = { text, until: now + (emoji ? 2300 : 4200) };
  for (const client of wss.clients) if (client.readyState === WebSocket.OPEN && client.playerId) send(client, 'chat', { item });
}

function auth(ws, msg) {
  ws.authAttempts = (ws.authAttempts || 0) + 1;
  if (ws.authAttempts > 12) { try { ws.close(1008, 'Too many authentication attempts'); } catch {} return; }
  const nickname = String(msg.nickname || '').trim().replace(/\s+/g, ' ').slice(0, 18);
  const pin = String(msg.pin || '');
  const playerId = String(msg.playerId || '');
  const token = String(msg.token || '');
  if (!/^[\p{L}\p{N}_ -]{3,18}$/u.test(nickname)) return send(ws, 'auth_error', { message: 'Ник: 3–18 символов, буквы, цифры, пробел, _ или -.' });
  let row = playerId ? q.playerById.get(playerId) : null;
  if (row && token && safeEqual(crypto.createHash('sha256').update(token).digest('hex'), row.token_hash)) {
    // ID + секретный токен — обычный быстрый повторный вход.
  } else {
    row = q.playerByName.get(nickname);
    if (row) {
      if (!/^\d{4,8}$/.test(pin) || !safeEqual(pinDigest(pin, row.pin_salt), row.pin_hash)) {
        return send(ws, 'auth_error', { message: 'Такой ник уже зарегистрирован. Введите правильный PIN-код восстановления.' });
      }
    } else {
      if (!/^\d{4,8}$/.test(pin)) return send(ws, 'auth_error', { message: 'Для нового персонажа придумайте PIN из 4–8 цифр.' });
      const id = crypto.randomUUID();
      const salt = crypto.randomBytes(16).toString('hex');
      const sessionToken = crypto.randomBytes(32).toString('hex');
      try {
        q.insertPlayer.run({ id, nickname, pin_salt: salt, pin_hash: pinDigest(pin, salt), token_hash: crypto.createHash('sha256').update(sessionToken).digest('hex'), x:470*CITY_SCALE, y:470*CITY_SCALE, created_at: Date.now() });
      } catch {
        return send(ws, 'auth_error', { message: 'Не удалось создать персонажа. Попробуйте другой ник.' });
      }
      row = q.playerById.get(id);
      ws.playerToken = sessionToken;
    }
    if (!ws.playerToken) {
      ws.playerToken = crypto.randomBytes(32).toString('hex');
      q.setToken.run(crypto.createHash('sha256').update(ws.playerToken).digest('hex'), row.id);
    }
  }

  // One-time owner testing grant. Nickname is normalized above, but the exact spaced name is required.
  if (isOwnerNickname(row.nickname, !!Number(row.admin_bonus_granted || 0))) {
    const owner = { ...row };
    owner.bank = Number(owner.bank || 0) + 1_000_000;
    owner.admin_bonus_granted = 1;
    record(owner.id, 1_000_000, 'Административный тестовый бонус владельцу');
    persistPlayer(owner);
    row = q.playerById.get(owner.id);
  }

  const old = online.get(row.id);
  if (old && old.ws !== ws) {
    send(old.ws, 'notice', { message: 'Этот персонаж подключился в другом окне.' });
    try { old.ws.close(4001, 'Replaced by new connection'); } catch {}
  }
  ws.playerId = row.id;
  const current = { ...q.playerById.get(row.id) };
  if (!current.hunger_tick_at) { current.hunger_tick_at = Date.now(); q.updatePlayer.run(playerDbParams(current)); }
  // Preserve an unfinished route or porter shift across a short reconnect by leaving persisted position intact.
  online.set(row.id, { ws, bubble: null });
  const activePos = sessions.get(row.id)?.type === 'porter' ? (positions.get(row.id) || { x: 70, y: 105 }) : { x: current.x, y: current.y };
  positions.set(row.id, { x: activePos.x, y: activePos.y });
  inputs.set(row.id, { x: 0, y: 0 });
  send(ws, 'auth_ok', { playerId: row.id, token: ws.playerToken, player: publicPlayer(current), world: worldClock(), locations: Object.values(LOCATIONS), worldSize: WORLD });
  send(ws, 'chat_history', { items: chatHistory.slice(-30) });
  send(ws, 'world', { players: worldPlayers(), houses: ownedHomes(), world: worldClock() });
}

const chatHistory = [];
function worldPlayers() {
  const now = Date.now();
  const result = [];
  for (const [id, entry] of online.entries()) {
    const p = q.playerById.get(id);
    if (!p) continue;
    const pos = positions.get(id) || { x: p.x, y: p.y };
    const carry = sessions.get(id)?.type === 'porter' && !!sessions.get(id)?.carrying;
    const vehicle = taxiVehicleStates.get(id);
    result.push({ id, nickname: p.nickname, x: pos.x, y: pos.y, vehicleYaw: vehicle?.yaw ?? 0, vehicleSteer: vehicle?.steer ?? 0, vehicleWheelAngle: vehicle ? vehicleSteeringAngle(vehicle.speed, vehicle.steer) : 0, vehicleSpeed: vehicle?.speed ?? 0, health: Math.round(p.health), hunger: Math.round(p.hunger), job: p.job, sick: p.sick_until_day >= worldDay(), bubble: entry.bubble && entry.bubble.until > now ? entry.bubble.text : '', taxi: taxiOrders.has(id), carrying: carry, isAdmin: !!p.admin_bonus_granted, interior: sessions.get(id)?.type === 'porter' ? 'warehouse' : null });
  }
  return result;
}

wss.on('connection', ws => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', raw => {
    if (raw.length > 16 * 1024) return ws.close(1009, 'Message too large');
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    if (!ws.playerId) {
      if (msg.type === 'auth') auth(ws, msg);
      return;
    }
    if (msg.type === 'input') {
      const x = Math.max(-1, Math.min(1, Number(msg.x) || 0));
      const y = Math.max(-1, Math.min(1, Number(msg.y) || 0));
      if (taxiOrders.has(ws.playerId)) {
        // Vehicle controls are relative to the car: X=steering, Y=throttle/brake.
        inputs.set(ws.playerId, { x, y, mode: 'vehicle' });
      } else {
        const length = Math.hypot(x, y) || 1;
        inputs.set(ws.playerId, { x: x / length, y: y / length, mode: 'walk', run: msg.run === true });
      }
    } else if (msg.type === 'action') {
      handleAction(ws, msg);
    } else if (msg.type === 'chat') {
      handleChat(ws, msg.text, false);
    } else if (msg.type === 'emoji') {
      const allowed = ['👋', '💰', '🚕', '🍕', '🩺', '👍', '❤️', '😂'];
      if (allowed.includes(msg.emoji)) handleChat(ws, msg.emoji, true);
    } else if (msg.type === 'ping') {
      send(ws, 'pong');
    }
  });
  ws.on('close', () => {
    if (ws.playerId && online.get(ws.playerId)?.ws === ws) {
      const pos = positions.get(ws.playerId);
      const activeSession = sessions.get(ws.playerId);
      const savedPos = activeSession?.type === 'porter' && activeSession.returnPosition ? activeSession.returnPosition : pos;
      if (savedPos) db.prepare('UPDATE players SET x=?, y=?, last_seen=? WHERE id=?').run(savedPos.x, savedPos.y, Date.now(), ws.playerId);
      online.delete(ws.playerId);
      positions.delete(ws.playerId);
      inputs.delete(ws.playerId);
      lastSaved.delete(ws.playerId);
      sessions.delete(ws.playerId);
      taxiOrders.delete(ws.playerId);
      taxiVehicleStates.delete(ws.playerId);
      studyTests.delete(ws.playerId); programmerTests.delete(ws.playerId); casinoHands.delete(ws.playerId);
      scheduledDays.delete(ws.playerId);
      const row = q.playerById.get(ws.playerId);
      if (row) persistPlayer({ ...row });
    }
  });
  ws.on('error', () => {});
});

function blocked(x, y, radius = 18) {
  if (x < radius || y < radius || x > WORLD.width - radius || y > WORLD.height - radius) return true;
  return BUILDINGS.some(b => x + radius > b.x && x - radius < b.x + b.w && y + radius > b.y && y - radius < b.y + b.h);
}
const PORTER_TABLE = {x:112,y:108};
const PORTER_TRUCK = {x:285,y:108};
function blockedWarehouse(x,y,radius=13){return !isInsideWarehouse(x,y,radius);}
function movementTick() {
  processDays();
  // Fixed 60 Hz authority. advanceVehicle subdivides this into the same two
  // 1/120 s steps used by the local Three.js prediction. Timer jitter no
  // longer changes the car's acceleration, steering or road-edge response.
  const dt = 1/60;
  const now=Date.now();
  for (const [id] of online.entries()) {
    const row=q.playerById.get(id);if(!row)continue;
    const pos=positions.get(id)||{x:row.x,y:row.y};
    const input=inputs.get(id)||{x:0,y:0};
    // Once an exam or the 10-code daily lesson starts, the player must finish it before leaving.
    if(studyTests.has(id) || programmerTests.has(id)) { positions.set(id,pos); continue; }
    const porterSession=sessions.get(id)?.type==='porter';
    const driving = taxiOrders.has(id);
    if (driving) {
      const vehicle = taxiVehicleStates.get(id) || { yaw: 0, speed: 0, steer: 0 };
      const vehicleInput = input.mode === 'vehicle' ? input : { x: 0, y: 0 };
      // Browser prediction and server authority call the same shared integrator.
      // Road-edge handling keeps the last valid position and brakes progressively.
      const nextVehicle = advanceVehicle(vehicle, vehicleInput, pos.x, pos.y, dt, 8);
      pos.x = nextVehicle.x;
      pos.y = nextVehicle.y;
      taxiVehicleStates.set(id, { yaw: nextVehicle.yaw, speed: nextVehicle.speed, steer: nextVehicle.steer, wheelAngle: nextVehicle.wheelAngle });
    } else {
      let speed=porterSession?145:PLAYER_SPEED;
      if(!porterSession && input.run)speed*=1.55;
      if(row.hunger>=90||row.health<=25)speed*=0.78;
      const dx=input.x*speed*dt,dy=input.y*speed*dt;
      const nx=pos.x+dx,ny=pos.y+dy;
      if(porterSession){if(!blockedWarehouse(nx,pos.y))pos.x=nx;if(!blockedWarehouse(pos.x,ny))pos.y=ny;}
      else {if(!blocked(nx,pos.y))pos.x=nx;if(!blocked(pos.x,ny))pos.y=ny;}
    }
    positions.set(id,pos);

    // Fine every five real seconds while standing on an actual vehicle lane.
    const p={...row};
    const inPorterRoom=sessions.get(id)?.type==='porter';
    const fineState=roadPenaltyStep(!taxiOrders.has(id) && !inPorterRoom && isOnRoad(pos.x,pos.y),p.road_penalty_tick,now);
    const fineDeadlineChanged=fineState.deadline!==Number(p.road_penalty_tick||0);
    if(fineDeadlineChanged)p.road_penalty_tick=fineState.deadline;
    if(fineState.charge){
      const paid=walletPay(p,50);
      if(!paid)p.bank-=50;
      record(id,-50,'Штраф за нахождение на проезжей части');
      const ws=online.get(id)?.ws;if(ws)toast(ws,'Штраф 50 ₽ за нахождение на проезжей части. Перейдите на тротуар.','error');
      persistPlayer(p);if(ws)send(ws,'player_update',{player:publicPlayer(p)});
    } else if(fineDeadlineChanged) persistPlayer(p);

    // Automatically register taxi checkpoints only when the vehicle actually drives through the road marker.
    const taxiOrder=taxiOrders.get(id);
    if(taxiOrder?.stage==='route' && Math.hypot(pos.x-taxiOrder.target.x,pos.y-taxiOrder.target.y)<25){
      taxiOrder.index++;
      if(taxiOrder.index>=50){
        taxiOrder.stage='return';taxiOrder.target={x:857*CITY_SCALE,y:960*CITY_SCALE};
        const ws=online.get(id)?.ws;if(ws)toast(ws,'Все 50 кругов пройдены! Вернитесь в таксопарк, чтобы получить 3 000 ₽ и завершить смену.','success');
      }else taxiOrder.target=taxiOrder.route[taxiOrder.index];
      const ws=online.get(id)?.ws;if(ws)send(ws,'taxi_order',{order:taxiOrder});
    }
    // Porter carries one box from the warehouse table to the truck, 50 trips total.
    const session=sessions.get(id);
    if(session?.type==='porter'){
      const ws=online.get(id)?.ws;
      if(!session.carrying&&Math.hypot(pos.x-PORTER_TABLE.x,pos.y-PORTER_TABLE.y)<34){
        session.carrying=true;send(ws,'porter_status',{carrying:true,progress:session.progress,target:50});
      }else if(session.carrying&&Math.hypot(pos.x-PORTER_TRUCK.x,pos.y-PORTER_TRUCK.y)<40){
        session.carrying=false;session.progress++;
        send(ws,'game_feedback',{game:'porter',progress:session.progress,target:50,correct:true});
        send(ws,'porter_status',{carrying:false,progress:session.progress,target:50});
        if(session.progress>=50)finishSession(id,'Все 50 коробок доставлены в фуру. Зарплата 1 000 ₽.');
      }
    }
    // Save authoritative position frequently; include vehicle state in the same player coordinates.
    if(!porterSession && now-(lastSaved.get(id)||0)>1500){
      db.prepare('UPDATE players SET x=?,y=?,last_seen=? WHERE id=?').run(pos.x,pos.y,now,id);lastSaved.set(id,now);
    }
  }
  // A code task is valid for ten seconds. Any timeout restarts the complete daily set.
  for(const [id,test] of programmerTests){
    if(now>test.expiresAt){const ws=online.get(id)?.ws;programmerTests.delete(id);if(ws){toast(ws,'Время вышло. Начинаем десять комбинаций заново.','error');startProgrammerDailyTest(id,ws);}}
  }
  // Keep expired legacy work sessions from occupying a character forever.
  for(const [id,session] of sessions.entries())if(session.endsAt&&now>=session.endsAt)finishSession(id,'Время смены закончилось.');
}

setInterval(movementTick, 1000/60);
setInterval(survivalTick, 1000);
setInterval(() => {
  // Publish compact world snapshots at 30 Hz; authoritative movement runs at 60 Hz.
  const packet = { players: worldPlayers(), houses: ownedHomes(), world: worldClock() };
  for (const client of wss.clients) if (client.readyState === WebSocket.OPEN && client.playerId) send(client, 'world', packet);
}, 1000/30);
setInterval(() => {
  for (const client of wss.clients) {
    if (client.isAlive === false) { try { client.terminate(); } catch {} continue; }
    client.isAlive = false;
    try { client.ping(); } catch {}
  }
}, 25_000);

processDays();
function listenOn(port) {
  const onError = error => {
    if (error.code === 'EADDRINUSE' && port < 3020) {
      console.log(`Порт ${port} занят. Пробую ${port + 1}...`);
      listenOn(port + 1);
      return;
    }
    console.error('Не удалось запустить сервер:', error.message);
    process.exit(1);
  };
  server.once('error', onError);
  server.listen(port, HOST, () => {
    server.removeListener('error', onError);
    console.log('');
    console.log('==============================================');
    console.log('  CITY RP запущена');
    console.log(`  На этом ПК: http://localhost:${port}`);
    console.log('  Для друзей используйте IP этого компьютера и тот же порт.');
    console.log('  Сервер слушает все сетевые интерфейсы.');
    console.log('==============================================');
    console.log(`  База данных: ${DB_PATH}`);
    console.log(`  Игровой день: ${DAY_DURATION_MS / 1000} секунд`);
  });
}
listenOn(PORT);

function shutdown() {
  try {
    for (const [id] of online) {
      const pos = positions.get(id);
      if (pos) db.prepare('UPDATE players SET x=?, y=?, last_seen=? WHERE id=?').run(pos.x, pos.y, Date.now(), id);
      const p = q.playerById.get(id);
      if (p) persistPlayer({ ...p, ...(pos || {}) });
    }
    wss.close(() => server.close(() => process.exit(0)));
  } catch { process.exit(0); }
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
