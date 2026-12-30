/** Test-only JPEG headers: enough structure for the checks, not a drawable picture. */
export const jpegSegment = (marker: number, body: number[]): number[] => [
  0xff,
  marker,
  (body.length + 2) >> 8,
  (body.length + 2) & 255,
  ...body,
];

export function jpegBytes({
  width = 320,
  height = 320,
  extra = [],
}: { width?: number; height?: number; extra?: number[] } = {}): Uint8Array {
  return new Uint8Array([
    0xff,
    0xd8,
    ...jpegSegment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0]),
    ...extra,
    ...jpegSegment(0xc0, [8, height >> 8, height & 255, width >> 8, width & 255, 3]),
    ...jpegSegment(0xda, [0]),
    0xff,
    0xd9,
  ]);
}
