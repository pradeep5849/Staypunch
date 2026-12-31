"use client";
import { useState } from "react";
export type CalendarChange = {
  target: string;
  from: string;
  to: string;
  [field: string]: string | number | boolean;
};
export function ChannelCalendar({
  rooms,
  rates,
  busy,
  save,
}: {
  rooms: { id: string; room_type_name: string }[];
  rates: { id: string; rate_plan_code: string; currency_code: string }[];
  busy: boolean;
  save: (changes: CalendarChange[], stock: boolean) => void;
}) {
  const [stock, setStock] = useState(false),
    [count, setCount] = useState(1);
  return (
    <details>
      <summary>Bulk edit channel calendar</summary>
      <p className="small">
        Enter inclusive dates. Blank fields keep their current values. Room
        allotments cannot increase physical availability.
      </p>
      <label className="field">
        Edit
        <select
          value={Number(stock)}
          onChange={(e) => {
            setCount(1);
            setStock(e.target.value === "1");
          }}
        >
          <option value="0">Prices and restrictions</option>
          <option value="1">Room allotments</option>
        </select>
      </label>
      <form
        key={String(stock)}
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const rows = Array.from({ length: count }, (_, i) => {
            const read = (name: string) => String(data.get(name + i) ?? "");
            const row: CalendarChange = {
              target: read("target"),
              from: read("from"),
              to: read("to") || read("from"),
            };
            for (const field of ["rate", "minimum", "maximum", "units"])
              if (read(field))
                row[field] = Math.round(
                  Number(read(field)) * (field === "rate" ? 100 : 1),
                );
            for (const field of ["stop", "cta", "ctd"])
              if (read(field)) row[field] = read(field) === "yes";
            return row;
          });
          save(rows, stock);
        }}
      >
        {Array.from({ length: count }, (_, i) => (
          <fieldset className="field-grid" key={i}>
            <legend>Change {i + 1}</legend>
            <label className="field">
              {stock ? "Room" : "Rate plan"}
              <select name={"target" + i} required>
                {stock
                  ? rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.room_type_name}
                      </option>
                    ))
                  : rates.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.rate_plan_code} · {r.currency_code}
                      </option>
                    ))}
              </select>
            </label>
            <label className="field">
              From
              <input type="date" required name={"from" + i} />
            </label>
            <label className="field">
              Through
              <input type="date" name={"to" + i} />
            </label>
            {stock ? (
              <label className="field">
                Rooms available
                <input required type="number" min="0" name={"units" + i} />
              </label>
            ) : (
              <>
                <label className="field">
                  Price
                  <input type="number" step=".01" min=".01" name={"rate" + i} />
                </label>
                <label className="field">
                  Arrival minimum
                  <input type="number" min="1" max="365" name={"minimum" + i} />
                </label>
                <label className="field">
                  Maximum stay
                  <input type="number" min="1" max="365" name={"maximum" + i} />
                </label>
                {Object.entries({
                  stop: "Stop sell",
                  cta: "Closed to arrival",
                  ctd: "Closed to departure",
                }).map(([key, title]) => (
                  <label key={key} className="field">
                    {title}
                    <select name={key + i}>
                      <option value="">Unchanged</option>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  </label>
                ))}
              </>
            )}
          </fieldset>
        ))}
        <div className="inline-actions">
          <button
            type="button"
            className="button outline"
            disabled={busy || count >= 32}
            onClick={() => setCount(count + 1)}
          >
            Add change
          </button>
          {count > 1 && (
            <button
              type="button"
              className="button outline"
              onClick={() => setCount(count - 1)}
            >
              Remove last
            </button>
          )}
          <button type="submit" disabled={busy} className="button">
            Save channel changes
          </button>
        </div>
      </form>
    </details>
  );
}
