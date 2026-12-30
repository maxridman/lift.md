import { PHOTO_SIDE } from "../engine/photo";

/** Faces sit above the middle of a tall picture, so the square is taken a bit higher there. */
const TALL_TOP = 0.25;
const QUALITY = 0.88;

/** The square of a picture that becomes the photo. */
export function squareOf(width: number, height: number) {
  const side = Math.min(width, height);
  return { x: (width - side) / 2, y: (height - side) * TALL_TOP, side };
}

/**
 * The chosen picture as a small square JPEG in base64, redrawn in the browser:
 * a phone's 10 MB photo never travels, nor does the place stored in it.
 * Throws when the browser can't open the file as a picture.
 */
export async function squarePhoto(file: Blob): Promise<string> {
  const picture = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const canvas = document.createElement("canvas");
    canvas.width = PHOTO_SIDE;
    canvas.height = PHOTO_SIDE;
    const draw = canvas.getContext("2d");
    if (!draw) throw new Error("no canvas");
    // JPEG has no transparency: a cut-out PNG gets white, not black.
    draw.fillStyle = "white";
    draw.fillRect(0, 0, PHOTO_SIDE, PHOTO_SIDE);
    draw.imageSmoothingQuality = "high";
    const { x, y, side } = squareOf(picture.width, picture.height);
    draw.drawImage(picture, x, y, side, side, 0, 0, PHOTO_SIDE, PHOTO_SIDE);
    return canvas.toDataURL("image/jpeg", QUALITY).split(",")[1] ?? "";
  } finally {
    picture.close();
  }
}
