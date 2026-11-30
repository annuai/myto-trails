// The ways cloud sync encryption fails, each with a message written for the rider.

export type SyncCryptoErrorCode =
  | 'weak-passphrase' | 'bad-recovery-code' | 'wrong-secret' | 'bad-keyring' | 'newer-version' | 'key-changed'
  | 'bad-input' | 'corrupt' | 'too-large' | 'file-changed';

const messages: Record<SyncCryptoErrorCode, string> = {
  'weak-passphrase': 'Use a passphrase of at least 10 characters.',
  'bad-recovery-code': 'That recovery code has a typing mistake. Check it and try again.',
  'wrong-secret': 'Wrong passphrase or recovery code.',
  'bad-keyring': 'The cloud key could not be read, so nothing was unlocked.',
  'newer-version': 'Your cloud copy was set up by a newer version of Myto Moto. Update the app and try again.',
  'key-changed': 'Sync was reset. Unlock again.',
  'bad-input': 'This item cannot be synced.',
  corrupt: 'A synced item is damaged or was changed, and was not used.',
  'too-large': 'This item is too large to sync.',
  'file-changed': 'The file changed while it was being prepared. It will be tried again.',
};

export class SyncCryptoError extends Error {
  constructor(readonly code: SyncCryptoErrorCode) { super(messages[code]); this.name = 'SyncCryptoError'; }
}
