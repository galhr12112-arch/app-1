import { useEffect, useMemo } from 'react';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';

import { useFrame, useThree } from './fiber';

export const DOF_SUPPORTED = true;

/**
 * Bokeh depth of field (web/WebGL2). Takes over rendering with priority 1:
 * scene → bokeh blur by depth → tone-mapped output.
 */
export function DepthOfField({ focus, blur }: { focus: number; blur: number }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);

  const { composer, bokeh } = useMemo(() => {
    const c = new EffectComposer(gl);
    c.addPass(new RenderPass(scene, camera));
    const b = new BokehPass(scene, camera, { focus, aperture: 0.002, maxblur: 0.01 });
    c.addPass(b);
    c.addPass(new OutputPass());
    return { composer: c, bokeh: b };
    // Rebuild only when the GL context/scene/camera change; focus & blur are uniforms.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, scene, camera]);

  useEffect(() => {
    resizeComposer(composer, size.width, size.height, gl.getPixelRatio());
    invalidate();
  }, [composer, size, gl, invalidate]);

  useEffect(() => {
    setBokeh(bokeh, focus, blur);
    invalidate();
  }, [bokeh, focus, blur, invalidate]);

  useEffect(() => () => composer.dispose(), [composer]);

  useFrame((_, delta) => composer.render(delta), 1);
  return null;
}

function resizeComposer(c: EffectComposer, w: number, h: number, dpr: number) {
  c.setPixelRatio(dpr);
  c.setSize(w, h);
}

function setBokeh(pass: BokehPass, focus: number, blur: number) {
  const u = pass.uniforms as Record<string, { value: number }>;
  u.focus.value = focus;
  u.aperture.value = 0.0004 + blur * 0.006;
  u.maxblur.value = 0.003 + blur * 0.012;
}
