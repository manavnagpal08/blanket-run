import type { CollectionPoint, InventoryRecord } from "@/lib/types";

export function CollectionPoints({
  points,
  inventory,
  canAdd,
  onAdd,
}: {
  points: CollectionPoint[];
  inventory: InventoryRecord[];
  canAdd: boolean;
  onAdd: () => void;
}) {
  return (
    <section aria-label="Collection point supplies" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-stone-900">
            Collection points
          </h2>
          <p className="mt-1 text-sm text-stone-600">
            See what volunteers can pick up at each location.
          </p>
        </div>
        {canAdd && (
          <button
            type="button"
            onClick={onAdd}
            className="rounded-xl bg-emerald-900 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
          >
            Add supplies
          </button>
        )}
      </div>
      {points.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-5 text-sm text-stone-600">
          No collection points have been added yet.{" "}
          {canAdd && "Use Add supplies to create one."}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {points.map((point) => (
            <article
              key={point.id}
              className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
            >
              <h3 className="font-semibold text-stone-900">{point.name}</h3>
              <p className="mt-1 text-sm text-stone-600">{point.areaLabel}</p>
              <dl className="mt-4 grid grid-cols-2 gap-3">
                {(["blankets", "jackets"] as const).map((item) => {
                  const stock = inventory.find(
                    (record) =>
                      record.collectionPointId === point.id &&
                      record.itemType === item,
                  );
                  return (
                    <div key={item} className="rounded-xl bg-stone-50 p-3">
                      <dt className="text-sm font-medium capitalize text-stone-800">
                        {item}
                      </dt>
                      <dd className="mt-1 text-lg font-semibold tabular-nums text-stone-900">
                        {stock?.available ?? 0} available
                      </dd>
                      <dd className="text-xs text-stone-600">
                        {stock?.reserved ?? 0} reserved ·{" "}
                        {stock?.delivered ?? 0} delivered
                      </dd>
                      {stock?.conditionNote && (
                        <dd className="mt-1 text-xs text-stone-600">
                          {stock.conditionNote}
                        </dd>
                      )}
                    </div>
                  );
                })}
              </dl>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
