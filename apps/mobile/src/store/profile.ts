// The rider's licence, vehicle, emergency contacts, medical details and document photos. They stay on the phone.

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { uid } from '@/lib/id';
import type { DocKind, DocPhoto } from '@/lib/localMedia/types';
import { storage } from './persist';
import { noteRemoved } from './syncLocal';

/** A driving licence's holder, number, classes and validity. */
export type Licence = { holder: string; number: string; classes: string[]; validTill?: string; rto?: string; updatedAt?: number };
export type Vehicle = {
  regNo: string; model: string; ownerName: string; rcValidTill?: string; /** Optional, kept for easy reference. */ engineNo?: string; chassisNo?: string;
  insurer?: string; policyNo?: string; insuranceValidTill?: string; pucValidTill?: string; updatedAt?: number;
};
/** An emergency contact. */
export type Contact = { id: string; name: string; phone: string; relation: string; primary: boolean; updatedAt?: number };
/** `organDonor` is left unset until the rider answers, so a rider who never did is not shown as having said no. */
export type Medical = { bloodGroup?: string; notes?: string; organDonor?: boolean; updatedAt?: number };

type State = {
  licence?: Licence; vehicle?: Vehicle; contacts: Contact[]; medical: Medical; /** Metadata of the document photos; the files are in lib/localMedia. */ photos: DocPhoto[];
  /** When the rider removed the licence or vehicle. Without it sync cannot tell "removed" from "never filled in", and would bring it back. */
  cleared?: { licence?: number; vehicle?: number };
  setLicence: (l: Licence | undefined) => void;
  setVehicle: (v: Vehicle | undefined) => void;
  setMedical: (m: Medical) => void;
  addContact: (c: Omit<Contact, 'id' | 'primary'>) => void;
  removeContact: (id: string) => void;
  makePrimary: (id: string) => void;
  addPhoto: (p: DocPhoto) => void;
  removePhoto: (id: string) => void;
  photosOf: (docKind: DocKind) => DocPhoto[];
  /** Used by import: overwrite the whole profile. */
  restore: (p: Pick<State, 'licence' | 'vehicle' | 'contacts' | 'medical' | 'photos'>) => void;
  wipe: () => void;
};

/** The profile store. */
export const useProfile = create<State>()(
  persist(
    (set, get) => ({
      contacts: [], medical: {}, photos: [],
      setLicence: (licence) => set((s) => ({ licence: licence && { ...licence, updatedAt: Date.now() }, ...(!licence && s.licence ? { cleared: { ...s.cleared, licence: Date.now() } } : {}) })),
      setVehicle: (vehicle) => set((s) => ({ vehicle: vehicle && { ...vehicle, updatedAt: Date.now() }, ...(!vehicle && s.vehicle ? { cleared: { ...s.cleared, vehicle: Date.now() } } : {}) })),
      setMedical: (medical) => set({ medical: { ...medical, updatedAt: Date.now() } }),
      addContact: (c) => set((s) => ({ contacts: [...s.contacts, { ...c, id: uid(), primary: s.contacts.length === 0, updatedAt: Date.now() }] })),
      removeContact: (id) => set((s) => {
        noteRemoved('contact', [id]);
        const left = s.contacts.filter((c) => c.id !== id);
        // Stamped, here and in `makePrimary`: between phones the latest choice of primary contact wins.
        if (left.length && !left.some((c) => c.primary)) left[0] = { ...left[0], primary: true, updatedAt: Date.now() };
        return { contacts: left };
      }),
      makePrimary: (id) => set((s) => ({ contacts: s.contacts.map((c) => (c.primary === (c.id === id) ? c : { ...c, primary: c.id === id, updatedAt: Date.now() })) })),
      addPhoto: (p) => set((s) => ({ photos: [...s.photos, p] })),
      removePhoto: (id) => { noteRemoved('document', [id]); set((s) => ({ photos: s.photos.filter((p) => p.id !== id) })); },
      photosOf: (docKind) => get().photos.filter((p) => p.docKind === docKind),
      restore: (p) => set(p),
      wipe: () => set({ licence: undefined, vehicle: undefined, contacts: [], medical: {}, photos: [], cleared: undefined }),
    }),
    { name: 'myto-profile', storage },
  ),
);
