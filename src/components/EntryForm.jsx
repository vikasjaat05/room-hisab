import { useState } from "react";
import { CATEGORIES, todayKey, monthLabel } from "../data/store";
import { Avatar, Icon, Modal } from "./ui";

export default function EntryForm({
  item,
  roster,
  members,
  month,
  config,
  onSave,
  onClose,
}) {
  const [type, setType] = useState(item.type || "expense");
  const [form, setForm] = useState({
    description: item.description || "",
    amount: item.amount ?? "",
    paidBy: item.paidBy || members[0] || "",
    paidTo: item.paidTo || members[1] || "",
    date:
      item.date || (todayKey().startsWith(month) ? todayKey() : month + "-01"),
    category: item.category || "other",
    note: item.note || "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const dateMonth = form.date.slice(0, 7);
  const available = roster
    .filter(
      (m) =>
        (m.joinedMonth <= dateMonth &&
          (!m.archivedAfter || dateMonth <= m.archivedAfter)) ||
        (item.id && [item.paidBy, item.paidTo].includes(m.name)),
    )
    .map((m) => m.name);
  async function submit(e) {
    e.preventDefault();
    setError("");
    const amount = Number(form.amount);
    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > 100000000 ||
      Math.abs(amount * 100 - Math.round(amount * 100)) > 0.00001
    ) {
      setError(
        "Enter an amount between ₹0.01 and ₹10,00,00,000, with up to 2 decimal places.",
      );
      return;
    }
    if (type === "expense" && !form.description.trim()) {
      setError("Add a short description for this expense.");
      return;
    }
    if (
      !available.includes(form.paidBy) ||
      (type === "payment" &&
        (!available.includes(form.paidTo) || form.paidBy === form.paidTo))
    ) {
      setError("Select valid members. Sender and receiver must be different.");
      return;
    }
    setBusy(true);
    try {
      await onSave(
        {
          ...form,
          description: form.description.trim(),
          note: form.note.trim(),
          amount,
          type,
        },
        item.id ? item : null,
      );
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  const picker = (key, exclude) => (
    <div className="member-picker">
      {available
        .filter((m) => m !== exclude)
        .map((name) => (
          <button
            type="button"
            key={name}
            aria-pressed={form[key] === name}
            className={`member-option ${form[key] === name ? "selected" : ""}`}
            onClick={() => {
              set(key, name);
              if (key === "paidBy" && form.paidTo === name)
                set("paidTo", available.find((m) => m !== name) || "");
            }}
          >
            <Avatar
              name={name}
              index={roster.findIndex((m) => m.name === name)}
              small
            />
            <span>{name}</span>
            {form[key] === name && <Icon name="check" size={15} />}
          </button>
        ))}
    </div>
  );
  return (
    <Modal
      title={
        item.id
          ? "Edit entry"
          : type === "expense"
            ? "Add an expense"
            : "Record a payment"
      }
      subtitle="Details bharein. Save hone par sabka hisab update hoga."
      onClose={onClose}
      busy={busy}
      wide
    >
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="form-fieldset">
          <div className="modal-body">
            {!item.id && (
              <div className="segmented">
                <button
                  type="button"
                  className={type === "expense" ? "active" : ""}
                  onClick={() => setType("expense")}
                >
                  <Icon name="receipt" size={17} /> Shared expense
                </button>
                <button
                  type="button"
                  className={type === "payment" ? "active" : ""}
                  onClick={() => setType("payment")}
                >
                  <Icon name="transfer" size={17} /> Direct payment
                </button>
              </div>
            )}
            <label className="field-label" htmlFor="entry-amount">
              Amount <span>INR</span>
            </label>
            <div className="amount-input">
              <span>₹</span>
              <input
                id="entry-amount"
                type="number"
                min="0.01"
                max="100000000"
                step="0.01"
                placeholder="0.00"
                inputMode="decimal"
                value={form.amount}
                onChange={(e) => set("amount", e.target.value)}
                required
                autoFocus
              />
            </div>
            {type === "expense" ? (
              <>
                <label className="field-label" htmlFor="entry-description">
                  What was it for?
                </label>
                <input
                  id="entry-description"
                  className="input"
                  placeholder="e.g. Weekly groceries, electricity bill…"
                  value={form.description}
                  maxLength={140}
                  onChange={(e) => set("description", e.target.value)}
                  required
                />
                <span className="field-label">Category</span>
                <div className="category-picker">
                  {CATEGORIES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={form.category === c.id ? "selected" : ""}
                      aria-pressed={form.category === c.id}
                      onClick={() => set("category", c.id)}
                    >
                      <span>{c.icon}</span>
                      {c.label}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="note">
                <Icon name="info" size={17} /> Use this when one roommate pays
                another. It adjusts balances without adding to room expenses.
              </div>
            )}
            <label className="field-label" htmlFor="entry-date">
              Date
            </label>
            <input
              className="input"
              id="entry-date"
              type="date"
              min="2000-01-01"
              max="2100-12-31"
              value={form.date}
              onChange={(e) => set("date", e.target.value)}
              required
            />
            <span className="field-label">
              {type === "expense" ? "Paid by" : "Who paid?"}
            </span>
            {picker("paidBy")}
            {type === "payment" && (
              <>
                <span className="field-label">Paid to</span>
                {picker("paidTo", form.paidBy)}
                <label className="field-label" htmlFor="entry-note">
                  Note <span>optional</span>
                </label>
                <input
                  className="input"
                  id="entry-note"
                  maxLength={240}
                  placeholder="e.g. December settlement"
                  value={form.note}
                  onChange={(e) => set("note", e.target.value)}
                />
              </>
            )}
            {!available.length && (
              <div className="form-error">
                No active members for this date. Add a member or change the
                date.
              </div>
            )}
            {type === "expense" && (
              <div className="split-hint">
                <Icon name="users" size={17} />
                <span>
                  Shared with the active members in {monthLabel(dateMonth)}.{" "}
                  {dateMonth === month
                    ? config.splitMode === "equal"
                      ? "Split equally."
                      : "Split by saved stay days."
                    : "That month’s saved split applies."}
                </span>
              </div>
            )}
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
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="button primary"
              disabled={
                !available.length ||
                (type === "payment" && available.length < 2)
              }
            >
              <Icon name="check" size={17} />
              {busy
                ? "Saving…"
                : item.id
                  ? "Save changes"
                  : type === "expense"
                    ? "Add expense"
                    : "Record payment"}
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
