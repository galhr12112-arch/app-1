/**
 * Depth of field is not enabled on iOS/Android yet: the post-processing chain needs
 * float render targets + depth textures, which haven't been validated on expo-gl devices.
 * The setting is saved with the scene and renders in the web studio.
 */
export const DOF_SUPPORTED = false;

export function DepthOfField(_props: { focus: number; blur: number }) {
  return null;
}
