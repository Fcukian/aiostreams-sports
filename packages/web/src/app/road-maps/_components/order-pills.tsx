import { PillTabs } from '@/components/pill-tabs';
import type { Road } from '@/features/road-maps/road';
import { useRoadPrefs } from '@/features/road-maps/use-roads';

/** Which order to watch in, where a franchise has more than one. */
export function OrderPills({ road }: { road: Road }) {
  const { setOrder } = useRoadPrefs();
  if (road.Orders.length < 2) return null;
  return (
    <PillTabs
      name="road-order"
      pick="press"
      options={road.Orders.map((order) => ({
        value: order.Id,
        label: order.Name,
      }))}
      value={road.Order}
      onChange={(order) => setOrder(road.Id, order)}
    />
  );
}
