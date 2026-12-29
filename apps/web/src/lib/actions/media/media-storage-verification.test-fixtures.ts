import sharp from "sharp";

export function createMediaVerificationJpegFixture(): Promise<Buffer> {
  return sharp({ create: { width: 3, height: 2, channels: 3, background: "red" } }).jpeg().toBuffer();
}
