/**
 * The rule for typing. While a ride is recording, or an unfinished one is waiting to be recovered
 * (the phone may still be riding), the vehicle must be reliably stopped, or the ride paused with nothing saying it moves: a rider
 * who forgot to resume (or an auto-pause not yet undone) is still riding. With no ride in progress, always.
 * Opening navigation is looser on purpose (features/group/useCanNavigate): pausing is the rider's way in when the detector lags.
 */
export const canTypeNow = ({ riding, unfinished, stopped, paused = false, moving = false }: { riding: boolean; unfinished: boolean; stopped: boolean; paused?: boolean; /** the motion detector says riding or crawling */ moving?: boolean }) =>
  (!riding && !unfinished) || stopped || (paused && !moving);

/**
 * Typing is checked when a note is opened, not while it is written. Once the sheet was open with typing allowed it stays
 * unlocked until it closes: a change in motion (a GPS blip, a rolling start) must never take the field away mid-sentence.
 */
export const nextUnlocked = (unlocked: boolean, { open, canType }: { open: boolean; canType: boolean }) => open && (unlocked || canType);
export const noteFieldShown = ({ open, canType, unlocked }: { open: boolean; canType: boolean; unlocked: boolean }) => open && (unlocked || canType);
