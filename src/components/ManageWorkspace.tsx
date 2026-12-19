"use client";

import { useState, type FormEvent } from "react";
import { toLocalDateTimeInput } from "@/lib/datetime";
import { parseRequestQuantities } from "@/lib/request-form";
import type {
  CollectionPoint,
  InventoryRecord,
  ItemType,
  RequestPriority,
  Shelter,
  ShelterRequest,
} from "@/lib/types";

type MutationResult = {
  collectionPoint?: CollectionPoint;
  inventory?: InventoryRecord;
  shelter?: Shelter;
  request?: ShelterRequest;
};
type Props = {
  points: CollectionPoint[];
  shelters: Shelter[];
  submitting: boolean;
  postJson: (url: string, body: unknown) => Promise<MutationResult | null>;
  onSuccess: (message: string) => void;
};

const inputClass =
  "mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700";
const buttonClass =
  "rounded-xl bg-emerald-900 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700";
const labelClass = "block text-sm font-medium text-stone-700";

function PointSelect({
  points,
  value,
  onChange,
}: {
  points: CollectionPoint[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <label className={labelClass}>
      Collection point
      <select
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      >
        <option value="" disabled>
          Choose a collection point
        </option>
        {points.map((point) => (
          <option key={point.id} value={point.id}>
            {point.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function ItemSelect({
  value,
  onChange,
}: {
  value: ItemType;
  onChange: (item: ItemType) => void;
}) {
  return (
    <label className={labelClass}>
      Item
      <select
        value={value}
        onChange={(event) => onChange(event.target.value as ItemType)}
        className={inputClass}
      >
        <option value="blankets">Blankets</option>
        <option value="jackets">Jackets</option>
      </select>
    </label>
  );
}

/** The coordinator's setup forms own their draft state; all writes still go through the authenticated API. */
export function ManageWorkspace({
  points,
  shelters,
  submitting,
  postJson,
  onSuccess,
}: Props) {
  const [pointName, setPointName] = useState("");
  const [pointArea, setPointArea] = useState("");
  const [stockPoint, setStockPoint] = useState("");
  const [stockItem, setStockItem] = useState<ItemType>("blankets");
  const [stockQuantity, setStockQuantity] = useState("1");
  const [condition, setCondition] = useState("");
  const [damagePoint, setDamagePoint] = useState("");
  const [damageItem, setDamageItem] = useState<ItemType>("blankets");
  const [damageQuantity, setDamageQuantity] = useState("1");
  const [damageReason, setDamageReason] = useState("");
  const [shelterName, setShelterName] = useState("");
  const [shelterArea, setShelterArea] = useState("");
  const [requestShelter, setRequestShelter] = useState("");
  const [priority, setPriority] = useState<RequestPriority>("normal");
  const [neededBy, setNeededBy] = useState(() =>
    toLocalDateTimeInput(new Date(Date.now() + 6 * 60 * 60 * 1000)),
  );
  const [blankets, setBlankets] = useState("0");
  const [jackets, setJackets] = useState("0");
  const [formError, setFormError] = useState("");

  async function addPoint(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    const result = await postJson("/api/collection-points", {
      name: pointName,
      areaLabel: pointArea,
    });
    if (result?.collectionPoint) {
      setPointName("");
      setPointArea("");
      setStockPoint(result.collectionPoint.id);
      onSuccess(`Added collection point "${result.collectionPoint.name}".`);
    }
  }
  async function addStock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    const quantity = Number(stockQuantity);
    const result = await postJson("/api/inventory", {
      collectionPointId: stockPoint,
      itemType: stockItem,
      quantityDelta: quantity,
      ...(condition.trim() ? { conditionNote: condition.trim() } : {}),
    });
    if (result?.inventory) {
      setCondition("");
      onSuccess(
        `Added ${quantity} ${stockItem}. ${result.inventory.available} are now available.`,
      );
    }
  }
  async function removeDamaged(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    const quantity = Number(damageQuantity);
    const result = await postJson("/api/inventory/write-off", {
      collectionPointId: damagePoint,
      itemType: damageItem,
      quantity,
      reason: damageReason,
    });
    if (result?.inventory) {
      setDamageReason("");
      onSuccess(
        `Recorded ${quantity} damaged ${damageItem}. ${result.inventory.available} are still available.`,
      );
    }
  }
  async function addShelter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    const result = await postJson("/api/shelters", {
      name: shelterName,
      areaLabel: shelterArea,
    });
    if (result?.shelter) {
      setShelterName("");
      setShelterArea("");
      setRequestShelter(result.shelter.id);
      onSuccess(`Added shelter "${result.shelter.name}".`);
    }
  }
  async function addRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    const quantities = parseRequestQuantities(blankets, jackets);
    if (!quantities) {
      setFormError(
        "Enter at least one blanket or jacket. Quantities must be whole numbers from 0 to 100,000.",
      );
      return;
    }
    const deadline = new Date(neededBy);
    if (Number.isNaN(deadline.getTime())) {
      setFormError("Choose a valid date and time.");
      return;
    }
    const result = await postJson("/api/requests", {
      shelterId: requestShelter,
      priority,
      neededBy: deadline.toISOString(),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      items: quantities,
    });
    if (result?.request) onSuccess("Shelter request added.");
  }

  return (
    <section
      aria-label="Add supplies and shelter requests"
      className="mb-8 grid gap-4 md:grid-cols-2"
    >
      {formError && (
        <p
          role="alert"
          className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900 md:col-span-2"
        >
          {formError}
        </p>
      )}
      <div className="space-y-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
        <div>
          <h2 className="text-lg font-semibold">
            Collection points and supplies
          </h2>
          <p className="mt-1 text-sm text-stone-600">
            Record where donations are kept and what is available.
          </p>
        </div>
        <form onSubmit={addPoint} className="space-y-3">
          <h3 className="font-semibold">1. Add a collection point</h3>
          <label className={labelClass}>
            Collection point name
            <input
              required
              minLength={2}
              maxLength={120}
              value={pointName}
              onChange={(event) => setPointName(event.target.value)}
              className={inputClass}
              placeholder="e.g. Community hall"
            />
          </label>
          <label className={labelClass}>
            Area or neighbourhood
            <input
              required
              minLength={2}
              maxLength={120}
              value={pointArea}
              onChange={(event) => setPointArea(event.target.value)}
              className={inputClass}
              placeholder="e.g. North district"
            />
            <span className="mt-1 block text-xs font-normal text-stone-500">
              Use an area name rather than a street address.
            </span>
          </label>
          <button disabled={submitting} className={buttonClass}>
            Add collection point
          </button>
        </form>
        <form
          onSubmit={addStock}
          className="space-y-3 border-t border-stone-200 pt-5"
        >
          <h3 className="font-semibold">2. Add donated supplies</h3>
          {points.length === 0 && (
            <p className="text-sm text-stone-600">
              Add a collection point first.
            </p>
          )}
          <PointSelect
            points={points}
            value={stockPoint}
            onChange={setStockPoint}
          />
          <ItemSelect value={stockItem} onChange={setStockItem} />
          <label className={labelClass}>
            Number of items
            <input
              type="number"
              min={1}
              max={100000}
              step={1}
              required
              value={stockQuantity}
              onChange={(event) => setStockQuantity(event.target.value)}
              className={inputClass}
            />
          </label>
          <label className={labelClass}>
            Condition note <span className="font-normal">(optional)</span>
            <input
              maxLength={120}
              value={condition}
              onChange={(event) => setCondition(event.target.value)}
              className={inputClass}
              placeholder="e.g. clean winter blankets"
            />
          </label>
          <button
            disabled={submitting || !points.length}
            className={buttonClass}
          >
            Add supplies
          </button>
        </form>
        <details className="border-t border-stone-200 pt-5">
          <summary className="cursor-pointer font-semibold">
            Record damaged or unusable supplies
          </summary>
          <form onSubmit={removeDamaged} className="mt-3 space-y-3">
            <p className="text-sm text-stone-600">
              These items will no longer be counted as available.
            </p>
            <PointSelect
              points={points}
              value={damagePoint}
              onChange={setDamagePoint}
            />
            <ItemSelect value={damageItem} onChange={setDamageItem} />
            <label className={labelClass}>
              Number of damaged items
              <input
                type="number"
                min={1}
                max={100000}
                step={1}
                required
                value={damageQuantity}
                onChange={(event) => setDamageQuantity(event.target.value)}
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              What happened?
              <input
                required
                minLength={3}
                maxLength={160}
                value={damageReason}
                onChange={(event) => setDamageReason(event.target.value)}
                className={inputClass}
                placeholder="e.g. damaged by water"
              />
            </label>
            <button
              disabled={submitting || !points.length}
              className={buttonClass}
            >
              Record damaged supplies
            </button>
          </form>
        </details>
      </div>
      <div className="space-y-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
        <div>
          <h2 className="text-lg font-semibold">Shelters and requests</h2>
          <p className="mt-1 text-sm text-stone-600">
            Tell volunteers where help is needed.
          </p>
        </div>
        <form onSubmit={addShelter} className="space-y-3">
          <h3 className="font-semibold">1. Add a shelter</h3>
          <label className={labelClass}>
            Shelter name
            <input
              required
              minLength={2}
              maxLength={120}
              value={shelterName}
              onChange={(event) => setShelterName(event.target.value)}
              className={inputClass}
              placeholder="e.g. Warming centre"
            />
          </label>
          <label className={labelClass}>
            Area or neighbourhood
            <input
              required
              minLength={2}
              maxLength={120}
              value={shelterArea}
              onChange={(event) => setShelterArea(event.target.value)}
              className={inputClass}
              placeholder="e.g. Central district"
            />
            <span className="mt-1 block text-xs font-normal text-stone-500">
              Use an area name rather than a street address.
            </span>
          </label>
          <button disabled={submitting} className={buttonClass}>
            Add shelter
          </button>
        </form>
        <form
          onSubmit={addRequest}
          className="space-y-3 border-t border-stone-200 pt-5"
        >
          <h3 className="font-semibold">2. Create a request</h3>
          {shelters.length === 0 && (
            <p className="text-sm text-stone-600">Add a shelter first.</p>
          )}
          <label className={labelClass}>
            Shelter
            <select
              required
              value={requestShelter}
              onChange={(event) => setRequestShelter(event.target.value)}
              className={inputClass}
            >
              <option value="" disabled>
                Choose a shelter
              </option>
              {shelters.map((shelter) => (
                <option key={shelter.id} value={shelter.id}>
                  {shelter.name}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            Priority
            <select
              value={priority}
              onChange={(event) =>
                setPriority(event.target.value as RequestPriority)
              }
              className={inputClass}
            >
              <option value="normal">Normal</option>
              <option value="urgent">Urgent</option>
            </select>
          </label>
          <label className={labelClass}>
            Needed by
            <input
              type="datetime-local"
              required
              value={neededBy}
              onChange={(event) => setNeededBy(event.target.value)}
              className={inputClass}
            />
            <span className="mt-1 block text-xs font-normal text-stone-500">
              Uses your device’s time zone.
            </span>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              Blankets needed
              <input
                type="number"
                min={0}
                max={100000}
                step={1}
                required
                value={blankets}
                onChange={(event) => setBlankets(event.target.value)}
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              Jackets needed
              <input
                type="number"
                min={0}
                max={100000}
                step={1}
                required
                value={jackets}
                onChange={(event) => setJackets(event.target.value)}
                className={inputClass}
              />
            </label>
          </div>
          <button
            disabled={submitting || !shelters.length}
            className={buttonClass}
          >
            Create request
          </button>
        </form>
      </div>
    </section>
  );
}
