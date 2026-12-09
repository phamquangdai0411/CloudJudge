// Page illustrations composed from the 3D cut-outs and SVG clouds. Every scene is decorative (aria-hidden).
import { CloudPiece, Orbit, Piece, Scene } from './Art'
import type { CSSProperties } from 'react'
import { Cloud3D } from './Cloud3D'

type SceneProps = { className?: string }

/** Login (mock-up 01): floating island with the code cube and a lightning bolt. */
export function LoginScene({ className }: SceneProps) {
  return (
    <Scene ratio="640 / 560" className={className}>
      <Orbit className="left-[2%] top-[44%] w-[96%]" />
      <Piece art="islandCube" className="left-0 top-0 w-full" motion="bob" depth={8} timing={{ duration: '8s', lift: '-8px' }} />
      <CloudPiece variant={1} className="left-[14%] top-[46%] w-[38%]" depth={14} timing={{ duration: '6s', delay: '-2s' }} />
      <CloudPiece variant={2} className="left-[52%] top-[50%] w-[30%]" depth={16} timing={{ duration: '7s', delay: '-4s' }} />
      <CloudPiece variant={0} className="-left-[6%] top-[70%] w-[34%]" depth={22} />
      <CloudPiece variant={2} className="right-[-4%] top-[74%] w-[30%]" depth={22} timing={{ delay: '-3s' }} />
    </Scene>
  )
}

/** Register (mock-up 03): laptop on a floating island with waterfalls. */
export function RegisterScene({ className }: SceneProps) {
  return (
    <Scene ratio="640 / 520" className={className}>
      <Orbit className="left-[4%] top-[40%] w-[92%]" />
      <Piece art="laptopIsland" className="left-0 top-[2%] w-full" motion="bob" depth={8} timing={{ duration: '8s', lift: '-8px' }} />
      <CloudPiece variant={0} className="left-[10%] top-[-2%] w-[30%]" depth={6} />
      <CloudPiece variant={1} className="-left-[4%] top-[70%] w-[32%]" depth={20} timing={{ delay: '-2s' }} />
      <CloudPiece variant={2} className="right-[-2%] top-[72%] w-[30%]" depth={20} timing={{ delay: '-4s' }} />
    </Scene>
  )
}

/** Session restore / admin (mock-up 02): CloudJudge cloud with a bolt on a glowing pedestal. */
export function PedestalScene({ className }: SceneProps) {
  return (
    <Scene ratio="1 / 0.9" className={className}>
      <svg viewBox="0 0 200 80" className="absolute left-[12%] top-[66%] w-[76%]" aria-hidden="true">
        <defs>
          <linearGradient id="ped-top" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#cfe2fb" />
          </linearGradient>
          <linearGradient id="ped-side" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#bcd6f8" />
            <stop offset="1" stopColor="#8fb7ee" />
          </linearGradient>
        </defs>
        <path d="M8 30v18c0 12 41 22 92 22s92-10 92-22V30" fill="url(#ped-side)" />
        <ellipse cx="100" cy="30" rx="92" ry="22" fill="url(#ped-top)" />
        <ellipse cx="100" cy="30" rx="70" ry="15" fill="none" stroke="#60a5fa" strokeOpacity="0.55" strokeWidth="2" />
      </svg>
      <Piece art="cloudBolt" className="left-[18%] top-[4%] w-[64%]" depth={12} timing={{ duration: '6s', lift: '-12px', tilt: ['-2deg', '2deg'] }} />
      <Piece art="cube" className="left-[0%] top-[8%] w-[22%]" depth={18} timing={{ duration: '7s', delay: '-3s', tilt: ['-8deg', '-2deg'] }} />
      <Piece art="bolt" className="right-[2%] top-[0%] w-[16%]" depth={20} timing={{ duration: '5.5s', delay: '-1s', tilt: ['6deg', '12deg'] }} />
      <CloudPiece variant={2} className="-left-[6%] top-[66%] w-[38%]" depth={22} />
      <CloudPiece variant={1} className="right-[-6%] top-[70%] w-[36%]" depth={22} timing={{ delay: '-3s' }} />
    </Scene>
  )
}

/** Problem list (mock-up 04): big code cube in a cloud with a bolt and an orbit. */
export function ProblemsScene({ className }: SceneProps) {
  return (
    <Scene ratio="520 / 260" className={className}>
      <CloudPiece variant={0} className="left-[14%] top-[34%] w-[66%]" depth={6} motion="none" />
      <Orbit className="left-[8%] top-[46%] w-[80%]" />
      <Piece art="cube" className="left-[30%] top-[2%] w-[36%]" depth={12} timing={{ duration: '7s', lift: '-10px', tilt: ['-4deg', '1deg'] }} />
      <Piece art="bolt" className="left-[60%] top-[-4%] w-[20%]" depth={16} timing={{ duration: '6s', delay: '-2s', tilt: ['8deg', '14deg'] }} />
      <Piece art="cube" className="left-[2%] top-[10%] w-[14%]" depth={20} timing={{ duration: '6.5s', delay: '-4s', tilt: ['-14deg', '-6deg'] }} />
      <Piece art="cube" className="right-[0%] top-[44%] w-[15%]" depth={20} timing={{ duration: '7.5s', delay: '-1s', tilt: ['8deg', '14deg'] }} />
      <CloudPiece variant={2} className="left-[48%] top-[56%] w-[40%]" depth={10} timing={{ delay: '-3s' }} />
    </Scene>
  )
}

/** Sad cloud holding a magnifier (mock-up 05): empty search results. */
export function SadCloud({ className }: SceneProps) {
  return (
    <Scene ratio="360 / 200" className={className}>
      {/* Code window card behind the cloud */}
      <svg viewBox="0 0 120 90" className="art-parallax absolute left-[56%] top-[0%] w-[36%]" style={{ '--depth': 8 } as CSSProperties}>
        <rect x="4" y="6" width="112" height="78" rx="12" fill="#eef5ff" stroke="#bcd3f5" strokeWidth="2" />
        <path d="M4 18a12 12 0 0 1 12-12h88a12 12 0 0 1 12 12v6H4z" fill="#cfe0f9" />
        <circle cx="16" cy="15" r="3" fill="#6b8fc8" />
        <circle cx="26" cy="15" r="3" fill="#6b8fc8" />
        <circle cx="36" cy="15" r="3" fill="#6b8fc8" />
        <path d="M44 42l-9 9 9 9M76 42l9 9-9 9M65 38l-10 26" fill="none" stroke="#3b82f6" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="22" y="70" width="56" height="5" rx="2.5" fill="#93b9ea" />
      </svg>
      <span className="art-bob absolute left-[8%] top-[24%] block w-[62%]">
        <Cloud3D variant={1} className="block h-auto w-full drop-shadow-[0_14px_18px_rgba(30,64,175,0.2)]" />
        {/* Face: closed sad eyes, small mouth, blush */}
        <svg viewBox="0 0 220 112" className="absolute inset-0 h-full w-full">
          <path d="M78 64q6-6 12 0M118 64q6-6 12 0" fill="none" stroke="#1e3a5f" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M98 80q6-5 12 0" fill="none" stroke="#1e3a5f" strokeWidth="3" strokeLinecap="round" />
          <ellipse cx="70" cy="76" rx="8" ry="4.5" fill="#fda4af" opacity="0.55" />
          <ellipse cx="138" cy="76" rx="8" ry="4.5" fill="#fda4af" opacity="0.55" />
        </svg>
      </span>
      <Piece art="magnifier" className="left-[52%] top-[34%] w-[22%]" depth={14} timing={{ duration: '5s', tilt: ['-6deg', '4deg'] }} />
    </Scene>
  )
}

/** History (mock-ups 10, 12): clock in a cloud. */
export function HistoryScene({ className }: SceneProps) {
  return (
    <Scene ratio="460 / 250" className={className}>
      <Orbit className="left-[10%] top-[44%] w-[78%]" />
      <Piece art="clock" className="left-[34%] top-[0%] w-[38%]" depth={10} timing={{ duration: '7s', tilt: ['-3deg', '2deg'] }} />
      <CloudPiece variant={0} className="left-[14%] top-[46%] w-[44%]" depth={14} />
      <CloudPiece variant={2} className="left-[48%] top-[50%] w-[42%]" depth={16} timing={{ delay: '-3s' }} />
      <Piece art="bolt" className="left-[66%] top-[-2%] w-[13%]" depth={18} timing={{ duration: '5.5s', delay: '-2s', tilt: ['10deg', '16deg'] }} />
      <Piece art="cube" className="left-[0%] top-[44%] w-[13%]" depth={20} timing={{ duration: '6.5s', delay: '-4s', tilt: ['-14deg', '-6deg'] }} />
      <Piece art="cube" className="right-[0%] top-[8%] w-[12%]" depth={20} timing={{ duration: '7s', delay: '-1s', tilt: ['8deg', '14deg'] }} />
    </Scene>
  )
}

/** Submission detail (mock-up 11): code document with a bolt. */
export function DocumentScene({ className }: SceneProps) {
  return (
    <Scene ratio="420 / 260" className={className}>
      <Piece art="document" className="left-[26%] top-[0%] w-[52%]" depth={10} timing={{ duration: '7s', tilt: ['-3deg', '2deg'] }} />
      <CloudPiece variant={1} className="left-[6%] top-[58%] w-[44%]" depth={16} />
      <CloudPiece variant={0} className="left-[52%] top-[62%] w-[42%]" depth={16} timing={{ delay: '-3s' }} />
      <Piece art="cube" className="left-[0%] top-[10%] w-[14%]" depth={20} timing={{ duration: '6.5s', delay: '-4s', tilt: ['-14deg', '-6deg'] }} />
    </Scene>
  )
}

/** My classes (mock-up 13): books and a code cube on a grassy cloud. */
export function BooksScene({ className }: SceneProps) {
  return (
    <Scene ratio="520 / 280" className={className}>
      <CloudPiece variant={0} className="left-[6%] top-[42%] w-[84%]" depth={6} motion="none" />
      <Piece art="booksCube" className="left-[10%] top-[6%] w-[76%]" depth={10} motion="bob" timing={{ duration: '7s', lift: '-6px' }} />
      <CloudPiece variant={2} className="left-[0%] top-[62%] w-[36%]" depth={16} timing={{ delay: '-2s' }} />
      <CloudPiece variant={1} className="right-[0%] top-[64%] w-[34%]" depth={16} timing={{ delay: '-4s' }} />
      <Piece art="cube" className="left-[0%] top-[0%] w-[13%]" depth={20} timing={{ duration: '6.5s', delay: '-4s', tilt: ['-14deg', '-6deg'] }} />
      <Piece art="cube" className="right-[0%] top-[34%] w-[12%]" depth={20} timing={{ duration: '7s', delay: '-1s', tilt: ['8deg', '14deg'] }} />
    </Scene>
  )
}

/** Class detail (mock-ups 14, 19): graduation cap resting on a cloud with a bolt. */
export function CapScene({ className }: SceneProps) {
  return (
    <Scene ratio="300 / 220" className={className}>
      <CloudPiece variant={1} className="left-[8%] top-[40%] w-[80%]" depth={8} />
      <Piece art="gradCap" className="left-[6%] top-[4%] w-[78%]" depth={12} timing={{ duration: '7s', lift: '-8px', tilt: ['-3deg', '2deg'] }} />
      <Piece art="bolt" className="left-[56%] top-[48%] w-[18%]" depth={16} timing={{ duration: '5.5s', delay: '-2s', tilt: ['8deg', '14deg'] }} />
    </Scene>
  )
}

/** Class workspace banner (mock-up 15): chalkboard on a cloud. */
export function ClassroomScene({ className }: SceneProps) {
  return (
    <Scene ratio="220 / 150" className={className}>
      <Piece art="classroom" className="left-[16%] top-[0%] w-[68%]" depth={6} motion="bob" timing={{ duration: '7s', lift: '-4px' }} />
      <CloudPiece variant={2} className="left-[0%] top-[50%] w-[100%]" depth={8} motion="none" />
    </Scene>
  )
}

/** No permission (mock-up 16): shield with a padlock on a floating island. */
export function ShieldScene({ className }: SceneProps) {
  return (
    <Scene ratio="560 / 470" className={className}>
      <Orbit className="left-[6%] top-[40%] w-[88%]" />
      <Piece art="shieldIsland" className="left-0 top-0 w-full" motion="bob" depth={8} timing={{ duration: '8s', lift: '-8px' }} />
      <CloudPiece variant={0} className="left-[6%] top-[48%] w-[36%]" depth={14} />
      <CloudPiece variant={2} className="left-[54%] top-[46%] w-[34%]" depth={14} timing={{ delay: '-3s' }} />
      <Piece art="cube" className="left-[4%] top-[4%] w-[16%]" depth={20} timing={{ duration: '6.5s', delay: '-4s', tilt: ['-14deg', '-6deg'] }} />
    </Scene>
  )
}

/** Not found (mock-up 17): code folder and a magnifier. */
export function SearchFolderScene({ className }: SceneProps) {
  return (
    <Scene ratio="420 / 260" className={className}>
      <CloudPiece variant={1} className="left-[4%] top-[40%] w-[60%]" depth={6} motion="none" />
      <Piece art="folderCode" className="left-[12%] top-[4%] w-[56%]" depth={10} timing={{ duration: '7s', tilt: ['-2deg', '2deg'] }} />
      <Piece art="magnifier" className="left-[58%] top-[24%] w-[26%]" depth={16} timing={{ duration: '5.5s', delay: '-2s', tilt: ['-8deg', '4deg'] }} />
      <CloudPiece variant={0} className="left-[46%] top-[62%] w-[44%]" depth={16} timing={{ delay: '-3s' }} />
    </Scene>
  )
}

/** Lecturer class list (mock-up 18): cap, books and laptop on a cloud. */
export function TeachScene({ className }: SceneProps) {
  return (
    <Scene ratio="520 / 300" className={className}>
      <CloudPiece variant={0} className="left-[4%] top-[46%] w-[88%]" depth={6} motion="none" />
      <Orbit className="left-[2%] top-[52%] w-[94%]" />
      <Piece art="teachScene" className="left-[8%] top-[0%] w-[80%]" depth={10} motion="bob" timing={{ duration: '7s', lift: '-6px' }} />
      <Piece art="bolt" className="right-[0%] top-[6%] w-[12%]" depth={18} timing={{ duration: '5.5s', delay: '-2s', tilt: ['10deg', '16deg'] }} />
      <Piece art="cube" className="left-[0%] top-[4%] w-[12%]" depth={20} timing={{ duration: '6.5s', delay: '-4s', tilt: ['-14deg', '-6deg'] }} />
      <CloudPiece variant={2} className="left-[44%] top-[70%] w-[40%]" depth={16} timing={{ delay: '-3s' }} />
    </Scene>
  )
}

/** Lecturer class pages (mock-up 20): code folder in a cloud with a bolt. */
export function FolderScene({ className }: SceneProps) {
  return (
    <Scene ratio="420 / 240" className={className}>
      <Piece art="folderCode" className="left-[18%] top-[2%] w-[58%]" depth={10} timing={{ duration: '7s', tilt: ['-2deg', '2deg'] }} />
      <Piece art="bolt" className="left-[66%] top-[-4%] w-[17%]" depth={16} timing={{ duration: '5.5s', delay: '-2s', tilt: ['8deg', '14deg'] }} />
      <CloudPiece variant={0} className="left-[2%] top-[54%] w-[52%]" depth={14} />
      <CloudPiece variant={2} className="left-[44%] top-[58%] w-[50%]" depth={14} timing={{ delay: '-3s' }} />
    </Scene>
  )
}
