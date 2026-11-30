import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { activityPermission, type ActivityPermission } from './osActivity';

/** The motion permission as it stands, read again when the app comes back (from Settings, say). Never asks. */
export function useActivityPermission(): ActivityPermission {
  const [permission, setPermission] = useState<ActivityPermission>('unsupported');
  useEffect(() => {
    const read = () => void activityPermission().then(setPermission);
    read();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') read(); });
    return () => sub.remove();
  }, []);
  return permission;
}
