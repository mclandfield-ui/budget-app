import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import * as B from '../js/budget.js';
import { makeBackup, readBackup, checkBudget } from '../js/data.js';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const sample = read('./sample-budget.json'); // made-up numbers
const private_ = existsSync(new URL('../my-budget.json', import.meta.url)) ? read('../my-budget.json') : null;

test('my expected month results', { skip: !private_ && 'my-budget.json not here' }, () => {
  checkBudget(private_);
  assert.ok(private_.checks.length);
  for (const { month, left } of private_.checks) assert.equal(B.monthPlan(private_, month).left, B.cents(left), month);
});

const buy = (over) => ({ id: 'x', cents: 1000, merchant: 'Shop', category: 'Fun', account: 'Venmo card', date: '2027-01-05', note: '', joint: false, ...over });
const stateWith = (purchases) => ({ budget: sample, venmo: { startDate: '2027-01-04', startCents: 2000 }, purchases, adjustments: [], merchants: { 'p:shop': 'Fun' } });
const totalSpent = (purchases) => B.categoryStatus(sample, purchases, '2027-01', '2027-01-31').reduce((t, r) => t + r.spent - r.auto, 0);

test('joint purchases and card payments add nothing to personal spending', () => {
  const list = [buy({ joint: true, account: 'Joint checking' }), buy({ type: 'payment', account: 'Costco Citi' })];
  assert.equal(totalSpent(list), 0);
  assert.equal(B.venmoStatus(sample, stateWith(list), '2027-01-05').left, 2000);
});

test('Venmo leftovers carry over, and money counts only once you add it', () => {
  const s = stateWith([buy({ cents: 500 })]);
  const at = (day) => B.venmoStatus(sample, s, day);
  assert.equal(at('2027-01-09').toAdd, 3000); // first week: top up $20 to $50
  assert.equal(at('2027-01-24').left, 1500);
  assert.equal(at('2027-01-24').toAdd, 5000); // missed weeks don't pile up
  s.loads = [{ week: '2027-01-24', cents: 5000 }];
  assert.equal(at('2027-01-25').left, 6500);
  assert.equal(at('2027-01-25').toAdd, 0);
  assert.equal(at('2027-01-31').toAdd, 5000);
});

test('automatic bills count once their day arrives', () => {
  const gyms = (today) => B.categoryStatus(sample, [], '2027-01', today).find((r) => r.id === 'gyms').spent;
  assert.equal(gyms('2026-12-31'), 0);
  assert.equal(gyms('2027-01-01'), 5000);
});

test('the schedule lists dated bills, weekly Venmo money and two paydays', () => {
  const s = B.monthSchedule(sample, '2027-04');
  assert.equal(s.dated.filter((r) => r.name === 'Add to Venmo card').length, 4);
  assert.equal(s.dated.filter((r) => r.name === 'Move to joint checking').length, 2);
  assert.equal(B.dayIn('2027-02', 31), '2027-02-28');
});

test('third paychecks are extra, not part of the month result', () => {
  const april = B.monthPlan(sample, '2027-04');
  assert.equal(april.paydays.length, 3);
  assert.equal(april.takeHome, 400000);
  assert.ok(april.extras.some((e) => e.name === 'Third paycheck' && e.amount === 200000));
});

test('amounts are whole cents', () => {
  assert.equal(B.parseAmount('$1,234.56'), 123456);
  assert.equal(B.parseAmount('0.29'), 29);
  assert.equal(B.parseAmount('1.234'), null);
  assert.equal(B.parseAmount('abc'), null);
  assert.equal(B.money(-4539), '-$45.39');
});

test('restoring a backup brings back exactly the same data', () => {
  const s = stateWith([buy({ note: 'Quotes " and émoji 🎈' })]);
  assert.deepEqual(readBackup(makeBackup(s)), s);
});
