/**
 * Hand-off from the Generate 3D screen back to the open studio: "use this model".
 * The studio consumes it when it regains focus.
 */
const pending = new Map<string, string>();

export const setPendingModel = (projectId: string, assetId: string) => pending.set(projectId, assetId);
export function takePendingModel(projectId: string): string | null {
  const id = pending.get(projectId) ?? null;
  pending.delete(projectId);
  return id;
}
