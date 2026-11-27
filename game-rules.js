'use strict';

const crypto = require('crypto');
const VehiclePhysics = require('./public/vehicle-physics.js');

const CITY_SCALE = 1.3;
const ROAD_ROWS = [[310, 112], [575, 108], [845, 84]].map(([v,w])=>[v*CITY_SCALE,w]);
const ROAD_COLS = [[550, 108], [1000, 108]].map(([v,w])=>[v*CITY_SCALE,w]);

function isOnRoad(x, y, margin = 0) {
  const extra = Math.max(0, Number(margin) || 0);
  return ROAD_ROWS.some(([z, width]) => Math.abs(Number(y) - z) <= width / 2 + extra)
    || ROAD_COLS.some(([xx, width]) => Math.abs(Number(x) - xx) <= width / 2 + extra);
}

// Taxi-only paved access lane connecting the taxi stand to the southern avenue.
function isDriveableRoad(x, y, margin = 0) {
  return VehiclePhysics.isDriveableRoad(x, y, margin);
}

const { stepVehicle, vehicleSteeringAngle, vehicleDisplacement, advanceVehicle } = VehiclePhysics;

function isWorkOpen(clock) {
  const hour = Number(clock?.hour);
  return Number.isFinite(hour) && hour >= 8 && hour < 20;
}

function gameDateFromDay(day) {
  const safeDay = Math.max(1, Math.floor(Number(day) || 1));
  const date = new Date(Date.UTC(2026, 0, safeDay));
  return date.toISOString().slice(0, 10);
}

function steeringWheelYaw(inputX) {
  const steer = Math.max(-1, Math.min(1, Number(inputX) || 0));
  return -steer * 0.66; // A (<0) points front wheels toward local/world left (-X) at yaw=0.
}

function steeringWheelDirection(inputX) {
  const angle = steeringWheelYaw(inputX);
  return { x: -Math.sin(angle), z: -Math.cos(angle) };
}

function roadPenaltyStep(onRoad, deadline, now) {
  if (!onRoad) return { deadline: 0, charge: false };
  const currentDeadline = Number(deadline) || 0;
  if (!currentDeadline) return { deadline: now + 5000, charge: false };
  if (now >= currentDeadline) return { deadline: now + 5000, charge: true };
  return { deadline: currentDeadline, charge: false };
}

function isOwnerNickname(nickname, alreadyGranted = false) {
  const normalized = String(nickname || '').trim().replace(/\s+/g, ' ').toLocaleUpperCase('en-US');
  return normalized === 'K E N N I' && !alreadyGranted;
}

function isInsideWarehouse(x, y, radius = 13) {
  return !(x < 22 + radius || y < 24 + radius || x > 358 - radius || y > 206 - radius);
}

function createDeck() {
  const suits = ['♠', '♥', '♦', '♣'];
  const ranks = [
    { rank: '2', value: 2 }, { rank: '3', value: 3 }, { rank: '4', value: 4 },
    { rank: '5', value: 5 }, { rank: '6', value: 6 }, { rank: '7', value: 7 },
    { rank: '8', value: 8 }, { rank: '9', value: 9 }, { rank: '10', value: 10 },
    { rank: 'J', value: 10 }, { rank: 'Q', value: 10 }, { rank: 'K', value: 10 },
    { rank: 'A', value: 11 }
  ];
  const deck = suits.flatMap(suit => ranks.map(card => ({ ...card, suit })));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

const SLOT_SYMBOLS = ['🍒', '🍋', '🔔', '🍀', '💎', '7️⃣', '⭐', '🍇'];
const SLOT_MULTIPLIERS = { '🍒': 20, '🍋': 25, '🍇': 30, '🍀': 35, '⭐': 40, '🔔': 45, '💎': 55, '7️⃣': 75 };

function rollSlots(bet) {
  const symbols = Array.from({ length: 3 }, () => SLOT_SYMBOLS[crypto.randomInt(SLOT_SYMBOLS.length)]);
  const multiplier = symbols.every(symbol => symbol === symbols[0]) ? SLOT_MULTIPLIERS[symbols[0]] : 0;
  return { symbols, multiplier, win: multiplier ? Math.round(bet * multiplier) : 0 };
}

function handValue(cards) {
  let total = 0;
  let aces = 0;
  for (const card of cards) {
    total += card.value;
    if (card.value === 11) aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return total;
}

module.exports = {
  isOnRoad,
  isDriveableRoad,
  stepVehicle,
  vehicleSteeringAngle,
  isWorkOpen,
  gameDateFromDay,
  vehicleDisplacement,
  advanceVehicle,
  steeringWheelYaw,
  steeringWheelDirection,
  roadPenaltyStep,
  isOwnerNickname,
  isInsideWarehouse,
  createDeck,
  handValue,
  rollSlots
};
