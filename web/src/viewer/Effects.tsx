"use client";

// Post-processing for the medium and high tiers. Loaded on demand (see
// SeatScene), so weak devices do not download it. It renders to its own
// buffer, so tone mapping runs as the last effect (the renderer's own tone
// mapping is bypassed).

import { Bloom, EffectComposer, N8AO, ToneMapping } from "@react-three/postprocessing";
import { type EffectComposer as Composer, ToneMappingMode } from "postprocessing";
import type { ComponentProps, Ref } from "react";
import type { LightMode } from "@/theme";
import SpeedBlur from "./SpeedBlur";

interface Props {
  light: LightMode;
  /** Ambient occlusion (high tier only). */
  occlusion: boolean;
  moving: ComponentProps<typeof SpeedBlur>["moving"];
  /** The composer, for compiling its passes ahead of the first frame. */
  composer: Ref<Composer>;
}

export default function Effects({ light, occlusion, moving, composer }: Props) {
  return (
    <EffectComposer ref={composer} multisampling={4}>
      {occlusion ? <N8AO aoRadius={0.9} distanceFalloff={0.6} intensity={2.2} quality="performance" halfRes /> : <></>}
      <SpeedBlur moving={moving} />
      <Bloom
        intensity={light === "evening" ? 0.8 : 0.15}
        // High enough that lit faces and clothes in the front rows do not bloom.
        luminanceThreshold={light === "evening" ? 1.05 : 1.15}
        luminanceSmoothing={0.2}
        mipmapBlur
      />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}
