import { test, expect } from "@playwright/test";

const initial = () => ({
  expenses: [
    {
      id: 101,
      description: "Weekly groceries",
      amount: 100,
      paid_by: "Vikas",
      category: "sabzi",
      date: "2026-12-03",
    },
    {
      id: 102,
      description: "Fresh milk",
      amount: 20,
      paid_by: "Unus",
      category: "milk",
      date: "2026-12-04",
    },
    {
      id: 103,
      description: "Old rent",
      amount: 400,
      paid_by: "Vikas",
      category: "rent",
      date: "2026-06-01",
    },
  ],
  payments: [],
  deleted_records: [],
});
async function setup(page, options = {}) {
  const db = initial();
  if (options.noDeleteLog) delete db.deleted_records;
  const requests = [];
  let failNext = false;
  await page.route("**/rest/v1/**", async (route) => {
    const req = route.request();
    const table = new URL(req.url()).pathname.split("/").at(-1);
    const method = req.method();
    if (!db[table])
      return route.fulfill({
        status: 404,
        // What PostgREST returns before supabase/deleted-records.sql is run.
        json:
          table === "deleted_records"
            ? {
                code: "PGRST205",
                message: `Could not find the table 'public.${table}' in the schema cache`,
              }
            : [],
      });
    if (method === "GET") {
      if (options.offline) return route.abort("failed");
      return route.fulfill({ json: db[table] });
    }
    requests.push({ method, table, body: req.postDataJSON() });
    if (failNext || options.failWrites) {
      failNext = false;
      return route.fulfill({
        status: 500,
        json: { message: "Simulated save failure" },
      });
    }
    const id = Number(
      new URL(req.url()).searchParams.get("id")?.replace("eq.", ""),
    );
    let result;
    if (method === "POST") {
      const body = req.postDataJSON();
      const existing = db[table].findIndex((e) => e.id === body.id);
      if (existing >= 0) db[table][existing] = body;
      else db[table].push(body);
      result = body;
    }
    if (method === "PATCH") {
      const row = db[table].find((e) => e.id === id);
      Object.assign(row, req.postDataJSON());
      result = row;
    }
    if (method === "DELETE") {
      result = db[table].find((e) => e.id === id);
      db[table] = db[table].filter((e) => e.id !== id);
      // Mirrors the AFTER DELETE trigger in supabase/deleted-records.sql.
      const header = req.headers()["x-deleted-by"];
      if (result && db.deleted_records)
        db.deleted_records.unshift({
          id: db.deleted_records.length + 1,
          table_name: table,
          record_id: String(result.id),
          record: result,
          deleted_by: header
            ? decodeURIComponent(header)
            : "unknown (outside app)",
          deleted_at: "2026-12-07T05:12:00Z",
        });
    }
    await route.fulfill({ json: result || {} });
  });
  await page.goto("/");
  await expect(page.getByText("Getting your room together…")).toBeHidden();
  await page.getByLabel("Select month").fill("2026-12");
  return {
    db,
    requests,
    fail: () => {
      failNext = true;
    },
  };
}
async function confirmDelete(page, name = "Vikas") {
  await page.getByLabel("Who is deleting?").selectOption(name);
  await page.getByRole("button", { name: "Yes, delete" }).click();
}
async function navigate(page, label) {
  const names = {
    Overview: "Home",
    Transactions: "Entries",
    Members: "Room",
    Settlements: "Hisab",
    "Stay & split": "Room",
  };
  await page
    .locator(".sidebar")
    .getByRole("button", { name: names[label] || label, exact: true })
    .click();
  if (label === "Stay & split")
    await page.getByRole("tab", { name: "Stay & split" }).click();
}
async function newExpense(page, description, amount = "60.50") {
  await page
    .getByRole("button", { name: "Add expense", exact: true })
    .first()
    .click();
  await page.getByLabel("Amount INR").fill(amount);
  await page.getByLabel("What was it for?").fill(description);
}

test("dashboard uses real totals and supports month selection", async ({
  page,
}) => {
  await setup(page);
  await expect(page.locator(".stat-value").first()).toHaveText("₹120");
  await expect(
    page.getByRole("heading", { name: "Recent activity" }),
  ).toBeVisible();
  await page.getByLabel("Select month").fill("2026-06");
  await expect(page.locator(".stat-value").first()).toHaveText("₹400");
  await page.getByLabel("Select month").fill("2026-11");
  await expect(page.getByText("Is mahine koi entry nahi")).toBeVisible();
});

test("delete asks Yes/No, cancel keeps data, confirm persists removal", async ({
  page,
}) => {
  const { db, requests } = await setup(page);
  await page
    .getByRole("button", { name: "Delete Weekly groceries", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Delete this entry?" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "No, cancel" }).click();
  expect(db.expenses).toHaveLength(3);
  expect(requests).toHaveLength(0);
  await page
    .getByRole("button", { name: "Delete Weekly groceries", exact: true })
    .click();
  await confirmDelete(page);
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.locator(".stat-value").first()).toHaveText("₹20");
  expect(db.expenses).toHaveLength(2);
  await page.reload();
  await page
    .getByText("Getting your room together…")
    .waitFor({ state: "hidden" });
  await expect(page.locator(".stat-value").first()).toHaveText("₹20");
});

test("decimal expense, edit, failed save and duplicate submit protection", async ({
  page,
}) => {
  const api = await setup(page);
  await newExpense(page, "Late night snacks");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add expense", exact: true })
    .dblclick();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(
    api.db.expenses.filter((e) => e.description === "Late night snacks"),
  ).toHaveLength(1);
  await page
    .getByRole("button", { name: "Edit Late night snacks", exact: true })
    .click();
  await page.getByLabel("Amount INR").fill("65.75");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(
    api.db.expenses.find((e) => e.description === "Late night snacks").amount,
  ).toBe(65.75);
  await newExpense(page, "Keep this unsaved");
  api.fail();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add expense", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("Save nahi hua");
  await expect(page.getByLabel("What was it for?")).toHaveValue(
    "Keep this unsaved",
  );
  expect(
    api.db.expenses.some((e) => e.description === "Keep this unsaved"),
  ).toBe(false);
});

test("member persists, rejects duplicates, and does not affect earlier months", async ({
  page,
}) => {
  const { db } = await setup(page);
  await navigate(page, "Members");
  await page.getByRole("button", { name: "Add member", exact: true }).click();
  await page.getByLabel("Member name").fill("Rahul");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add member", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Rahul", exact: true }),
  ).toBeVisible();
  expect(db.payments.some((e) => e.paid_to === "__MEMBERS__")).toBe(true);
  await page.getByRole("button", { name: "Add member", exact: true }).click();
  await page.getByLabel("Member name").fill(" rahul ");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add member", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("already exists");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await navigate(page, "Overview");
  await expect(page.locator(".stat-value").last()).toHaveText("05");
  await page.getByLabel("Select month").fill("2026-06");
  await expect(page.locator(".stat-value").last()).toHaveText("04");
  await page.reload();
  await page
    .getByText("Getting your room together…")
    .waitFor({ state: "hidden" });
  await navigate(page, "Members");
  await expect(
    page.getByRole("heading", { name: "Rahul", exact: true }),
  ).toBeVisible();
});

test("stay days are saved, equal split preview is correct, zero days rejected", async ({
  page,
}) => {
  const { db } = await setup(page);
  await navigate(page, "Stay & split");
  for (const name of ["Vikas", "Unus", "Chandr", "Namrata"])
    await page.getByLabel(`Stay days for ${name}`, { exact: true }).fill("0");
  await page.getByRole("button", { name: "Save & update hisab" }).click();
  await expect(page.getByRole("alert")).toContainText("At least one member");
  await page.getByLabel("Stay days for Vikas", { exact: true }).fill("15");
  await page.getByRole("button", { name: "Save & update hisab" }).click();
  await expect(page.getByRole("alert")).toBeHidden();
  expect(
    JSON.parse(db.payments.find((e) => e.paid_to === "__CONFIG__2026-12").note)
      .memberDays.Vikas,
  ).toBe(15);
  await page.getByRole("button", { name: "Split equally" }).click();
  for (const row of await page.locator(".stay-row").all())
    await expect(row).toContainText("Fair share: ₹30");
});

test("settlement uses selected month, can close and reopen when clear", async ({
  page,
}) => {
  const { db } = await setup(page);
  await page.getByLabel("Select month").fill("2026-06");
  await navigate(page, "Settlements");
  await expect(
    page.getByRole("button", { name: "Close this month", exact: true }),
  ).toBeDisabled();
  for (let i = 0; i < 3; i++) {
    await page
      .locator(".settlement-row")
      .first()
      .getByRole("button", { name: "Record payment" })
      .click();
    await expect(page.getByLabel("Date", { exact: true })).toHaveValue(
      "2026-06-01",
    );
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Record payment", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toBeHidden();
  }
  await expect(
    page.getByRole("heading", { name: "Is mahine sabka hisab clear hai." }),
  ).toBeVisible();
  expect(db.payments.filter((e) => e.paid_by !== "__SYSTEM__")).toHaveLength(3);
  await page
    .getByRole("button", { name: "Close this month", exact: true })
    .click();
  await page.getByRole("button", { name: "Yes, close month" }).click();
  await expect(page.getByText("June 2026 is closed.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Add expense", exact: true }).first(),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Reopen month", exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "Yes, reopen month" }).click();
  await expect(
    page.getByRole("button", { name: "Add expense", exact: true }).first(),
  ).toBeEnabled();
});

test("search, filters and CSV export work", async ({ page }) => {
  await setup(page);
  await navigate(page, "Transactions");
  await page.getByLabel("Search transactions").fill("milk");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByLabel("Search transactions").fill("no-match");
  await expect(page.getByText("Nothing matched this time")).toBeVisible();
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  expect((await download).suggestedFilename()).toBe("room-hisab-2026-12.csv");
});

test("mobile navigation and dialogs have no horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await setup(page);
  for (const name of ["Home", "Entries", "Room", "Hisab"]) {
    await page
      .locator(".mobile-nav")
      .getByRole("button", { name, exact: true })
      .click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page
    .locator(".mobile-nav")
    .getByRole("button", { name: "Home", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Add expense", exact: true })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("failed deletion keeps entry and confirmation open", async ({ page }) => {
  const api = await setup(page);
  await page
    .getByRole("button", { name: "Delete Fresh milk", exact: true })
    .click();
  api.fail();
  await confirmDelete(page);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Save nahi hua");
  expect(api.db.expenses.some((e) => e.id === 102)).toBe(true);
});

test("cached data remains visible when cloud is unavailable", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "room_hisab_snapshot_v2",
      JSON.stringify({
        expenses: [
          {
            id: 1,
            description: "Cached expense",
            amount: 50,
            paidBy: "Vikas",
            date: "2026-12-01",
            category: "other",
            type: "expense",
          },
        ],
        payments: [],
        configs: {},
        roster: ["Vikas", "Unus", "Chandr", "Namrata"].map((name) => ({
          name,
          joinedMonth: "2000-01",
          archivedAfter: null,
        })),
      }),
    ),
  );
  await setup(page, { offline: true });
  await expect(page.getByRole("alert")).toContainText("Cloud se connection", {
    timeout: 20000,
  });
  await expect(page.locator(".stat-value").first()).toHaveText("₹50");
  await expect(page.getByText("Cached expense", { exact: true })).toBeVisible();
});

test("archive preserves this month and restore includes future months", async ({
  page,
}) => {
  await setup(page);
  await navigate(page, "Members");
  const card = page.locator(".member-card").filter({
    has: page.getByRole("heading", { name: "Namrata", exact: true }),
  });
  await card.getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByRole("button", { name: "No, cancel" }).click();
  await expect(
    card.getByRole("button", { name: "Archive", exact: true }),
  ).toBeVisible();
  await card.getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByRole("button", { name: "Yes, archive" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await navigate(page, "Overview");
  await expect(page.locator(".stat-value").last()).toHaveText("04");
  await page.getByLabel("Select month").fill("2027-01");
  await expect(page.locator(".stat-value").last()).toHaveText("03");
  await navigate(page, "Members");
  await card.getByRole("button", { name: "Restore", exact: true }).click();
  await page.getByRole("button", { name: "Yes, restore" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await navigate(page, "Overview");
  await expect(page.locator(".stat-value").last()).toHaveText("04");
});

test("cached changes update an already open same-browser tab", async ({
  page,
  context,
}) => {
  await setup(page);
  const other = await context.newPage();
  await other.route("**/storage-test", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<html><body>Storage test</body></html>",
    }),
  );
  await other.goto("/storage-test");
  await other.evaluate(() => {
    const data = JSON.parse(localStorage.getItem("room_hisab_snapshot_v2"));
    data.expenses.push({
      id: 999,
      description: "Shared tab expense",
      amount: 30,
      paidBy: "Vikas",
      date: "2026-12-05",
      category: "other",
      type: "expense",
    });
    localStorage.setItem("room_hisab_snapshot_v2", JSON.stringify(data));
  });
  await expect(page.locator(".stat-value").first()).toHaveText("₹150");
  await other.close();
});

test("member balance view switches correctly, persists, and defaults payer to selected member", async ({
  page,
}) => {
  await setup(page);
  await expect(page.getByTestId("personal-receives")).toHaveText("₹70");
  await page.getByLabel("View member balance").selectOption("Unus");
  await expect(page.getByTestId("personal-owes")).toHaveText("₹10");
  await page.reload();
  await expect(page.getByLabel("View member balance")).toHaveValue("Unus");
  await page
    .getByRole("button", { name: "Add expense", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "Unus", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("member statement includes paid amount, share, net balance and direct entries", async ({
  page,
}) => {
  await setup(page);
  await navigate(page, "Members");
  await page
    .getByRole("button", { name: "Vikas ka statement", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Vikas ka statement" });
  await expect(dialog).toContainText("₹100");
  await expect(dialog).toContainText("₹30");
  await expect(dialog).toContainText("₹70");
  await expect(dialog).toContainText("Weekly groceries");
  await expect(dialog).not.toContainText("Fresh milk");
});

test("reports stay collapsed, room stay tab works and old records are reachable from empty month", async ({
  page,
}) => {
  await setup(page);
  await expect(
    page.getByRole("heading", { name: "Spending at a glance" }),
  ).toBeHidden();
  await page.locator(".insights > summary").click();
  await expect(
    page.getByRole("heading", { name: "Spending at a glance" }),
  ).toBeVisible();
  await page.getByLabel("Select month").fill("2027-01");
  await page
    .getByRole("button", { name: "Record dekhein", exact: true })
    .click();
  await expect(page.getByLabel("Select month")).toHaveValue("2026-12");
  await navigate(page, "Members");
  await page.getByRole("tab", { name: "Stay & split" }).click();
  await expect(
    page.getByLabel("Stay days for Vikas", { exact: true }),
  ).toBeVisible();
});

test("delete records who deleted it and shows it in Room › Deleted", async ({
  page,
}) => {
  const { db } = await setup(page);
  await page
    .getByRole("button", { name: "Delete Weekly groceries", exact: true })
    .click();
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page.getByRole("alert")).toHaveText("Choose your name first.");
  expect(db.expenses).toHaveLength(3);
  await confirmDelete(page, "Chandr");
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(db.deleted_records[0]).toMatchObject({
    table_name: "expenses",
    deleted_by: "Chandr",
  });

  // The name is remembered on this device for the next delete.
  await page
    .getByRole("button", { name: "Delete Fresh milk", exact: true })
    .click();
  await expect(page.getByLabel("Who is deleting?")).toHaveValue("Chandr");
  await page.getByRole("button", { name: "No, cancel" }).click();

  db.deleted_records.push({
    id: 99,
    table_name: "payments",
    record_id: "500",
    record: { id: 500, paid_by: "Unus", paid_to: "Vikas", amount: 50 },
    deleted_by: "unknown (outside app)",
    deleted_at: "2026-12-01T10:00:00Z",
  });
  await navigate(page, "Members");
  await page.getByRole("tab", { name: "Deleted" }).click();
  const list = page.locator(".deleted-list li");
  await expect(list).toHaveCount(2);
  await expect(list.first()).toContainText("Weekly groceries");
  await expect(list.first()).toContainText("Deleted by Chandr");
  await expect(list.nth(1)).toContainText("Unus → Vikas");
  await expect(list.nth(1)).toContainText("unknown (outside app)");
});

test("deleted view explains setup when the log table is missing", async ({
  page,
}) => {
  await setup(page, { noDeleteLog: true });
  await navigate(page, "Members");
  await page.getByRole("tab", { name: "Deleted" }).click();
  await expect(
    page.getByRole("heading", { name: "Delete log is not set up yet" }),
  ).toBeVisible();
  await page.locator(".sidebar").getByRole("button", { name: "Home" }).click();
  await page
    .getByRole("button", { name: "Delete Fresh milk", exact: true })
    .click();
  await confirmDelete(page, "Unus");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.locator(".stat-value").first()).toHaveText("₹100");
});
