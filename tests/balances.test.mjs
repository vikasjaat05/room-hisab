import test from "node:test";
import assert from "node:assert/strict";
import { calcBalances, getDaysInMonth, todayKey } from "../src/data/store.js";
const expense = (amount, paidBy = "A") => ({
  amount,
  paidBy,
  date: "2026-12-01",
});
const cents = (n) => Math.round(n * 100);

test("equal split allocates every paisa and suggestions settle all balances", () => {
  const members = ["A", "B", "C"];
  const result = calcBalances(
    members,
    [expense(100)],
    [],
    "2026-12",
    {},
    "equal",
  );
  assert.equal(
    Object.values(result.fairShare).reduce((sum, n) => sum + cents(n), 0),
    10000,
  );
  const payments = Object.entries(result.net).map(([key, amount]) => {
    const [paidBy, paidTo] = key.split("->");
    return { paidBy, paidTo, amount, date: "2026-12-02" };
  });
  const settled = calcBalances(
    members,
    [expense(100)],
    payments,
    "2026-12",
    {},
    "equal",
  );
  assert.deepEqual(settled.net, {});
  assert.ok(Object.values(settled.balances).every((n) => cents(n) === 0));
});
test("stay days clamp invalid input, zero-stay member has no share", () => {
  const result = calcBalances(["A", "B", "C"], [expense(300)], [], "2026-12", {
    A: 10,
    B: 20,
    C: 0,
  });
  assert.deepEqual(result.fairShare, { A: 100, B: 200, C: 0 });
  const clamped = calcBalances(["A", "B"], [expense(300)], [], "2026-12", {
    A: 999,
    B: -1,
  });
  assert.deepEqual(clamped.days, { A: 31, B: 0 });
  const unallocated = calcBalances(["A", "B"], [expense(300)], [], "2026-12", {
    A: 0,
    B: 0,
  });
  assert.equal(unallocated.unallocated, 300);
});
test("single-paisa debts are preserved and settle correctly", () => {
  const result = calcBalances(
    ["A", "B"],
    [expense(0.02)],
    [],
    "2026-12",
    {},
    "equal",
  );
  assert.equal(result.net["B->A"], 0.01);
});
test("balances reconcile for varied paise amounts, stays and group sizes", () => {
  for (let size = 2; size <= 14; size++)
    for (let value = 1; value < 600; value += 37) {
      const members = Array.from({ length: size }, (_, i) => `M${i}`);
      const days = Object.fromEntries(
        members.map((m, i) => [m, (i * 7 + value) % 32]),
      );
      if (Object.values(days).every((n) => n === 0)) days.M0 = 1;
      const result = calcBalances(
        members,
        [expense(value / 100, "M0")],
        [],
        "2026-12",
        days,
      );
      assert.equal(
        Object.values(result.fairShare).reduce((sum, n) => sum + cents(n), 0),
        value,
      );
      assert.equal(
        Object.values(result.balances).reduce((sum, n) => sum + cents(n), 0),
        0,
      );
      const payments = Object.entries(result.net).map(([key, amount]) => {
        const [paidBy, paidTo] = key.split("->");
        return { paidBy, paidTo, amount, date: "2026-12-02" };
      });
      const settled = calcBalances(
        members,
        [expense(value / 100, "M0")],
        payments,
        "2026-12",
        days,
      );
      assert.deepEqual(settled.net, {});
      assert.ok(Object.values(settled.balances).every((n) => cents(n) === 0));
    }
});
test("calendar helpers support leap years and local dates", () => {
  assert.equal(getDaysInMonth("2028-02"), 29);
  assert.equal(getDaysInMonth("2026-02"), 28);
  assert.equal(todayKey(new Date(2026, 0, 1)), "2026-01-01");
});
