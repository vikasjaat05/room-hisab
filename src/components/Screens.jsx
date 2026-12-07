import { useEffect, useState } from "react";
import {
  CATEGORIES,
  calcBalances,
  getDaysInMonth,
  monthLabel,
  todayKey,
  fetchDeletedRecords,
} from "../data/store";
import { supabase } from "../data/supabase";
import { Avatar, Empty, Icon, Modal } from "./ui";

const money = (value) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: Number(value) % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value || 0);
const cat = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES.at(-1);
const dateLabel = (date) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" }).format(
    new Date(date + "T12:00:00"),
  );

function SectionHeader({ title, subtitle, action }) {
  return (
    <div className="section-head">
      <div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}
function ExpenseTable({
  items,
  members,
  onEdit,
  onDelete,
  locked,
  compact = false,
}) {
  return (
    <div className="table-scroll">
      <table className={`transaction-table ${compact ? "compact-table" : ""}`}>
        <thead>
          <tr>
            <th>Expense / payment</th>
            <th>Paid by</th>
            <th>Date</th>
            <th className="align-right">Amount</th>
            <th>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={`${item.type}-${item.id}`}>
              <td>
                <div className="transaction-title">
                  <span
                    className={`category-icon category-${item.category || "payment"}`}
                  >
                    {item.type === "expense" ? (
                      cat(item.category).icon
                    ) : (
                      <Icon name="transfer" size={19} />
                    )}
                  </span>
                  <div>
                    <strong>
                      {item.type === "expense"
                        ? item.description
                        : `${item.paidBy} → ${item.paidTo}`}
                    </strong>
                    <small>
                      {item.type === "expense"
                        ? cat(item.category).label
                        : item.note || "Direct payment"}
                      <span className="mobile-payer">
                        {" "}
                        · {item.paidBy} ne diya
                      </span>
                    </small>
                  </div>
                </div>
              </td>
              <td>
                <div className="paid-by">
                  <Avatar
                    name={item.paidBy}
                    index={members.indexOf(item.paidBy)}
                    small
                  />
                  <span>{item.paidBy}</span>
                </div>
              </td>
              <td className="date-cell">{dateLabel(item.date)}</td>
              <td
                className={`align-right transaction-amount ${item.type === "payment" ? "positive" : ""}`}
              >
                {money(item.amount)}
                <span className="mobile-date">{dateLabel(item.date)}</span>
              </td>
              <td>
                <div className="row-actions">
                  <button
                    className="icon-button"
                    disabled={locked}
                    title="Edit entry"
                    aria-label={`Edit ${item.description || "payment"}`}
                    onClick={() => onEdit(item)}
                  >
                    <Icon name="edit" size={17} />
                    <span className="action-label">Edit</span>
                  </button>
                  <button
                    className="icon-button delete-action"
                    disabled={locked}
                    title="Delete entry"
                    aria-label={`Delete ${item.description || "payment"}`}
                    onClick={() => onDelete(item)}
                  >
                    <Icon name="trash" size={17} />
                    <span className="action-label">Delete</span>
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function CategoryBreakdown({ items }) {
  const expenses = items.filter((e) => e.type === "expense");
  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const categories = CATEGORIES.map((c) => ({
    ...c,
    amount: expenses
      .filter((e) => (e.category || "other") === c.id)
      .reduce((s, e) => s + e.amount, 0),
  }))
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  const colors = [
    "#4c72e9",
    "#85b7e9",
    "#65bfa4",
    "#b8a1df",
    "#e8b87a",
    "#9bbf8c",
    "#da9eb8",
    "#9bafc9",
  ];
  const stops = categories
    .map((c, i) => {
      const start =
        (categories.slice(0, i).reduce((sum, v) => sum + v.amount, 0) / total) *
        360;
      return `${colors[i]} ${start}deg ${start + (c.amount / total) * 360}deg`;
    })
    .join(",");
  return (
    <section className="panel category-panel">
      <SectionHeader
        title="Where it went"
        subtitle="A little perspective on your spending"
      />
      {!total ? (
        <Empty
          title="A clean slate"
          text="Your category breakdown appears after the first expense."
        />
      ) : (
        <>
          <div
            className="donut"
            style={{ background: `conic-gradient(${stops})` }}
            role="img"
            aria-label={`Spending by category: ${categories.map((c) => `${c.label} ${money(c.amount)}`).join(", ")}`}
          >
            <div>
              <small>Total spent</small>
              <strong>{money(total)}</strong>
              <span>{categories.length} categories</span>
            </div>
          </div>
          <div className="category-legend">
            {categories.map((c, i) => (
              <div key={c.id}>
                <span
                  className="legend-dot"
                  style={{ background: colors[i] }}
                />
                <span>{c.label}</span>
                <strong>{money(c.amount)}</strong>
                <small>{Math.round((c.amount / total) * 100)}%</small>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
function SpendingChart({ expenses, month }) {
  const count = getDaysInMonth(month);
  const bars = Array.from({ length: Math.ceil(count / 5) }, (_, i) => ({
    label: `${i * 5 + 1}–${Math.min(count, i * 5 + 5)}`,
    total: expenses
      .filter(
        (e) =>
          e.date.startsWith(month) &&
          Number(e.date.slice(-2)) >= i * 5 + 1 &&
          Number(e.date.slice(-2)) <= i * 5 + 5,
      )
      .reduce((s, e) => s + e.amount, 0),
  }));
  const max = Math.max(...bars.map((b) => b.total), 1);
  const total = bars.reduce((s, b) => s + b.total, 0);
  return (
    <section className="panel spending-panel">
      <SectionHeader
        title="Spending at a glance"
        subtitle={`Daily expenses · ${monthLabel(month)}`}
        action={
          <span className="subtle-badge">
            <span className="legend-dot orange" /> Room expenses
          </span>
        }
      />
      <div className="chart-total">
        <strong>{money(total)}</strong>
        <span>spent this month</span>
      </div>
      <div className="bar-chart">
        <div className="chart-labels">
          {[1, 0.5, 0].map((n) => (
            <span key={n}>{money(max * n)}</span>
          ))}
        </div>
        <div className="chart-plot">
          <div className="chart-grid">
            <i />
            <i />
            <i />
          </div>
          {bars.map((b, i) => (
            <div className="bar-column" key={b.label}>
              <div
                className={`chart-bar ${i === bars.findIndex((v) => v.total === max) ? "highlight" : ""}`}
                style={{
                  height: `${Math.max(b.total ? 2 : 0, (b.total / max) * 100)}%`,
                }}
                title={`${b.label}: ${money(b.total)}`}
              >
                <span>{money(b.total)}</span>
              </div>
              <small>{b.label}</small>
            </div>
          ))}
        </div>
      </div>
      <div className="chart-foot">
        <Icon name="info" size={14} />
        {total
          ? "Small spends add up. Every entry keeps your hisab clear."
          : "Add your first expense to start your monthly spending story."}
      </div>
    </section>
  );
}

export function Dashboard({
  members,
  items,
  expenses,
  payments,
  month,
  config,
  balance,
  outstanding,
  viewedMember,
  onSelectMember,
  onSelectMonth,
  onAdd,
  onPayment,
  onExport,
  onEdit,
  onDelete,
  onNavigate,
}) {
  const personalBalance = balance.balances[viewedMember] || 0;
  const lastMonth = [
    ...new Set([...expenses, ...payments].map((e) => e.date.slice(0, 7))),
  ]
    .filter((m) => m < month)
    .sort()
    .at(-1);
  const stats = [
    {
      label: "Room ka total kharch",
      value: money(balance.totalExpense),
      sub: `${items.filter((e) => e.type === "expense").length} expenses`,
      icon: "wallet",
    },
    {
      label: "Room mein pending",
      value: money(outstanding),
      sub: `${Object.keys(balance.net).length} payments baaki`,
      icon: "transfer",
    },
    {
      label: "Room members",
      value: String(members.length).padStart(2, "0"),
      sub:
        config.splitMode === "equal"
          ? "Barabar split"
          : "Stay days ke hisab se",
      icon: "users",
    },
  ];
  return (
    <>
      <div className="home-top">
        <section className="personal-card" aria-label="Member balance summary">
          <div className="personal-head">
            <div>
              <span className="eyebrow">MEMBER KA HISAB</span>
              <h2>
                {viewedMember
                  ? `${viewedMember} ka balance`
                  : "Is mahine koi active member nahi"}
              </h2>
            </div>
            <label className="personal-select">
              <Avatar
                name={viewedMember}
                index={members.indexOf(viewedMember)}
                small
              />
              <select
                aria-label="View member balance"
                value={viewedMember}
                onChange={(e) => onSelectMember(e.target.value)}
                disabled={!members.length}
              >
                {members.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
              <Icon name="chevron" size={15} />
            </label>
          </div>
          <div className="personal-amounts">
            <div>
              <span>
                <Icon name="arrow" size={17} /> Dena hai
              </span>
              <strong data-testid="personal-owes">
                {money(Math.max(0, -personalBalance))}
              </strong>
            </div>
            <div>
              <span>
                <Icon name="arrow" size={17} /> Lena hai
              </span>
              <strong data-testid="personal-receives">
                {money(Math.max(0, personalBalance))}
              </strong>
            </div>
          </div>
          <div className="personal-details">
            <span>
              Kharch ke liye diya{" "}
              <strong>{money(balance.spent[viewedMember])}</strong>
            </span>
            <span>
              Apna share{" "}
              <strong>{money(balance.fairShare[viewedMember])}</strong>
            </span>
          </div>
          <div className="personal-footer">
            <span>
              <span
                className={`status-dot ${Math.abs(personalBalance) < 0.005 ? "connected" : "connecting"}`}
              />
              {Math.abs(personalBalance) < 0.005
                ? "Is member ka hisab clear hai"
                : "Payments ke baad ka net balance"}
            </span>
            <button
              className="personal-link"
              onClick={() => onNavigate("settlements")}
            >
              Poora hisab <Icon name="arrow" size={17} />
            </button>
          </div>
        </section>
        <div className="stats-grid">
          {stats.map((stat) => (
            <section className="stat-card" key={stat.label}>
              <span className="stat-icon">
                <Icon name={stat.icon} size={20} />
              </span>
              <div>
                <span className="stat-label">{stat.label}</span>
                <strong className="stat-value">{stat.value}</strong>
                <span className="stat-sub">{stat.sub}</span>
              </div>
            </section>
          ))}
        </div>
      </div>
      {!items.length && lastMonth && (
        <div className="history-hint">
          <Icon name="calendar" size={20} />
          <div>
            <strong>Purana hisab bhi safe hai</strong>
            <span>
              Last entries: {monthLabel(lastMonth)}. Upar month badal kar saare
              records dekhein.
            </span>
          </div>
          <button
            className="text-button"
            onClick={() => onSelectMonth(lastMonth)}
          >
            Record dekhein <Icon name="arrow" size={17} />
          </button>
        </div>
      )}
      <div className="dashboard-bottom">
        <section className="panel recent-panel">
          <SectionHeader
            title="Recent activity"
            subtitle={`${monthLabel(month)} ke latest expenses aur payments`}
            action={
              <button
                className="text-button"
                onClick={() => onNavigate("transactions")}
              >
                Sab dekhein <Icon name="arrow" size={16} />
              </button>
            }
          />
          {items.length ? (
            <ExpenseTable
              items={items.slice(0, 3)}
              members={members}
              onEdit={onEdit}
              onDelete={onDelete}
              locked={config.settled}
              compact
            />
          ) : (
            <Empty
              title="Is mahine koi entry nahi"
              text="Sabzi, rent ya room ka koi bhi kharch yahan add karein."
              action={
                <button
                  className="button primary"
                  onClick={onAdd}
                  disabled={config.settled || !members.length}
                >
                  <Icon name="plus" size={18} /> Add first expense
                </button>
              }
            />
          )}
        </section>
        <section className="panel roommate-panel">
          <SectionHeader
            title="Sabka balance"
            subtitle="Roommates ka current dena / lena"
            action={
              <button
                className="icon-button"
                aria-label="Go to members"
                onClick={() => onNavigate("members")}
              >
                <Icon name="arrow" size={19} />
              </button>
            }
          />
          <div className="roommate-list">
            {members.map((name, i) => (
              <button
                className={`roommate-row ${name === viewedMember ? "viewing" : ""}`}
                key={name}
                onClick={() => onSelectMember(name)}
                aria-label={`${name} ka balance dekhein`}
              >
                <Avatar name={name} index={i} />
                <span className="roommate-name">
                  <strong>{name}</strong>
                  <small>
                    {config.splitMode === "equal"
                      ? "Equal share"
                      : `${balance.days[name]} stay days`}
                  </small>
                </span>
                <span
                  className={`roommate-balance ${balance.balances[name] > 0 ? "positive" : balance.balances[name] < 0 ? "negative" : ""}`}
                >
                  <strong>{money(Math.abs(balance.balances[name]))}</strong>
                  <small>
                    {balance.balances[name] > 0
                      ? "lena hai"
                      : balance.balances[name] < 0
                        ? "dena hai"
                        : "clear"}
                  </small>
                </span>
              </button>
            ))}
          </div>
          <button className="settle-link" onClick={() => onNavigate("members")}>
            Members aur statements <Icon name="arrow" size={17} />
          </button>
        </section>
      </div>
      <div className="quick-actions">
        <button
          className="button secondary"
          onClick={onPayment}
          disabled={config.settled || members.length < 2}
        >
          <Icon name="transfer" size={18} /> Record a payment
        </button>
        <button className="text-button" onClick={onExport}>
          <Icon name="download" size={18} /> Export statement
        </button>
      </div>
      <details className="insights">
        <summary>
          <span>
            <Icon name="chart" size={21} />
            <span>
              <strong>Monthly report</strong>
              <small>Spending chart aur category breakdown</small>
            </span>
          </span>
          <Icon name="chevron" size={19} />
        </summary>
        <div className="dashboard-mid">
          <SpendingChart expenses={expenses} month={month} />
          <CategoryBreakdown items={items} />
        </div>
      </details>
    </>
  );
}

export function Transactions({
  members,
  items,
  config,
  onEdit,
  onDelete,
  onAdd,
  onExport,
  onPayment,
  onShare,
}) {
  const [query, setQuery] = useState("");
  const [member, setMember] = useState("all");
  const [category, setCategory] = useState("all");
  const [type, setType] = useState("all");
  const [page, setPage] = useState(1);
  const filtered = items.filter(
    (item) =>
      (type === "all" || item.type === type) &&
      (member === "all" || item.paidBy === member || item.paidTo === member) &&
      (category === "all" || item.category === category) &&
      `${item.description || ""} ${item.note || ""} ${item.paidBy} ${item.paidTo || ""} ${item.amount}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 15));
  const currentPage = Math.min(page, pages);
  const reset = () => {
    setQuery("");
    setMember("all");
    setCategory("all");
    setType("all");
    setPage(1);
  };
  return (
    <section className="panel">
      <SectionHeader
        title="All transactions"
        subtitle={`${items.length} entries in your monthly ledger`}
        action={
          <div className="inline-actions">
            <button
              className="button secondary"
              onClick={onShare}
              aria-label="Share hisab on WhatsApp"
              title="Share hisab on WhatsApp"
            >
              <Icon name="share" size={16} />
              <span>Share</span>
            </button>
            <button className="button secondary" onClick={onExport}>
              <Icon name="download" size={16} />
              <span>Export</span>
            </button>
            <button
              className="button secondary"
              onClick={onPayment}
              disabled={config.settled || members.length < 2}
            >
              <Icon name="transfer" size={16} />
              <span>Record payment</span>
            </button>
          </div>
        }
      />
      <div className="filter-toolbar">
        <label className="search-field">
          <Icon name="search" size={18} />
          <input
            aria-label="Search transactions"
            placeholder="Search expenses, names or amounts…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <select
          className="input"
          aria-label="Filter by member"
          value={member}
          onChange={(e) => {
            setMember(e.target.value);
            setPage(1);
          }}
        >
          <option value="all">All members</option>
          {members.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <select
          className="input"
          aria-label="Filter by category"
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setPage(1);
          }}
        >
          <option value="all">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.icon} {c.label}
            </option>
          ))}
        </select>
      </div>
      <div className="transaction-tabs">
        {[
          ["all", "All entries"],
          ["expense", "Expenses"],
          ["payment", "Payments"],
        ].map(([id, label]) => (
          <button
            key={id}
            className={type === id ? "active" : ""}
            onClick={() => {
              setType(id);
              setPage(1);
            }}
          >
            {label}
            <span>
              {id === "all"
                ? items.length
                : items.filter((e) => e.type === id).length}
            </span>
          </button>
        ))}
      </div>
      {!filtered.length ? (
        <Empty
          title={items.length ? "Nothing matched this time" : "No entries yet"}
          text={
            items.length
              ? "Try another search or reset your filters."
              : "Add a shared expense and we’ll take care of the split."
          }
          action={
            <button
              className="button secondary"
              onClick={items.length ? reset : onAdd}
              disabled={!items.length && (config.settled || !members.length)}
            >
              {items.length ? "Reset filters" : "Add first expense"}
            </button>
          }
        />
      ) : (
        <>
          <ExpenseTable
            items={filtered.slice((currentPage - 1) * 15, currentPage * 15)}
            members={members}
            onEdit={onEdit}
            onDelete={onDelete}
            locked={config.settled}
          />
          <div className="table-footer">
            <span>
              {filtered.length} entries <span className="footer-dot">·</span>{" "}
              Expenses{" "}
              {money(
                filtered
                  .filter((e) => e.type === "expense")
                  .reduce((s, e) => s + e.amount, 0),
              )}
            </span>
            <div className="pagination">
              <button
                className="button secondary"
                disabled={currentPage === 1}
                onClick={() => setPage(currentPage - 1)}
              >
                Previous
              </button>
              <span>
                {currentPage} / {pages}
              </span>
              <button
                className="button secondary"
                disabled={currentPage === pages}
                onClick={() => setPage(currentPage + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

export function Members({
  roster,
  members,
  month,
  config,
  balance,
  onAddMember,
  onArchive,
  onNavigate,
  items,
}) {
  const [open, setOpen] = useState(false);
  const [statement, setStatement] = useState(null);
  const [name, setName] = useState("");
  const [joined, setJoined] = useState(month);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function add(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await onAddMember(name, joined);
      setOpen(false);
      setName("");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="section-intro">
        <div>
          <h2>Room ke members</h2>
          <p>Har member ka share, statement aur stay days.</p>
        </div>
        <button
          className="button primary"
          onClick={() => {
            setJoined(month);
            setOpen(true);
            setError("");
          }}
        >
          <Icon name="plus" size={17} /> Add member
        </button>
      </div>
      <div className="member-cards">
        {roster.map((member, i) => {
          const included = members.includes(member.name);
          return (
            <section
              className={`panel member-card ${member.archivedAfter ? "archived" : ""}`}
              key={member.name}
            >
              <div className="member-card-top">
                <Avatar name={member.name} index={i} />
                <div className="member-identity">
                  <h2>{member.name}</h2>
                  <p>
                    {member.joinedMonth === "2000-01"
                      ? "Room ka original member"
                      : `Joined ${monthLabel(member.joinedMonth)}`}
                  </p>
                  {member.archivedAfter && (
                    <p>Last month: {monthLabel(member.archivedAfter)}</p>
                  )}
                </div>
                <span
                  className={`pill ${member.archivedAfter ? "neutral" : "green"}`}
                >
                  {member.archivedAfter
                    ? "Archived"
                    : member.joinedMonth > month
                      ? "Upcoming"
                      : "Roommate"}
                </span>
              </div>
              <div className="member-card-stats">
                <div>
                  <small>Paid this month</small>
                  <strong>{money(balance.spent[member.name])}</strong>
                </div>
                <div>
                  <small>Fair share</small>
                  <strong>{money(balance.fairShare[member.name])}</strong>
                </div>
              </div>
              <button
                className="statement-button"
                onClick={() => setStatement(member.name)}
                aria-label={`${member.name} ka statement`}
              >
                <Icon name="receipt" size={17} /> Statement dekhein{" "}
                <Icon name="arrow" size={16} />
              </button>
              <div className="member-card-bottom">
                <span className={included ? "positive" : "muted"}>
                  {included
                    ? config.splitMode === "equal"
                      ? "Split equally"
                      : `${balance.days[member.name]} stay days`
                    : "Outside this month’s split"}
                </span>
                <button
                  className="text-button muted"
                  onClick={() => onArchive(member)}
                >
                  <Icon
                    name={member.archivedAfter ? "refresh" : "logout"}
                    size={15}
                  />
                  {member.archivedAfter ? "Restore" : "Archive"}
                </button>
              </div>
            </section>
          );
        })}
        <button
          className="add-member-card"
          onClick={() => {
            setJoined(month);
            setOpen(true);
            setError("");
          }}
        >
          <span>
            <Icon name="plus" size={25} />
          </span>
          <strong>Naya roommate?</strong>
          <small>Member add karein</small>
        </button>
      </div>
      <div className="note members-note">
        <Icon name="shield" size={20} />
        <div>
          <strong>Purana hisab safe rahega.</strong>
          <p>
            Archiving keeps old expenses and balances safe. Joining month keeps
            new members out of earlier splits.
          </p>
          <button className="text-button" onClick={() => onNavigate("stay")}>
            Adjust everyone’s stay days <Icon name="arrow" size={15} />
          </button>
        </div>
      </div>
      {statement && (
        <Modal
          title={`${statement} ka statement`}
          subtitle={monthLabel(month)}
          onClose={() => setStatement(null)}
          wide
        >
          <div className="modal-body member-statement">
            <div className="statement-totals">
              <div>
                <small>Kharch ke liye diya</small>
                <strong>{money(balance.spent[statement])}</strong>
              </div>
              <div>
                <small>Apna share</small>
                <strong>{money(balance.fairShare[statement])}</strong>
              </div>
              <div>
                <small>
                  {(balance.balances[statement] || 0) < 0
                    ? "Dena hai"
                    : "Lena hai"}
                </small>
                <strong
                  className={
                    (balance.balances[statement] || 0) < 0
                      ? "negative"
                      : "positive"
                  }
                >
                  {money(Math.abs(balance.balances[statement] || 0))}
                </strong>
              </div>
            </div>
            <p className="statement-note">
              Share mein room ke shared expenses shamil hain. Neeche is member
              ke direct entries hain.
            </p>
            <div className="statement-entries">
              {items.filter(
                (e) => e.paidBy === statement || e.paidTo === statement,
              ).length ? (
                items
                  .filter(
                    (e) => e.paidBy === statement || e.paidTo === statement,
                  )
                  .map((e) => (
                    <div className="statement-entry" key={`${e.type}-${e.id}`}>
                      <span className="category-icon">
                        {e.type === "expense" ? (
                          cat(e.category).icon
                        ) : (
                          <Icon name="transfer" size={20} />
                        )}
                      </span>
                      <span>
                        <strong>
                          {e.type === "expense"
                            ? e.description
                            : `${e.paidBy} → ${e.paidTo}`}
                        </strong>
                        <small>
                          {dateLabel(e.date)} ·{" "}
                          {e.type === "expense"
                            ? `${e.paidBy} ne diya`
                            : "Payment"}
                        </small>
                      </span>
                      <strong>{money(e.amount)}</strong>
                    </div>
                  ))
              ) : (
                <Empty
                  title="Is member ki direct entry nahi"
                  text="Shared expenses ka share upar dikh raha hai."
                />
              )}
            </div>
          </div>
          <div className="modal-actions">
            <button
              className="button secondary"
              onClick={() => setStatement(null)}
            >
              Close
            </button>
            <button
              className="button primary"
              onClick={() => {
                setStatement(null);
                onNavigate("settlements");
              }}
            >
              Hisab dekhein <Icon name="arrow" size={17} />
            </button>
          </div>
        </Modal>
      )}
      {open && (
        <Modal
          title="Welcome a new roommate"
          subtitle="Naam aur joining month add karein."
          onClose={() => setOpen(false)}
          busy={busy}
        >
          <form onSubmit={add}>
            <fieldset className="form-fieldset" disabled={busy}>
              <div className="modal-body">
                <label className="field-label" htmlFor="member-name">
                  Member name
                </label>
                <input
                  id="member-name"
                  className="input"
                  placeholder="e.g. Rahul"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={40}
                  required
                  autoFocus
                />
                <label className="field-label" htmlFor="member-join">
                  Joining month
                </label>
                <input
                  id="member-join"
                  className="input"
                  type="month"
                  min="2000-01"
                  max="2100-12"
                  value={joined}
                  onChange={(e) => setJoined(e.target.value)}
                  required
                />
                <div className="note">
                  Included in splits from this month onward. Set their exact
                  stay days in Stay & split.
                </div>
                {error && (
                  <div className="form-error" role="alert">
                    {error}
                  </div>
                )}
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => setOpen(false)}
                >
                  Cancel
                </button>
                <button className="button primary" type="submit">
                  <Icon name="plus" size={17} />
                  {busy ? "Adding…" : "Add member"}
                </button>
              </div>
            </fieldset>
          </form>
        </Modal>
      )}
    </>
  );
}

export function Stay({ members, month, expenses, payments, config, onSave }) {
  const daysInMonth = getDaysInMonth(month);
  const [days, setDays] = useState(
    Object.fromEntries(
      members.map((m) => [m, config.memberDays?.[m] ?? daysInMonth]),
    ),
  );
  const [mode, setMode] = useState(config.splitMode || "days");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const preview = calcBalances(members, expenses, payments, month, days, mode);
  const update = (m, value) => {
    setDays((prev) => ({
      ...prev,
      [m]: Math.min(daysInMonth, Math.max(0, Math.trunc(Number(value) || 0))),
    }));
    setSaved(false);
  };
  async function save() {
    if (
      mode === "days" &&
      !Object.values(days).some((n) => n > 0) &&
      preview.totalExpense > 0
    ) {
      setError(
        "At least one member needs stay days to split existing expenses.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSave({ memberDays: days, splitMode: mode });
      setSaved(true);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stay-layout">
      <section className="panel">
        <SectionHeader
          title="Fair shares start here"
          subtitle={`${monthLabel(month)} · ${daysInMonth} days`}
        />
        <fieldset className="form-fieldset" disabled={config.settled || busy}>
          <div className="stay-controls">
            <div className="segmented">
              <button
                type="button"
                className={mode === "days" ? "active" : ""}
                onClick={() => {
                  setMode("days");
                  setSaved(false);
                }}
              >
                <Icon name="calendar" size={17} /> By stay days
              </button>
              <button
                type="button"
                className={mode === "equal" ? "active" : ""}
                onClick={() => {
                  setMode("equal");
                  setSaved(false);
                }}
              >
                <Icon name="users" size={17} /> Split equally
              </button>
            </div>
            <p>
              {mode === "days"
                ? "Each person pays for the days they stayed. Set 0 for an absent roommate."
                : "Everyone pays an equal share, regardless of stay days."}
            </p>
          </div>
          <div className="stay-list">
            {members.map((name, i) => (
              <div className="stay-row" key={name}>
                <div className="stay-row-heading">
                  <Avatar name={name} index={i} />
                  <div>
                    <strong>{name}</strong>
                    <small>Fair share: {money(preview.fairShare[name])}</small>
                  </div>
                  {mode === "days" ? (
                    <div className="stepper">
                      <button
                        type="button"
                        aria-label={`Decrease days for ${name}`}
                        disabled={days[name] <= 0}
                        onClick={() => update(name, days[name] - 1)}
                      >
                        −
                      </button>
                      <input
                        aria-label={`Stay days for ${name}`}
                        type="number"
                        min="0"
                        max={daysInMonth}
                        value={days[name]}
                        onChange={(e) => update(name, e.target.value)}
                      />
                      <button
                        type="button"
                        aria-label={`Increase days for ${name}`}
                        disabled={days[name] >= daysInMonth}
                        onClick={() => update(name, days[name] + 1)}
                      >
                        +
                      </button>
                    </div>
                  ) : (
                    <span className="pill neutral">Equal share</span>
                  )}
                </div>
                {mode === "days" && (
                  <>
                    <div className="stay-progress">
                      <span
                        style={{
                          width: `${(days[name] / daysInMonth) * 100}%`,
                        }}
                      />
                    </div>
                    <div className="preset-row">
                      {[
                        [daysInMonth, "Full month"],
                        [Math.round(daysInMonth / 2), "Half month"],
                        [0, "Away"],
                      ].map(([value, label]) => (
                        <button
                          type="button"
                          key={label}
                          className={days[name] === value ? "active" : ""}
                          onClick={() => update(name, value)}
                        >
                          {label}
                        </button>
                      ))}
                      <span>
                        {days[name]} / {daysInMonth} days
                      </span>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
          <div className="stay-save">
            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}
            {saved && (
              <p className="positive" role="status">
                Stay days and balances saved.
              </p>
            )}
            <button
              className="button primary"
              onClick={save}
              disabled={!members.length}
            >
              <Icon name="check" size={17} />
              {busy ? "Saving…" : "Save & update hisab"}
            </button>
          </div>
        </fieldset>
      </section>
      <aside className="panel split-preview">
        <span className="preview-icon">
          <Icon name="chart" size={26} />
        </span>
        <h2>Split ka live preview</h2>
        <p>Your live split preview</p>
        <div className="preview-row">
          <span>Room expenses</span>
          <strong>{money(preview.totalExpense)}</strong>
        </div>
        <div className="preview-row">
          <span>{mode === "days" ? "Total person-days" : "Roommates"}</span>
          <strong>
            {mode === "days" ? preview.totalPersonDays : members.length}
          </strong>
        </div>
        <div className="preview-total">
          <span>
            {mode === "days" ? "Per person, per day" : "Average per person"}
          </span>
          <strong>
            {money(
              mode === "days"
                ? preview.dailyRate
                : preview.totalExpense / (members.length || 1),
            )}
          </strong>
        </div>
        <div className="note">
          <Icon name="info" size={17} />
          <span>
            {mode === "days"
              ? "(Total expenses ÷ total person-days) × days stayed = fair share."
              : "Total room expenses ÷ number of roommates = equal share."}
          </span>
        </div>
        <p className="muted preview-foot">
          Every change updates the preview. Save to apply it to everyone’s
          hisab.
        </p>
      </aside>
    </div>
  );
}

export function Settlements({
  members,
  items,
  month,
  config,
  balance,
  onRecord,
  onCloseMonth,
  onExport,
}) {
  const pending = Object.entries(balance.net);
  return (
    <>
      <section className={`settlement-hero ${!pending.length ? "clear" : ""}`}>
        <div className="settlement-hero-icon">
          <Icon name={!pending.length ? "check" : "transfer"} size={28} />
        </div>
        <div>
          <span className="eyebrow">
            {config.settled ? "MONTH CLOSED" : "MONTHLY HISAB"}
          </span>
          <h2>
            {config.settled
              ? "Is mahine ka hisab closed hai."
              : pending.length
                ? `${pending.length} payments baaki hain.`
                : items.length
                  ? "Is mahine sabka hisab clear hai."
                  : "Is mahine koi payment baaki nahi."}
          </h2>
          <p>
            {pending.length
              ? "Record payments after money has actually changed hands."
              : "No outstanding balances for " + monthLabel(month) + "."}
          </p>
        </div>
        <button className="button secondary" onClick={onExport}>
          <Icon name="download" size={16} /> Export statement
        </button>
      </section>
      <div className="settlement-layout">
        <section className="panel">
          <SectionHeader
            title="Who pays whom"
            subtitle="Pending payments, ek jagah."
          />
          {balance.unallocated > 0 && (
            <div className="form-error">
              Add stay days before settling. Expenses are currently unallocated.
            </div>
          )}
          {pending.length ? (
            <div className="settlement-list">
              {pending.map(([key, amount]) => {
                const [from, to] = key.split("->");
                return (
                  <div className="settlement-row" key={key}>
                    <div className="settlement-people">
                      <Avatar name={from} index={members.indexOf(from)} />
                      <div>
                        <strong>{from}</strong>
                        <small>pays {to}</small>
                      </div>
                      <Icon name="arrow" size={18} />
                      <Avatar name={to} index={members.indexOf(to)} />
                    </div>
                    <strong className="settlement-amount">
                      {money(amount)}
                    </strong>
                    <button
                      className="button primary"
                      disabled={config.settled}
                      onClick={() => onRecord(from, to, amount)}
                    >
                      Record payment <Icon name="arrow" size={15} />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <Empty
              title="Koi pending payment nahi."
              text={
                items.length
                  ? "All recorded expenses and payments balance out."
                  : "Your settlement suggestions appear once you add expenses."
              }
            />
          )}
        </section>
        <section className="panel month-close">
          <span className="preview-icon">
            <Icon name="shield" size={26} />
          </span>
          <h2>
            {config.settled ? "This month is closed." : "Mahina close karein?"}
          </h2>
          <p>
            {config.settled
              ? "Your entries and split are locked. Reopen whenever you need to make a correction."
              : "Clear every balance, then close the month to keep its records safe."}
          </p>
          <button
            className="button secondary"
            disabled={
              !config.settled &&
              (pending.length > 0 || !items.length || balance.unallocated > 0)
            }
            onClick={onCloseMonth}
          >
            <Icon name={config.settled ? "refresh" : "check"} size={17} />
            {config.settled ? "Reopen month" : "Close this month"}
          </button>
          {config.settledAt && (
            <small>
              Closed {dateLabel(todayKey(new Date(config.settledAt)))}
            </small>
          )}
        </section>
      </div>
      <section className="panel balance-panel">
        <SectionHeader
          title="Sabka poora hisab"
          subtitle="Paid, fair share, and what’s left"
        />
        <div className="table-scroll">
          <table className="balance-table">
            <thead>
              <tr>
                <th>Roommate</th>
                <th>Paid for expenses</th>
                <th>Fair share</th>
                <th className="align-right">Net balance</th>
              </tr>
            </thead>
            <tbody>
              {members.map((name, i) => (
                <tr key={name}>
                  <td>
                    <div className="paid-by">
                      <Avatar name={name} index={i} small />
                      <strong>{name}</strong>
                    </div>
                  </td>
                  <td>{money(balance.spent[name])}</td>
                  <td>{money(balance.fairShare[name])}</td>
                  <td className="align-right">
                    <strong
                      className={
                        balance.balances[name] > 0
                          ? "positive"
                          : balance.balances[name] < 0
                            ? "negative"
                            : "muted"
                      }
                    >
                      {money(Math.abs(balance.balances[name]))}
                    </strong>
                    <small>
                      {balance.balances[name] > 0
                        ? "to receive"
                        : balance.balances[name] < 0
                          ? "to pay"
                          : "all clear"}
                    </small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="chart-foot">
          <Icon name="info" size={14} />
          Net balances include direct payments. A payment clears debt; it isn’t
          a new expense.
        </div>
      </section>
    </>
  );
}

const deletedAtLabel = (iso) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));

export function DeletedLog({ members }) {
  const [state, setState] = useState({ status: "loading", rows: [] });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    let version = 0;
    async function load() {
      const current = ++version;
      try {
        const { missing, rows } = await fetchDeletedRecords();
        if (alive && current === version)
          setState({ status: missing ? "missing" : "ready", rows });
      } catch {
        if (alive && current === version)
          setState((prev) => ({
            ...prev,
            status: prev.rows.length ? "stale" : "error",
          }));
      }
    }
    load();
    const channel = supabase
      .channel(`room-hisab-deleted-${attempt}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "deleted_records" },
        load,
      )
      .subscribe();
    return () => {
      alive = false;
      supabase.removeChannel(channel);
    };
  }, [attempt]);
  const retry = () => {
    setState((prev) => ({ ...prev, status: "loading" }));
    setAttempt((n) => n + 1);
  };
  const { status, rows } = state;
  return (
    <section className="panel deleted-panel">
      <SectionHeader
        title="Deleted entries"
        subtitle="Har delete yahan record hota hai: kya tha, kisne delete kiya, kab. This log cannot be edited or cleared from the app."
      />
      {status === "loading" && !rows.length ? (
        <div className="loading-state">
          <span className="loader" />
          <p>Deleted entries load ho rahe hain…</p>
        </div>
      ) : status === "missing" ? (
        <Empty
          title="Delete log is not set up yet"
          text="Run supabase/deleted-records.sql once in the Supabase SQL Editor. Deletes made before that are not recorded."
        />
      ) : status === "error" ? (
        <Empty
          title="Could not load deleted entries"
          text="Connection check karke dobara try karein."
          action={
            <button className="button secondary" onClick={retry}>
              Retry
            </button>
          }
        />
      ) : !rows.length ? (
        <Empty
          title="Kuch delete nahi hua"
          text="Deleted expenses and payments will show up here."
        />
      ) : (
        <>
          {status === "stale" && (
            <div className="note deleted-stale" role="alert">
              Showing the last loaded list. Could not refresh.{" "}
              <button className="link-button" onClick={retry}>
                Retry
              </button>
            </div>
          )}
          <ul className="deleted-list">
            {rows.map((row) => (
              <li key={row.id}>
                <div className="transaction-title">
                  <span
                    className={`category-icon category-${row.type === "expense" ? row.category : "payment"}`}
                  >
                    {row.type === "expense" ? (
                      cat(row.category).icon
                    ) : (
                      <Icon name="transfer" size={19} />
                    )}
                  </span>
                  <div>
                    <strong>
                      {row.system
                        ? "Room settings record"
                        : row.type === "expense"
                          ? row.description || "Expense"
                          : `${row.paidBy} → ${row.paidTo}`}
                    </strong>
                    <small>
                      {row.type === "expense" ? "Expense" : "Payment"}
                      {!row.system && (
                        <>
                          {" "}
                          · {money(row.amount)}
                          {row.type === "expense" && ` · ${row.paidBy} ne diya`}
                          {row.date && ` · ${dateLabel(row.date)}`}
                        </>
                      )}
                    </small>
                  </div>
                </div>
                <div className="deleted-by">
                  <span>
                    Deleted by{" "}
                    <strong
                      className={
                        members.includes(row.deletedBy) ? "" : "unknown"
                      }
                    >
                      {row.deletedBy}
                    </strong>
                  </span>
                  <small>
                    <time dateTime={row.deletedAt}>
                      {deletedAtLabel(row.deletedAt)}
                    </time>
                  </small>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
