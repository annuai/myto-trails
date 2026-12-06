import { create } from 'zustand';

/** How many of the rider's other phones the server has seen lately, as of the last time this phone asked (HandoffHost). Nothing is known at first, so 0: "Send to other phone" waits for an answer. */
export const useOtherPhones = create<{ count: number; set: (count: number) => void }>((set) => ({ count: 0, set: (count) => set({ count }) }));
