// Back to a recovery code that was shown but not yet confirmed.

import { RecoveryCode } from '@/features/sync/RecoveryCode';
import { BackHeader } from '@/ui/Header';
import { Screen } from '@/ui/Screen';

export default function SyncRecoveryCode() {
  return (
    <Screen>
      <BackHeader title="Sync" />
      <RecoveryCode />
    </Screen>
  );
}
