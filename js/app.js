import * as B from './budget.js';
import { emptyState, checkBudget, makeBackup, readBackup, merchantKey, removeLine } from './data.js';

const KEY = 'budget-app-v1';
const view = document.getElementById('view');
const tabs = document.getElementById('tabs');
let state = load();
let screen = 'home';
let month = null;
let monthTab = 'totals';
let draft = null;

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? emptyState(); }
  catch { return emptyState(); }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { alert('Your iPhone couldn’t save that. Free up some space and try again.'); }
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const m = B.money;
const fmtDate = (d, opts = { month: 'short', day: 'numeric' }) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', opts);
const monthName = (mo) => fmtDate(mo + '-01', { month: 'long', year: 'numeric' });
const $ = (sel) => view.querySelector(sel);
const on = (sel, event, fn) => view.querySelectorAll(sel).forEach((el) => el.addEventListener(event, fn));

function go(name) {
  screen = name;
  if (name !== 'add') draft = null;
  render();
  window.scrollTo(0, 0);
}

function render() {
  const ready = state.budget && state.venmo;
  tabs.hidden = !ready;
  tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.go === screen));
  if (!state.budget) return renderImport();
  if (!state.venmo) return renderStart();
  ({ home: renderHome, add: renderAdd, month: renderMonth, more: renderMore })[screen]();
}

function pickFile(input, handle) {
  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    try { handle(await file.text()); }
    catch (e) { alert(e instanceof SyntaxError ? 'That file couldn’t be read.' : e.message); }
    input.value = '';
  });
}

function renderImport() {
  view.innerHTML = `
    <h1>Welcome</h1>
    <p>Choose your <b>my-budget.json</b> file to get started. It stays on this device.</p>
    <label class="button primary">Choose budget file<input type="file" id="budget" hidden></label>
    <label class="button">Restore a backup<input type="file" id="backup" hidden></label>
    <h2>Can’t pick the file?</h2>
    <textarea id="text" rows="5" placeholder="Paste your budget text here" aria-label="Budget text" autocorrect="off" autocapitalize="off" spellcheck="false"></textarea>
    <button id="paste">Use pasted text</button>`;
  on('#paste', 'click', () => {
    try {
      state.budget = checkBudget(JSON.parse($('#text').value.trim()));
    } catch (e) {
      return alert(e instanceof SyntaxError ? 'That text is incomplete. Copy all of it and paste again.' : e.message);
    }
    save();
    render();
  });
  pickFile($('#budget'), (t) => { state.budget = checkBudget(JSON.parse(t)); save(); render(); });
  pickFile($('#backup'), (t) => { state = readBackup(t); save(); go('home'); });
}

function renderStart() {
  view.innerHTML = `
    <h1>One question</h1>
    <p>How much is on your Venmo card right now?</p>
    <input class="amount" id="start" inputmode="decimal" placeholder="0.00">
    <button class="primary" id="ok">Start</button>`;
  on('#ok', 'click', () => {
    const value = B.parseAmount($('#start').value || '0');
    if (value === null) return alert('Enter an amount like 42.50');
    state.venmo = { startDate: B.todayISO(), startCents: value };
    navigator.storage?.persist?.();
    save();
    go('home');
  });
}

function renderHome() {
  const today = B.todayISO();
  const thisMonth = today.slice(0, 7);
  const v = B.venmoStatus(state.budget, state, today);
  const rows = B.categoryStatus(state.budget, state.purchases, thisMonth, today);
  const recent = [...state.purchases].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);

  view.innerHTML = `
    <section class="hero ${v.left < 0 ? 'over' : ''}">
      <p class="label">${v.left < 0 ? 'Over on your Venmo card' : 'Left on your Venmo card'}</p>
      <p class="big">${m(Math.abs(v.left))}</p>
      <p class="muted">Spent ${m(v.spentThisWeek)} this week.</p>
      <button class="link" id="fix">Card shows a different amount?</button>
    </section>
    <section class="load ${v.toAdd ? 'due' : ''}">
      ${v.toAdd ? `<p><b>Add ${m(v.toAdd)} to your Venmo card this week.</b></p>
        <p class="small muted">Just this week’s money, not the whole month.</p>
        <button id="loaded">I added ${m(v.toAdd)}</button>`
      : `<p>${v.added ? `✓ You added ${m(v.added)} this week.` : 'Nothing to add this week.'}</p>
        <p class="small muted">Next: add ${m(B.amountOn(state.budget.spending.find((l) => l.id === state.budget.venmo.line).amounts, v.nextLoad))} on ${fmtDate(v.nextLoad, { weekday: 'long', month: 'short', day: 'numeric' })}.</p>
        ${v.added ? '<button class="link" id="undo">Undo</button>' : ''}`}
    </section>
    <button class="primary add" id="add">Add a purchase</button>
    <h2>${fmtDate(thisMonth + '-01', { month: 'long' })}</h2>
    ${thisMonth < state.budget.budgetStart ? `<p class="muted">Your monthly budget and automatic bills start in ${monthName(state.budget.budgetStart)}.</p>` : ''}
    <ul class="cards">${rows.map((r) => `
      <li class="${r.over ? 'over' : ''}">
        <div class="row"><b>${esc(r.name)}</b><span>${m(r.spent)} of ${m(r.budgeted)}</span></div>
        <div class="bar"><i style="width:${r.budgeted ? Math.min(100, (r.spent / r.budgeted) * 100) : 100}%"></i></div>
        <div class="row small"><span>${r.over ? `Over by ${m(r.over)}` : `${m(r.budgeted - r.spent)} left`}</span>
          <span>${r.autoDay ? (r.auto ? 'Counted automatically' : `Counts on day ${r.autoDay}`) : ''}</span></div>
        ${r.id === state.budget.venmo.line && Object.keys(r.byCategory).length ? `<div class="breakdown">${Object.entries(r.byCategory).sort((a, b) => b[1] - a[1]).map(([name, c]) => `<span>${esc(name)} ${m(c)}</span>`).join('')}</div>` : ''}
      </li>`).join('') || '<li class="muted">Nothing spent yet this month.</li>'}
    </ul>
    ${recent.length ? `<h2>Recent</h2><ul class="cards">${recent.map((p) => `
      <li><button class="entry" data-id="${esc(p.id)}">
        <span><b>${esc(p.merchant || p.category)}</b><small>${fmtDate(p.date)} · ${esc(p.category)}${p.joint ? ' · Joint' : ''}</small></span>
        <span>${m(p.cents)}</span>
      </button></li>`).join('')}</ul>` : ''}`;

  on('#add', 'click', () => go('add'));
  on('#loaded', 'click', () => { (state.loads ??= []).push({ week: v.week, cents: v.toAdd }); save(); render(); });
  on('#undo', 'click', () => { state.loads = state.loads.filter((l) => l.week !== v.week); save(); render(); });
  on('.entry', 'click', (e) => { draft = { ...state.purchases.find((p) => p.id === e.currentTarget.dataset.id) }; go('add'); });
  on('#fix', 'click', () => {
    const text = prompt('What does your Venmo card show right now?');
    if (text === null) return;
    const value = B.parseAmount(text);
    if (value === null) return alert('Enter an amount like 42.50');
    state.adjustments.push({ date: today, cents: value - v.left });
    save();
    render();
  });
}

function newDraft() {
  return { id: null, cents: null, merchant: '', category: '', account: state.budget.venmo.account, date: B.todayISO(), note: '', joint: false };
}

function categoriesFor(d) {
  const b = state.budget;
  if (d.joint) return b.joint.lines.map((l) => l.name);
  const all = b.categories.map((c) => c.name);
  if (d.account !== b.venmo.account) return all;
  return d.category && !b.venmo.quickCategories.includes(d.category) ? [...b.venmo.quickCategories, d.category] : b.venmo.quickCategories;
}

function accountsFor(d) {
  const b = state.budget;
  if (!d.joint) return b.accounts.filter((a) => !a.joint).map((a) => a.name);
  return [...b.accounts].sort((x, y) => !!y.joint - !!x.joint).map((a) => a.name).filter((n) => n !== b.venmo.account);
}

const defaultJointAccount = () => state.budget.accounts.find((a) => a.name === 'Joint checking')?.name ?? state.budget.accounts.find((a) => a.joint)?.name;

function renderAdd() {
  draft ??= newDraft();
  const d = draft;
  view.innerHTML = `
    <h1>${d.id ? 'Edit purchase' : 'Add a purchase'}</h1>
    <form id="form" novalidate>
      <input class="amount" id="amount" inputmode="decimal" placeholder="0.00" aria-label="Amount" value="${d.text ?? (d.cents ? (d.cents / 100).toFixed(2) : '')}">
      <div class="segment">
        <button type="button" data-joint="0" class="${d.joint ? '' : 'active'}">Personal</button>
        <button type="button" data-joint="1" class="${d.joint ? 'active' : ''}">Joint</button>
      </div>
      <input id="merchant" placeholder="Where? (merchant)" aria-label="Merchant" value="${esc(d.merchant)}" autocomplete="off">
      <p class="label">Category</p>
      <div class="chips">${categoriesFor(d).map((c) => `<button type="button" data-category="${esc(c)}" class="${d.category === c ? 'active' : ''}">${esc(c)}</button>`).join('')}</div>
      <p class="hint" id="hint"></p>
      <label>Paid with<select id="account">${accountsFor(d).map((a) => `<option ${a === d.account ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label>
      <label>Date<input type="date" id="date" value="${esc(d.date)}"></label>
      <input id="note" placeholder="Note (optional)" aria-label="Note" value="${esc(d.note)}">
      <button class="primary" type="submit">Save</button>
      ${d.id ? '<button type="button" class="danger" id="delete">Delete</button>' : '<button type="button" id="cancel">Cancel</button>'}
    </form>`;

  const keep = () => {
    d.text = esc($('#amount').value);
    d.merchant = $('#merchant').value;
    d.note = $('#note').value;
    d.date = $('#date').value;
    d.account = $('#account').value;
  };
  const autoHint = () => {
    const b = state.budget;
    const lineId = !d.joint && d.category && B.lineFor(b, d);
    const line = [...b.spending, ...b.loans].find((l) => l.id === lineId && l.autoDay);
    $('#hint').textContent = line ? `Your regular ${line.name.toLowerCase()} bill is already counted. Add only extra charges.` : '';
  };
  autoHint();

  on('[data-joint]', 'click', (e) => {
    keep();
    d.joint = e.currentTarget.dataset.joint === '1';
    d.account = d.joint ? defaultJointAccount() : state.budget.venmo.account;
    d.category = state.merchants[merchantKey(d.merchant, d.joint)] ?? '';
    render();
  });
  on('[data-category]', 'click', (e) => {
    keep();
    d.category = e.currentTarget.dataset.category;
    d.picked = true;
    render();
  });
  on('#account', 'change', () => { keep(); render(); });
  on('#merchant', 'change', () => {
    keep();
    const last = state.merchants[merchantKey(d.merchant, d.joint)];
    if (last && !d.picked) { d.category = last; render(); }
  });
  on('#cancel', 'click', () => go('home'));
  on('#delete', 'click', () => {
    if (!confirm('Delete this purchase?')) return;
    state.purchases = state.purchases.filter((p) => p.id !== d.id);
    save();
    go('home');
  });
  on('#form', 'submit', (e) => {
    e.preventDefault();
    keep();
    const value = B.parseAmount($('#amount').value);
    if (!value) return alert('Enter an amount like 12.50');
    const merchant = d.merchant.trim();
    d.category ||= state.merchants[merchantKey(merchant, d.joint)] ?? '';
    if (!d.category) return alert('Pick a category.');
    if (!d.date) return alert('Pick a date.');
    const purchase = { id: d.id ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, cents: value, merchant, category: d.category, account: d.account, date: d.date, note: d.note.trim(), joint: d.joint };
    const i = state.purchases.findIndex((p) => p.id === purchase.id);
    if (i >= 0) state.purchases[i] = purchase; else state.purchases.push(purchase);
    if (merchant) state.merchants[merchantKey(merchant, d.joint)] = d.category;
    save();
    go('home');
  });
  if (!d.id && !d.text) $('#amount').focus();
}

function renderMonth() {
  const start = state.budget.budgetStart;
  month ??= [B.todayISO().slice(0, 7), start].sort()[1];
  const p = B.monthPlan(state.budget, month);
  const line = (name, value, cls = '') => `<li class="row ${cls}"><span>${name}</span><span>${value}</span></li>`;
  const nav = `
    <div class="monthnav">
      <button id="prev" aria-label="Previous month" ${month <= start ? 'disabled' : ''}>‹</button>
      <h1>${monthName(month)}</h1>
      <button id="next" aria-label="Next month">›</button>
    </div>
    <div class="segment">
      <button data-tab="totals" class="${monthTab === 'totals' ? 'active' : ''}">Totals</button>
      <button data-tab="dates" class="${monthTab === 'dates' ? 'active' : ''}">Dates</button>
    </div>`;
  const wire = () => {
    on('#prev', 'click', () => { month = B.addMonths(month, -1); render(); });
    on('#next', 'click', () => { month = B.addMonths(month, 1); render(); });
    on('[data-tab]', 'click', (e) => { monthTab = e.currentTarget.dataset.tab; render(); });
  };
  if (monthTab === 'dates') { view.innerHTML = nav + datesHTML(); wire(); wireDates(); return; }
  view.innerHTML = nav + `
    <section class="hero ${p.left < 0 ? 'over' : ''}">
      <p class="label">${p.left < 0 ? 'Short on your main paycheck' : 'Left over from your main paycheck'}</p>
      <p class="big">${m(Math.abs(p.left))}</p>
      <p class="muted">${p.left < 0 ? 'Your paycheck alone doesn’t cover this month.' : 'You can live on your paycheck alone this month.'}</p>
    </section>
    <ul class="list">
      ${line(`Take-home pay (${state.budget.paycheck.budgetedPerMonth} paychecks)`, m(p.takeHome))}
      ${line(`Joint transfer (${state.budget.joint.myPercent}%)`, '−' + m(p.jointShare))}
      ${line('Loans', '−' + m(p.loans))}
      ${line('Spending budget', '−' + m(p.spending))}
      ${line('Savings', '−' + m(p.savings))}
      ${line('<b>What’s left</b>', `<b>${m(p.left)}</b>`, p.left < 0 ? 'over' : '')}
    </ul>
    <details><summary>Spending budget lines</summary><ul class="list">${p.spendingRows.map((r) => line(esc(r.name), m(r.amount))).join('')}</ul></details>
    <h2>Extra, not counted above</h2>
    <ul class="list">
      ${p.extras.map((e) => line(esc(e.name), '+' + m(e.amount))).join('') || '<li class="muted">No extra income this month.</li>'}
      ${p.extras.length ? line('<b>Left with extra</b>', `<b>${m(p.left + p.extraTotal)}</b>`) : ''}
    </ul>
    <p class="muted">Paydays: ${p.paydays.map((d) => fmtDate(d)).join(', ') || 'none yet'}</p>`;
  wire();
}

function datesHTML() {
  const s = B.monthSchedule(state.budget, month);
  const item = (r, when) => {
    const body = `<span><b>${esc(r.name)}</b><small>${when}</small></span><span>${m(r.amount)}</span>`;
    return `<li>${r.id ? `<button class="entry" data-bill="${esc(r.id)}">${body}</button>` : `<div class="entry">${body}</div>`}</li>`;
  };
  const day = (d) => fmtDate(d, { weekday: 'short', month: 'short', day: 'numeric' });
  return `
    <p class="muted small">Tap a bill to set the day it comes out.</p>
    <h2>Your money, by date</h2>
    <ul class="list">${s.dated.map((r) => item(r, day(r.date))).join('')}</ul>
    ${s.anytime.length ? `<h2>No set date</h2><ul class="list">${s.anytime.map((r) => item(r, 'Budget for the month')).join('')}</ul>` : ''}
    <h2>Joint bills</h2>
    <p class="muted small">Paid from joint checking. These are the full amounts; your share is in the transfers above.</p>
    <ul class="list">${s.joint.map((r) => item(r, r.date ? day(r.date) : 'No date set')).join('')}</ul>`;
}

function wireDates() {
  on('[data-bill]', 'click', (e) => {
    const b = state.budget;
    const line = [...b.loans, ...b.spending, ...b.joint.lines].find((l) => l.id === e.currentTarget.dataset.bill);
    const key = line.autoDay ? 'autoDay' : 'day';
    const text = prompt(`What day of the month does ${line.name} come out? (1 to 31)`, line[key] ?? '');
    if (text === null) return;
    if (!text.trim() && key === 'day') delete line.day;
    else if (/^\d{1,2}$/.test(text.trim()) && +text >= 1 && +text <= 31) line[key] = +text;
    else return alert('Enter a day from 1 to 31.');
    save();
    render();
  });
}

function download(name, text) {
  const file = new File([text], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    navigator.share({ files: [file] }).catch(() => {});
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function renderMore() {
  view.innerHTML = `
    <h1>More</h1>
    <button id="save">Save a backup</button>
    <label class="button">Restore a backup<input type="file" id="restore" hidden></label>
    <label class="button">Load a new budget file<input type="file" id="budget" hidden></label>
    <p class="muted">Loading a new budget file changes your amounts and keeps your purchases.</p>
    <h2>Spending budget lines</h2>
    <ul class="list">${state.budget.spending.filter((l) => l.id !== state.budget.venmo.line && l.id !== 'other').map((l) => `
      <li class="row"><span>${esc(l.name)}</span><button class="link danger remove" data-id="${esc(l.id)}">Remove</button></li>`).join('')}</ul>
    <p class="muted">Still to come: paycheck plan, joint budget, cards, gifts, Sunday check-in, CSV export and Settings.</p>`;
  on('.remove', 'click', (e) => {
    const line = state.budget.spending.find((l) => l.id === e.currentTarget.dataset.id);
    if (!confirm(`Remove ${line.name} from your budget?`)) return;
    removeLine(state.budget, line.id);
    save();
    render();
  });
  on('#save', 'click', () => download(`budget-backup-${B.todayISO()}.json`, makeBackup(state)));
  pickFile($('#restore'), (t) => {
    const restored = readBackup(t);
    if (!confirm('Replace everything on this phone with the backup?')) return;
    state = restored; save(); go('home');
  });
  pickFile($('#budget'), (t) => { state.budget = checkBudget(JSON.parse(t)); save(); alert('Budget updated.'); });
}

tabs.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) go(b.dataset.go); });
// Recalculate when the app is reopened on a new day.
document.addEventListener('visibilitychange', () => { if (!document.hidden && screen !== 'add') render(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
render();
