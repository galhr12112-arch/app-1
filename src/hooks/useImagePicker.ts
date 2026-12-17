import * as ImagePicker from 'expo-image-picker';
import { useCallback, useState } from 'react';
import { Linking, Platform } from 'react-native';

import type { PickedImage } from '@/features/projects/types';

export type ImageSource = 'library' | 'camera';

export interface PickResult {
  image: PickedImage | null;
  /** Human-readable reason when nothing was picked for a reason other than cancelling. */
  error: string | null;
  /** True when the user must enable access in system settings. */
  permissionBlocked: boolean;
}

const OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ['images'],
  allowsEditing: false,
  quality: 0.9,
  exif: false,
};

/** Wraps expo-image-picker with permission handling and a normalised result. */
export function useImagePicker() {
  const [busy, setBusy] = useState(false);

  const pick = useCallback(async (source: ImageSource): Promise<PickResult> => {
    setBusy(true);
    try {
      if (source === 'camera') {
        if (Platform.OS === 'web') {
          return { image: null, error: 'Camera capture is available in the iOS and Android apps.', permissionBlocked: false };
        }
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          return { image: null, error: 'Camera access is off for SPIN3D.', permissionBlocked: !perm.canAskAgain };
        }
      }
      // The library picker (PHPicker on iOS, the system photo picker on Android) runs out of process
      // and needs no media-library permission, so it is never gated on one.

      const result =
        source === 'camera' ? await ImagePicker.launchCameraAsync(OPTIONS) : await ImagePicker.launchImageLibraryAsync(OPTIONS);
      if (result.canceled || !result.assets?.[0]) return { image: null, error: null, permissionBlocked: false };

      const asset = result.assets[0];
      if (asset.type && asset.type !== 'image') {
        return { image: null, error: 'Please choose a photo, not a video.', permissionBlocked: false };
      }
      return {
        image: {
          uri: asset.uri,
          mimeType: asset.mimeType ?? 'image/jpeg',
          width: asset.width,
          height: asset.height,
        },
        error: null,
        permissionBlocked: false,
      };
    } catch (e) {
      return { image: null, error: e instanceof Error ? e.message : 'Could not open the picker.', permissionBlocked: false };
    } finally {
      setBusy(false);
    }
  }, []);

  return { pick, busy, openSettings: () => Linking.openSettings() };
}
