import { useCallback, useImperativeHandle, useRef, type Ref } from 'react';
import { StyleSheet } from 'react-native';
import { Skia, type SkCanvas, type SkImage } from '@shopify/react-native-skia';
import type { SharedValue } from 'react-native-reanimated';
import { SkiaCamera, type SkiaCameraRef } from 'react-native-vision-camera-skia';
import { usePhotoOutput, type CameraDevice, type Frame } from 'react-native-vision-camera';
import { filmEffect } from '@/lib/film/skiaFilm';

export type LiveCameraHandle = {
  /** Takes the full-resolution photo and returns its file address. */
  capture: (flashMode: 'off' | 'auto' | 'on') => Promise<string>;
  /** Focuses on a point of the viewfinder. Never rejects. */
  focus: (at: { x: number; y: number }) => Promise<void>;
};

/**
 * One viewfinder: the camera session (made by SkiaCamera) and the photo output it feeds, mounted and unmounted together.
 * The output must not outlive the session: when it was made by the screen around the Modal, every reopen moved the same output into a new
 * session, and the old session, freed later by the garbage collector, aborted the app detaching it (SIGABRT in
 * -[AVCaptureOutput detachFromFigCaptureSession:], Sentry MYTO-MOBILE-6). Never dispose() the output by hand: the session still holds it.
 */
export function LiveCamera({ ref, device, zoom, uniforms }: { ref: Ref<LiveCameraHandle>; device: CameraDevice; zoom: number; uniforms: SharedValue<Record<string, number[]>> }) {
  // JPEG, not the camera's default of its native format (HEIC on an iPhone): the rest of the app, Skia included, reads JPEG.
  const photoOutput = usePhotoOutput({ containerFormat: 'jpeg' });
  const cam = useRef<SkiaCameraRef>(null);

  useImperativeHandle(ref, () => ({
    capture: async (flashMode) => `file://${(await photoOutput.capturePhotoToFile({ flashMode }, {})).filePath}`,
    focus: async (at) => {
      try { await cam.current?.focusTo(at); } catch { /* no frame yet, or this camera cannot focus */ }
    },
  }), [photoOutput]);

  // One closure for the camera's whole life: a new one (any re-render of the screen) would make the camera rebuild its frame
  // output while frames are in flight. The per-frame Skia objects are disposed so a long session does not grow without bound.
  const onFrame = useCallback((frame: Frame, render: (draw: (state: { frameTexture: SkImage; canvas: SkCanvas }) => void) => void) => {
    'worklet';
    // Read here: the frame is only valid until the end of this call. A front camera's frame is mirrored; it comes out upside-down in the viewfinder, so it is turned half way round (the app's own fix, seen on a phone 2026-12-06).
    const selfie = frame.isMirrored;
    const rawW = frame.width;
    const rawH = frame.height;
    render(({ frameTexture, canvas }) => {
      'worklet';
      if (!filmEffect) return;
      const landscape = frame.orientation === 'left' || frame.orientation === 'right';
      const w = landscape ? frame.height : frame.width;
      const h = landscape ? frame.width : frame.height;
      const builder = Skia.RuntimeShaderBuilder(filmEffect);
      const u = uniforms.value;
      for (const key in u) builder.setUniform(key, key === 'size' ? [w, h] : u[key]!);
      const filter = Skia.ImageFilter.MakeRuntimeShader(builder, null, null);
      const paint = Skia.Paint();
      paint.setImageFilter(filter);
      if (selfie) canvas.rotate(180, rawW / 2, rawH / 2);
      canvas.drawImage(frameTexture, 0, 0, paint);
      paint.dispose(); filter.dispose(); builder.dispose();
    });
    frame.dispose();
  }, [uniforms]);

  return (
    <SkiaCamera
      ref={cam}
      style={StyleSheet.absoluteFill}
      device={device}
      isActive
      zoom={zoom}
      outputs={[photoOutput]}
      // The photo is saved upright for how the phone is held, though the screen itself stays in portrait.
      orientationSource="device"
      pixelFormat="yuv"
      enablePreviewSizedOutputBuffers
      onFrame={onFrame}
    />
  );
}
