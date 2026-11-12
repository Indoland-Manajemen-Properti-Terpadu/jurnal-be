const Joi = require('joi');
const validations = require('../../../src/modules/budget/budget.validations');

const ACCOUNT = '64b7f0f0f0f0f0f0f0f0f0f0';
const OTHER = '64b7f0f0f0f0f0f0f0f0f0f1';
const months = () => Array(3).fill(100);
const create = (body) => Joi.compile(validations.createBudget.body).validate(body);
const update = (body) => Joi.compile(validations.updateBudget.body).validate(body);

describe('budget validations', () => {
  test('create needs a name and the first and last month; status defaults to draft and lines to none', () => {
    expect(create({ startMonth: '2026-04', endMonth: '2026-06' }).error).toBeDefined();
    expect(create({ name: 'Q2', endMonth: '2026-06' }).error).toBeDefined();
    expect(create({ name: 'Q2', startMonth: '2026-4', endMonth: '2026-06' }).error.message).toMatch(/YYYY-MM/);
    const { value, error } = create({ name: 'Q2', startMonth: '2026-04', endMonth: '2026-06' });
    expect(error).toBeUndefined();
    expect(value).toMatchObject({ status: 'draft', lines: [] });
  });

  test('a line has 1 to 12 monthly amounts (the exact count is checked against the range by the service)', () => {
    const base = { name: 'B', startMonth: '2026-04', endMonth: '2026-06' };
    expect(create({ ...base, lines: [{ account: ACCOUNT, amounts: months() }] }).error).toBeUndefined();
    expect(create({ ...base, lines: [{ account: ACCOUNT, amounts: [] }] }).error).toBeDefined();
    expect(create({ ...base, lines: [{ account: ACCOUNT, amounts: Array(13).fill(1) }] }).error).toBeDefined();
    expect(create({ ...base, lines: [{ account: ACCOUNT, amounts: [-1, 0, 0] }] }).error).toBeUndefined();
    expect(create({ ...base, lines: [{ account: 'x', amounts: months() }] }).error).toBeDefined();
  });

  test('an account appears once per budget', () => {
    const lines = [
      { account: ACCOUNT, amounts: months() },
      { account: ACCOUNT, amounts: months() },
    ];
    const base = { name: 'B', startMonth: '2026-04', endMonth: '2026-06' };
    expect(create({ ...base, lines }).error.message).toMatch(/hanya boleh muncul sekali/);
    expect(create({ ...base, lines: [lines[0], { ...lines[1], account: OTHER }] }).error).toBeUndefined();
  });

  test('update needs at least one field and accepts a partial body', () => {
    expect(update({}).error).toBeDefined();
    expect(update({ status: 'active' }).error).toBeUndefined();
    expect(update({ status: 'closed' }).error).toBeDefined();
  });

  test('budget management needs a budget and pages its rows', () => {
    const query = (q) => Joi.compile(validations.getBudgetManagement.query).validate(q);
    expect(query({}).error).toBeDefined();
    expect(query({ budgetId: ACCOUNT }).value).toMatchObject({ page: 1, limit: 20 });
  });

  test('report queries need a budget; custom period needs dates', () => {
    const summary = (query) => Joi.compile(validations.getBudgetSummary.query).validate(query);
    expect(summary({}).error).toBeDefined();
    expect(summary({ budgetId: ACCOUNT }).error).toBeUndefined();
    expect(summary({ budgetId: ACCOUNT, period: 'custom' }).error).toBeDefined();
    expect(
      summary({ budgetId: ACCOUNT, period: 'custom', startDate: '2026-01-01', endDate: '2026-03-31' }).error
    ).toBeUndefined();
  });
});
