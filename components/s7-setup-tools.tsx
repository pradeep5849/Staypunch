"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatMinorCurrency } from "../lib/global/currency";

type Msg = { text: string; err: boolean } | null;

async function postJson(endpoint: string, payload: Record<string, unknown>) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, json };
}

/* -------------------------------------------------------------------------- */
/* 1. Property Photos, Policies, Brands, Floors & Multi-Property Portfolio    */
/* -------------------------------------------------------------------------- */

export function S7PropertyManagementTools({
  property,
  organizationId,
  role,
  writable,
  roomTypes,
  images,
  brands,
  buildings,
  floors,
  timezones,
  currencies,
  propertyTypes,
}: {
  property: {
    id: string;
    name: string;
    type: string;
    email: string;
    phone: string;
    address: string;
    policies: Record<string, unknown>;
  };
  organizationId: string;
  role: string;
  writable: boolean;
  roomTypes: Array<{ id: string; name: string }>;
  images: Array<{
    id: string;
    room_type_id: string | null;
    url: string;
    alt_text: string;
    is_primary: boolean;
    sort_order: number;
  }>;
  brands: Array<{
    id: string;
    name: string;
    code: string | null;
    default_locale: string;
  }>;
  buildings: Array<{ id: string; name: string; code: string }>;
  floors: Array<{
    id: string;
    building_id: string;
    building_name?: string;
    label: string;
    level_number: number;
  }>;
  timezones: string[];
  currencies: string[];
  propertyTypes: string[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  // Photos state
  const [imgUrl, setImgUrl] = useState("");
  const [imgAlt, setImgAlt] = useState("");
  const [imgRoomTypeId, setImgRoomTypeId] = useState("");
  const [imgPrimary, setImgPrimary] = useState(false);
  const [imgMsg, setImgMsg] = useState<Msg>(null);

  // Policies state
  const pol = property.policies ?? {};
  const [freeCancelHours, setFreeCancelHours] = useState(
    String(pol.freeCancellationHours ?? 48),
  );
  const [advanceDepositPct, setAdvanceDepositPct] = useState(
    String(pol.advanceDepositPercent ?? 25),
  );
  const [cancellationText, setCancellationText] = useState(
    String(
      pol.cancellationSummary ??
        "Free cancellation up to 48 hours prior to local check-in time. One night charge applies thereafter.",
    ),
  );
  const [childPolicy, setChildPolicy] = useState(
    String(
      pol.childPolicy ??
        "Children of all ages are welcome. Infant and child pricing follows configured room category age bands.",
    ),
  );
  const [petPolicy, setPetPolicy] = useState(
    String(pol.petPolicy ?? "not_allowed"),
  );
  const [smokingPolicy, setSmokingPolicy] = useState(
    String(pol.smokingPolicy ?? "non_smoking"),
  );
  const [houseRules, setHouseRules] = useState(
    String(
      pol.houseRules ?? "Government-issued photo ID required at check-in.",
    ),
  );
  const [specifiedPremisesFy, setSpecifiedPremisesFy] = useState(
    Boolean(pol.specifiedPremisesFy ?? false),
  );
  const [annualTurnoverMinor, setAnnualTurnoverMinor] = useState(
    String(pol.aggregateAnnualTurnoverMinor ?? 0),
  );
  const [dpdpGrievanceEmail, setDpdpGrievanceEmail] = useState(
    String(pol.dpdpGrievanceContactEmail ?? ""),
  );
  const [polMsg, setPolMsg] = useState<Msg>(null);

  // Brand & Floor state
  const [brandName, setBrandName] = useState("");
  const [brandCode, setBrandCode] = useState("");
  const [brandMsg, setBrandMsg] = useState<Msg>(null);
  const [floorBuildingId, setFloorBuildingId] = useState(
    buildings[0]?.id ?? "",
  );
  const [floorLabel, setFloorLabel] = useState("");
  const [floorLevel, setFloorLevel] = useState("1");
  const [floorMsg, setFloorMsg] = useState<Msg>(null);

  // Add another property state
  const [newPropName, setNewPropName] = useState("");
  const [newPropType, setNewPropType] = useState("hotel");
  const [newPropCountry, setNewPropCountry] = useState("");
  const [newPropCity, setNewPropCity] = useState("");
  const [newPropTz, setNewPropTz] = useState("");
  const [newPropCurrency, setNewPropCurrency] = useState("");
  const [newPropLocale, setNewPropLocale] = useState("en");
  const [newPropMsg, setNewPropMsg] = useState<Msg>(null);

  async function addPhoto(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setImgMsg(null);
    const { ok, json } = await postJson("/api/workspace/images", {
      propertyId: property.id,
      roomTypeId: imgRoomTypeId || null,
      url: imgUrl.trim(),
      altText: imgAlt.trim(),
      isPrimary: imgPrimary,
    });
    setImgMsg({
      text: ok
        ? "Property photo added."
        : (json.error ?? "Failed to add photo."),
      err: !ok,
    });
    if (ok) {
      setImgUrl("");
      setImgAlt("");
      setImgPrimary(false);
      router.refresh();
    }
    setBusy(false);
  }

  async function deletePhoto(imageId: string) {
    setBusy(true);
    setImgMsg(null);
    const { ok, json } = await postJson("/api/workspace/images-delete", {
      propertyId: property.id,
      imageId,
    });
    setImgMsg({
      text: ok ? "Photo removed." : (json.error ?? "Unable to remove photo."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  async function savePolicies(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setPolMsg(null);
    const { ok, json } = await postJson("/api/workspace/property", {
      propertyId: property.id,
      name: property.name,
      type: property.type,
      email: property.email,
      phone: property.phone,
      address: property.address,
      policies: {
        freeCancellationHours: Number(freeCancelHours) || 0,
        advanceDepositPercent: Math.min(
          100,
          Math.max(0, Number(advanceDepositPct) || 0),
        ),
        cancellationSummary: cancellationText.trim(),
        childPolicy: childPolicy.trim(),
        petPolicy,
        smokingPolicy,
        houseRules: houseRules.trim(),
        specifiedPremisesFy,
        aggregateAnnualTurnoverMinor: Math.max(
          0,
          Math.round(Number(annualTurnoverMinor) || 0),
        ),
        dpdpGrievanceContactEmail: dpdpGrievanceEmail.trim(),
      },
    });
    setPolMsg({
      text: ok
        ? "Property policies saved and synced to Booking Engine."
        : (json.error ?? "Failed to save policies."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  async function addBrand(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setBrandMsg(null);
    const { ok, json } = await postJson("/api/workspace/brands", {
      organizationId,
      name: brandName.trim(),
      code: brandCode.trim() || undefined,
    });
    setBrandMsg({
      text: ok ? "Brand created." : (json.error ?? "Failed to create brand."),
      err: !ok,
    });
    if (ok) {
      setBrandName("");
      setBrandCode("");
      router.refresh();
    }
    setBusy(false);
  }

  async function addFloor(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFloorMsg(null);
    const { ok, json } = await postJson("/api/workspace/floors", {
      propertyId: property.id,
      buildingId: floorBuildingId || buildings[0]?.id,
      label: floorLabel.trim(),
      levelNumber: Number(floorLevel) || 0,
    });
    setFloorMsg({
      text: ok ? "Floor added." : (json.error ?? "Failed to add floor."),
      err: !ok,
    });
    if (ok) {
      setFloorLabel("");
      router.refresh();
    }
    setBusy(false);
  }

  async function createProperty(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNewPropMsg(null);
    const { ok, json } = await postJson("/api/workspace/properties-create", {
      propertyId: property.id,
      name: newPropName.trim(),
      type: newPropType,
      countryCode: newPropCountry.trim()
        ? newPropCountry.trim().toUpperCase()
        : undefined,
      city: newPropCity.trim(),
      timezone: newPropTz.trim() || undefined,
      currencyCode: newPropCurrency.trim()
        ? newPropCurrency.trim().toUpperCase()
        : undefined,
      locale: newPropLocale.trim() || "en",
    });
    setNewPropMsg({
      text: ok
        ? `Property "${json.record?.name ?? newPropName}" created in your organization portfolio.`
        : (json.error ?? "Failed to create additional property."),
      err: !ok,
    });
    if (ok) {
      setNewPropName("");
      setNewPropCity("");
      router.refresh();
    }
    setBusy(false);
  }

  const roomNameById = new Map(roomTypes.map((r) => [r.id, r.name]));

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="dashboard-grid">
        <section className="panel">
          <h2>Property photos gallery</h2>
          {images.length === 0 ? (
            <p className="muted small">
              No property or room photos uploaded yet. Add photo URLs to display
              in the Booking Engine.
            </p>
          ) : (
            <div
              className="table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Property photos list"
            >
              <table>
                <thead>
                  <tr>
                    <th>Photo</th>
                    <th>Scope</th>
                    <th>Caption</th>
                    {writable && <th>Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {images.map((im) => (
                    <tr key={im.id}>
                      <td>
                        <a
                          href={im.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-link"
                        >
                          {im.is_primary ? "★ Primary" : "View image"}
                        </a>
                      </td>
                      <td>
                        {im.room_type_id
                          ? (roomNameById.get(im.room_type_id) ?? "Room")
                          : "Property"}
                      </td>
                      <td>{im.alt_text || "—"}</td>
                      {writable && (
                        <td>
                          <button
                            type="button"
                            className="button outline small-button"
                            disabled={busy}
                            onClick={() => deletePhoto(im.id)}
                          >
                            Remove
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {writable && (
            <form
              onSubmit={addPhoto}
              className="form"
              style={{ marginTop: 14 }}
            >
              <label>
                Photo URL (https://...)
                <input
                  type="url"
                  required
                  value={imgUrl}
                  onChange={(e) => setImgUrl(e.target.value)}
                  placeholder="https://images.example.com/resort-exterior.jpg"
                />
              </label>
              <div className="two">
                <label>
                  Alt text / caption
                  <input
                    value={imgAlt}
                    onChange={(e) => setImgAlt(e.target.value)}
                    placeholder="Poolside view at sunset"
                  />
                </label>
                <label>
                  Attach to room category (optional)
                  <select
                    value={imgRoomTypeId}
                    onChange={(e) => setImgRoomTypeId(e.target.value)}
                  >
                    <option value="">Property-wide photo</option>
                    {roomTypes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  type="checkbox"
                  checked={imgPrimary}
                  onChange={(e) => setImgPrimary(e.target.checked)}
                  style={{ width: "auto" }}
                />
                <span>Set as primary cover photo</span>
              </label>
              <button type="submit" disabled={busy}>
                Add photo
              </button>
              {imgMsg && (
                <p
                  className={imgMsg.err ? "error" : "success"}
                  role={imgMsg.err ? "alert" : "status"}
                >
                  {imgMsg.text}
                </p>
              )}
            </form>
          )}
        </section>

        <section className="panel">
          <h2>Property policies &amp; booking rules</h2>
          <p className="small muted">
            Shown to guests during Booking Engine checkout and printed on
            confirmations.
          </p>
          <form onSubmit={savePolicies} className="form">
            <div className="two">
              <label>
                Free cancellation window (hours)
                <input
                  type="number"
                  min={0}
                  max={720}
                  disabled={!writable}
                  value={freeCancelHours}
                  onChange={(e) => setFreeCancelHours(e.target.value)}
                />
              </label>
              <label>
                Advance deposit required (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  disabled={!writable}
                  value={advanceDepositPct}
                  onChange={(e) => setAdvanceDepositPct(e.target.value)}
                />
              </label>
            </div>
            <label>
              Cancellation policy summary
              <textarea
                rows={2}
                disabled={!writable}
                value={cancellationText}
                onChange={(e) => setCancellationText(e.target.value)}
              />
            </label>
            <label>
              Child &amp; extra-bed policy
              <textarea
                rows={2}
                disabled={!writable}
                value={childPolicy}
                onChange={(e) => setChildPolicy(e.target.value)}
              />
            </label>
            <div className="two">
              <label>
                Pet policy
                <select
                  disabled={!writable}
                  value={petPolicy}
                  onChange={(e) => setPetPolicy(e.target.value)}
                >
                  <option value="not_allowed">Pets not allowed</option>
                  <option value="allowed_with_fee">
                    Pets allowed (charges may apply)
                  </option>
                  <option value="allowed_free">Pets welcome free</option>
                </select>
              </label>
              <label>
                Smoking policy
                <select
                  disabled={!writable}
                  value={smokingPolicy}
                  onChange={(e) => setSmokingPolicy(e.target.value)}
                >
                  <option value="non_smoking">100% Non-smoking property</option>
                  <option value="designated_areas">
                    Designated outdoor smoking areas
                  </option>
                </select>
              </label>
            </div>
            <label>
              House rules &amp; ID requirements
              <textarea
                rows={2}
                disabled={!writable}
                value={houseRules}
                onChange={(e) => setHouseRules(e.target.value)}
              />
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                disabled={!writable}
                checked={specifiedPremisesFy}
                onChange={(e) => setSpecifiedPremisesFy(e.target.checked)}
              />
              <span>
                India GST Specified Premises FY (hotel had any unit &gt;₹7,500
                in prior FY or opted in — applies 18% restaurant GST with ITC)
              </span>
            </label>
            <div className="two">
              <label>
                Aggregate annual turnover (minor units, e.g. 5000000000 = ₹5 Cr
                e-invoicing threshold)
                <input
                  type="number"
                  min={0}
                  disabled={!writable}
                  value={annualTurnoverMinor}
                  onChange={(e) => setAnnualTurnoverMinor(e.target.value)}
                />
              </label>
              <label>
                DPDP Grievance Officer contact email
                <input
                  type="email"
                  disabled={!writable}
                  value={dpdpGrievanceEmail}
                  onChange={(e) => setDpdpGrievanceEmail(e.target.value)}
                  placeholder="privacy@yourhotel.com"
                />
              </label>
            </div>
            {writable && (
              <button type="submit" disabled={busy}>
                Save property policies
              </button>
            )}
            {polMsg && (
              <p
                className={polMsg.err ? "error" : "success"}
                role={polMsg.err ? "alert" : "status"}
              >
                {polMsg.text}
              </p>
            )}
          </form>
        </section>
      </div>

      <div className="dashboard-grid">
        <section className="panel">
          <h2>Organization brands &amp; building floors</h2>
          {brands.length > 0 && (
            <p className="small muted">
              Brands:{" "}
              {brands
                .map((b) => `${b.name}${b.code ? ` (${b.code})` : ""}`)
                .join(" · ")}
            </p>
          )}
          {writable && role === "owner" && (
            <form onSubmit={addBrand} className="form">
              <div className="two">
                <label>
                  Brand name
                  <input
                    required
                    value={brandName}
                    onChange={(e) => setBrandName(e.target.value)}
                    placeholder="Alpine Collection"
                  />
                </label>
                <label>
                  Brand code
                  <input
                    value={brandCode}
                    onChange={(e) => setBrandCode(e.target.value)}
                    placeholder="ALP"
                  />
                </label>
              </div>
              <button type="submit" className="button outline" disabled={busy}>
                Add organization brand
              </button>
              {brandMsg && (
                <p
                  className={brandMsg.err ? "error" : "success"}
                  role={brandMsg.err ? "alert" : "status"}
                >
                  {brandMsg.text}
                </p>
              )}
            </form>
          )}
          <hr />
          {floors.length > 0 ? (
            <div
              className="table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Building floors"
            >
              <table>
                <thead>
                  <tr>
                    <th>Building</th>
                    <th>Floor</th>
                    <th>Level</th>
                  </tr>
                </thead>
                <tbody>
                  {floors.map((f) => (
                    <tr key={f.id}>
                      <td>{f.building_name ?? "Building"}</td>
                      <td>{f.label}</td>
                      <td>{f.level_number}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted small">No floors configured yet.</p>
          )}
          {writable && buildings.length > 0 && (
            <form
              onSubmit={addFloor}
              className="form"
              style={{ marginTop: 12 }}
            >
              <div className="two">
                <label>
                  Building
                  <select
                    value={floorBuildingId || buildings[0].id}
                    onChange={(e) => setFloorBuildingId(e.target.value)}
                  >
                    {buildings.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Floor label
                  <input
                    required
                    value={floorLabel}
                    onChange={(e) => setFloorLabel(e.target.value)}
                    placeholder="Floor 2"
                  />
                </label>
              </div>
              <label>
                Level number
                <input
                  type="number"
                  value={floorLevel}
                  onChange={(e) => setFloorLevel(e.target.value)}
                />
              </label>
              <button type="submit" className="button outline" disabled={busy}>
                Add floor
              </button>
              {floorMsg && (
                <p
                  className={floorMsg.err ? "error" : "success"}
                  role={floorMsg.err ? "alert" : "status"}
                >
                  {floorMsg.text}
                </p>
              )}
            </form>
          )}
        </section>

        {role === "owner" && (
          <section className="panel">
            <h2>Multi-property portfolio — Add another property</h2>
            <p className="small muted">
              Add another hotel, resort, villa, or homestay under your
              organization with its own independent country, IANA timezone, and
              ISO 4217 currency.
            </p>
            <form onSubmit={createProperty} className="form">
              <div className="two">
                <label>
                  New property name
                  <input
                    required
                    value={newPropName}
                    onChange={(e) => setNewPropName(e.target.value)}
                    placeholder="Kyoto Garden Ryokan"
                  />
                </label>
                <label>
                  Property type
                  <select
                    value={newPropType}
                    onChange={(e) => setNewPropType(e.target.value)}
                  >
                    {propertyTypes.map((pt) => (
                      <option key={pt} value={pt}>
                        {pt.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="two">
                <label>
                  Portfolio country code
                  <input
                    maxLength={2}
                    value={newPropCountry}
                    onChange={(e) =>
                      setNewPropCountry(e.target.value.toUpperCase())
                    }
                    placeholder="IN, US, JP, GB, CH"
                  />
                </label>
                <label>
                  Portfolio city
                  <input
                    value={newPropCity}
                    onChange={(e) => setNewPropCity(e.target.value)}
                    placeholder="City"
                  />
                </label>
              </div>
              <div className="two">
                <label>
                  Portfolio timezone
                  <input
                    list="s7-add-prop-tz"
                    value={newPropTz}
                    onChange={(e) => setNewPropTz(e.target.value)}
                    placeholder="Asia/Kolkata, Europe/Zurich"
                  />
                  <datalist id="s7-add-prop-tz">
                    {timezones.map((tz) => (
                      <option key={tz} value={tz} />
                    ))}
                  </datalist>
                </label>
                <label>
                  Portfolio currency
                  <input
                    list="s7-add-prop-curr"
                    maxLength={3}
                    value={newPropCurrency}
                    onChange={(e) =>
                      setNewPropCurrency(e.target.value.toUpperCase())
                    }
                    placeholder="INR, USD, EUR, JPY"
                  />
                  <datalist id="s7-add-prop-curr">
                    {currencies.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </label>
              </div>
              <label>
                Portfolio locale
                <input
                  value={newPropLocale}
                  onChange={(e) => setNewPropLocale(e.target.value)}
                  placeholder="en-IN, en-US, ja-JP"
                />
              </label>
              <button type="submit" disabled={busy}>
                Create additional property
              </button>
              {newPropMsg && (
                <p
                  className={newPropMsg.err ? "error" : "success"}
                  role={newPropMsg.err ? "alert" : "status"}
                >
                  {newPropMsg.text}
                </p>
              )}
            </form>
          </section>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. Rooms Occupancy, Age Bands, Category Editor & Shared Inventory Links    */
/* -------------------------------------------------------------------------- */

export function S7RoomsManagementTools({
  propertyId,
  writable,
  rooms,
  units,
  unitLinks,
  categoryKinds,
  inventoryModes,
}: {
  propertyId: string;
  writable: boolean;
  rooms: Array<{
    id: string;
    name: string;
    code: string | null;
    category_kind: string;
    inventory_mode: string;
    capacity: number;
    units: number;
    base_occupancy: number;
    max_adults: number;
    max_children: number;
    max_infants: number;
    max_extra_beds: number;
    age_band_override: { infantMaxAge?: number; childMaxAge?: number } | null;
    is_accessible: boolean;
  }>;
  units: Array<{
    id: string;
    unit_code: string;
    name: string;
    room_type_name: string;
  }>;
  unitLinks: Array<{
    id: string;
    parent_unit_id: string;
    child_unit_id: string;
    link_type: string;
  }>;
  categoryKinds: string[];
  inventoryModes: string[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  // Create/Edit room category state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [categoryKind, setCategoryKind] = useState("room");
  const [inventoryMode, setInventoryMode] = useState("physical");
  const [capacity, setCapacity] = useState("5");
  const [unitCount, setUnitCount] = useState("4");
  const [baseOccupancy, setBaseOccupancy] = useState("2");
  const [maxAdults, setMaxAdults] = useState("5");
  const [maxChildren, setMaxChildren] = useState("2");
  const [maxInfants, setMaxInfants] = useState("1");
  const [maxExtraBeds, setMaxExtraBeds] = useState("2");
  const [infantMaxAge, setInfantMaxAge] = useState("2");
  const [childMaxAge, setChildMaxAge] = useState("12");
  const [isAccessible, setIsAccessible] = useState(false);
  const [roomMsg, setRoomMsg] = useState<Msg>(null);

  // Unit links state
  const [parentUnitId, setParentUnitId] = useState(units[0]?.id ?? "");
  const [childUnitId, setChildUnitId] = useState(
    units[1]?.id ?? units[0]?.id ?? "",
  );
  const [linkType, setLinkType] = useState("exclusive_parent");
  const [linkMsg, setLinkMsg] = useState<Msg>(null);

  function loadForEdit(r: (typeof rooms)[number]) {
    setEditingId(r.id);
    setName(r.name);
    setCode(r.code ?? "");
    setCategoryKind(r.category_kind ?? "room");
    setInventoryMode(r.inventory_mode ?? "pooled");
    setCapacity(String(r.capacity ?? 2));
    setUnitCount(String(r.units ?? 1));
    setBaseOccupancy(String(r.base_occupancy ?? 2));
    setMaxAdults(String(r.max_adults ?? r.capacity ?? 2));
    setMaxChildren(String(r.max_children ?? 0));
    setMaxInfants(String(r.max_infants ?? 0));
    setMaxExtraBeds(String(r.max_extra_beds ?? 0));
    setInfantMaxAge(String(r.age_band_override?.infantMaxAge ?? 2));
    setChildMaxAge(String(r.age_band_override?.childMaxAge ?? 12));
    setIsAccessible(Boolean(r.is_accessible));
    setRoomMsg(null);
  }

  function resetForm() {
    setEditingId(null);
    setName("");
    setCode("");
    setCategoryKind("room");
    setInventoryMode("physical");
    setCapacity("5");
    setUnitCount("4");
    setBaseOccupancy("2");
    setMaxAdults("5");
    setMaxChildren("2");
    setMaxInfants("1");
    setMaxExtraBeds("2");
    setInfantMaxAge("2");
    setChildMaxAge("12");
    setIsAccessible(false);
  }

  async function submitCategory(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setRoomMsg(null);
    const payload: Record<string, unknown> = {
      propertyId,
      name: name.trim(),
      code: code.trim() || undefined,
      categoryKind,
      inventoryMode,
      capacity: Number(capacity),
      units: Number(unitCount),
      baseOccupancy: Number(baseOccupancy),
      maxAdults: Number(maxAdults),
      maxChildren: Number(maxChildren),
      maxInfants: Number(maxInfants),
      maxExtraBeds: Number(maxExtraBeds),
      ageBandOverride: {
        infantMaxAge: Number(infantMaxAge),
        childMaxAge: Number(childMaxAge),
      },
      isAccessible,
    };
    const endpoint = editingId
      ? "/api/workspace/rooms-update"
      : "/api/workspace/rooms";
    if (editingId) payload.roomTypeId = editingId;

    const { ok, json } = await postJson(endpoint, payload);
    setRoomMsg({
      text: ok
        ? editingId
          ? "Room category updated."
          : "Room category created with occupancy and age-band configuration."
        : (json.error ?? "Failed to save room category."),
      err: !ok,
    });
    if (ok) {
      resetForm();
      router.refresh();
    }
    setBusy(false);
  }

  async function addUnitLink(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setLinkMsg(null);
    const { ok, json } = await postJson("/api/workspace/unit-links", {
      propertyId,
      parentUnitId: parentUnitId || units[0]?.id,
      childUnitId: childUnitId || units[1]?.id,
      linkType,
    });
    setLinkMsg({
      text: ok
        ? "Shared inventory exclusivity link created."
        : (json.error ?? "Unable to link units."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  async function removeLink(linkId: string) {
    setBusy(true);
    setLinkMsg(null);
    const { ok, json } = await postJson("/api/workspace/unit-links-delete", {
      propertyId,
      linkId,
    });
    setLinkMsg({
      text: ok ? "Link removed." : (json.error ?? "Unable to remove link."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  const unitLabelById = new Map(
    units.map((u) => [
      u.id,
      `${u.unit_code} (${u.name} · ${u.room_type_name})`,
    ]),
  );

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="dashboard-grid">
        <section className="panel">
          <h2>Accommodation categories &amp; occupancy limits</h2>
          {rooms.length ? (
            <div
              className="table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Accommodation category occupancy details"
            >
              <table>
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>Kind / Mode</th>
                    <th>Occupancy (Base / Max A / C / I / EB)</th>
                    <th>Age Bands</th>
                    <th>Units</th>
                    {writable && <th>Edit</th>}
                  </tr>
                </thead>
                <tbody>
                  {rooms.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.name}</strong>
                        {r.code ? ` (${r.code})` : ""}
                      </td>
                      <td>
                        {String(r.category_kind ?? "room").replaceAll("_", " ")}{" "}
                        · {String(r.inventory_mode ?? "pooled")}
                      </td>
                      <td>
                        Base {r.base_occupancy ?? 2} · Cap {r.capacity} ·{" "}
                        {r.max_adults ?? r.capacity}A/{r.max_children ?? 0}C/
                        {r.max_infants ?? 0}I · {r.max_extra_beds ?? 0} EB
                      </td>
                      <td>
                        Infant ≤{r.age_band_override?.infantMaxAge ?? 2} · Child
                        ≤{r.age_band_override?.childMaxAge ?? 12}
                      </td>
                      <td>{r.units}</td>
                      {writable && (
                        <td>
                          <button
                            type="button"
                            className="button outline small-button"
                            onClick={() => loadForEdit(r)}
                          >
                            Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted small">
              No room categories configured yet. Add one with explicit occupancy
              limits and age bands.
            </p>
          )}
        </section>

        {writable && (
          <section className="panel">
            <h2>
              {editingId
                ? "Edit room category & occupancy"
                : "Add room category with occupancy & age bands"}
            </h2>
            <form onSubmit={submitCategory} className="form">
              <div className="two">
                <label>
                  Room category name
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Family Pool Villa"
                  />
                </label>
                <label>
                  Short code (optional)
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="FPV"
                  />
                </label>
              </div>
              <div className="two">
                <label>
                  Accommodation kind
                  <select
                    value={categoryKind}
                    onChange={(e) => setCategoryKind(e.target.value)}
                  >
                    {categoryKinds.map((k) => (
                      <option key={k} value={k}>
                        {k.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Inventory mode
                  <select
                    value={inventoryMode}
                    onChange={(e) => setInventoryMode(e.target.value)}
                  >
                    {inventoryModes.map((m) => (
                      <option key={m} value={m}>
                        {m.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="two">
                <label>
                  Total guest capacity
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    value={capacity}
                    onChange={(e) => setCapacity(e.target.value)}
                  />
                </label>
                <label>
                  Number of units
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={unitCount}
                    onChange={(e) => setUnitCount(e.target.value)}
                  />
                </label>
              </div>
              <div className="two">
                <label>
                  Base occupancy (included in room rate)
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    value={baseOccupancy}
                    onChange={(e) => setBaseOccupancy(e.target.value)}
                  />
                </label>
                <label>
                  Max adults
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    value={maxAdults}
                    onChange={(e) => setMaxAdults(e.target.value)}
                  />
                </label>
              </div>
              <div className="two">
                <label>
                  Max children
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    value={maxChildren}
                    onChange={(e) => setMaxChildren(e.target.value)}
                  />
                </label>
                <label>
                  Max infants / Max extra beds
                  <div className="two">
                    <input
                      type="number"
                      min={0}
                      max={500}
                      aria-label="Max infants"
                      value={maxInfants}
                      onChange={(e) => setMaxInfants(e.target.value)}
                    />
                    <input
                      type="number"
                      min={0}
                      max={50}
                      aria-label="Max extra beds"
                      value={maxExtraBeds}
                      onChange={(e) => setMaxExtraBeds(e.target.value)}
                    />
                  </div>
                </label>
              </div>
              <div className="two">
                <label>
                  Infant max age (years)
                  <input
                    type="number"
                    min={0}
                    max={17}
                    value={infantMaxAge}
                    onChange={(e) => setInfantMaxAge(e.target.value)}
                  />
                </label>
                <label>
                  Child max age (years)
                  <input
                    type="number"
                    min={1}
                    max={25}
                    value={childMaxAge}
                    onChange={(e) => setChildMaxAge(e.target.value)}
                  />
                </label>
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  type="checkbox"
                  checked={isAccessible}
                  onChange={(e) => setIsAccessible(e.target.checked)}
                  style={{ width: "auto" }}
                />
                <span>Wheelchair-accessible accommodation</span>
              </label>
              <div className="two">
                <button type="submit" disabled={busy}>
                  {editingId ? "Update room category" : "Add room category"}
                </button>
                {editingId && (
                  <button
                    type="button"
                    className="button outline"
                    onClick={resetForm}
                  >
                    Cancel edit
                  </button>
                )}
              </div>
              {roomMsg && (
                <p
                  className={roomMsg.err ? "error" : "success"}
                  role={roomMsg.err ? "alert" : "status"}
                >
                  {roomMsg.text}
                </p>
              )}
            </form>
          </section>
        )}
      </div>

      <section className="panel">
        <h2>Shared inventory &amp; whole-property exclusivity links</h2>
        <p className="small muted">
          Link an Entire Villa/Property unit to individual rooms, dorm rooms to
          beds, or connecting suites so booking either automatically prevents
          double-booking across direct &amp; OTA channels.
        </p>
        {unitLinks.length ? (
          <div
            className="table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Shared inventory unit links"
          >
            <table>
              <thead>
                <tr>
                  <th>Parent / Whole Unit</th>
                  <th>Relationship</th>
                  <th>Child / Component Unit</th>
                  {writable && <th>Action</th>}
                </tr>
              </thead>
              <tbody>
                {unitLinks.map((lk) => (
                  <tr key={lk.id}>
                    <td>
                      {unitLabelById.get(lk.parent_unit_id) ??
                        lk.parent_unit_id}
                    </td>
                    <td>{lk.link_type.replaceAll("_", " ")}</td>
                    <td>
                      {unitLabelById.get(lk.child_unit_id) ?? lk.child_unit_id}
                    </td>
                    {writable && (
                      <td>
                        <button
                          type="button"
                          className="button outline small-button"
                          disabled={busy}
                          onClick={() => removeLink(lk.id)}
                        >
                          Unlink
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted small">No shared inventory links defined yet.</p>
        )}
        {writable && units.length >= 2 && (
          <form
            onSubmit={addUnitLink}
            className="form"
            style={{ marginTop: 14 }}
          >
            <div className="two">
              <label>
                Parent / entire unit
                <select
                  value={parentUnitId || units[0].id}
                  onChange={(e) => setParentUnitId(e.target.value)}
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.unit_code} — {u.name} ({u.room_type_name})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Child / component unit
                <select
                  value={childUnitId || units[1].id}
                  onChange={(e) => setChildUnitId(e.target.value)}
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.unit_code} — {u.name} ({u.room_type_name})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Exclusivity link type
              <select
                value={linkType}
                onChange={(e) => setLinkType(e.target.value)}
              >
                <option value="exclusive_parent">
                  Exclusive parent (whole villa / entire property blocks rooms)
                </option>
                <option value="dorm_bed_in_room">
                  Dorm bed inside dorm room
                </option>
                <option value="combination">
                  Combination suite (composite of units)
                </option>
                <option value="connecting">Connecting rooms</option>
                <option value="space_subdivision">
                  Bookable space subdivision
                </option>
              </select>
            </label>
            <button type="submit" disabled={busy}>
              Create exclusivity link
            </button>
            {linkMsg && (
              <p
                className={linkMsg.err ? "error" : "success"}
                role={linkMsg.err ? "alert" : "status"}
              >
                {linkMsg.text}
              </p>
            )}
          </form>
        )}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. Interactive 14-Day Availability Grid, Capacity, Releases & Overbooking  */
/* -------------------------------------------------------------------------- */

type GridRow = {
  roomTypeId: string;
  roomTypeName: string;
  days: Array<{
    stayDate: string;
    totalCapacity: number;
    blockedCount: number;
    heldCount: number;
    committedCount: number;
    sellableAvailable: number;
  }>;
};

export function S7InventoryCalendarTools({
  propertyId,
  role,
  writable,
  initialStartDate,
  rooms,
  blocks,
  overbookingEnabled,
}: {
  propertyId: string;
  role: string;
  writable: boolean;
  initialStartDate: string;
  rooms: Array<{ id: string; name: string; units: number }>;
  blocks: Array<{
    id: string;
    room_type_name: string;
    block_type: string;
    start_iso: string;
    end_iso: string;
    quantity: number;
    status: string;
  }>;
  overbookingEnabled: boolean;
}) {
  const router = useRouter();
  const [startDate, setStartDate] = useState(initialStartDate);
  const [grid, setGrid] = useState<GridRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  // Set capacity form
  const [capRoomId, setCapRoomId] = useState(rooms[0]?.id ?? "");
  const [capStart, setCapStart] = useState(initialStartDate);
  const [capEnd, setCapEnd] = useState(initialStartDate);
  const [capTotal, setCapTotal] = useState(String(rooms[0]?.units ?? 5));
  const [capMsg, setCapMsg] = useState<Msg>(null);

  // Overbooking auth form
  const [obRoomId, setObRoomId] = useState(rooms[0]?.id ?? "");
  const [obDate, setObDate] = useState(initialStartDate);
  const [obExtra, setObExtra] = useState("1");
  const [obReason, setObReason] = useState("");
  const [obMsg, setObMsg] = useState<Msg>(null);
  const [actionMsg, setActionMsg] = useState<Msg>(null);

  async function fetchGridRows(fromDate: string): Promise<GridRow[] | null> {
    if (!rooms.length) return [];
    const qs = new URLSearchParams({
      propertyId,
      startDate: fromDate,
      days: "14",
    });
    const res = await fetch(`/api/workspace/inventory-grid?${qs.toString()}`);
    const json = await res.json();
    return res.ok && Array.isArray(json.rows) ? (json.rows as GridRow[]) : null;
  }

  async function loadGrid(fromDate: string) {
    setLoading(true);
    try {
      const rows = await fetchGridRows(fromDate);
      if (rows) setGrid(rows);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    const qs = new URLSearchParams({
      propertyId,
      startDate,
      days: "14",
    });
    if (rooms.length === 0) return;
    fetch(`/api/workspace/inventory-grid?${qs.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json && Array.isArray(json.rows)) {
          setGrid(json.rows as GridRow[]);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [propertyId, startDate, rooms.length]);

  function shiftDays(delta: number) {
    const dt = new Date(`${startDate}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + delta);
    setStartDate(dt.toISOString().slice(0, 10));
  }

  async function submitCapacity(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setCapMsg(null);
    const { ok, json } = await postJson("/api/workspace/inventory-capacity", {
      propertyId,
      roomTypeId: capRoomId || rooms[0]?.id,
      startDate: capStart,
      endDate: capEnd,
      totalCapacity: Number(capTotal),
    });
    setCapMsg({
      text: ok
        ? "Date-range capacity updated."
        : (json.error ?? "Failed to update capacity."),
      err: !ok,
    });
    if (ok) {
      await loadGrid(startDate);
      router.refresh();
    }
    setBusy(false);
  }

  async function releaseBlock(blockId: string) {
    setBusy(true);
    setActionMsg(null);
    const { ok, json } = await postJson(
      "/api/workspace/inventory-blocks-release",
      { propertyId, blockId },
    );
    setActionMsg({
      text: ok
        ? "Inventory block released."
        : (json.error ?? "Unable to release block."),
      err: !ok,
    });
    if (ok) {
      await loadGrid(startDate);
      router.refresh();
    }
    setBusy(false);
  }

  async function releaseDueAllotments() {
    setBusy(true);
    setActionMsg(null);
    const { ok, json } = await postJson(
      "/api/workspace/inventory-allotments-release",
      { propertyId },
    );
    setActionMsg({
      text: ok
        ? `Released ${json.record?.releasedCount ?? 0} due allotment(s).`
        : (json.error ?? "Unable to release allotments."),
      err: !ok,
    });
    if (ok) {
      await loadGrid(startDate);
      router.refresh();
    }
    setBusy(false);
  }

  async function submitOverbooking(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setObMsg(null);
    const { ok, json } = await postJson(
      "/api/workspace/inventory-overbooking",
      {
        propertyId,
        roomTypeId: obRoomId || rooms[0]?.id,
        stayDate: obDate,
        extraUnits: Number(obExtra),
        reason: obReason.trim(),
      },
    );
    setObMsg({
      text: ok
        ? "Owner overbooking authorization recorded."
        : (json.error ?? "Unable to authorize overbooking."),
      err: !ok,
    });
    if (ok) {
      setObReason("");
      await loadGrid(startDate);
      router.refresh();
    }
    setBusy(false);
  }

  const dates = grid[0]?.days.map((d) => d.stayDate) ?? [];

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <section className="panel">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 8,
            marginBottom: 12,
          }}
        >
          <div>
            <h2>14-Day Availability &amp; Capacity Calendar</h2>
            <p className="small muted">
              Cell format: <strong>Sellable / Total</strong> (B=Blocked, H=Held,
              C=Committed). Shared-inventory links automatically cap sellable
              counts.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button
              type="button"
              className="button outline small-button"
              onClick={() => shiftDays(-14)}
            >
              ← Prev 14d
            </button>
            <input
              type="date"
              aria-label="Calendar start date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              style={{ width: "auto" }}
            />
            <button
              type="button"
              className="button outline small-button"
              onClick={() => shiftDays(14)}
            >
              Next 14d →
            </button>
          </div>
        </div>
        {loading ? (
          <p className="small muted">Loading availability calendar…</p>
        ) : grid.length === 0 ? (
          <p className="small muted">
            Add room categories to inspect the live 14-day availability grid.
          </p>
        ) : (
          <div
            className="table-wrap"
            tabIndex={0}
            role="region"
            aria-label="14-day availability matrix"
          >
            <table>
              <thead>
                <tr>
                  <th>Category</th>
                  {dates.map((dt) => (
                    <th key={dt}>{dt.slice(5)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.map((row) => (
                  <tr key={row.roomTypeId}>
                    <td>
                      <strong>{row.roomTypeName}</strong>
                    </td>
                    {row.days.map((d) => (
                      <td
                        key={d.stayDate}
                        title={`Total ${d.totalCapacity} | Blocked ${d.blockedCount} | Held ${d.heldCount} | Committed ${d.committedCount}`}
                      >
                        <strong>
                          {d.sellableAvailable}/{d.totalCapacity}
                        </strong>
                        {(d.blockedCount > 0 ||
                          d.heldCount > 0 ||
                          d.committedCount > 0) && (
                          <div className="small muted">
                            {d.committedCount > 0
                              ? `C${d.committedCount} `
                              : ""}
                            {d.heldCount > 0 ? `H${d.heldCount} ` : ""}
                            {d.blockedCount > 0 ? `B${d.blockedCount}` : ""}
                          </div>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {writable && rooms.length > 0 && (
        <div className="dashboard-grid">
          <section className="panel">
            <h2>Bulk update date-range capacity</h2>
            <form onSubmit={submitCapacity} className="form">
              <label>
                Room category
                <select
                  value={capRoomId || rooms[0].id}
                  onChange={(e) => setCapRoomId(e.target.value)}
                >
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="two">
                <label>
                  Start date
                  <input
                    type="date"
                    required
                    value={capStart}
                    onChange={(e) => setCapStart(e.target.value)}
                  />
                </label>
                <label>
                  End date
                  <input
                    type="date"
                    required
                    value={capEnd}
                    onChange={(e) => setCapEnd(e.target.value)}
                  />
                </label>
              </div>
              <label>
                Total sellable capacity
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={capTotal}
                  onChange={(e) => setCapTotal(e.target.value)}
                />
              </label>
              <button type="submit" disabled={busy}>
                Update capacity
              </button>
              {capMsg && (
                <p
                  className={capMsg.err ? "error" : "success"}
                  role={capMsg.err ? "alert" : "status"}
                >
                  {capMsg.text}
                </p>
              )}
            </form>
          </section>

          <section className="panel">
            <h2>Release blocks, allotments &amp; overbooking</h2>
            {blocks.filter((b) => b.status === "active").length > 0 && (
              <div style={{ marginBottom: 12 }}>
                <p className="small muted">Active blocks:</p>
                {blocks
                  .filter((b) => b.status === "active")
                  .slice(0, 6)
                  .map((b) => (
                    <div
                      key={b.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        marginBottom: 6,
                      }}
                    >
                      <span className="small">
                        {b.room_type_name} · {b.block_type} · {b.start_iso}→
                        {b.end_iso} ({b.quantity})
                      </span>
                      <button
                        type="button"
                        className="button outline small-button"
                        disabled={busy}
                        onClick={() => releaseBlock(b.id)}
                      >
                        Release block
                      </button>
                    </div>
                  ))}
              </div>
            )}
            <button
              type="button"
              className="button outline"
              disabled={busy}
              onClick={releaseDueAllotments}
            >
              Release due allotments past cutoff
            </button>
            {actionMsg && (
              <p
                className={actionMsg.err ? "error" : "success"}
                role={actionMsg.err ? "alert" : "status"}
              >
                {actionMsg.text}
              </p>
            )}
            {role === "owner" && (
              <>
                <hr />
                <h3>Owner overbooking authorization</h3>
                <p className="small muted">
                  Default is strict zero overbooking. Status:{" "}
                  <strong>
                    {overbookingEnabled
                      ? "Enabled on property"
                      : "Disabled (enable in Property settings first)"}
                  </strong>
                </p>
                <form onSubmit={submitOverbooking} className="form">
                  <div className="two">
                    <label>
                      Room category
                      <select
                        value={obRoomId || rooms[0].id}
                        onChange={(e) => setObRoomId(e.target.value)}
                      >
                        {rooms.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Stay date
                      <input
                        type="date"
                        required
                        value={obDate}
                        onChange={(e) => setObDate(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="two">
                    <label>
                      Extra authorized units
                      <input
                        type="number"
                        min={0}
                        max={500}
                        value={obExtra}
                        onChange={(e) => setObExtra(e.target.value)}
                      />
                    </label>
                    <label>
                      Audit reason
                      <input
                        required
                        value={obReason}
                        onChange={(e) => setObReason(e.target.value)}
                        placeholder="Expected 10% historical no-show"
                      />
                    </label>
                  </div>
                  <button
                    type="submit"
                    className="button outline"
                    disabled={busy}
                  >
                    Authorize overbooking
                  </button>
                  {obMsg && (
                    <p
                      className={obMsg.err ? "error" : "success"}
                      role={obMsg.err ? "alert" : "status"}
                    >
                      {obMsg.text}
                    </p>
                  )}
                </form>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. Complete Rates, Occupancy Matrix (1-6+), Rules, Restrictions, Packages  */
/* -------------------------------------------------------------------------- */

export function S7RatesPricingTools({
  propertyId,
  currencyCode,
  locale,
  role,
  writable,
  rooms,
  ratePlans,
  rateRules,
  restrictions,
  packages,
  overrides,
}: {
  propertyId: string;
  currencyCode: string | null;
  locale: string;
  role: string;
  writable: boolean;
  rooms: Array<{ id: string; name: string }>;
  ratePlans: Array<{
    id: string;
    room_type_id: string;
    room_type_name: string;
    code: string;
    name: string;
    currency_code: string;
    meal_plan: string;
    channel_scope: string;
    pricing_mode: string;
    pricing_basis?: string;
    occupancy_guest_basis?: string;
    base_rate_minor: string | number;
    extra_adult_fee_minor: string | number;
    child_fee_minor: string | number;
    infant_fee_minor: string | number;
    extra_bed_fee_minor: string | number;
    occupancy_pricing?: Record<string, number | string>;
    age_band_fees?: Array<{ minAge: number; maxAge: number; feeMinor: number }>;
  }>;
  rateRules: Array<{
    id: string;
    rate_plan_id: string;
    rule_type: string;
    name: string;
    start_iso: string;
    end_iso: string;
    adjustment_mode: string;
    adjustment_value: string | number;
  }>;
  restrictions: Array<{
    id: string;
    room_type_id: string;
    start_iso: string;
    end_iso: string;
    min_stay: number | null;
    max_stay: number | null;
    closed_to_arrival: boolean;
    closed_to_departure: boolean;
    stop_sell: boolean;
  }>;
  packages: Array<{
    id: string;
    rate_plan_id: string;
    code: string;
    name: string;
    start_iso: string;
    end_iso: string;
  }>;
  overrides: Array<{
    id: string;
    rate_plan_code: string;
    stay_iso: string;
    override_rate_minor: string | number;
    status: string;
    reason: string;
  }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  // Rate Plan form state (Create + Edit)
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [rpRoomId, setRpRoomId] = useState(rooms[0]?.id ?? "");
  const [rpCode, setRpCode] = useState("");
  const [rpName, setRpName] = useState("");
  const [rpChannel, setRpChannel] = useState("all");
  const [rpMealPlan, setRpMealPlan] = useState("room_only");
  const [rpPricingMode, setRpPricingMode] = useState("tax_exclusive");
  const [rpPricingBasis, setRpPricingBasis] = useState("per_room");
  const [rpGuestBasis, setRpGuestBasis] = useState("adults_only");
  const [rpParentId, setRpParentId] = useState("");
  const [rpDerivedType, setRpDerivedType] = useState("percent_bps");
  const [rpDerivedVal, setRpDerivedVal] = useState("1500");
  const [rpBaseRate, setRpBaseRate] = useState("500000");
  const [rpExtraAdult, setRpExtraAdult] = useState("150000");
  const [rpChildFee, setRpChildFee] = useState("75000");
  const [rpInfantFee, setRpInfantFee] = useState("0");
  const [rpExtraBed, setRpExtraBed] = useState("100000");
  const [occ1, setOcc1] = useState("");
  const [occ2, setOcc2] = useState("");
  const [occ3, setOcc3] = useState("");
  const [occ4, setOcc4] = useState("");
  const [occ5, setOcc5] = useState("");
  const [occ6, setOcc6] = useState("");
  const [band0to5, setBand0to5] = useState("0");
  const [band6to12, setBand6to12] = useState("75000");
  const [rpMsg, setRpMsg] = useState<Msg>(null);

  // Rate Rules state
  const [rulePlanId, setRulePlanId] = useState(ratePlans[0]?.id ?? "");
  const [ruleType, setRuleType] = useState("weekend");
  const [ruleName, setRuleName] = useState("");
  const [ruleStart, setRuleStart] = useState("2026-12-01");
  const [ruleEnd, setRuleEnd] = useState("2027-03-31");
  const [ruleDays, setRuleDays] = useState("5,6");
  const [ruleAdjMode, setRuleAdjMode] = useState("percent_bps");
  const [ruleAdjVal, setRuleAdjVal] = useState("2000");
  const [ruleMsg, setRuleMsg] = useState<Msg>(null);

  // Copy rules state
  const [copySourceId, setCopySourceId] = useState(ratePlans[0]?.id ?? "");
  const [copyTargetId, setCopyTargetId] = useState(
    ratePlans[1]?.id ?? ratePlans[0]?.id ?? "",
  );
  const [copyDelta, setCopyDelta] = useState("0");
  const [copyMsg, setCopyMsg] = useState<Msg>(null);

  // Restrictions state
  const [resRoomId, setResRoomId] = useState(rooms[0]?.id ?? "");
  const [resPlanId, setResPlanId] = useState("");
  const [resStart, setResStart] = useState("2026-12-24");
  const [resEnd, setResEnd] = useState("2027-01-03");
  const [resMinStay, setResMinStay] = useState("2");
  const [resMaxStay, setResMaxStay] = useState("");
  const [resCta, setResCta] = useState(false);
  const [resCtd, setResCtd] = useState(false);
  const [resStopSell, setResStopSell] = useState(false);
  const [resMsg, setResMsg] = useState<Msg>(null);

  // Packages state
  const [pkgPlanId, setPkgPlanId] = useState(ratePlans[0]?.id ?? "");
  const [pkgCode, setPkgCode] = useState("");
  const [pkgName, setPkgName] = useState("");
  const [pkgStart, setPkgStart] = useState("2026-12-01");
  const [pkgEnd, setPkgEnd] = useState("2027-12-31");
  const [pkgCompType, setPkgCompType] = useState("meal");
  const [pkgCompName, setPkgCompName] = useState("Buffet Breakfast & Dinner");
  const [pkgCompBasis, setPkgCompBasis] = useState("per_person_per_night");
  const [pkgCompAmount, setPkgCompAmount] = useState("120000");
  const [pkgMsg, setPkgMsg] = useState<Msg>(null);

  // Overrides state
  const [ovPlanId, setOvPlanId] = useState(ratePlans[0]?.id ?? "");
  const [ovDate, setOvDate] = useState("2026-12-31");
  const [ovRate, setOvRate] = useState("950000");
  const [ovReason, setOvReason] = useState("");
  const [ovMsg, setOvMsg] = useState<Msg>(null);

  // Upgraded Quote Simulator state
  const [qRoomId, setQRoomId] = useState(rooms[0]?.id ?? "");
  const [qPlanId, setQPlanId] = useState(ratePlans[0]?.id ?? "");
  const [qPkgId, setQPkgId] = useState("");
  const [qCheckIn, setQCheckIn] = useState("2026-12-20");
  const [qCheckOut, setQCheckOut] = useState("2026-12-22");
  const [qAdults, setQAdults] = useState("2");
  const [qChildAges, setQChildAges] = useState("");
  const [qInfants, setQInfants] = useState("0");
  const [qExtraBeds, setQExtraBeds] = useState("0");
  const [qRooms, setQRooms] = useState("1");
  const [qErr, setQErr] = useState("");
  const [qResult, setQResult] = useState<{
    eligible: boolean;
    denialReasons: string[];
    currencyCode: string;
    nights: number;
    subtotalNetMinor: string;
    totalTaxMinor: string;
    grandTotalMinor: string;
    quoteFingerprint: string;
    nightlyBreakdown: Array<{
      stayDate: string;
      appliedSource: string;
      roomRateMinor: string;
      guestFeesMinor: string;
      packageTaxableMinor: string;
      taxExclusiveMinor: string;
      taxInclusiveMinor: string;
      nightTotalMinor: string;
    }>;
  } | null>(null);

  function loadPlanForEdit(rp: (typeof ratePlans)[number]) {
    setEditingPlanId(rp.id);
    setRpRoomId(rp.room_type_id);
    setRpCode(rp.code);
    setRpName(rp.name);
    setRpChannel(rp.channel_scope);
    setRpMealPlan(rp.meal_plan);
    setRpPricingMode(rp.pricing_mode);
    setRpPricingBasis(rp.pricing_basis ?? "per_room");
    setRpGuestBasis(rp.occupancy_guest_basis ?? "adults_only");
    setRpBaseRate(String(rp.base_rate_minor));
    setRpExtraAdult(String(rp.extra_adult_fee_minor ?? 0));
    setRpChildFee(String(rp.child_fee_minor ?? 0));
    setRpInfantFee(String(rp.infant_fee_minor ?? 0));
    setRpExtraBed(String(rp.extra_bed_fee_minor ?? 0));
    const occ = rp.occupancy_pricing ?? {};
    setOcc1(occ["1"] !== undefined ? String(occ["1"]) : "");
    setOcc2(occ["2"] !== undefined ? String(occ["2"]) : "");
    setOcc3(occ["3"] !== undefined ? String(occ["3"]) : "");
    setOcc4(occ["4"] !== undefined ? String(occ["4"]) : "");
    setOcc5(occ["5"] !== undefined ? String(occ["5"]) : "");
    setOcc6(occ["6"] !== undefined ? String(occ["6"]) : "");
    setRpMsg(null);
  }

  async function saveRatePlan(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setRpMsg(null);
    const occupancyPricing: Record<string, number> = {};
    for (const [k, v] of [
      ["1", occ1],
      ["2", occ2],
      ["3", occ3],
      ["4", occ4],
      ["5", occ5],
      ["6", occ6],
    ] as const) {
      if (v.trim() !== "") occupancyPricing[k] = Number(v);
    }
    const ageBandFees: Array<{
      minAge: number;
      maxAge: number;
      feeMinor: number;
    }> = [];
    if (band0to5.trim() !== "") {
      ageBandFees.push({ minAge: 0, maxAge: 5, feeMinor: Number(band0to5) });
    }
    if (band6to12.trim() !== "") {
      ageBandFees.push({ minAge: 6, maxAge: 12, feeMinor: Number(band6to12) });
    }

    const payload: Record<string, unknown> = {
      propertyId,
      roomTypeId: rpRoomId || rooms[0]?.id,
      code: rpCode.trim(),
      name: rpName.trim(),
      channelScope: rpChannel,
      mealPlan: rpMealPlan,
      pricingMode: rpPricingMode,
      pricingBasis: rpPricingBasis,
      occupancyGuestBasis: rpGuestBasis,
      baseRateMinor: Number(rpBaseRate),
      extraAdultFeeMinor: Number(rpExtraAdult) || 0,
      childFeeMinor: Number(rpChildFee) || 0,
      infantFeeMinor: Number(rpInfantFee) || 0,
      extraBedFeeMinor: Number(rpExtraBed) || 0,
      occupancyPricing,
      ageBandFees,
    };
    if (!editingPlanId && rpParentId) {
      payload.parentRatePlanId = rpParentId;
      payload.derivedAdjustmentType = rpDerivedType;
      payload.derivedAdjustmentValue = Number(rpDerivedVal) || 0;
    }
    if (editingPlanId) payload.ratePlanId = editingPlanId;

    const endpoint = editingPlanId
      ? "/api/workspace/rate-plans-update"
      : "/api/workspace/rate-plans";
    const { ok, json } = await postJson(endpoint, payload);
    setRpMsg({
      text: ok
        ? editingPlanId
          ? "Rate plan updated (version bumped; stale quotes invalidated)."
          : "Rate plan created with full occupancy matrix and pricing basis."
        : (json.error ?? "Failed to save rate plan."),
      err: !ok,
    });
    if (ok) {
      setEditingPlanId(null);
      setRpCode("");
      setRpName("");
      router.refresh();
    }
    setBusy(false);
  }

  async function saveRateRule(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setRuleMsg(null);
    const daysOfWeek = ruleDays
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
    const { ok, json } = await postJson("/api/workspace/rate-rules", {
      propertyId,
      ratePlanId: rulePlanId || ratePlans[0]?.id,
      ruleType,
      name: ruleName.trim(),
      startDate: ruleStart,
      endDate: ruleEnd,
      daysOfWeek: daysOfWeek.length ? daysOfWeek : [0, 1, 2, 3, 4, 5, 6],
      adjustmentMode: ruleAdjMode,
      adjustmentValue: Number(ruleAdjVal),
    });
    setRuleMsg({
      text: ok
        ? "Rate rule saved."
        : (json.error ?? "Failed to create rate rule."),
      err: !ok,
    });
    if (ok) {
      setRuleName("");
      router.refresh();
    }
    setBusy(false);
  }

  async function runCopyRules(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setCopyMsg(null);
    const { ok, json } = await postJson("/api/workspace/rate-rules-copy", {
      propertyId,
      sourceRatePlanId: copySourceId || ratePlans[0]?.id,
      targetRatePlanId: copyTargetId || ratePlans[1]?.id,
      deltaMinor: Number(copyDelta) || 0,
    });
    setCopyMsg({
      text: ok
        ? `Copied ${json.record?.copied ?? 0} rate rule(s).`
        : (json.error ?? "Failed to copy rules."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  async function saveRestriction(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setResMsg(null);
    const { ok, json } = await postJson("/api/workspace/rate-restrictions", {
      propertyId,
      roomTypeId: resRoomId || rooms[0]?.id,
      ratePlanId: resPlanId || null,
      startDate: resStart,
      endDate: resEnd,
      minStay: resMinStay ? Number(resMinStay) : null,
      maxStay: resMaxStay ? Number(resMaxStay) : null,
      closedToArrival: resCta,
      closedToDeparture: resCtd,
      stopSell: resStopSell,
    });
    setResMsg({
      text: ok
        ? "Rate restriction saved."
        : (json.error ?? "Failed to save restriction."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  async function savePackage(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setPkgMsg(null);
    const { ok, json } = await postJson("/api/workspace/packages", {
      propertyId,
      ratePlanId: pkgPlanId || ratePlans[0]?.id,
      code: pkgCode.trim(),
      name: pkgName.trim(),
      startDate: pkgStart,
      endDate: pkgEnd,
      components: [
        {
          componentType: pkgCompType,
          name: pkgCompName.trim(),
          pricingBasis: pkgCompBasis,
          amountMinor: Number(pkgCompAmount),
          isTaxable: true,
        },
      ],
    });
    setPkgMsg({
      text: ok
        ? "Meal / experience package created."
        : (json.error ?? "Failed to create package."),
      err: !ok,
    });
    if (ok) {
      setPkgCode("");
      setPkgName("");
      router.refresh();
    }
    setBusy(false);
  }

  async function submitOverride(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setOvMsg(null);
    const { ok, json } = await postJson("/api/workspace/rate-overrides", {
      propertyId,
      ratePlanId: ovPlanId || ratePlans[0]?.id,
      stayDate: ovDate,
      overrideRateMinor: Number(ovRate),
      reason: ovReason.trim(),
    });
    setOvMsg({
      text: ok
        ? "Rate override request submitted for owner review."
        : (json.error ?? "Failed to request override."),
      err: !ok,
    });
    if (ok) {
      setOvReason("");
      router.refresh();
    }
    setBusy(false);
  }

  async function reviewOverride(
    overrideId: string,
    decision: "approved" | "rejected" | "revoked",
  ) {
    setBusy(true);
    setOvMsg(null);
    const { ok, json } = await postJson(
      "/api/workspace/rate-overrides-review",
      {
        propertyId,
        overrideId,
        decision,
        reviewNotes: `Reviewed via Rates workbench (${decision})`,
      },
    );
    setOvMsg({
      text: ok
        ? `Rate override ${decision}.`
        : (json.error ?? "Failed to review override."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  async function runQuote(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setQErr("");
    const childrenAges = qChildAges
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s !== "")
      .map(Number)
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 25);
    const { ok, json } = await postJson("/api/workspace/quote-preview", {
      propertyId,
      roomTypeId: qRoomId || rooms[0]?.id,
      ratePlanId: qPlanId || ratePlans[0]?.id,
      packageId: qPkgId || null,
      checkInDate: qCheckIn,
      checkOutDate: qCheckOut,
      adults: Number(qAdults),
      childrenAges,
      infants: Number(qInfants) || 0,
      extraBeds: Number(qExtraBeds) || 0,
      roomsRequested: Number(qRooms) || 1,
    });
    if (!ok) {
      setQErr(json.error ?? "Failed to calculate quote.");
    } else {
      setQResult(json.record);
    }
    setBusy(false);
  }

  const planCodeById = new Map(ratePlans.map((p) => [p.id, p.code]));
  const roomNameById = new Map(rooms.map((r) => [r.id, r.name]));

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="dashboard-grid">
        <section className="panel">
          <h2>Rate plans &amp; occupancy pricing matrix</h2>
          {ratePlans.length ? (
            <div
              className="table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Rate plans with pricing basis and occupancy matrix"
            >
              <table>
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Name</th>
                    <th>Category</th>
                    <th>Basis / Channel</th>
                    <th>Base Rate</th>
                    <th>Occupancy Matrix (1–6+)</th>
                    {writable && <th>Edit</th>}
                  </tr>
                </thead>
                <tbody>
                  {ratePlans.map((rp) => {
                    const occEntries = Object.entries(
                      rp.occupancy_pricing ?? {},
                    ).sort((a, b) => Number(a[0]) - Number(b[0]));
                    return (
                      <tr key={rp.id}>
                        <td>{rp.code}</td>
                        <td>{rp.name}</td>
                        <td>{rp.room_type_name}</td>
                        <td>
                          {(rp.pricing_basis ?? "per_room").replaceAll(
                            "_",
                            " ",
                          )}{" "}
                          · {rp.channel_scope} · {rp.meal_plan}
                        </td>
                        <td>
                          {formatMinorCurrency(
                            rp.base_rate_minor,
                            rp.currency_code,
                            locale,
                          )}
                        </td>
                        <td className="small">
                          {occEntries.length
                            ? occEntries
                                .map(
                                  ([g, amt]) =>
                                    `${g}G: ${formatMinorCurrency(amt, rp.currency_code, locale)}`,
                                )
                                .join(" · ")
                            : `Extra A: ${formatMinorCurrency(rp.extra_adult_fee_minor ?? 0, rp.currency_code, locale)}`}
                        </td>
                        {writable && (
                          <td>
                            <button
                              type="button"
                              className="button outline small-button"
                              onClick={() => loadPlanForEdit(rp)}
                            >
                              Edit
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted small">No rate plans created yet.</p>
          )}
        </section>

        {writable && rooms.length > 0 && currencyCode && (
          <section className="panel">
            <h2>
              {editingPlanId
                ? `Edit rate plan (${rpCode})`
                : "Create rate plan (Per-Room / Per-Person & 1–6+ Guests)"}
            </h2>
            <form onSubmit={saveRatePlan} className="form">
              <div className="two">
                <label>
                  Room category
                  <select
                    disabled={Boolean(editingPlanId)}
                    value={rpRoomId || rooms[0].id}
                    onChange={(e) => setRpRoomId(e.target.value)}
                  >
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Plan code
                  <input
                    required
                    disabled={Boolean(editingPlanId)}
                    value={rpCode}
                    onChange={(e) => setRpCode(e.target.value)}
                    placeholder="BAR-FLEX"
                  />
                </label>
              </div>
              <label>
                Plan name
                <input
                  required
                  value={rpName}
                  onChange={(e) => setRpName(e.target.value)}
                  placeholder="Best Available Rate (Occupancy Tiered)"
                />
              </label>
              <div className="two">
                <label>
                  Pricing basis
                  <select
                    value={rpPricingBasis}
                    onChange={(e) => setRpPricingBasis(e.target.value)}
                  >
                    <option value="per_room">
                      Per Room (base + matrix/extras)
                    </option>
                    <option value="per_person">
                      Per Person (base rate × guests)
                    </option>
                  </select>
                </label>
                <label>
                  Occupancy guest basis
                  <select
                    value={rpGuestBasis}
                    onChange={(e) => setRpGuestBasis(e.target.value)}
                  >
                    <option value="adults_only">
                      Adults only (children billed by age band)
                    </option>
                    <option value="total_guests">
                      Total guests (adults + children in matrix)
                    </option>
                  </select>
                </label>
              </div>
              <div className="two">
                <label>
                  Channel scope
                  <select
                    value={rpChannel}
                    onChange={(e) => setRpChannel(e.target.value)}
                  >
                    {[
                      "all",
                      "direct",
                      "ota",
                      "corporate",
                      "wholesaler",
                      "member",
                    ].map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Meal plan
                  <select
                    value={rpMealPlan}
                    onChange={(e) => setRpMealPlan(e.target.value)}
                  >
                    {[
                      "room_only",
                      "bed_and_breakfast",
                      "half_board",
                      "full_board",
                      "all_inclusive",
                      "custom",
                    ].map((m) => (
                      <option key={m} value={m}>
                        {m.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="two">
                <label>
                  Tax display mode
                  <select
                    value={rpPricingMode}
                    onChange={(e) => setRpPricingMode(e.target.value)}
                  >
                    <option value="tax_exclusive">Tax exclusive</option>
                    <option value="tax_inclusive">Tax inclusive</option>
                  </select>
                </label>
                <label>
                  Base rate (minor units in {currencyCode})
                  <input
                    type="number"
                    min={0}
                    required
                    value={rpBaseRate}
                    onChange={(e) => setRpBaseRate(e.target.value)}
                  />
                </label>
              </div>

              <fieldset
                style={{
                  border: "1px solid var(--line)",
                  borderRadius: 10,
                  padding: 10,
                }}
              >
                <legend className="small">
                  Explicit occupancy rates (1–6 guests, {currencyCode} minor
                  units — no double-charging)
                </legend>
                <div className="two">
                  <label>
                    1 Guest
                    <input
                      type="number"
                      min={0}
                      placeholder="Optional"
                      value={occ1}
                      onChange={(e) => setOcc1(e.target.value)}
                    />
                  </label>
                  <label>
                    2 Guests
                    <input
                      type="number"
                      min={0}
                      placeholder="Optional"
                      value={occ2}
                      onChange={(e) => setOcc2(e.target.value)}
                    />
                  </label>
                  <label>
                    3 Guests
                    <input
                      type="number"
                      min={0}
                      placeholder="Optional"
                      value={occ3}
                      onChange={(e) => setOcc3(e.target.value)}
                    />
                  </label>
                  <label>
                    4 Guests
                    <input
                      type="number"
                      min={0}
                      placeholder="Optional"
                      value={occ4}
                      onChange={(e) => setOcc4(e.target.value)}
                    />
                  </label>
                  <label>
                    5 Guests
                    <input
                      type="number"
                      min={0}
                      placeholder="Optional"
                      value={occ5}
                      onChange={(e) => setOcc5(e.target.value)}
                    />
                  </label>
                  <label>
                    6 Guests
                    <input
                      type="number"
                      min={0}
                      placeholder="Optional"
                      value={occ6}
                      onChange={(e) => setOcc6(e.target.value)}
                    />
                  </label>
                </div>
              </fieldset>

              <div className="two">
                <label>
                  Extra adult fee (above base/matrix)
                  <input
                    type="number"
                    min={0}
                    value={rpExtraAdult}
                    onChange={(e) => setRpExtraAdult(e.target.value)}
                  />
                </label>
                <label>
                  Default child fee
                  <input
                    type="number"
                    min={0}
                    value={rpChildFee}
                    onChange={(e) => setRpChildFee(e.target.value)}
                  />
                </label>
                <label>
                  Infant fee
                  <input
                    type="number"
                    min={0}
                    value={rpInfantFee}
                    onChange={(e) => setRpInfantFee(e.target.value)}
                  />
                </label>
                <label>
                  Extra bed fee
                  <input
                    type="number"
                    min={0}
                    value={rpExtraBed}
                    onChange={(e) => setRpExtraBed(e.target.value)}
                  />
                </label>
                <label>
                  Age band 0–5 fee
                  <input
                    type="number"
                    min={0}
                    value={band0to5}
                    onChange={(e) => setBand0to5(e.target.value)}
                  />
                </label>
                <label>
                  Age band 6–12 fee
                  <input
                    type="number"
                    min={0}
                    value={band6to12}
                    onChange={(e) => setBand6to12(e.target.value)}
                  />
                </label>
              </div>

              {!editingPlanId && ratePlans.length > 0 && (
                <div className="two">
                  <label>
                    Derived from parent / OTA markup (optional)
                    <select
                      value={rpParentId}
                      onChange={(e) => setRpParentId(e.target.value)}
                    >
                      <option value="">Independent rate plan</option>
                      {ratePlans.map((rp) => (
                        <option key={rp.id} value={rp.id}>
                          {rp.code} — {rp.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {rpParentId && (
                    <label>
                      Adjustment (
                      {rpDerivedType === "percent_bps"
                        ? "bps (1500=+15%)"
                        : "minor"}
                      )
                      <div className="two">
                        <select
                          aria-label="Derived adjustment type"
                          value={rpDerivedType}
                          onChange={(e) => setRpDerivedType(e.target.value)}
                        >
                          <option value="percent_bps">% bps</option>
                          <option value="fixed_minor">Fixed</option>
                        </select>
                        <input
                          type="number"
                          aria-label="Derived adjustment value"
                          value={rpDerivedVal}
                          onChange={(e) => setRpDerivedVal(e.target.value)}
                        />
                      </div>
                    </label>
                  )}
                </div>
              )}

              <div className="two">
                <button type="submit" disabled={busy}>
                  {editingPlanId
                    ? "Save rate plan changes"
                    : "Create rate plan"}
                </button>
                {editingPlanId && (
                  <button
                    type="button"
                    className="button outline"
                    onClick={() => setEditingPlanId(null)}
                  >
                    Cancel edit
                  </button>
                )}
              </div>
              {rpMsg && (
                <p
                  className={rpMsg.err ? "error" : "success"}
                  role={rpMsg.err ? "alert" : "status"}
                >
                  {rpMsg.text}
                </p>
              )}
            </form>
          </section>
        )}
      </div>

      {/* Seasonal/Weekend Rules + Restrictions */}
      <div className="dashboard-grid">
        <section className="panel">
          <h2>Seasonal, weekend, holiday &amp; event rate rules</h2>
          {rateRules.length > 0 && (
            <div
              className="table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Configured rate rules"
            >
              <table>
                <thead>
                  <tr>
                    <th>Plan</th>
                    <th>Type</th>
                    <th>Name</th>
                    <th>Dates</th>
                    <th>Adjustment</th>
                  </tr>
                </thead>
                <tbody>
                  {rateRules.map((rr) => (
                    <tr key={rr.id}>
                      <td>
                        {planCodeById.get(rr.rate_plan_id) ??
                          rr.rate_plan_id.slice(0, 6)}
                      </td>
                      <td>{rr.rule_type}</td>
                      <td>{rr.name}</td>
                      <td>
                        {rr.start_iso} → {rr.end_iso}
                      </td>
                      <td>
                        {rr.adjustment_mode}: {rr.adjustment_value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {writable && ratePlans.length > 0 && (
            <>
              <form
                onSubmit={saveRateRule}
                className="form"
                style={{ marginTop: 12 }}
              >
                <div className="two">
                  <label>
                    Rate plan
                    <select
                      value={rulePlanId || ratePlans[0].id}
                      onChange={(e) => setRulePlanId(e.target.value)}
                    >
                      {ratePlans.map((rp) => (
                        <option key={rp.id} value={rp.id}>
                          {rp.code} — {rp.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Rule type
                    <select
                      value={ruleType}
                      onChange={(e) => setRuleType(e.target.value)}
                    >
                      <option value="weekend">Weekend</option>
                      <option value="seasonal">Seasonal</option>
                      <option value="holiday">Holiday</option>
                      <option value="event">Event</option>
                      <option value="date_override">Date override</option>
                    </select>
                  </label>
                </div>
                <label>
                  Rule name
                  <input
                    required
                    value={ruleName}
                    onChange={(e) => setRuleName(e.target.value)}
                    placeholder="Weekend Fri-Sat Surge (+20%)"
                  />
                </label>
                <div className="two">
                  <label>
                    Start date
                    <input
                      type="date"
                      value={ruleStart}
                      onChange={(e) => setRuleStart(e.target.value)}
                    />
                  </label>
                  <label>
                    End date
                    <input
                      type="date"
                      value={ruleEnd}
                      onChange={(e) => setRuleEnd(e.target.value)}
                    />
                  </label>
                </div>
                <div className="two">
                  <label>
                    Days of week (0=Sun..6=Sat)
                    <input
                      value={ruleDays}
                      onChange={(e) => setRuleDays(e.target.value)}
                      placeholder="5,6"
                    />
                  </label>
                  <label>
                    Adjustment mode &amp; value
                    <div className="two">
                      <select
                        aria-label="Rule adjustment mode"
                        value={ruleAdjMode}
                        onChange={(e) => setRuleAdjMode(e.target.value)}
                      >
                        <option value="percent_bps">% bps</option>
                        <option value="delta_minor">Delta</option>
                        <option value="absolute_minor">Absolute</option>
                      </select>
                      <input
                        type="number"
                        aria-label="Rule adjustment value"
                        value={ruleAdjVal}
                        onChange={(e) => setRuleAdjVal(e.target.value)}
                      />
                    </div>
                  </label>
                </div>
                <button type="submit" disabled={busy}>
                  Add rate rule
                </button>
                {ruleMsg && (
                  <p
                    className={ruleMsg.err ? "error" : "success"}
                    role={ruleMsg.err ? "alert" : "status"}
                  >
                    {ruleMsg.text}
                  </p>
                )}
              </form>
              {ratePlans.length >= 2 && (
                <form
                  onSubmit={runCopyRules}
                  className="form"
                  style={{ marginTop: 12 }}
                >
                  <hr />
                  <h3>Copy rules between rate plans</h3>
                  <div className="two">
                    <label>
                      From plan
                      <select
                        value={copySourceId || ratePlans[0].id}
                        onChange={(e) => setCopySourceId(e.target.value)}
                      >
                        {ratePlans.map((rp) => (
                          <option key={rp.id} value={rp.id}>
                            {rp.code}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      To plan
                      <select
                        value={copyTargetId || ratePlans[1].id}
                        onChange={(e) => setCopyTargetId(e.target.value)}
                      >
                        {ratePlans.map((rp) => (
                          <option key={rp.id} value={rp.id}>
                            {rp.code}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label>
                    Absolute delta adjustment (minor units)
                    <input
                      type="number"
                      value={copyDelta}
                      onChange={(e) => setCopyDelta(e.target.value)}
                    />
                  </label>
                  <button
                    type="submit"
                    className="button outline"
                    disabled={busy}
                  >
                    Copy rules
                  </button>
                  {copyMsg && (
                    <p
                      className={copyMsg.err ? "error" : "success"}
                      role={copyMsg.err ? "alert" : "status"}
                    >
                      {copyMsg.text}
                    </p>
                  )}
                </form>
              )}
            </>
          )}
        </section>

        <section className="panel">
          <h2>Rate restrictions &amp; meal packages</h2>
          {restrictions.length > 0 && (
            <div
              className="table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Rate restrictions"
            >
              <table>
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>Dates</th>
                    <th>Rules</th>
                  </tr>
                </thead>
                <tbody>
                  {restrictions.map((r) => (
                    <tr key={r.id}>
                      <td>{roomNameById.get(r.room_type_id) ?? "Category"}</td>
                      <td>
                        {r.start_iso} → {r.end_iso}
                      </td>
                      <td className="small">
                        {r.min_stay ? `Min ${r.min_stay}n ` : ""}
                        {r.max_stay ? `Max ${r.max_stay}n ` : ""}
                        {r.closed_to_arrival ? "CTA " : ""}
                        {r.closed_to_departure ? "CTD " : ""}
                        {r.stop_sell ? "STOP-SELL" : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {writable && rooms.length > 0 && (
            <form
              onSubmit={saveRestriction}
              className="form"
              style={{ marginTop: 12 }}
            >
              <div className="two">
                <label>
                  Room category
                  <select
                    value={resRoomId || rooms[0].id}
                    onChange={(e) => setResRoomId(e.target.value)}
                  >
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Rate plan (optional)
                  <select
                    value={resPlanId}
                    onChange={(e) => setResPlanId(e.target.value)}
                  >
                    <option value="">All plans in category</option>
                    {ratePlans.map((rp) => (
                      <option key={rp.id} value={rp.id}>
                        {rp.code}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="two">
                <label>
                  Start date
                  <input
                    type="date"
                    value={resStart}
                    onChange={(e) => setResStart(e.target.value)}
                  />
                </label>
                <label>
                  End date
                  <input
                    type="date"
                    value={resEnd}
                    onChange={(e) => setResEnd(e.target.value)}
                  />
                </label>
              </div>
              <div className="two">
                <label>
                  Min stay (nights)
                  <input
                    type="number"
                    min={1}
                    value={resMinStay}
                    onChange={(e) => setResMinStay(e.target.value)}
                  />
                </label>
                <label>
                  Max stay (optional)
                  <input
                    type="number"
                    min={1}
                    value={resMaxStay}
                    onChange={(e) => setResMaxStay(e.target.value)}
                  />
                </label>
              </div>
              <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
                <label
                  style={{ display: "flex", gap: 6, alignItems: "center" }}
                >
                  <input
                    type="checkbox"
                    checked={resCta}
                    onChange={(e) => setResCta(e.target.checked)}
                    style={{ width: "auto" }}
                  />
                  <span>CTA</span>
                </label>
                <label
                  style={{ display: "flex", gap: 6, alignItems: "center" }}
                >
                  <input
                    type="checkbox"
                    checked={resCtd}
                    onChange={(e) => setResCtd(e.target.checked)}
                    style={{ width: "auto" }}
                  />
                  <span>CTD</span>
                </label>
                <label
                  style={{ display: "flex", gap: 6, alignItems: "center" }}
                >
                  <input
                    type="checkbox"
                    checked={resStopSell}
                    onChange={(e) => setResStopSell(e.target.checked)}
                    style={{ width: "auto" }}
                  />
                  <span>Stop-Sell</span>
                </label>
              </div>
              <button type="submit" className="button outline" disabled={busy}>
                Add restriction
              </button>
              {resMsg && (
                <p
                  className={resMsg.err ? "error" : "success"}
                  role={resMsg.err ? "alert" : "status"}
                >
                  {resMsg.text}
                </p>
              )}
            </form>
          )}
          <hr />
          <h3>Meal &amp; experience packages</h3>
          {packages.length > 0 && (
            <ul className="small">
              {packages.map((pk) => (
                <li key={pk.id}>
                  <strong>{pk.code}</strong> — {pk.name} ({pk.start_iso} →{" "}
                  {pk.end_iso})
                </li>
              ))}
            </ul>
          )}
          {writable && ratePlans.length > 0 && (
            <form onSubmit={savePackage} className="form">
              <div className="two">
                <label>
                  Attach to rate plan
                  <select
                    value={pkgPlanId || ratePlans[0].id}
                    onChange={(e) => setPkgPlanId(e.target.value)}
                  >
                    {ratePlans.map((rp) => (
                      <option key={rp.id} value={rp.id}>
                        {rp.code} — {rp.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Package code
                  <input
                    required
                    value={pkgCode}
                    onChange={(e) => setPkgCode(e.target.value)}
                    placeholder="MAP-MEAL"
                  />
                </label>
              </div>
              <label>
                Package name
                <input
                  required
                  value={pkgName}
                  onChange={(e) => setPkgName(e.target.value)}
                  placeholder="Half-Board Dining Package"
                />
              </label>
              <div className="two">
                <label>
                  Start date
                  <input
                    type="date"
                    value={pkgStart}
                    onChange={(e) => setPkgStart(e.target.value)}
                  />
                </label>
                <label>
                  End date
                  <input
                    type="date"
                    value={pkgEnd}
                    onChange={(e) => setPkgEnd(e.target.value)}
                  />
                </label>
              </div>
              <div className="two">
                <label>
                  Component type &amp; name
                  <input
                    required
                    value={pkgCompName}
                    onChange={(e) => setPkgCompName(e.target.value)}
                  />
                </label>
                <label>
                  Category
                  <select
                    value={pkgCompType}
                    onChange={(e) => setPkgCompType(e.target.value)}
                  >
                    {[
                      "meal",
                      "experience",
                      "transport",
                      "activity",
                      "spa",
                      "addon",
                    ].map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="two">
                <label>
                  Pricing basis
                  <select
                    value={pkgCompBasis}
                    onChange={(e) => setPkgCompBasis(e.target.value)}
                  >
                    <option value="per_person_per_night">
                      Per person / night
                    </option>
                    <option value="per_night">Per room / night</option>
                    <option value="per_person_per_stay">
                      Per person / stay
                    </option>
                    <option value="per_stay">Per room / stay</option>
                  </select>
                </label>
                <label>
                  Amount (minor units)
                  <input
                    type="number"
                    min={0}
                    value={pkgCompAmount}
                    onChange={(e) => setPkgCompAmount(e.target.value)}
                  />
                </label>
              </div>
              <button type="submit" disabled={busy}>
                Create package
              </button>
              {pkgMsg && (
                <p
                  className={pkgMsg.err ? "error" : "success"}
                  role={pkgMsg.err ? "alert" : "status"}
                >
                  {pkgMsg.text}
                </p>
              )}
            </form>
          )}
        </section>
      </div>

      {/* Rate Overrides + Full Quote Simulator */}
      <div className="dashboard-grid">
        <section className="panel">
          <h2>Role-based rate override requests &amp; approvals</h2>
          {overrides.length > 0 ? (
            <div
              className="table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Rate override requests"
            >
              <table>
                <thead>
                  <tr>
                    <th>Plan</th>
                    <th>Date</th>
                    <th>Override Rate</th>
                    <th>Status</th>
                    {role === "owner" && <th>Review</th>}
                  </tr>
                </thead>
                <tbody>
                  {overrides.map((ov) => (
                    <tr key={ov.id}>
                      <td>{ov.rate_plan_code}</td>
                      <td>{ov.stay_iso}</td>
                      <td>
                        {currencyCode
                          ? formatMinorCurrency(
                              ov.override_rate_minor,
                              currencyCode,
                              locale,
                            )
                          : ov.override_rate_minor}
                      </td>
                      <td>{ov.status}</td>
                      {role === "owner" && (
                        <td>
                          {ov.status === "pending" ? (
                            <div style={{ display: "flex", gap: 6 }}>
                              <button
                                type="button"
                                className="button small-button"
                                disabled={busy}
                                onClick={() =>
                                  reviewOverride(ov.id, "approved")
                                }
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                className="button outline small-button"
                                disabled={busy}
                                onClick={() =>
                                  reviewOverride(ov.id, "rejected")
                                }
                              >
                                Reject
                              </button>
                            </div>
                          ) : ov.status === "approved" ? (
                            <button
                              type="button"
                              className="button outline small-button"
                              disabled={busy}
                              onClick={() => reviewOverride(ov.id, "revoked")}
                            >
                              Revoke
                            </button>
                          ) : (
                            "—"
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted small">No rate override requests yet.</p>
          )}
          {writable && ratePlans.length > 0 && (
            <form
              onSubmit={submitOverride}
              className="form"
              style={{ marginTop: 12 }}
            >
              <div className="two">
                <label>
                  Rate plan
                  <select
                    value={ovPlanId || ratePlans[0].id}
                    onChange={(e) => setOvPlanId(e.target.value)}
                  >
                    {ratePlans.map((rp) => (
                      <option key={rp.id} value={rp.id}>
                        {rp.code}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Stay date
                  <input
                    type="date"
                    required
                    value={ovDate}
                    onChange={(e) => setOvDate(e.target.value)}
                  />
                </label>
              </div>
              <div className="two">
                <label>
                  Override rate (minor units)
                  <input
                    type="number"
                    min={0}
                    required
                    value={ovRate}
                    onChange={(e) => setOvRate(e.target.value)}
                  />
                </label>
                <label>
                  Reason
                  <input
                    required
                    value={ovReason}
                    onChange={(e) => setOvReason(e.target.value)}
                    placeholder="New Year Gala event pricing"
                  />
                </label>
              </div>
              <button type="submit" className="button outline" disabled={busy}>
                Request override
              </button>
              {ovMsg && (
                <p
                  className={ovMsg.err ? "error" : "success"}
                  role={ovMsg.err ? "alert" : "status"}
                >
                  {ovMsg.text}
                </p>
              )}
            </form>
          )}
        </section>

        <section className="panel">
          <h2>Multi-occupancy &amp; tax quote simulator</h2>
          {!currencyCode || !rooms.length || !ratePlans.length ? (
            <p className="muted small">
              Confirm currency, add a room category, and create a rate plan to
              verify exact 1–6+ guest pricing, child age bands, extra beds,
              packages, and taxes.
            </p>
          ) : (
            <form onSubmit={runQuote} className="form">
              <div className="two">
                <label>
                  Room category
                  <select
                    value={qRoomId || rooms[0].id}
                    onChange={(e) => setQRoomId(e.target.value)}
                  >
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Rate plan
                  <select
                    value={qPlanId || ratePlans[0].id}
                    onChange={(e) => setQPlanId(e.target.value)}
                  >
                    {ratePlans.map((rp) => (
                      <option key={rp.id} value={rp.id}>
                        {rp.code} — {rp.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="two">
                <label>
                  Check-in
                  <input
                    type="date"
                    value={qCheckIn}
                    onChange={(e) => setQCheckIn(e.target.value)}
                  />
                </label>
                <label>
                  Check-out
                  <input
                    type="date"
                    value={qCheckOut}
                    onChange={(e) => setQCheckOut(e.target.value)}
                  />
                </label>
              </div>
              <div className="two">
                <label>
                  Adults (1–10)
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={qAdults}
                    onChange={(e) => setQAdults(e.target.value)}
                  />
                </label>
                <label>
                  Children ages (comma-separated)
                  <input
                    value={qChildAges}
                    onChange={(e) => setQChildAges(e.target.value)}
                    placeholder="e.g. 4, 9"
                  />
                </label>
              </div>
              <div className="two">
                <label>
                  Infants / Extra beds
                  <div className="two">
                    <input
                      type="number"
                      min={0}
                      max={10}
                      aria-label="Infants"
                      value={qInfants}
                      onChange={(e) => setQInfants(e.target.value)}
                    />
                    <input
                      type="number"
                      min={0}
                      max={10}
                      aria-label="Extra beds"
                      value={qExtraBeds}
                      onChange={(e) => setQExtraBeds(e.target.value)}
                    />
                  </div>
                </label>
                <label>
                  Rooms / Package
                  <div className="two">
                    <input
                      type="number"
                      min={1}
                      max={20}
                      aria-label="Rooms requested"
                      value={qRooms}
                      onChange={(e) => setQRooms(e.target.value)}
                    />
                    <select
                      aria-label="Optional package"
                      value={qPkgId}
                      onChange={(e) => setQPkgId(e.target.value)}
                    >
                      <option value="">No package</option>
                      {packages.map((pk) => (
                        <option key={pk.id} value={pk.id}>
                          {pk.code}
                        </option>
                      ))}
                    </select>
                  </div>
                </label>
              </div>
              <button type="submit" disabled={busy}>
                Preview deterministic quote
              </button>
              {qErr && (
                <p className="error" role="alert">
                  {qErr}
                </p>
              )}
              {qResult && (
                <div className="record" role="status">
                  <p>
                    <strong>
                      {qResult.eligible
                        ? "Eligible"
                        : `Denied (${qResult.denialReasons.join(", ")})`}
                    </strong>{" "}
                    · {qResult.nights} night(s)
                  </p>
                  <p>
                    Net:{" "}
                    <strong>
                      {formatMinorCurrency(
                        qResult.subtotalNetMinor,
                        qResult.currencyCode,
                        locale,
                      )}
                    </strong>{" "}
                    · Taxes:{" "}
                    <strong>
                      {formatMinorCurrency(
                        qResult.totalTaxMinor,
                        qResult.currencyCode,
                        locale,
                      )}
                    </strong>{" "}
                    · Total:{" "}
                    <strong>
                      {formatMinorCurrency(
                        qResult.grandTotalMinor,
                        qResult.currencyCode,
                        locale,
                      )}
                    </strong>
                  </p>
                  <p className="small muted">
                    Quote fingerprint:{" "}
                    <code>{qResult.quoteFingerprint.slice(0, 20)}…</code>
                  </p>
                  <div
                    className="table-wrap"
                    tabIndex={0}
                    role="region"
                    aria-label="Nightly quote breakdown"
                  >
                    <table>
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Source</th>
                          <th>Room</th>
                          <th>Guest Fees</th>
                          <th>Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {qResult.nightlyBreakdown.map((nb) => (
                          <tr key={nb.stayDate}>
                            <td>{nb.stayDate}</td>
                            <td className="small">{nb.appliedSource}</td>
                            <td>
                              {formatMinorCurrency(
                                nb.roomRateMinor,
                                qResult.currencyCode,
                                locale,
                              )}
                            </td>
                            <td>
                              {formatMinorCurrency(
                                nb.guestFeesMinor,
                                qResult.currencyCode,
                                locale,
                              )}
                            </td>
                            <td>
                              {formatMinorCurrency(
                                nb.nightTotalMinor,
                                qResult.currencyCode,
                                locale,
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
