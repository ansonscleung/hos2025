export function unitType(area: number) {
  if (area < 290) return { category: 'studio', label: '細開放式' };
  if (area < 300) return { category: 'studio', label: '大開放式' };
  if (area <= 410) return { category: 'oneBed', label: '一房' };
  if (area <= 480) return { category: 'twoBed', label: '細兩房' };
  return { category: 'twoBed', label: '大兩房' };
}
