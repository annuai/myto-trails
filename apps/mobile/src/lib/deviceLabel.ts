import { Platform } from 'react-native';

/** How this phone is named to the rider's others: "From your iPhone". Two phones of one kind share a name; the place is what matters. */
export const deviceLabel = (): string => (Platform.OS === 'ios' ? 'iPhone' : 'Android phone');
