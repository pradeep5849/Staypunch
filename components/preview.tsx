"use client";

import { useState } from "react";
import styles from "./preview.module.css";

// Fictional, independent room pools. Each tuple is booked, held and blocked.
const pools = [
  {
    name: "Suites",
    total: 12,
    nights: [
      [8, 1, 1],
      [9, 0, 0],
      [10, 0, 0],
      [11, 0, 0],
      [12, 0, 0],
      [9, 1, 0],
      [7, 0, 1],
    ],
  },
  {
    name: "Cottages",
    total: 8,
    nights: [
      [6, 0, 0],
      [5, 1, 0],
      [6, 0, 1],
      [6, 1, 0],
      [8, 0, 0],
      [7, 0, 0],
      [5, 0, 0],
    ],
  },
];
const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export function Preview() {
  const [category, setCategory] = useState("All rooms");
  const rooms = pools.filter(
    (p) => category === "All rooms" || category === p.name,
  );
  const total = rooms.reduce((n, p) => n + p.total, 0);
  const week = days.map((_, i) => {
    const sum = (field: number) =>
      rooms.reduce((n, p) => n + p.nights[i][field], 0);
    const booked = sum(0),
      held = sum(1),
      blocked = sum(2);
    return [
      total - booked - held - blocked,
      booked,
      held,
      blocked,
      Math.round((100 * booked) / (total - blocked)) + "%",
    ];
  });
  return (
    <section aria-label="Example owner dashboard" className={styles.board}>
      <div className={styles.bar}>
        <strong>Fern Hill Retreat</strong>
        <span>7–13 June 2027</span>
      </div>
      <div className={styles.content}>
        <div className={styles.filters}>
          {["All rooms", ...pools.map((p) => p.name)].map((name) => (
            <button
              type="button"
              key={name}
              aria-pressed={category === name}
              onClick={() => setCategory(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <div className={styles.metrics} aria-live="polite">
          {[
            ["Total rooms", total],
            ["Booked", week[0][1]],
            ["Open for sale", week[0][0]],
            ["Occupancy", week[0][4]],
          ].map(([key, value]) => (
            <div key={key}>
              {key}
              <strong>{value}</strong>
            </div>
          ))}
        </div>
        <table>
          <caption>Room availability</caption>
          <thead>
            <tr>
              <th scope="col">June</th>
              {days.map((day, i) => (
                <th key={day} scope="col">
                  {day}
                  <br />
                  {7 + i}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {["Open for sale", "Booked", "Holds", "Blocked", "Occupancy"].map(
              (label, row) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  {week.map((night, i) => (
                    <td
                      key={days[i]}
                      className={
                        row === 0 && !night[0] ? styles.full : undefined
                      }
                    >
                      {night[row]}
                    </td>
                  ))}
                </tr>
              ),
            )}
          </tbody>
        </table>
        <small>
          Sample property · Monday totals · Occupancy excludes blocked rooms.
        </small>
      </div>
    </section>
  );
}
