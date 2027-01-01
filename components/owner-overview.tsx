import Link from "next/link";
import type { ownerOverview } from "../lib/owner-overview";
import { addCalendarDays } from "../lib/global/time";
import styles from "./owner-overview.module.css";
type Model = Awaited<ReturnType<typeof ownerOverview>>;
export function OwnerOverview({ model: m }: { model: Model }) {
  const {
    date,
    days,
    id,
    rows,
    category,
    operations: o,
    movements: v,
    sync,
    money,
  } = m;
  const href = (path: string) => "/app/" + path + "?property=" + id;
  const view = (day = date, length = days, room = category) =>
    href("dashboard") +
    "&date=" +
    day +
    "&days=" +
    length +
    "&category=" +
    room;
  const stats = m.calendar[0];
  const quick = (paths: string[]) =>
    paths
      .filter((p) => m.links.includes(p))
      .map((p) => (
        <Link key={p} href={href(p)}>
          {p === "property"
            ? "Property setup"
            : p === "channels"
              ? "Channels & integrations"
              : p.replace("-", " ")}
        </Link>
      ));
  const label = (d: string) =>
    new Date(d + "T00:00Z").toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });
  const kpis = [
    ["Total rooms", stats?.total],
    ["Booked", stats?.booked],
    ["Temporary holds", stats?.held],
    ["Blocked", stats?.blocked],
    ["Open for sale", stats?.open],
    ["Occupancy", stats?.occupancy == null ? "—" : stats.occupancy + "%"],
  ] as const;
  return (
    <section className={styles.board}>
      <form action="/app/dashboard" className={styles.tools}>
        <input type="hidden" name="property" value={id} />
        <input type="hidden" name="days" value={days} />
        <input type="hidden" name="category" value={category} />
        <input
          aria-label="Stay date"
          key={date}
          name="date"
          type="date"
          min="1900-01-01"
          max="9999-11-30"
          defaultValue={date}
          required
        />
        <button>View date</button>
        <Link href={view(m.business)}>Business date</Link>
        <div>
          {[7, 14, 30].map((n) => (
            <Link
              key={n}
              aria-current={days === n ? "page" : undefined}
              href={view(date, n)}
            >
              {n} days
            </Link>
          ))}
        </div>
      </form>
      {m.inventory && rows.length ? (
        <>
          <div className={styles.tabs}>
            {!m.shared && (
              <Link
                aria-current={!category ? "page" : undefined}
                href={view(date, days, "")}
              >
                All rooms
              </Link>
            )}
            {rows.map((r) => (
              <Link
                key={r.roomTypeId}
                aria-current={category === r.roomTypeId ? "page" : undefined}
                href={view(date, days, r.roomTypeId)}
              >
                {r.roomTypeName}
              </Link>
            ))}
          </div>
          {m.shared && (
            <small>
              Shared inventory · View each category separately to avoid counting
              the same unit twice.
            </small>
          )}
          <div className={styles.stats}>
            {kpis.map(([key, value]) => (
              <div key={key}>
                <span>{key}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          <article>
            <div className={styles.head}>
              <h2>Room calendar</h2>
              <span>
                <Link
                  aria-label="Previous period"
                  href={view(addCalendarDays(date, -days))}
                >
                  ‹
                </Link>{" "}
                {label(date)} – {label(addCalendarDays(date, days - 1))}{" "}
                <Link
                  aria-label="Next period"
                  href={view(addCalendarDays(date, days))}
                >
                  ›
                </Link>
              </span>
            </div>
            <div className={styles.scroll}>
              <table>
                <thead>
                  <tr>
                    <th>Stay date</th>
                    {m.calendar.map((_, i) => (
                      <th key={i}>
                        <Link href={view(addCalendarDays(date, i))}>
                          {label(addCalendarDays(date, i))}
                        </Link>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(
                    ["open", "booked", "held", "blocked", "occupancy"] as const
                  ).map((field, index) => (
                    <tr key={field}>
                      <th>
                        {
                          [
                            "Open for sale",
                            "Booked",
                            "Holds",
                            "Blocked",
                            "Occupancy",
                          ][index]
                        }
                      </th>
                      {m.calendar.map((day, i) => (
                        <td key={i}>
                          {field === "open" ? (
                            <b data-closed={!day?.open}>{day?.open}</b>
                          ) : field === "occupancy" ? (
                            day?.occupancy == null ? (
                              "—"
                            ) : (
                              day.occupancy + "%"
                            )
                          ) : (
                            day?.[field]
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <small>
              Occupancy = booked ÷ (total − blocked). A dash means no usable
              capacity. Allotments: {stats?.allotted} · Authorized extra units:{" "}
              {stats?.extra} on the selected date.
            </small>
          </article>
        </>
      ) : (
        <article>
          {m.inventory
            ? "No room categories configured. "
            : "Room data unavailable. "}{" "}
          {quick(["rooms", "property"])}
        </article>
      )}
      <nav>
        {quick([
          "reservations",
          "front-desk",
          "inventory",
          "rates",
          "housekeeping",
          "accounting",
          "reports",
        ])}
      </nav>
      <div className={styles.split}>
        <article>
          <h2>Property operations · {label(date)}</h2>
          {(
            [
              ["Arrivals due", v?.arrivals, "reservations"],
              ["Departures due", v?.departures, "front-desk"],
              ["In-house rooms now", v?.staying, "front-desk"],
              [
                "Housekeeping remaining",
                o && o.housekeepingTotalTasks - o.housekeepingCompletedTasks,
                "housekeeping",
              ],
              [
                "Maintenance unresolved",
                o && o.maintenanceTotalTickets - o.maintenanceResolvedTickets,
                "maintenance",
              ],
            ] as const
          ).map(([title, value, path]) => (
            <div className={styles.line} key={title}>
              {m.links.includes(path) ? (
                <Link href={href(path)}>{title}</Link>
              ) : (
                title
              )}
              <strong>{value ?? "Unavailable"}</strong>
            </div>
          ))}
        </article>
        <article>
          <h2>Channel sync · current</h2>
          {!sync
            ? "Unavailable"
            : !sync.routeCount
              ? "No channels configured. "
              : sync.routes.map((r) => (
                  <div className={styles.line} key={r.id}>
                    {r.channel_name} · {r.environment_mode}
                    <b>
                      {r.pending_count} queued ·{" "}
                      {r.last_success_at
                        ? "Last success " +
                          new Date(r.last_success_at).toLocaleDateString(
                            "en-GB",
                            { timeZone: "UTC" },
                          )
                        : "No successful sync"}
                    </b>
                  </div>
                ))}
          {sync?.alerts.map((a) => (
            <p key={a.routeId}>
              <Link href={href("channels")}>
                {a.channelId} · {a.reason} ›
              </Link>
            </p>
          ))}
          {stats?.open === 0 && (
            <p>
              <Link href={href("inventory")}>
                Sold out or unavailable · Review inventory ›
              </Link>
            </p>
          )}
          {!!o?.maintenanceEscalatedTickets && (
            <p>
              <Link href={href("maintenance")}>
                {o.maintenanceEscalatedTickets} escalated tickets ›
              </Link>
            </p>
          )}
          {!!v?.arrivals && (
            <p>
              <Link href={href("front-desk")}>
                Prepare {v.arrivals} arrivals ›
              </Link>
            </p>
          )}
          <p>{quick(["channels"])}</p>
        </article>
      </div>
      {!money && m.owner && (
        <article>Accounts unavailable. Confirm your property currency.</article>
      )}
      {money && (
        <article>
          <h2>Owner accounts · {money.currency}</h2>
          <div className={styles.money}>
            {[
              ["Guest receipts", "receipts"],
              ["Paid expenses", "expenses"],
              ["Open receivables now", "ar"],
              ["Cash ledger", "cash"],
              ["Bank ledger", "bank"],
            ].map(([name, key]) => (
              <div key={key}>
                {name}
                <strong>
                  {money[key] == null
                    ? "No entries"
                    : (Number(money[key]) / 10 ** money.scale).toLocaleString(
                        "en-IN",
                        {
                          minimumFractionDigits: money.scale,
                          maximumFractionDigits: money.scale,
                        },
                      )}
                </strong>
              </div>
            ))}
          </div>
          <small>
            Recorded guest inflows and vendor or petty cash payments for this
            date. Cash and bank show net ledger entries through the date,
            without external balance verification. Receivables cover the current
            city ledger.
          </small>
        </article>
      )}
      <nav>{quick(["property", "subscription", "channels"])}</nav>
    </section>
  );
}
