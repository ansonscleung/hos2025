import { english, t } from '../i18n';

type Props = { count: number; total: number; overall?: boolean };

export function Availability({ count, total, overall }: Props) {
  const value = (
    <strong className={overall ? 'text-[var(--accent)]' : 'text-lg text-[var(--accent)]'}>
      {count.toLocaleString('en-HK')}
    </strong>
  );
  const size = total.toLocaleString('en-HK');
  if (english) return <>{value} of {size} flats available</>;
  return <>{overall ? t('totalAvailable') : t('remainingFlats')} {value} / {size} {t('flats')}</>;
}
