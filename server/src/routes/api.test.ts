import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import request from 'supertest';
import { createApp } from '../app.js';
import { closeDb, setDbForTesting } from '../db/database.js';

describe('Auth & Expenses API', () => {
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    const memDb = new Database(':memory:');
    setDbForTesting(memDb);
    app = createApp();
  });

  afterEach(() => {
    closeDb();
  });

  it('supports signup, me, login, logout, and rejects unauthorized requests', async () => {
    const agent = request.agent(app);

    // Unauthorized check
    const unauth = await agent.get('/api/auth/me');
    expect(unauth.status).toBe(401);

    // Signup
    const signupRes = await agent.post('/api/auth/signup').send({
      name: 'Test User',
      email: 'test@spendwise.local',
      password: 'password123',
      currency: 'EUR',
    });
    expect(signupRes.status).toBe(201);
    expect(signupRes.body.user.email).toBe('test@spendwise.local');
    expect(signupRes.body.user.currency).toBe('EUR');

    // Authenticated /me
    const meRes = await agent.get('/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.name).toBe('Test User');

    // Logout
    await agent.post('/api/auth/logout');
    const afterLogout = await agent.get('/api/auth/me');
    expect(afterLogout.status).toBe(401);

    // Login again
    const loginRes = await agent.post('/api/auth/login').send({
      email: 'test@spendwise.local',
      password: 'password123',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.email).toBe('test@spendwise.local');
  });

  it('supports creating, listing, filtering, editing, auto-categorizing, and deleting expenses', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/signup').send({
      name: 'Spender',
      email: 'spender@spendwise.local',
      password: 'password123',
    });

    const accRes = await agent.get('/api/accounts');
    const cashAcc = accRes.body.accounts.find((a: any) => a.type === 'cash');
    expect(cashAcc).toBeDefined();

    const catRes = await agent.get('/api/categories');
    expect(catRes.body.categories.length).toBe(14);
    const diningCat = catRes.body.categories.find((c: any) => c.name === 'Dining Out');

    // Voice categorize endpoint
    const voiceRes = await agent.post('/api/expenses/categorize').send({
      text: 'spent 25 on lunch',
      isVoice: true,
    });
    expect(voiceRes.status).toBe(200);
    expect(voiceRes.body.amount).toBe(25);
    expect(voiceRes.body.categoryName).toBe('Dining Out');

    // Create expense (omit category_id -> auto-categorize)
    const createRes = await agent.post('/api/expenses').send({
      account_id: cashAcc.id,
      amount: 18.5,
      merchant: 'Uber',
      note: 'Ride home',
      date: '2026-12-01',
    });
    expect(createRes.status).toBe(201);
    expect(createRes.body.expense.category_name).toBe('Transport');
    const expId = createRes.body.expense.id;

    // Check account balance updated
    const accAfterCreate = await agent.get('/api/accounts');
    const updatedCash = accAfterCreate.body.accounts.find((a: any) => a.id === cashAcc.id);
    expect(updatedCash.balance).toBe(-18.5);

    // Edit expense & change category -> learns rule
    const patchRes = await agent.patch(`/api/expenses/${expId}`).send({
      amount: 20,
      category_id: diningCat.id,
      worth_it: 'regret',
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.expense.amount).toBe(20);
    expect(patchRes.body.expense.worth_it).toBe('regret');

    // Learned rule check
    const learnedCheck = await agent.post('/api/expenses/categorize').send({ text: 'Uber' });
    expect(learnedCheck.body.categoryId).toBe(diningCat.id);

    // Filter expenses
    const listRes = await agent.get('/api/expenses?search=Uber');
    expect(listRes.status).toBe(200);
    expect(listRes.body.expenses.length).toBe(1);

    // Delete expense -> restores account balance to 0
    const delRes = await agent.delete(`/api/expenses/${expId}`);
    expect(delRes.status).toBe(200);

    const accAfterDel = await agent.get('/api/accounts');
    const finalCash = accAfterDel.body.accounts.find((a: any) => a.id === cashAcc.id);
    expect(finalCash.balance).toBe(0);
  });
});
