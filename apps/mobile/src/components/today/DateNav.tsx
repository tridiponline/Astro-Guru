import { StyleSheet, View } from 'react-native';
import { addDays } from '@astro-guru/astrology-engine';
import { useDateFormatter, useT } from '@/lib/i18n';
import { space } from '@/lib/theme';
import { AppText, Button, IconButton } from '../ui';

/** ‹ date › row (no date picker on native yet); "Today" joins the row when another date is shown. */
export function DateNav({ date, today, onGo }: { date: string; today: string | null; onGo: (date: string) => void }) {
  const t = useT();
  const formatDate = useDateFormatter();
  return (
    <View role="navigation" accessibilityLabel={t('ui.dateNavigation')} style={styles.row}>
      <View style={styles.stepper}>
        <IconButton icon="chevronLeft" label={t('common.previous')} onPress={() => onGo(addDays(date, -1))} />
        <AppText variant="data" style={styles.date}>
          {formatDate(date, 'medium')}
        </AppText>
        <IconButton icon="chevronRight" label={t('common.next')} onPress={() => onGo(addDays(date, 1))} />
      </View>
      {today && date !== today ? <Button label={t('common.today')} onPress={() => onGo(today)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  stepper: { flexDirection: 'row', alignItems: 'center', flexGrow: 1, flexBasis: 240 },
  date: { flex: 1, textAlign: 'center' },
});
