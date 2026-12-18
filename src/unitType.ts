import { t } from './i18n';
export function unitType(area: number) {
  if (area < 290) return { category: 'studio', label: t('smallStudio') };
  if (area < 300) return { category: 'studio', label: t('largeStudio') };
  if (area <= 410) return { category: 'oneBed', label: t('oneBedroom') };
  if (area <= 480) return { category: 'twoBed', label: t('smallTwoBedroom') };
  if (area <= 580) return { category: 'twoBed', label: t('largeTwoBedroom') };
  return { category: 'threeBed', label: t('threeBedroom') };
}
