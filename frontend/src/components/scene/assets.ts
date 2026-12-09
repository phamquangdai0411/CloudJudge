// 3D objects cut from the reference mock-ups by frontend/scripts/extract_3d_assets.py (RGBA WebP, local).
// Clouds are not here: they are drawn in SVG (Cloud3D) so they stay sharp and can drift.
import islandCube from '../../assets/3d/island-cube.webp'
import cloudBolt from '../../assets/3d/cloud-bolt.webp'
import laptopIsland from '../../assets/3d/laptop-island.webp'
import magnifier from '../../assets/3d/magnifier.webp'
import cube from '../../assets/3d/cube.webp'
import bolt from '../../assets/3d/bolt.webp'
import medal from '../../assets/3d/medal.webp'
import errorX from '../../assets/3d/error-x.webp'
import warning from '../../assets/3d/warning.webp'
import clock from '../../assets/3d/clock.webp'
import document from '../../assets/3d/document.webp'
import booksCube from '../../assets/3d/books-cube.webp'
import gradCap from '../../assets/3d/grad-cap.webp'
import classroom from '../../assets/3d/classroom.webp'
import shieldIsland from '../../assets/3d/shield-island.webp'
import teachScene from '../../assets/3d/teach-scene.webp'
import folderCode from '../../assets/3d/folder-code.webp'

export const ART = {
  islandCube,
  cloudBolt,
  laptopIsland,
  magnifier,
  cube,
  bolt,
  medal,
  errorX,
  warning,
  clock,
  document,
  booksCube,
  gradCap,
  classroom,
  shieldIsland,
  teachScene,
  folderCode,
} as const
export type ArtName = keyof typeof ART
