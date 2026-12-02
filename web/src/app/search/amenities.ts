/**
 * Amenity keys the filter offers (the seed catalog's set). Hotels may carry other keys an admin typed; those still
 * show on cards, with the raw key as label, but cannot be filtered on until they are added here and to the messages.
 */
export const AMENITIES = [
  'wifi',
  'breakfast',
  'air-conditioning',
  'pool',
  'spa',
  'hammam',
  'restaurant',
  'rooftop-terrace',
  'parking',
  'airport-shuttle',
] as const;

export type Amenity = (typeof AMENITIES)[number];

export function isAmenity(value: string): value is Amenity {
  return (AMENITIES as readonly string[]).includes(value);
}
