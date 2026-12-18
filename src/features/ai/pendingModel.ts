/**
 * Hand-off from the Generate 3D screen back to the open studio: "use this model".
 * The studio consumes it when it regains focus; `then` asks it to continue to another screen
 * once the model is applied and saved (e.g. back to the commercial that needed a 3D model).
 */
export interface PendingModel {
  assetId: string;
  then?: 'commercial';
}

const pending = new Map<string, PendingModel>();

export const setPendingModel = (projectId: string, assetId: string, then?: PendingModel['then']) => pending.set(projectId, { assetId, then });
export function takePendingModel(projectId: string): PendingModel | null {
  const p = pending.get(projectId) ?? null;
  pending.delete(projectId);
  return p;
}
