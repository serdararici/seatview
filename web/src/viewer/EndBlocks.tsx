"use client";

// Painted stone blocks at the aisle ends with the row number on top:
// one instanced mesh for the blocks and one for the number decals. Each decal
// picks its number from a texture atlas through a per-instance tile index.

import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { aisleEndBlocks, END_BLOCK_SIZE } from "@/engine/layout/amphitheaterLayout";
import type { VenueConfig } from "@/engine/types";
import { colors } from "@/theme";
import { NUMBER_ATLAS_GRID, rowNumberAtlas } from "./scenery/textures";

/** Side of the square number decal on top of a block, in meters. */
const DECAL = 0.27;

export default function EndBlocks({ venue }: { venue: VenueConfig }) {
  const blocks = useMemo(() => aisleEndBlocks(venue), [venue]);
  const [along, radial, height] = END_BLOCK_SIZE;

  const { boxes, decals, atlas, decalMaterial } = useMemo(() => {
    const atlas = rowNumberAtlas(colors.rowNumber);
    const boxGeo = new THREE.BoxGeometry(along, height, radial);
    boxGeo.translate(0, height / 2, 0);
    const boxes = new THREE.InstancedMesh(boxGeo, new THREE.MeshStandardMaterial({ color: colors.endBlock, roughness: 0.85 }), blocks.length);

    const decalGeo = new THREE.PlaneGeometry(DECAL, DECAL);
    // Tile index per instance: row number − 1.
    decalGeo.setAttribute("aTile", new THREE.InstancedBufferAttribute(new Float32Array(blocks.map((b) => b.rowNumber - 1)), 1));
    const decalMaterial = new THREE.MeshStandardMaterial({
      map: atlas,
      transparent: true,
      roughness: 0.8,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const [cols, rows] = NUMBER_ATLAS_GRID;
    decalMaterial.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aTile;")
        .replace(
          "#include <uv_vertex>",
          // Map the plane's 0..1 uv into the tile for this instance. The atlas
          // is not flipped (row 0 at the top), so v is mirrored.
          `#include <uv_vertex>
          vMapUv = (vec2(uv.x, 1.0 - uv.y) + vec2(mod(aTile, ${cols}.0), floor(aTile / ${cols}.0))) / vec2(${cols}.0, ${rows}.0);`,
        );
    };
    const decals = new THREE.InstancedMesh(decalGeo, decalMaterial, blocks.length);
    return { boxes, decals, atlas, decalMaterial };
  }, [blocks, along, radial, height]);

  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    const qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    const qy = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    blocks.forEach((b, i) => {
      // Block aligned with the row: its local +z points along the radius.
      o.position.set(b.x, b.y, b.z);
      o.quaternion.setFromAxisAngle(up, b.angle);
      o.updateMatrix();
      boxes.setMatrixAt(i, o.matrix);
      // Decal flat on top. The text's up direction points toward the stage
      // (local +y → −r), so it reads correctly for someone in the aisle looking
      // down toward the stage, as in the photos.
      o.position.y = b.y + height + 0.002;
      qy.setFromAxisAngle(up, b.angle);
      o.quaternion.copy(qy).multiply(qx);
      o.updateMatrix();
      decals.setMatrixAt(i, o.matrix);
    });
    for (const m of [boxes, decals]) {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }, [blocks, boxes, decals, height]);

  useLayoutEffect(
    () => () => {
      boxes.geometry.dispose();
      (boxes.material as THREE.Material).dispose();
      decals.geometry.dispose();
      decalMaterial.dispose();
      atlas.dispose();
    },
    [boxes, decals, decalMaterial, atlas],
  );

  return (
    <group>
      <primitive object={boxes} receiveShadow />
      <primitive object={decals} />
    </group>
  );
}
