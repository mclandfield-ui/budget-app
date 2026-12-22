// The saved data: checking a budget file, backups.
export const emptyState = () => ({ budget: null, venmo: null, purchases: [], adjustments: [], loads: [], merchants: {} });

export function checkBudget(b) {
  const lines = (x) => Array.isArray(x) && x.every((l) => l.name && Array.isArray(l.amounts));
  const ok = b && b.paycheck?.firstPayday && b.paycheck.everyDays > 0 && lines(b.extraIncome) &&
    lines(b.joint?.lines) && lines(b.loans) && lines(b.spending) && lines(b.savings) &&
    Array.isArray(b.categories) && Array.isArray(b.accounts) && b.venmo?.account;
  if (!ok) throw new Error('That file doesn’t look like a budget file.');
  return b;
}

export const makeBackup = (state) => JSON.stringify({ app: 'budget', version: 1, state }, null, 2);

export function readBackup(text) {
  const data = JSON.parse(text);
  if (data?.app !== 'budget' || !data.state?.budget) throw new Error('That file isn’t a backup from this app.');
  checkBudget(data.state.budget);
  return data.state;
}

// Takes a spending line and its category out. Past purchases stay and count under Other.
export function removeLine(budget, id) {
  budget.spending = budget.spending.filter((l) => l.id !== id);
  budget.categories = budget.categories.filter((c) => c.line !== id);
}

export const merchantKey = (merchant, joint) => `${joint ? 'j' : 'p'}:${merchant.trim().toLowerCase()}`;
