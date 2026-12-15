// Local game grid. Each 100 m cell has a stable address regardless of camera zoom.
export function gridRef(map, x, y) {
  const origin = map.grid || { x0: map.bounds.minX, y0: map.bounds.maxY };
  const cell = d => String(Math.floor(Math.max(0, d) / 100)).padStart(3, '0');
  return cell(x - origin.x0) + ' ' + cell(origin.y0 - y);
}
