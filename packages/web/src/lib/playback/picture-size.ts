import { createLive } from '@/lib/live-value';

/** The playing picture's real size, as its engine reports it. */
export const pictureSize = createLive<{
  height: number;
  frameRate?: number;
} | null>(null);

export function notePicture(height?: number, frameRate?: number): void {
  if (height) pictureSize.set({ height, frameRate });
}
