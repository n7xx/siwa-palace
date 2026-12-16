// Database permission and booking-integrity checks against the owner's Supabase project.
// Uses temporary QA accounts (admin, staff and two guests on @siwapalace-qa.invalid) and removes every QA record it creates.
// Run: bun ./scripts/qa-permissions.ts /path/to/creds.json  (creds: {"password", "qa-admin", "qa-staff", "qa-guest", "qa-guest2"} user ids)
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env["SUPABASE_URL"]!;
const anonKey = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
const creds = JSON.parse(await Bun.file(process.argv[2] ?? "/tmp/qa/creds.json").text()) as Record<
  string,
  string
>;

const keyFetch =
  (key: string, bearer?: string): typeof fetch =>
  (input, init) => {
    const h = new Headers(init?.headers);
    if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`)
      h.delete("Authorization");
    if (bearer) h.set("Authorization", `Bearer ${bearer}`);
    h.set("apikey", key);
    return fetch(input, { ...init, headers: h });
  };
const client = (key: string, bearer?: string) =>
  createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: keyFetch(key, bearer) },
  });
const service = client(serviceKey);
const anon = client(anonKey);
async function as(name: string) {
  const { data, error } = await client(anonKey).auth.signInWithPassword({
    email: `${name}@siwapalace-qa.invalid`,
    password: creds["password"]!,
  });
  if (error) throw error;
  return client(anonKey, data.session.access_token);
}
const [admin, staff, guest] = await Promise.all([as("qa-admin"), as("qa-staff"), as("qa-guest")]);

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail && !ok ? ` — ${detail}` : ""}`);
}
const refused = (r: { error: unknown; data?: unknown }) =>
  !!r.error || (Array.isArray(r.data) && r.data.length === 0);

const today = new Date();
const day = (n: number) =>
  new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + n))
    .toISOString()
    .slice(0, 10);
const price = {
  currency: "EGP",
  nightly: [],
  subtotalMinor: 200000,
  taxPercent: 0,
  taxMinor: 0,
  feesMinor: 0,
  totalMinor: 200000,
  depositMinor: 0,
  balanceMinor: 200000,
};
const request = (over: Record<string, unknown> = {}) => ({
  client_request_id: crypto.randomUUID(),
  category_id: "qa-cat",
  rate_plan_id: "qa-rate",
  check_in: day(30),
  check_out: day(32),
  rooms: 1,
  adults: 2,
  children: 0,
  guest_name: "QA Guest",
  guest_email: "qa-guest@siwapalace-qa.invalid",
  price,
  ...over,
});

async function cleanup() {
  const res = await service.from("reservations").select("id").eq("category_id", "qa-cat");
  const ids = (res.data ?? []).map((r) => r.id);
  if (ids.length) {
    await service
      .from("payments")
      .delete()
      .in("reservation_id", ids)
      .not("original_payment_id", "is", null);
    await service.from("payments").delete().in("reservation_id", ids);
    await service.from("audit_events").delete().in("reservation_id", ids);
    await service.from("reservations").delete().in("id", ids);
  }
  await service.from("rate_plans").delete().eq("category_id", "qa-cat");
  await service.from("physical_rooms").delete().eq("category_id", "qa-cat");
  await service.from("room_categories").delete().eq("id", "qa-cat");
}

try {
  await cleanup();
  // ---- Admin configures inventory through RLS ----
  check(
    "admin creates room type",
    !(
      await admin
        .from("room_categories")
        .insert({ id: "qa-cat", name: { en: "QA room" }, max_occupancy: 2, active: true })
    ).error,
  );
  check(
    "admin creates rooms",
    !(
      await admin.from("physical_rooms").insert([
        { id: "qa-room-1", category_id: "qa-cat", label: "QA 1" },
        { id: "qa-room-2", category_id: "qa-cat", label: "QA 2" },
      ])
    ).error,
  );
  check(
    "admin creates rate",
    !(
      await admin.from("rate_plans").insert({
        id: "qa-rate",
        category_id: "qa-cat",
        name: { en: "QA rate" },
        nightly_rate_minor: 100000,
      })
    ).error,
  );
  check(
    "staff cannot create room types",
    refused(await staff.from("room_categories").insert({ id: "qa-staff-cat", name: {} }).select()),
  );
  check(
    "guest cannot change rates",
    refused(
      await guest.from("rate_plans").update({ nightly_rate_minor: 1 }).eq("id", "qa-rate").select(),
    ),
  );
  check(
    "visitor cannot create rooms",
    refused(
      await anon.from("physical_rooms").insert({ id: "qa-anon", category_id: "qa-cat" }).select(),
    ),
  );
  check(
    "visitor sees the active room type",
    ((await anon.from("room_categories").select("id").eq("id", "qa-cat")).data ?? []).length === 1,
  );

  // ---- Booking creation is server-only ----
  check(
    "visitor cannot call booking function directly",
    !!(await anon.rpc("create_public_reservation", { p: request() })).error,
  );
  check(
    "guest cannot call booking function directly",
    !!(await guest.rpc("create_public_reservation", { p: request() })).error,
  );
  const first = request();
  const a = await service.rpc("create_public_reservation", { p: first });
  const ref = a.data?.[0]?.out_reference as string;
  check(
    "server creates reservation",
    !a.error && /^SP-[A-Z0-9]{6}$/.test(ref ?? ""),
    a.error?.message,
  );
  const again = await service.rpc("create_public_reservation", { p: first });
  check(
    "duplicate submission returns the same booking",
    again.data?.[0]?.out_reference === ref && again.data?.[0]?.out_created === false,
  );
  check(
    "past dates rejected",
    (
      await service.rpc("create_public_reservation", {
        p: request({ check_in: day(-2), check_out: day(1) }),
      })
    ).error?.message.includes("invalid_dates") ?? false,
  );
  check(
    "too many guests rejected",
    (
      await service.rpc("create_public_reservation", { p: request({ adults: 3 }) })
    ).error?.message.includes("occupancy") ?? false,
  );
  check(
    "unknown room type rejected",
    (
      await service.rpc("create_public_reservation", { p: request({ category_id: "nope" }) })
    ).error?.message.includes("category_unavailable") ?? false,
  );
  const before = (
    (
      await service
        .from("reservations")
        .select("id")
        .eq("category_id", "qa-cat")
        .in("status", ["pending", "confirmed"])
    ).data ?? []
  ).length;
  check("exactly one room taken before the race", before === 1, String(before));
  // One room left for those dates: three simultaneous requests, exactly one wins.
  const race = await Promise.all(
    [0, 1, 2].map(() => service.rpc("create_public_reservation", { p: request() })),
  );
  check(
    "simultaneous requests cannot oversell",
    race.filter((r) => !r.error).length === 1 &&
      race.filter((r) => r.error?.message.includes("sold_out")).length === 2,
    race.map((r) => r.error?.message ?? "ok").join(" | "),
  );

  // ---- Visibility ----
  check(
    "visitor cannot read reservations",
    ((await anon.from("reservations").select("id")).data ?? []).length === 0,
  );
  check(
    "guest cannot read reservations",
    ((await guest.from("reservations").select("id")).data ?? []).length === 0,
  );
  const occ = await anon.rpc("public_occupancy");
  check(
    "visitor sees anonymous occupancy only",
    !occ.error && (occ.data ?? []).length > 0 && !("guest_email" in (occ.data?.[0] ?? {})),
  );
  const staffRead = await staff.from("reservations").select("*").eq("reference", ref).single();
  check(
    "staff reads reservations",
    !staffRead.error && staffRead.data?.guest_email === "qa-guest@siwapalace-qa.invalid",
  );
  const id = staffRead.data!.id as string;

  // ---- Staff operations and frozen fields ----
  check(
    "staff confirms booking",
    !(
      await staff
        .from("reservations")
        .update({ status: "confirmed", notes: "QA note" })
        .eq("id", id)
    ).error,
  );
  check(
    "invalid status jump rejected",
    (
      await staff.from("reservations").update({ status: "refunded" }).eq("id", id)
    ).error?.message.includes("invalid_status_transition") ?? false,
  );
  await staff
    .from("reservations")
    .update({ price: { ...price, totalMinor: 1 }, check_in: day(1) })
    .eq("id", id);
  const frozen = (
    await service.from("reservations").select("price, check_in").eq("id", id).single()
  ).data as { price: { totalMinor: number }; check_in: string };
  check(
    "price and dates stay frozen for staff edits",
    frozen.price.totalMinor === 200000 && frozen.check_in === day(30),
  );
  check(
    "guest cannot update reservations",
    refused(await guest.from("reservations").update({ status: "cancelled" }).eq("id", id).select()),
  );
  check(
    "staff assigns room",
    !(await staff.from("reservations").update({ room_id: "qa-room-1" }).eq("id", id)).error,
  );
  const otherRef = race.find((r) => !r.error)!.data![0]!.out_reference as string;
  const other = (await service.from("reservations").select("id").eq("reference", otherRef).single())
    .data!.id as string;
  check(
    "same room cannot be double-assigned",
    (
      await staff.from("reservations").update({ room_id: "qa-room-1" }).eq("id", other)
    ).error?.message.includes("reservations_no_double_room") ?? false,
  );
  check(
    "staff can only assign to staff members",
    (
      await staff.from("reservations").update({ assigned_to: creds["qa-guest"] }).eq("id", id)
    ).error?.message.includes("assignee_not_staff") ?? false,
  );
  check(
    "staff assigns responsible staff member",
    !(await staff.from("reservations").update({ assigned_to: creds["qa-staff"] }).eq("id", id))
      .error,
  );

  // ---- Payments ----
  const pay = {
    reservation_id: id,
    kind: "payment",
    amount_minor: 50000,
    currency: "EGP",
    status: "succeeded",
    method: "cash",
    base_amount_minor: 50000,
    exchange_rate: 1,
  };
  check(
    "staff cannot record payments",
    !!(await staff.from("payments").insert({ ...pay, id: "qa-pay-staff" })).error,
  );
  check(
    "guest cannot record payments",
    !!(await guest.from("payments").insert({ ...pay, id: "qa-pay-guest" })).error,
  );
  check(
    "admin records a cash payment",
    !(await admin.from("payments").insert({ ...pay, id: "qa-pay-1" })).error,
  );
  check(
    "nobody can fake an online payment",
    (
      await admin.from("payments").insert({ ...pay, id: "qa-pay-online", method: "online_gateway" })
    ).error?.message.includes("gateway_only") ?? false,
  );
  check(
    "recorded payments cannot be edited",
    (
      await admin.from("payments").update({ amount_minor: 1 }).eq("id", "qa-pay-1")
    ).error?.message.includes("payment_immutable") ?? false,
  );
  const refund = {
    reservation_id: id,
    kind: "refund",
    currency: "EGP",
    status: "refund_completed",
    method: "cash",
    exchange_rate: 1,
    original_payment_id: "qa-pay-1",
  };
  check(
    "refund larger than payment rejected",
    (
      await admin
        .from("payments")
        .insert({ ...refund, id: "qa-ref-1", amount_minor: 60000, base_amount_minor: 60000 })
    ).error?.message.includes("refund_exceeds_payment") ?? false,
  );
  check(
    "valid partial refund accepted",
    !(
      await admin
        .from("payments")
        .insert({ ...refund, id: "qa-ref-2", amount_minor: 20000, base_amount_minor: 20000 })
    ).error,
  );
  check(
    "staff can read payments",
    ((await staff.from("payments").select("id").eq("reservation_id", id)).data ?? []).length === 2,
  );
  check(
    "guest cannot read payments",
    ((await guest.from("payments").select("id")).data ?? []).length === 0,
  );
  const audit =
    (await staff.from("audit_events").select("action").eq("reservation_id", id)).data ?? [];
  check(
    "history records every change",
    [
      "reservation_created",
      "status_confirmed",
      "room_assigned",
      "staff_assigned",
      "notes_updated",
      "payment_succeeded",
      "refund_refund_completed",
    ].every((a) => audit.some((e) => e.action === a)),
    audit.map((e) => e.action).join(","),
  );
  check(
    "guest cannot read history",
    ((await guest.from("audit_events").select("id")).data ?? []).length === 0,
  );

  // ---- Guest cancellation (server function path) ----
  check(
    "wrong email cannot cancel",
    !!(
      await service.rpc("guest_cancel_reservation", {
        p_reference: otherRef,
        p_email: "someone@else.invalid",
      })
    ).error,
  );
  check(
    "guest cancels flexible future booking",
    !(
      await service.rpc("guest_cancel_reservation", {
        p_reference: otherRef,
        p_email: "qa-guest@siwapalace-qa.invalid",
      })
    ).error,
  );
  check(
    "visitor cannot call cancellation directly",
    !!(
      await anon.rpc("guest_cancel_reservation", {
        p_reference: otherRef,
        p_email: "qa-guest@siwapalace-qa.invalid",
      })
    ).error,
  );

  // ---- Profiles and roles ----
  const profiles = (await guest.from("profiles").select("id")).data ?? [];
  check(
    "guest reads only own profile",
    profiles.length === 1 && profiles[0]!.id === creds["qa-guest"],
  );
  check(
    "guest updates own profile",
    !(
      await guest
        .from("profiles")
        .update({ phone: "+20 100 000 0000" })
        .eq("id", creds["qa-guest"]!)
    ).error,
  );
  check(
    "guest cannot change own email column",
    !!(await guest.from("profiles").update({ email: "x@y.invalid" }).eq("id", creds["qa-guest"]!))
      .error,
  );
  check(
    "guest cannot edit another profile",
    refused(
      await guest
        .from("profiles")
        .update({ full_name: "hacked" })
        .eq("id", creds["qa-guest2"]!)
        .select(),
    ),
  );
  check(
    "guest cannot grant themselves admin",
    !!(await guest.from("user_roles").insert({ user_id: creds["qa-guest"]!, role: "admin" })).error,
  );
  check(
    "staff cannot grant roles",
    !!(await staff.from("user_roles").insert({ user_id: creds["qa-guest"]!, role: "staff" })).error,
  );
  check(
    "staff cannot invite",
    !!(
      await staff
        .from("staff_invitations")
        .insert({ email: "x@siwapalace-qa.invalid", role: "admin" })
    ).error,
  );
  check(
    "admin invitation grants role to verified existing user",
    !(
      await admin
        .from("staff_invitations")
        .insert({ email: "qa-guest2@siwapalace-qa.invalid", role: "staff" })
    ).error &&
      (
        (await service.from("user_roles").select("id").eq("user_id", creds["qa-guest2"]!)).data ??
        []
      ).length === 1,
  );
  await service.from("user_roles").delete().eq("user_id", creds["qa-guest2"]!);
  await service.from("staff_invitations").delete().eq("email", "qa-guest2@siwapalace-qa.invalid");
  const admins = (await service.from("user_roles").select("id").eq("role", "admin")).data ?? [];
  if (admins.length === 1) {
    const mine = (
      await admin
        .from("user_roles")
        .select("id")
        .eq("user_id", creds["qa-admin"]!)
        .eq("role", "admin")
        .single()
    ).data!;
    check(
      "last admin cannot be removed",
      (await admin.from("user_roles").delete().eq("id", mine.id)).error?.message.includes(
        "last_admin",
      ) ?? false,
    );
  }
  check(
    "visitor cannot read draft content",
    ((await anon.from("site_content").select("id").neq("status", "published")).data ?? [])
      .length === 0,
  );
  check(
    "staff cannot publish content",
    refused(
      await staff
        .from("site_content")
        .update({ status: "published" })
        .neq("status", "published")
        .select(),
    ),
  );
  check(
    "rate limiter is server-only",
    !!(await anon.rpc("consume_rate_limit", { p_bucket: "x", p_limit: 1, p_window_seconds: 60 }))
      .error,
  );
} finally {
  await cleanup();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
}
