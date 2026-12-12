export type TravelMode = 'walking' | 'running' | 'cycling' | 'driving' | 'direct' | 'flying' | 'custom';

export interface MotionProfile {
  /** default cruise speed in km/h */
  speedKmh: number;
  /** acceleration / deceleration in m/s² */
  accel: number;
  /** routing profile used for road geometry; null = straight line / great circle */
  routing: 'foot' | 'bike' | 'car' | null;
}

export const PROFILES: Record<TravelMode, MotionProfile> = {
  walking: { speedKmh: 5, accel: 0.5, routing: 'foot' },
  running: { speedKmh: 10, accel: 0.8, routing: 'foot' },
  cycling: { speedKmh: 24, accel: 0.6, routing: 'bike' },
  driving: { speedKmh: 50, accel: 2.0, routing: 'car' },
  direct: { speedKmh: 5, accel: 0.5, routing: null },
  flying: { speedKmh: 850, accel: 1.5, routing: null },
  custom: { speedKmh: 30, accel: 1.0, routing: null },
};

export const kmhToMs = (kmh: number) => kmh / 3.6;
export const msToKmh = (ms: number) => ms * 3.6;
