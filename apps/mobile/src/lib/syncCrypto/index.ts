// End-to-end encryption for cloud sync (docs/sync-design.md). Pure; the phone's files are in `deviceFiles.ts`.

export { BLOB_CHUNK_BYTES, MAX_BLOB_BYTES, blobIdOf, decryptBlob, encryptBlob, encryptedBlobSize, type ByteSink } from './blobs';
export { SyncCryptoError, type SyncCryptoErrorCode } from './errors';
export { KDF_MAX_N, KDF_MIN, changePassphrase, changeRecoveryCode, createKeyring, isPassphraseLongEnough, parseKeyring, unlockWithPassphrase, unlockWithRecoveryCode, type KeySlot, type Keyring, type Progress } from './keyring';
export { deriveSyncKeys, opaqueId, type SyncKeys, type UnlockedKey } from './keys';
export { formatRecoveryCode, normalizeRecoveryText, parseRecoveryCode } from './recoveryCode';
export { MAX_ENC_CHARS, MAX_RECORD_PLAIN_BYTES, openRecord, sealRecord, type RecordPlain, type SealedRecord } from './records';
