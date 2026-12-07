import { useEffect, useState } from 'react';
import { ensureUploader, isDomainAdmin } from '../lib/firebase';
import { staffDevice } from '../lib/inquiry-store';
import { isListedAdmin } from '../lib/store';
import { useUser } from './use-auth';

export type StaffState =
  | { state: 'loading' }
  | { state: 'staff'; name: string; admin: boolean }
  | { state: 'not' }
  | { state: 'error' };

/**
 * Whether this device may work inquiries for the meet: an admin signed in with Google, or a device unlocked with the meet's
 * Staff QR. A device nobody signed in on is signed in anonymously first (the Staff QR unlocks that account). `recheck`
 * asks again (after unlocking).
 */
export function useStaff(meetId: string, recheck = 0): StaffState {
  const user = useUser();
  const [res, setRes] = useState<{ for: string; value: StaffState } | null>(null);
  const key = `${meetId}#${user?.uid ?? ''}#${recheck}`;

  useEffect(() => {
    if (user === undefined) return;
    if (user === null) { void ensureUploader().catch(() => setRes({ for: key, value: { state: 'error' } })); return; }
    let live = true;
    (async (): Promise<StaffState> => {
      if (!user.isAnonymous) {
        const admin = isDomainAdmin(user.email, user.emailVerified) || (!!user.email && await isListedAdmin(user.email));
        if (admin) return { state: 'staff', name: user.displayName || user.email || 'Admin', admin: true };
      }
      const d = await staffDevice(meetId);
      return d ? { state: 'staff', name: d.name, admin: false } : { state: 'not' };
    })().then((value) => live && setRes({ for: key, value }), () => live && setRes({ for: key, value: { state: 'error' } }));
    return () => { live = false; };
  }, [user, meetId, key]);

  return res?.for === key ? res.value : { state: 'loading' };
}

/** Admins only (Google): undefined while checking. */
export function useAdmin(): boolean | undefined {
  const user = useUser();
  const [res, setRes] = useState<{ uid: string; ok: boolean } | null>(null);
  const google = !!user && !user.isAnonymous;
  const domain = google && isDomainAdmin(user.email, user.emailVerified);
  useEffect(() => {
    if (!user || !google || domain) return;
    let live = true;
    void isListedAdmin(user.email ?? '').then((ok) => live && setRes({ uid: user.uid, ok }), () => live && setRes({ uid: user.uid, ok: false }));
    return () => { live = false; };
  }, [user, google, domain]);
  if (user === undefined) return undefined;
  if (!google) return false;
  if (domain) return true;
  return res?.uid === user.uid ? res.ok : undefined;
}
