import type { ActionDataContract } from "@/lib/actions/contracts/contract-model";
import { groupActionsByCorridor } from "@/lib/actions/pollution/corridor-history";
import type { ActionPointLayerProps } from "./map-layers.shared";

export function buildShapeLayerData(items: ActionPointLayerProps["items"]) {
  const contractedItems = items.filter((item) => item.contract);
  const actionItemsById = new Map(
    contractedItems.map((item) => [item.id, item] as const),
  );
  const corridorHistories = groupActionsByCorridor(
    contractedItems.map((item) => item.contract as unknown as ActionDataContract),
  );

  return { actionItemsById, corridorHistories };
}
