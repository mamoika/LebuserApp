import { Chip } from '@holakirr/snow-ui';
import { ShoppingCart } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatTrolleyCode, normalizeTrolleyNumbers } from '../../lib/trolleyCodes';

const MOVEMENT_COLORS = {
  loaded_clean: 'blue',
  left_at_laundry: 'grey',
  left_at_client: 'green',
  collected_empty: 'grey',
  collected_dirty: 'orange',
  received_dirty: 'indigo',
};

function TrolleyMovementRows({ movements }) {
  const { t } = useTranslation();
  return (
    <dl className="live-course-trolley-rows">
      {Object.entries(MOVEMENT_COLORS).map(([kind, color]) => {
        const numbers = normalizeTrolleyNumbers(
          movements.filter(movement => movement.kind === kind).map(movement => movement.trolley_no),
        );
        if (!numbers.length) return null;
        return (
          <div className="live-course-trolley-row" key={kind}>
            <dt>{t(`course.trolleyMovements.${kind}`)}</dt>
            <dd>
              {numbers.map(number => <Chip key={number} color={color}>{formatTrolleyCode(number)}</Chip>)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export default function CourseTrolleyMovements({ movements, overview = false }) {
  const { t } = useTranslation();
  if (!overview) {
    return movements?.length ? <TrolleyMovementRows movements={movements} /> : null;
  }

  return (
    <section className="live-course-card live-course-trolleys" aria-labelledby="live-course-trolleys-title">
      <header className="live-course-card-header">
        <h3 id="live-course-trolleys-title"><ShoppingCart size={17} aria-hidden="true" /> {t('course.trolleyMovements.title')}</h3>
      </header>
      {movements?.length
        ? <TrolleyMovementRows movements={movements} />
        : <p>{t(movements == null ? 'course.trolleyMovements.unavailable' : 'course.trolleyMovements.empty')}</p>}
    </section>
  );
}
