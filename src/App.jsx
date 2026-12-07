import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./data/supabase";
import {
  fetchExpenses,
  fetchPaymentsAndConfigs,
  insertExpense,
  insertPayment,
  updateExpense,
  updatePayment,
  deleteExpense,
  deletePayment,
  saveMonthConfig,
  defaultRoster,
  saveRoster,
  monthLabel,
  todayKey,
  calcBalances,
} from "./data/store";
import { Icon, ConfirmModal } from "./components/ui";
import EntryForm from "./components/EntryForm";
import {
  Dashboard,
  Transactions,
  Members,
  Stay,
  Settlements,
  DeletedLog,
} from "./components/Screens";
import "./index.css";

const NAV = [
  ["overview", "home", "Home"],
  ["transactions", "receipt", "Entries"],
  ["settlements", "transfer", "Hisab"],
  ["members", "users", "Room"],
];
const CACHE = "room_hisab_snapshot_v2";
const DELETER_KEY = "room_hisab_deleted_by";
function rememberedDeleter() {
  try {
    return localStorage.getItem(DELETER_KEY) || "";
  } catch {
    return "";
  }
}
function cached() {
  try {
    const data = JSON.parse(localStorage.getItem(CACHE));
    return data &&
      Array.isArray(data.expenses) &&
      Array.isArray(data.payments) &&
      Array.isArray(data.roster)
      ? data
      : null;
  } catch {
    return null;
  }
}
function createEntryId() {
  return Date.now() * 1000 + Math.floor(Math.random() * 1000);
}
function friendlyError() {
  return new Error(
    "Save nahi hua. Connection check karke dobara try karein. Your changes have not been saved.",
  );
}
function activeRoster(roster, month, expenses, payments) {
  const referenced = new Set(
    [...expenses, ...payments]
      .filter((e) => e.date?.startsWith(month))
      .flatMap((e) => [e.paidBy, e.paidTo])
      .filter(Boolean),
  );
  return roster
    .filter(
      (m) =>
        (m.joinedMonth <= month &&
          (!m.archivedAfter || month <= m.archivedAfter)) ||
        referenced.has(m.name),
    )
    .map((m) => m.name);
}

export default function App() {
  const [data, setData] = useState(
    () =>
      cached() || {
        expenses: [],
        payments: [],
        configs: {},
        roster: defaultRoster(),
      },
  );
  const [tab, setTab] = useState("overview");
  const [preferredMember, setPreferredMember] = useState(() => {
    try {
      return localStorage.getItem("room_hisab_view_member") || "";
    } catch {
      return "";
    }
  });
  const [month, setMonth] = useState(() => todayKey().slice(0, 7));
  const [loading, setLoading] = useState(() => !cached());
  const [refreshing, setRefreshing] = useState(false);
  const [connection, setConnection] = useState("connecting");
  const [toast, setToast] = useState(null);
  const [entry, setEntry] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const toastTimer = useRef(null);
  const loadVersion = useRef(0);
  const { expenses, payments, configs, roster } = data;
  const config = configs[month] || {};
  const members = activeRoster(roster, month, expenses, payments);
  const balance = calcBalances(
    members,
    expenses,
    payments,
    month,
    config.memberDays || {},
    config.splitMode || "days",
  );
  const items = [...expenses, ...payments]
    .filter((e) => e.date?.startsWith(month))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

  const notify = useCallback((message, tone = "success") => {
    clearTimeout(toastTimer.current);
    setToast({ message, tone });
    toastTimer.current = setTimeout(() => setToast(null), 5000);
  }, []);
  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    try {
      const [expenses, { payments, configs, members }] = await Promise.all([
        fetchExpenses(),
        fetchPaymentsAndConfigs(),
      ]);
      if (version !== loadVersion.current) return;
      const roster = members || defaultRoster();
      const known = new Set(roster.map((m) => m.name));
      for (const e of [...expenses, ...payments])
        for (const name of [e.paidBy, e.paidTo]) {
          if (name && !known.has(name)) {
            roster.push({ name, joinedMonth: "2000-01", archivedAfter: null });
            known.add(name);
          }
        }
      setData({ expenses, payments, configs, roster });
      setConnection("connected");
    } catch {
      if (version === loadVersion.current) setConnection("offline");
    } finally {
      if (version === loadVersion.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(load);
    const channel = supabase
      .channel("room-hisab-v2")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "expenses" },
        load,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "payments" },
        load,
      )
      .subscribe();
    const refresh = () => {
      if (!document.hidden) load();
    };
    window.addEventListener("online", refresh);
    const offline = () => setConnection("offline");
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", refresh);
    const interval = setInterval(refresh, 45000);
    const storage = (e) => {
      if (e.key === CACHE && e.newValue) {
        const snapshot = cached();
        if (snapshot) setData(snapshot);
      }
    };
    window.addEventListener("storage", storage);
    return () => {
      supabase.removeChannel(channel);
      clearInterval(interval);
      clearTimeout(toastTimer.current);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", offline);
      window.removeEventListener("storage", storage);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);
  useEffect(() => {
    if (loading) return;
    try {
      localStorage.setItem(CACHE, JSON.stringify(data));
    } catch {
      /* Cloud data is still safe. */
    }
  }, [data, loading]);

  // Invalidate in-flight reads before every mutation so older snapshots cannot overwrite a saved change.
  async function mutate(operation) {
    loadVersion.current++;
    try {
      const result = await operation();
      loadVersion.current++;
      setLoading(false);
      setRefreshing(false);
      setConnection("connected");
      return result;
    } catch {
      throw friendlyError();
    }
  }
  async function persistConfig(key, next) {
    const saved = await mutate(() => saveMonthConfig(key, next));
    setData((prev) => ({
      ...prev,
      configs: { ...prev.configs, [key]: saved },
    }));
    return saved;
  }
  async function saveEntry(form, original) {
    const targetMonth = form.date.slice(0, 7);
    const originalMonth = original?.date.slice(0, 7);
    if (
      configs[targetMonth]?.settled ||
      (originalMonth && configs[originalMonth]?.settled)
    )
      throw new Error(
        "This month is closed. Reopen it in Settlements before changing entries.",
      );
    const targetMembers = activeRoster(roster, targetMonth, expenses, payments);
    if (
      !targetMembers.includes(form.paidBy) ||
      (form.type === "payment" && !targetMembers.includes(form.paidTo))
    )
      throw new Error(
        "The selected member is not active in this month. Please check the date or joining month.",
      );
    const targetConfig = configs[targetMonth] || {};
    if (
      form.type === "expense" &&
      targetConfig.splitMode !== "equal" &&
      targetMembers.every((m) => targetConfig.memberDays?.[m] === 0)
    )
      throw new Error(
        "Add stay days before adding an expense. All members currently have 0 days.",
      );
    if (original) {
      await mutate(() =>
        form.type === "expense"
          ? updateExpense(original.id, form)
          : updatePayment(original.id, form),
      );
      const key = form.type === "expense" ? "expenses" : "payments";
      setData((prev) => ({
        ...prev,
        [key]: prev[key].map((e) =>
          e.id === original.id ? { ...e, ...form } : e,
        ),
      }));
    } else {
      const payload = { ...form, id: createEntryId() };
      const saved = await mutate(() =>
        form.type === "expense"
          ? insertExpense(payload)
          : insertPayment(payload),
      );
      const key = form.type === "expense" ? "expenses" : "payments";
      setData((prev) => ({
        ...prev,
        [key]: [...prev[key].filter((e) => e.id !== saved.id), saved],
      }));
    }
    setMonth(targetMonth);
    setEntry(null);
    notify(
      original
        ? "Entry updated. Hisab is up to date."
        : form.type === "expense"
          ? "Expense added. Sabka hisab updated!"
          : "Payment recorded. Balances updated.",
    );
  }
  function requestDelete(item) {
    if (configs[item.date.slice(0, 7)]?.settled) {
      notify(
        "Reopen this month in Settlements before deleting entries.",
        "error",
      );
      return;
    }
    setConfirmation({
      title: "Delete this entry?",
      text: `${item.description || `${item.paidBy} → ${item.paidTo}`} · ₹${item.amount.toLocaleString("en-IN")}`,
      detail:
        "Yeh entry delete karni hai? Everyone’s balance will be recalculated. This cannot be undone.",
      askName: {
        label: "Who is deleting?",
        options: roster.filter((m) => !m.archivedAfter).map((m) => m.name),
        initial: rememberedDeleter(),
        hint: "Saved with the deleted entry. Room › Deleted shows it to everyone.",
      },
      onConfirm: async (deletedBy) => {
        await mutate(() =>
          item.type === "expense"
            ? deleteExpense(item.id, deletedBy)
            : deletePayment(item.id, deletedBy),
        );
        try {
          localStorage.setItem(DELETER_KEY, deletedBy);
        } catch {
          /* Remembering the name is optional. */
        }
        const key = item.type === "expense" ? "expenses" : "payments";
        setData((prev) => ({
          ...prev,
          [key]: prev[key].filter((e) => e.id !== item.id),
        }));
        notify("Entry deleted. Balances recalculated.");
      },
    });
  }
  async function addMember(name, joinedMonth) {
    name = name.trim().replace(/\s+/g, " ");
    if (
      !name ||
      name.length > 40 ||
      !/[\p{L}\p{N}]/u.test(name) ||
      name.includes("->") ||
      name.startsWith("__") ||
      ["__proto__", "constructor", "prototype"].includes(name.toLowerCase())
    )
      throw new Error("Enter a valid member name (1–40 characters).");
    if (roster.some((m) => m.name.toLowerCase() === name.toLowerCase()))
      throw new Error(
        "This member already exists. Use a different name or restore the archived member.",
      );
    if (
      Object.entries(configs).some(([mk, c]) => mk >= joinedMonth && c.settled)
    )
      throw new Error(
        "Joining month affects a closed month. Choose a later month or reopen that month first.",
      );
    const next = [...roster, { name, joinedMonth, archivedAfter: null }];
    await mutate(() => saveRoster(next));
    setData((prev) => ({ ...prev, roster: next }));
    notify(`${name} added to the room.`);
  }
  function archiveMember(member) {
    const archived = Boolean(member.archivedAfter);
    setConfirmation({
      title: archived ? `Restore ${member.name}?` : `Archive ${member.name}?`,
      danger: false,
      text: archived
        ? "Include this member in future months again."
        : `They will stay in ${monthLabel(month)} and earlier records, and leave the split from next month.`,
      detail: "Past expenses, payments and balances are preserved.",
      confirmLabel: archived ? "Yes, restore" : "Yes, archive",
      onConfirm: async () => {
        if (!archived && month < member.joinedMonth)
          throw new Error(
            "Select the joining month or a later month before archiving this member.",
          );
        const affected = Object.entries(configs).some(
          ([mk, c]) =>
            c.settled && mk > (archived ? member.archivedAfter : month),
        );
        if (affected)
          throw new Error(
            "This changes a closed month. Reopen the affected months first.",
          );
        if (!archived && roster.filter((m) => !m.archivedAfter).length <= 1)
          throw new Error("Keep at least one active member in the room.");
        if (
          !archived &&
          [...expenses, ...payments].some(
            (e) =>
              e.date.slice(0, 7) > month &&
              [e.paidBy, e.paidTo].includes(member.name),
          )
        )
          throw new Error(
            "This member has entries after this month. Select their last active month before archiving.",
          );
        const next = roster.map((m) =>
          m.name === member.name
            ? { ...m, archivedAfter: archived ? null : month }
            : m,
        );
        await mutate(() => saveRoster(next));
        setData((prev) => ({ ...prev, roster: next }));
        notify(
          archived ? "Member restored." : "Member archived. History preserved.",
        );
      },
    });
  }
  function closeMonth() {
    const settled = Boolean(config.settled);
    if (
      !settled &&
      (!items.length || Object.keys(balance.net).length || balance.unallocated)
    ) {
      notify(
        "Record the outstanding payments before closing this month.",
        "error",
      );
      return;
    }
    setConfirmation({
      title: settled ? "Reopen this month?" : "Close this month?",
      danger: false,
      text: settled
        ? "You can add, edit and delete entries after reopening."
        : "All balances are clear. Closing the month will lock entries and stay days.",
      confirmLabel: settled ? "Yes, reopen month" : "Yes, close month",
      onConfirm: async () => {
        await persistConfig(month, {
          ...config,
          settled: !settled,
          settledAt: settled ? null : new Date().toISOString(),
          settledBy: "Roommates",
        });
        notify(
          settled ? "Month reopened." : "Month closed. Sabka hisab clear!",
        );
      },
    });
  }
  function recordPayment(from, to, amount) {
    setEntry({
      type: "payment",
      paidBy: from,
      paidTo: to,
      amount,
      date: `${month}-${todayKey().startsWith(month) ? todayKey().slice(-2) : "01"}`,
      note: `Settlement for ${monthLabel(month)}`,
    });
  }
  function exportCSV() {
    if (!items.length) {
      notify("There are no entries to export for this month.", "error");
      return;
    }
    const cell = (value) =>
      `"${String(value ?? "")
        .replace(/^[=+@\-\t\r]/, "'$&")
        .replace(/"/g, '""')}"`;
    const rows = [
      [
        "Date",
        "Type",
        "Description",
        "Category",
        "Paid by",
        "Paid to",
        "Amount (INR)",
      ],
      ...items.map((e) => [
        e.date,
        e.type,
        e.description || e.note,
        e.category || "",
        e.paidBy,
        e.paidTo || "",
        e.amount,
      ]),
    ];
    const url = URL.createObjectURL(
      new Blob(
        ["\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n")],
        { type: "text/csv;charset=utf-8;" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `room-hisab-${month}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify("Monthly statement exported.");
  }

  function shareHisab() {
    const money = (n) =>
      new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 2,
      }).format(n);
    const summary = [
      `Room Hisab — ${monthLabel(month)}${config.settled ? " (closed)" : ""}`,
      `Total expenses: ${money(balance.totalExpense)}`,
      config.splitMode === "equal"
        ? "Split: equal"
        : `Split: stay days (${balance.totalPersonDays} person-days)`,
      "",
      ...members.map(
        (name) =>
          `${name}: paid ${money(balance.spent[name])}, share ${money(balance.fairShare[name])}, ${balance.balances[name] < 0 ? "owes" : "gets back"} ${money(Math.abs(balance.balances[name]))}`,
      ),
      "",
      "Settlement:",
      ...Object.entries(balance.net).map(
        ([key, amount]) => `${key.replace("->", " → ")}: ${money(amount)}`,
      ),
      ...(!Object.keys(balance.net).length ? ["All balances are clear."] : []),
    ].join("\n");
    window.open(
      `https://wa.me/?text=${encodeURIComponent(summary)}`,
      "_blank",
      "noopener,noreferrer",
    );
  }

  const common = {
    members,
    items,
    expenses,
    payments,
    month,
    config,
    balance,
    onAdd: () => setEntry({ type: "expense" }),
    onEdit: (item) => setEntry(item),
    onDelete: requestDelete,
    onNavigate: navigateTo,
    onShare: shareHisab,
  };
  function navigateTo(next) {
    setTab(next);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function selectMember(name) {
    setPreferredMember(name);
    try {
      localStorage.setItem("room_hisab_view_member", name);
    } catch {
      /* View preference is optional. */
    }
  }
  const viewedMember = members.includes(preferredMember)
    ? preferredMember
    : members[0] || "";
  const currentPage =
    tab === "stay"
      ? "Stay & split"
      : tab === "deleted"
        ? "Deleted entries"
        : NAV.find((n) => n[0] === tab)?.[2] || "Home";
  const activeNav = tab === "stay" || tab === "deleted" ? "members" : tab;
  const outstanding = Object.values(balance.net).reduce((a, b) => a + b, 0);
  const startExpense = () =>
    setEntry({ type: "expense", paidBy: viewedMember });
  const startPayment = () =>
    setEntry({
      type: "payment",
      paidBy: viewedMember,
      paidTo: members.find((m) => m !== viewedMember) || "",
    });
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            navigateTo("overview");
          }}
        >
          <span className="brand-mark">
            <Icon name="home" size={25} />
          </span>
          <span>
            Room Hisab<small>Kharch sabka. Hisab saaf.</small>
          </span>
        </a>
        <div className="room-switch">
          <span className="room-symbol">
            <Icon name="users" size={22} />
          </span>
          <div>
            <strong>Apna room</strong>
            <span>{members.length} members · Shared expenses</span>
          </div>
        </div>
        <nav aria-label="Main navigation">
          {NAV.map(([id, icon, label]) => (
            <button
              className={`nav-item ${activeNav === id ? "active" : ""}`}
              key={id}
              onClick={() => navigateTo(id)}
              aria-current={activeNav === id ? "page" : undefined}
            >
              <Icon name={icon} />
              <span>{label}</span>
              {id === "settlements" && outstanding > 0 && (
                <span className="nav-count" aria-hidden="true">
                  {Object.keys(balance.net).length}
                </span>
              )}
              {id === "members" && (
                <span className="nav-count" aria-hidden="true">
                  {members.length}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-month-card">
            <Icon name="calendar" size={20} />
            <span>
              {monthLabel(month)}
              <small>
                {config.settled ? "Month closed" : "Hisab chal raha hai"}
              </small>
            </span>
            <span
              className={`status-dot ${config.settled ? "connected" : "connecting"}`}
            />
          </div>
          <div className="sidebar-footer">
            <span className={`status-dot ${connection}`} />
            <span>
              {connection === "connected"
                ? "Connected to cloud"
                : connection === "connecting"
                  ? "Connecting…"
                  : "Offline · saved data"}
            </span>
            <button
              className="icon-button"
              onClick={() => {
                setRefreshing(true);
                load();
              }}
              aria-label="Refresh data"
              disabled={refreshing}
            >
              <Icon
                name="refresh"
                size={17}
                className={refreshing ? "spinning" : ""}
              />
            </button>
          </div>
        </div>
      </aside>
      <main className="main-content">
        <header className="topbar">
          <a
            className="mobile-brand"
            href="#"
            onClick={(e) => {
              e.preventDefault();
              navigateTo("overview");
            }}
          >
            <span className="brand-mark">
              <Icon name="home" />
            </span>
            <strong>Room Hisab</strong>
          </a>
          <div className="breadcrumb">
            <Icon name="home" size={17} />
            <span>Apna room</span>
            <span>/</span>
            <strong>{currentPage}</strong>
          </div>
          <div className="topbar-right">
            <span className={`connection-chip ${connection}`}>
              <span className={`status-dot ${connection}`} />
              {connection === "connected"
                ? "Synced"
                : connection === "offline"
                  ? "Offline"
                  : "Connecting"}
            </span>
            <button
              className="icon-button"
              aria-label="Refresh room data"
              onClick={() => {
                setRefreshing(true);
                load();
              }}
              disabled={refreshing}
            >
              <Icon
                name="refresh"
                size={18}
                className={refreshing ? "spinning" : ""}
              />
            </button>
          </div>
        </header>
        <div className="page-content">
          <div className="page-heading">
            <div>
              <h1>
                {tab === "overview"
                  ? "Apna hisab, ek jagah."
                  : tab === "members"
                    ? "Apna room"
                    : tab === "settlements"
                      ? "Kaun, kisko, kitna?"
                      : currentPage}
              </h1>
              <p>
                {
                  {
                    overview:
                      "Kharch jodo, apna balance dekho aur hisab clear rakho.",
                    transactions: "Har kharch aur payment ka poora record.",
                    members: "Roommates aur unke monthly shares manage karein.",
                    stay: "Jitne din rahe, utna share. Ya sab mein barabar.",
                    deleted: "Kisne kya delete kiya, aur kab.",
                    settlements: "Paise dene ke baad payment record karein.",
                  }[tab]
                }
              </p>
            </div>
            <div className="heading-actions">
              <label className="month-select">
                <Icon name="calendar" size={18} />
                <span className="sr-only">Select month</span>
                <input
                  aria-label="Select month"
                  type="month"
                  min="2000-01"
                  max="2100-12"
                  value={month}
                  onChange={(e) => {
                    if (/^\d{4}-\d{2}$/.test(e.target.value))
                      setMonth(e.target.value);
                  }}
                />
              </label>
              <button
                className="button primary add-expense-button"
                onClick={startExpense}
                disabled={loading || !members.length || config.settled}
              >
                <Icon name="plus" size={19} />
                <span>Add expense</span>
              </button>
            </div>
          </div>
          {connection === "offline" && (
            <div className="connection-banner" role="alert">
              <Icon name="info" />
              <span>
                Cloud se connection nahi ho pa raha. Saved data dikh raha hai;
                save karne ke liye connection chahiye.
              </span>
              <button
                onClick={() => {
                  setRefreshing(true);
                  load();
                }}
                disabled={refreshing}
              >
                {refreshing ? "Retrying…" : "Retry"}
              </button>
            </div>
          )}
          {config.settled && (
            <div className="closed-banner">
              <Icon name="shield" />
              <span>
                {monthLabel(month)} is closed. Entries and splits are locked.
              </span>
              <button onClick={closeMonth}>
                Reopen month <Icon name="arrow" size={16} />
              </button>
            </div>
          )}
          {(tab === "members" || tab === "stay" || tab === "deleted") && (
            <div
              className="room-tabs"
              role="tablist"
              aria-label="Room settings"
            >
              <button
                role="tab"
                aria-selected={tab === "members"}
                onClick={() => navigateTo("members")}
              >
                <Icon name="users" size={18} /> Members
              </button>
              <button
                role="tab"
                aria-selected={tab === "stay"}
                onClick={() => navigateTo("stay")}
              >
                <Icon name="calendar" size={18} /> Stay & split
              </button>
              <button
                role="tab"
                aria-selected={tab === "deleted"}
                onClick={() => navigateTo("deleted")}
              >
                <Icon name="trash" size={18} /> Deleted
              </button>
            </div>
          )}
          {loading ? (
            <div className="loading-state">
              <span className="loader" />
              <h3>Getting your room together…</h3>
              <p>Expenses aur balances load ho rahe hain.</p>
            </div>
          ) : (
            <>
              {tab === "overview" && (
                <Dashboard
                  {...common}
                  onAdd={startExpense}
                  viewedMember={viewedMember}
                  onSelectMember={selectMember}
                  onSelectMonth={setMonth}
                  outstanding={outstanding}
                  onPayment={startPayment}
                  onRecord={recordPayment}
                  onExport={exportCSV}
                />
              )}
              {tab === "transactions" && (
                <Transactions
                  key={month}
                  {...common}
                  onAdd={startExpense}
                  onExport={exportCSV}
                  onPayment={startPayment}
                />
              )}
              {tab === "members" && (
                <Members
                  roster={roster}
                  {...common}
                  onAddMember={addMember}
                  onArchive={archiveMember}
                />
              )}
              {tab === "stay" && (
                <Stay
                  key={`${month}-${JSON.stringify(config)}-${members.join(",")}`}
                  {...common}
                  onSave={async (next) => {
                    if (config.settled)
                      throw new Error(
                        "Reopen this month before changing stay days.",
                      );
                    await persistConfig(month, { ...config, ...next });
                    notify("Stay days and split updated.");
                  }}
                />
              )}
              {tab === "deleted" && (
                <DeletedLog members={roster.map((m) => m.name)} />
              )}
              {tab === "settlements" && (
                <Settlements
                  {...common}
                  onRecord={recordPayment}
                  onCloseMonth={closeMonth}
                  onExport={exportCSV}
                />
              )}
            </>
          )}
          <footer className="page-footer">
            <span>Room Hisab · Apna shared expense book</span>
            <span>Amounts in INR ₹</span>
          </footer>
        </div>
      </main>
      <nav className="mobile-nav" aria-label="Mobile navigation">
        {NAV.map(([id, icon, label]) => (
          <button
            key={id}
            className={activeNav === id ? "active" : ""}
            onClick={() => navigateTo(id)}
            aria-current={activeNav === id ? "page" : undefined}
          >
            <span>
              <Icon name={icon} size={22} />
            </span>
            {label}
          </button>
        ))}
      </nav>
      {entry && (
        <EntryForm
          key={entry.id || `${entry.type}-${month}`}
          item={entry}
          roster={roster}
          members={members}
          month={month}
          config={config}
          onSave={saveEntry}
          onClose={() => setEntry(null)}
        />
      )}
      {confirmation && (
        <ConfirmModal {...confirmation} onClose={() => setConfirmation(null)} />
      )}
      {toast && (
        <div className={`toast ${toast.tone}`} role="status">
          <Icon name={toast.tone === "error" ? "info" : "check"} size={20} />
          <span>{toast.message}</span>
          <button
            className="icon-button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
          >
            <Icon name="close" size={17} />
          </button>
        </div>
      )}
    </div>
  );
}
