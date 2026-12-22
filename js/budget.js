// All the money maths lives here. Amounts are whole cents.

export const cents = (dollars) => Math.round(Number(dollars) * 100);

export function parseAmount(text) {
  const clean = String(text).replace(/[$,\s]/g, '');
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(clean)) return null;
  return cents(clean);
}

export function money(c) {
  const sign = c < 0 ? '-' : '';
  const abs = Math.abs(c);
  const whole = Math.floor(abs / 100).toLocaleString('en-US');
  return `${sign}$${whole}.${String(abs % 100).padStart(2, '0')}`;
}

// Dates are 'YYYY-MM-DD' text, months are 'YYYY-MM'.
const toDate = (s) => new Date(s + 'T00:00:00Z');
const iso = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const weekStart = (s) => addDays(s, -toDate(s).getUTCDay()); // Sunday
export const addMonths = (m, n) => { const d = toDate(m + '-01'); d.setUTCMonth(d.getUTCMonth() + n); return iso(d).slice(0, 7); };
export function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

// The amount in force on a date (0 if none).
export function amountOn(amounts, date) {
  const hit = amounts.filter((a) => (!a.from || a.from <= date) && (!a.to || date <= a.to)).pop();
  return hit ? cents(hit.amount) : 0;
}

export function monthlyAmount(line, month) {
  const value = amountOn(line.amounts, month + '-01');
  return line.weekly ? Math.round((value * 52) / 12) : value;
}

export function paydaysIn(paycheck, month) {
  const days = [];
  for (let d = paycheck.firstPayday; d.slice(0, 7) <= month; d = addDays(d, paycheck.everyDays)) {
    if (d.slice(0, 7) === month) days.push(d);
  }
  return days;
}

const sum = (list) => list.reduce((t, x) => t + x, 0);

export function monthPlan(budget, month) {
  const first = month + '-01';
  const rows = (lines) => lines.map((l) => ({ name: l.name, amount: monthlyAmount(l, month) })).filter((r) => r.amount);
  const pay = amountOn(budget.paycheck.amounts, first);
  const paydays = paydaysIn(budget.paycheck, month);
  const takeHome = pay * budget.paycheck.budgetedPerMonth;
  const jointTotal = sum(budget.joint.lines.map((l) => monthlyAmount(l, month)));
  const jointShare = Math.round((jointTotal * budget.joint.myPercent) / 100);
  const loans = sum(rows(budget.loans).map((r) => r.amount));
  const spendingRows = rows(budget.spending);
  const spending = sum(spendingRows.map((r) => r.amount));
  const savings = sum(rows(budget.savings).map((r) => r.amount));
  const left = takeHome - jointShare - loans - spending - savings;

  const extras = budget.extraIncome
    .map((e) => ({ name: e.name, amount: amountOn(e.amounts, first) }))
    .filter((e) => e.amount);
  const extraChecks = Math.max(0, paydays.length - budget.paycheck.budgetedPerMonth);
  if (extraChecks) extras.push({ name: 'Third paycheck', amount: extraChecks * pay });

  return { month, takeHome, jointTotal, jointShare, loans, spendingRows, spending, savings, left, extras, extraTotal: sum(extras.map((e) => e.amount)), paydays };
}

// A bill set for the 31st comes out on the last day of shorter months.
export function dayIn(month, day) {
  const last = addDays(addMonths(month, 1) + '-01', -1);
  const date = `${month}-${String(day).padStart(2, '0')}`;
  return date > last ? last : date;
}

// What leaves my money in a month and when, plus the joint bills.
export function monthSchedule(budget, month) {
  const dated = [];
  const anytime = [];
  for (const line of [...budget.loans, ...budget.spending]) {
    const amount = monthlyAmount(line, month);
    if (!amount || line.id === budget.venmo.line) continue;
    const day = line.autoDay ?? line.day;
    if (day) dated.push({ date: dayIn(month, day), id: line.id, name: line.name, amount });
    else anytime.push({ id: line.id, name: line.name, amount });
  }
  const venmo = budget.spending.find((l) => l.id === budget.venmo.line);
  for (let d = weekStart(month + '-01'); d.slice(0, 7) <= month; d = addDays(d, 7)) {
    const amount = d.slice(0, 7) === month ? amountOn(venmo.amounts, d) : 0;
    if (amount) dated.push({ date: d, name: 'Add to Venmo card', amount });
  }
  // Third paychecks are extra, so only the budgeted ones carry transfers.
  for (const date of paydaysIn(budget.paycheck, month).slice(0, budget.paycheck.budgetedPerMonth)) {
    const plan = (budget.paycheckPlan ?? []).find((p) => (!p.from || p.from <= date) && (!p.to || date <= p.to));
    if (!plan) continue;
    dated.push({ date, name: 'Move to joint checking', amount: cents(plan.toJoint) });
    dated.push({ date, name: 'Leave in DCU savings', amount: cents(plan.stayDCU) });
  }
  dated.sort((a, b) => a.date.localeCompare(b.date));
  const joint = budget.joint.lines
    .map((l) => ({ id: l.id, name: l.name, amount: monthlyAmount(l, month), date: l.day ? dayIn(month, l.day) : null }))
    .filter((l) => l.amount)
    .sort((a, b) => (a.date ?? '9').localeCompare(b.date ?? '9'));
  return { dated, anytime, joint };
}

// Money that counts as my own spending: joint purchases and card payments never do.
export const isPersonalSpend = (p) => p.type !== 'payment' && !p.joint;

export function lineFor(budget, purchase) {
  if (purchase.account === budget.venmo.account) return budget.venmo.line;
  return budget.categories.find((c) => c.name === purchase.category)?.line ?? 'other';
}

// Spending against budget for one month, over-budget first.
export function categoryStatus(budget, purchases, month, today) {
  const lines = [...budget.spending, ...budget.loans];
  const mine = purchases.filter((p) => isPersonalSpend(p) && p.date.slice(0, 7) === month && p.date <= today);
  const rows = lines.map((line) => {
    const budgeted = monthlyAmount(line, month);
    const own = mine.filter((p) => lineFor(budget, p) === line.id);
    const due = line.autoDay ? dayIn(month, line.autoDay) : null;
    const auto = due && due <= today ? budgeted : 0;
    const spent = auto + sum(own.map((p) => p.cents));
    const byCategory = {};
    for (const p of own) byCategory[p.category] = (byCategory[p.category] ?? 0) + p.cents;
    return { id: line.id, name: line.name, budgeted, spent, auto, autoDay: line.autoDay, over: Math.max(0, spent - budgeted), byCategory };
  }).filter((r) => r.budgeted || r.spent);
  const fill = (r) => (r.budgeted ? r.spent / r.budgeted : Infinity);
  // Over budget first, then what you control; bills that count themselves go last.
  return rows.sort((a, b) => b.over - a.over || !!a.autoDay - !!b.autoDay || fill(b) - fill(a));
}

// The Venmo card carries leftovers over: starting balance, plus what you've added, minus spending.
export function venmoStatus(budget, state, today) {
  const { startDate, startCents } = state.venmo;
  const line = budget.spending.find((l) => l.id === budget.venmo.line);
  const loads = state.loads ?? [];
  const loaded = sum(loads.map((l) => l.cents));
  const onCard = state.purchases.filter(
    (p) => p.type !== 'payment' && p.account === budget.venmo.account && p.date >= startDate && p.date <= today);
  const fixes = sum(state.adjustments.filter((a) => a.date <= today).map((a) => a.cents));
  const sunday = weekStart(today);
  const spentThisWeek = sum(onCard.filter((p) => p.date >= sunday).map((p) => p.cents));
  const weekly = amountOn(line.amounts, today);
  // One week's money at a time, never a catch-up. In the first week, only top up what's missing.
  const firstWeek = sunday === weekStart(startDate);
  const added = loads.find((l) => l.week === sunday)?.cents ?? 0;
  const toAdd = added ? 0 : Math.max(0, firstWeek ? weekly - startCents : weekly);
  return { week: sunday, added, toAdd, left: startCents + loaded + fixes - sum(onCard.map((p) => p.cents)), spentThisWeek, weekly, nextLoad: addDays(sunday, 7) };
}
