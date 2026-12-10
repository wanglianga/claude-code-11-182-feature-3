import type { ReceiptStatus } from '../types';
import { useLang } from '../state/store';
import type { StringKey } from '../i18n/strings';

export default function StatusBadge({ status }: { status: ReceiptStatus }) {
  const { t } = useLang();
  return (
    <span className={`badge ${status}`} data-testid={`status-badge-${status}`}>
      {t(`status.${status}` as StringKey)}
    </span>
  );
}
