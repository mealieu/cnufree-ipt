import React from 'react';
import type { CSSProperties } from 'react';

export type ScanDirection = 'vertical' | 'horizontal' | 'diagonal';
export type MouseMode = 'repel' | 'attract';
export type ClickEffect = 'ping' | 'none';

export interface ScannerProps {
  color1?: string;
  color2?: string;
  color3?: string;
  speed?: number;
  sweepSpeed?: number;
  sweepWidth?: number;
  trail?: number;
  reverse?: boolean;
  scale?: number;
  frequency?: number;
  ripple?: number;
  bandDensity?: number;
  lineWidth?: number;
  glow?: number;
  scanDirection?: ScanDirection;
  colorSpread?: number;
  brightness?: number;
  vignette?: number;
  scanline?: boolean;
  scanlineIntensity?: number;
  grain?: boolean;
  grainIntensity?: number;
  opacity?: number;
  mouseInteraction?: boolean;
  mouseRadius?: number;
  mouseStrength?: number;
  mouseMode?: MouseMode;
  clickEffect?: ClickEffect;
  intro?: boolean;
  lightMode?: boolean;
  dpr?: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * Native fallback for Scanner (WebGL2 background shader runs on web via Scanner.web.tsx).
 */
const Scanner: React.FC<ScannerProps> = () => null;

export default Scanner;
