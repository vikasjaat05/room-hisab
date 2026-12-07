import { supabase } from "./supabase.js";

export const DEFAULT_MEMBERS = ["Vikas", "Unus", "Chandr", "Namrata"];

export const MEMBERS_ROW_ID = 900000000001;
export function todayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export const defaultRoster = () =>
  DEFAULT_MEMBERS.map((name) => ({
    name,
    joinedMonth: "2000-01",
    archivedAfter: null,
  }));

async function fetchRows(table) {
  const rows = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .order("date", { ascending: false })
      .order("id", { ascending: false })
      .range(start, start + 999)
      .abortSignal(AbortSignal.timeout(12000));
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

export async function saveRoster(members) {
  const { data, error } = await supabase
    .from("payments")
    .upsert({
      id: MEMBERS_ROW_ID,
      paid_by: "__SYSTEM__",
      paid_to: "__MEMBERS__",
      amount: 0,
      note: JSON.stringify({ members }),
      date: "2000-01-01",
    })
    .select("id")
    .single();
  if (error || !data) throw error || new Error("Members could not be saved.");
  return members;
}

export const CATEGORIES = [
  { id: "sabzi", label: "Sabzi", icon: "🥬" },
  { id: "milk", label: "Milk", icon: "🥛" },
  { id: "rent", label: "Rent", icon: "🏠" },
  { id: "bijli", label: "Bijli", icon: "⚡" },
  { id: "gas", label: "Gas", icon: "🔥" },
  { id: "petrol", label: "Petrol", icon: "⛽" },
  { id: "khana", label: "Khana", icon: "🍱" },
  { id: "other", label: "Other", icon: "📦" },
];

// ── Days in Month Helper ──────────────────────────────────
export function getDaysInMonth(mk) {
  if (!mk) return 30;
  const [y, m] = mk.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}

export function monthKey(dateStr) {
  return dateStr ? dateStr.slice(0, 7) : "";
}

export function monthLabel(mk) {
  if (!mk) return "";
  const [y, m] = mk.split("-");
  const months = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  return `${months[parseInt(m, 10) - 1]} ${y}`;
}

export function monthLabelShort(mk) {
  if (!mk) return "";
  const [y, m] = mk.split("-");
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${months[parseInt(m, 10) - 1]} '${y.slice(2)}`;
}

// ── Deleted records log (see supabase/deleted-records.sql) ──
// The database trigger reads this header to record who deleted a row. The app
// has no login, so the name is whoever the person on this device says they are.
function withDeletedBy(query, deletedBy) {
  const name = String(deletedBy || "").trim();
  return name
    ? query.setHeader("x-deleted-by", encodeURIComponent(name))
    : query;
}

// Returns { missing: true } when the log table has not been created yet.
export async function fetchDeletedRecords(limit = 200) {
  const { data, error, status } = await supabase
    .from("deleted_records")
    .select("id, table_name, record_id, record, deleted_by, deleted_at")
    .order("deleted_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit)
    .abortSignal(AbortSignal.timeout(12000));
  if (error) {
    if (status === 404 || ["PGRST205", "42P01"].includes(error.code))
      return { missing: true, rows: [] };
    throw error;
  }
  return {
    missing: false,
    rows: data.map((r) => {
      const rec = r.record || {};
      const system = rec.paid_by === "__SYSTEM__";
      return {
        id: r.id,
        type: r.table_name === "expenses" ? "expense" : "payment",
        system,
        description: rec.description || "",
        category: rec.category || "other",
        paidBy: rec.paid_by || "",
        paidTo: rec.paid_to || "",
        note: system ? "" : rec.note || "",
        amount: parseFloat(rec.amount) || 0,
        date: rec.date || "",
        deletedBy: r.deleted_by,
        deletedAt: r.deleted_at,
      };
    }),
  };
}

// ── Expenses ──────────────────────────────────────────────
export async function fetchExpenses() {
  const data = await fetchRows("expenses");
  return data
    .filter((r) => r.paid_by !== "__SYSTEM__")
    .map((r) => ({
      id: r.id,
      description: r.description,
      amount: parseFloat(r.amount),
      paidBy: r.paid_by,
      date: r.date,
      category: r.category || "other",
      type: "expense",
    }));
}

export async function insertExpense(exp) {
  const { data, error } = await supabase
    .from("expenses")
    .insert({
      id: exp.id,
      description: exp.description,
      amount: exp.amount,
      paid_by: exp.paidBy,
      date: exp.date,
      category: exp.category || "other",
    })
    .select()
    .single();
  if (error) throw error;
  return { ...exp, id: data.id };
}

export async function updateExpense(id, fields) {
  const row = {};
  if (fields.description !== undefined) row.description = fields.description;
  if (fields.amount !== undefined) row.amount = fields.amount;
  if (fields.paidBy !== undefined) row.paid_by = fields.paidBy;
  if (fields.date !== undefined) row.date = fields.date;
  if (fields.category !== undefined) row.category = fields.category;
  const { error } = await supabase
    .from("expenses")
    .update(row)
    .eq("id", id)
    .select("id")
    .single();
  if (error) throw error;
}

export async function deleteExpense(id, deletedBy) {
  const { error } = await withDeletedBy(
    supabase.from("expenses").delete(),
    deletedBy,
  )
    .eq("id", id)
    .select("id")
    .single();
  if (error) throw error;
}

// ── Payments & Config Rows ────────────────────────────────
export async function fetchPaymentsAndConfigs() {
  const data = await fetchRows("payments");
  const payments = [];
  const configs = {};
  let members = null;

  data.forEach((r) => {
    if (r.paid_by === "__SYSTEM__") {
      try {
        const parsed = JSON.parse(r.note || "{}");
        if (r.paid_to === "__MEMBERS__") {
          if (Array.isArray(parsed.members)) members = parsed.members;
          return;
        }
        const mk = r.date
          ? r.date.slice(0, 7)
          : (r.paid_to || "").replace("__CONFIG__", "");
        if (mk) {
          configs[mk] = {
            id: r.id,
            settled: Boolean(parsed.settled),
            settledAt: parsed.settledAt || null,
            settledBy: parsed.settledBy || null,
            memberDays: parsed.memberDays || {},
            splitMode: parsed.splitMode || "days", // 'days' or 'equal'
          };
        }
      } catch (err) {
        console.error("Failed to parse config row", err);
      }
    } else {
      payments.push({
        id: r.id,
        paidBy: r.paid_by,
        paidTo: r.paid_to,
        amount: parseFloat(r.amount),
        note: r.note || "",
        date: r.date,
        type: "payment",
      });
    }
  });

  return { payments, configs, members };
}

export async function insertPayment(pay) {
  const { data, error } = await supabase
    .from("payments")
    .insert({
      id: pay.id,
      paid_by: pay.paidBy,
      paid_to: pay.paidTo,
      amount: pay.amount,
      note: pay.note,
      date: pay.date,
    })
    .select()
    .single();
  if (error) throw error;
  return { ...pay, id: data.id };
}

export async function updatePayment(id, fields) {
  const row = {};
  if (fields.paidBy !== undefined) row.paid_by = fields.paidBy;
  if (fields.paidTo !== undefined) row.paid_to = fields.paidTo;
  if (fields.amount !== undefined) row.amount = fields.amount;
  if (fields.note !== undefined) row.note = fields.note;
  if (fields.date !== undefined) row.date = fields.date;
  const { error } = await supabase
    .from("payments")
    .update(row)
    .eq("id", id)
    .select("id")
    .single();
  if (error) throw error;
}

export async function deletePayment(id, deletedBy) {
  const { error } = await withDeletedBy(
    supabase.from("payments").delete(),
    deletedBy,
  )
    .eq("id", id)
    .select("id")
    .single();
  if (error) throw error;
}

// ── Save Month Config (Settled status & Member stay days) ───
export async function saveMonthConfig(mk, config) {
  // Deterministic ID for month config row
  const numericId = parseInt("90" + mk.replace("-", "") + "00", 10);
  const payload = {
    settled: Boolean(config.settled),
    settledAt:
      config.settledAt || (config.settled ? new Date().toISOString() : null),
    settledBy: config.settledBy || null,
    memberDays: config.memberDays || {},
    splitMode: config.splitMode || "days",
  };

  const { error } = await supabase
    .from("payments")
    .upsert({
      id: numericId,
      paid_by: "__SYSTEM__",
      paid_to: "__CONFIG__" + mk,
      amount: 0,
      note: JSON.stringify(payload),
      date: mk + "-01",
    })
    .select("id")
    .single();
  if (error) throw error;
  try {
    const local = getLocalConfigs();
    local[mk] = payload;
    localStorage.setItem("room_hisab_configs", JSON.stringify(local));
  } catch {
    /* Cloud save remains successful if device storage is full. */
  }
  return payload;
}

// ── Local Storage Config Loader (Instant local cache) ──────
export function getLocalConfigs() {
  try {
    return JSON.parse(localStorage.getItem("room_hisab_configs") || "{}");
  } catch {
    return {};
  }
}

// ── Month Helpers ─────────────────────────────────────────
export function getAllMonths(expenses, payments) {
  const months = new Set();
  expenses.forEach((e) => {
    if (e.date && e.paidBy !== "__SYSTEM__") months.add(monthKey(e.date));
  });
  payments.forEach((p) => {
    if (p.date && p.paidBy !== "__SYSTEM__") months.add(monthKey(p.date));
  });
  return [...months].sort().reverse();
}

// ── Day-based and Equal Balances Calculation ───────────────
export function calcBalances(
  members,
  expenses,
  payments,
  month,
  memberDays = {},
  splitMode = "days",
) {
  const mExp = expenses.filter(
    (e) => monthKey(e.date) === month && e.paidBy !== "__SYSTEM__",
  );
  const mPay = payments.filter(
    (p) => monthKey(p.date) === month && p.paidBy !== "__SYSTEM__",
  );

  const daysInMonth = getDaysInMonth(month);

  // Work in paise so shares and payments always reconcile exactly.
  const days = Object.fromEntries(
    members.map((m) => [
      m,
      splitMode === "equal"
        ? daysInMonth
        : memberDays[m] === undefined
          ? daysInMonth
          : Math.min(
              daysInMonth,
              Math.max(0, Math.trunc(Number(memberDays[m]) || 0)),
            ),
    ]),
  );
  const totalPersonDays = Object.values(days).reduce((a, b) => a + b, 0);
  const spentCents = Object.fromEntries(members.map((m) => [m, 0]));
  mExp.forEach((e) => {
    spentCents[e.paidBy] =
      (spentCents[e.paidBy] || 0) + Math.round(Number(e.amount) * 100);
  });
  const totalCents = Object.values(spentCents).reduce((a, b) => a + b, 0);
  const totalExpense = totalCents / 100;
  const dailyRate = totalPersonDays ? totalExpense / totalPersonDays : 0;
  const shares = members.map((name) => {
    const exact = totalPersonDays
      ? (totalCents * days[name]) / totalPersonDays
      : 0;
    return {
      name,
      cents: Math.floor(exact),
      remainder: exact - Math.floor(exact),
    };
  });
  let leftover = totalPersonDays
    ? totalCents - shares.reduce((sum, s) => sum + s.cents, 0)
    : 0;
  [...shares]
    .sort((a, b) => b.remainder - a.remainder)
    .forEach((s) => {
      if (leftover > 0) {
        s.cents++;
        leftover--;
      }
    });
  const fairShare = Object.fromEntries(
    shares.map((s) => [s.name, s.cents / 100]),
  );
  const spent = Object.fromEntries(
    Object.entries(spentCents).map(([m, cents]) => [m, cents / 100]),
  );
  const balanceCents = Object.fromEntries(
    shares.map((s) => [s.name, (spentCents[s.name] || 0) - s.cents]),
  );
  mPay.forEach((p) => {
    if (balanceCents[p.paidBy] !== undefined)
      balanceCents[p.paidBy] += Math.round(Number(p.amount) * 100);
    if (balanceCents[p.paidTo] !== undefined)
      balanceCents[p.paidTo] -= Math.round(Number(p.amount) * 100);
  });
  const balances = Object.fromEntries(
    Object.entries(balanceCents).map(([m, cents]) => [m, cents / 100]),
  );

  // Debtors and Creditors matching (Minimizing transaction settlement)
  const debtors = [];
  const creditors = [];
  members.forEach((m) => {
    const b = balances[m] || 0;
    if (b < -0.005) debtors.push({ name: m, amount: -b });
    else if (b > 0.005) creditors.push({ name: m, amount: b });
  });

  debtors.sort((a, b) => b.amount - a.amount);
  creditors.sort((a, b) => b.amount - a.amount);

  const net = {};
  let dIdx = 0;
  let cIdx = 0;

  while (dIdx < debtors.length && cIdx < creditors.length) {
    const d = debtors[dIdx];
    const c = creditors[cIdx];
    const settleAmt = Math.min(d.amount, c.amount);

    if (settleAmt > 0.005) {
      net[`${d.name}->${c.name}`] = Math.round(settleAmt * 100) / 100;
    }

    d.amount -= settleAmt;
    c.amount -= settleAmt;

    if (d.amount < 0.005) dIdx++;
    if (c.amount < 0.005) cIdx++;
  }

  return {
    spent,
    fairShare,
    balances,
    net,
    days,
    totalPersonDays,
    dailyRate,
    daysInMonth,
    totalExpense,
    unallocated: totalPersonDays === 0 ? totalExpense : 0,
  };
}

// Chart data — last 6 months totals
export function getChartData(expenses) {
  const now = new Date();
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = todayKey(d).slice(0, 7);
    const names = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    months.push({ key, label: names[d.getMonth()] });
  }
  return months.map((m) => ({
    ...m,
    total: expenses
      .filter((e) => monthKey(e.date) === m.key && e.paidBy !== "__SYSTEM__")
      .reduce((s, e) => s + e.amount, 0),
  }));
}
