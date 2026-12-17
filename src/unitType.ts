import { t } from './i18n';
export function unitType(area: number) {
  if (area < 290) return { category: 'studio', label: t("細開放式") };
  if (area < 300) return { category: 'studio', label: t("大開放式") };
  if (area <= 410) return { category: 'oneBed', label: t("一房") };
  if (area <= 480) return { category: 'twoBed', label: t("細兩房") };
  return { category: 'twoBed', label: t("大兩房") };
}
