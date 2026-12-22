/**
 * Digital Twin Hero SVG Defs & Speaking Figure
 *
 * Verbatim SVG illustration extracted from the original monolith with hex
 * stops supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ui/digital-twin/hero-defs
 */

import type { DigitalTwinHeroPalette } from './types.js';

function part1(p: DigitalTwinHeroPalette): string {
  return `
    <svg viewBox="0 0 400 280" fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <!-- Premium gradients -->
        <linearGradient id="bgGradient" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${p.bg0}"/>
          <stop offset="50%" stop-color="${p.bg1}"/>
          <stop offset="100%" stop-color="${p.bg2}"/>
        </linearGradient>
        
        <linearGradient id="figureGradient" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="${p.fig0}"/>
          <stop offset="100%" stop-color="${p.fig1}"/>
        </linearGradient>
        
        <linearGradient id="trunkGradient" x1="0%" y1="100%" x2="0%" y2="0%">
          <stop offset="0%" stop-color="${p.trunk0}"/>
          <stop offset="40%" stop-color="${p.trunk1}"/>
          <stop offset="100%" stop-color="${p.trunk2}"/>
        </linearGradient>
        
        <linearGradient id="leafGradientA" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${p.leafA0}"/>
          <stop offset="100%" stop-color="${p.trunk2}"/>
        </linearGradient>
        
        <linearGradient id="leafGradientB" x1="100%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="${p.leafB0}"/>
          <stop offset="100%" stop-color="${p.leafB1}"/>
        </linearGradient>
        
        <linearGradient id="leafGradientC" x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stop-color="${p.leafC0}"/>
          <stop offset="100%" stop-color="${p.trunk1}"/>
        </linearGradient>
        
        <linearGradient id="voiceWaveGradient" x1="0%" y1="50%" x2="100%" y2="50%">
          <stop offset="0%" stop-color="${p.wave0}" stop-opacity="0.7"/>
          <stop offset="50%" stop-color="${p.wave1}" stop-opacity="0.5"/>
          <stop offset="100%" stop-color="${p.trunk2}" stop-opacity="0.2"/>
        </linearGradient>
        
        <linearGradient id="mirrorGradient" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${p.mirror0}" stop-opacity="0.3"/>
          <stop offset="100%" stop-color="${p.mirror1}" stop-opacity="0.1"/>
        </linearGradient>
        
        <radialGradient id="glowGradient" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="${p.trunk2}" stop-opacity="0.15"/>
          <stop offset="100%" stop-color="${p.trunk2}" stop-opacity="0"/>
        </radialGradient>
        
        <radialGradient id="warmGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="${p.glow}" stop-opacity="0.2"/>
          <stop offset="100%" stop-color="${p.glow}" stop-opacity="0"/>
        </radialGradient>
        
        <!-- Refined filters -->
        <filter id="softShadow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur in="SourceAlpha" stdDeviation="3"/>
          <feOffset dx="0" dy="2"/>
          <feComposite in2="SourceAlpha" operator="arithmetic" k2="-1" k3="1"/>
          <feColorMatrix values="0 0 0 0 0.17 0 0 0 0 0.14 0 0 0 0 0.12 0 0 0 0.15 0"/>
          <feBlend in2="SourceGraphic"/>
        </filter>
        
        <filter id="leafGlow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="4" result="blur"/>
          <feComposite in="SourceGraphic" in2="blur" operator="over"/>
        </filter>
        
        <filter id="etherealBlur" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="2"/>
        </filter>
        
        <!-- Texture pattern for depth -->
        <pattern id="noiseTexture" x="0" y="0" width="100" height="100" patternUnits="userSpaceOnUse">
          <circle cx="25" cy="25" r="0.5" fill="${p.fig1}" opacity="0.02"/>
          <circle cx="75" cy="75" r="0.5" fill="${p.fig1}" opacity="0.02"/>
          <circle cx="50" cy="10" r="0.3" fill="${p.trunk2}" opacity="0.015"/>
          <circle cx="10" cy="60" r="0.4" fill="${p.trunk2}" opacity="0.02"/>
        </pattern>
      </defs>
      
      <!-- Background with subtle depth -->
      <rect width="400" height="280" fill="url(#bgGradient)" rx="20"/>
      <rect width="400" height="280" fill="url(#noiseTexture)" rx="20" opacity="0.5"/>
      
      <!-- Ambient glow behind tree -->
      <ellipse cx="220" cy="160" rx="100" ry="90" fill="url(#glowGradient)">
        <animate attributeName="opacity" values="0.8;1;0.8" dur="8s" repeatCount="indefinite"/>`;
}

function part2(p: DigitalTwinHeroPalette): string {
  return `      </ellipse>
      
      <!-- Subtle growth rings - representing time -->
      <g opacity="0.08" stroke="${p.trunk2}" stroke-width="0.75" fill="none">
        <ellipse cx="220" cy="175" rx="45" ry="35"/>
        <ellipse cx="220" cy="175" rx="70" ry="55"/>
        <ellipse cx="220" cy="175" rx="95" ry="75"/>
        <ellipse cx="220" cy="175" rx="120" ry="95"/>
      </g>
      
      <!-- LEFT: Elegant speaking figure - abstract, refined silhouette -->
      <g transform="translate(40, 55)" filter="url(#softShadow)">
        <!-- Full body - elegant continuous form (not stick figure) -->
        <path d="M40 145 
                 Q30 130, 32 110 
                 Q34 95, 38 80 
                 Q40 70, 40 60
                 Q40 70, 42 80
                 Q46 95, 48 110
                 Q50 130, 40 145" 
              fill="url(#figureGradient)" opacity="0.85"/>
        
        <!-- Shoulder/torso suggestion -->
        <ellipse cx="40" cy="65" rx="18" ry="12" fill="url(#figureGradient)" opacity="0.75"/>
        
        <!-- Head - refined, slightly turned toward audience -->
        <ellipse cx="40" cy="38" rx="20" ry="24" fill="url(#figureGradient)" opacity="0.92"/>
        
        <!-- Subtle highlight on head for dimension -->
        <ellipse cx="36" cy="32" rx="6" ry="8" fill="${p.headHighlight}" opacity="0.15"/>
        
        <!-- Warm glow where voice originates -->
        <ellipse cx="62" cy="42" rx="18" ry="14" fill="url(#warmGlow)">
          <animate attributeName="rx" values="18;22;18" dur="3s" repeatCount="indefinite"/>
          <animate attributeName="opacity" values="0.5;0.8;0.5" dur="3s" repeatCount="indefinite"/>
        </ellipse>
        
        <!-- Voice waves - flowing, musical curves -->
        <g class="voice-waves">
          <!-- Wave 1 - innermost, most visible -->
          <path d="M62 35 Q85 28, 115 32 Q140 36, 160 48" 
                stroke="url(#voiceWaveGradient)" stroke-width="3.5" stroke-linecap="round" fill="none">
            <animate attributeName="opacity" values="0.95;0.35;0.95" dur="2.5s" repeatCount="indefinite"/>
            <animate attributeName="d" 
                     values="M62 35 Q85 28, 115 32 Q140 36, 160 48;M62 35 Q88 25, 120 28 Q145 32, 168 42;M62 35 Q85 28, 115 32 Q140 36, 160 48" 
                     dur="2.5s" repeatCount="indefinite"/>
          </path>
          
          <!-- Wave 2 - middle -->
          <path d="M62 48 Q90 44, 125 50 Q155 56, 178 70" 
                stroke="url(#voiceWaveGradient)" stroke-width="4" stroke-linecap="round" fill="none">
            <animate attributeName="opacity" values="0.85;0.3;0.85" dur="3s" repeatCount="indefinite" begin="0.3s"/>
            <animate attributeName="d" 
                     values="M62 48 Q90 44, 125 50 Q155 56, 178 70;M62 48 Q95 40, 130 45 Q162 50, 185 62;M62 48 Q90 44, 125 50 Q155 56, 178 70" 
                     dur="3s" repeatCount="indefinite" begin="0.3s"/>
          </path>
          
          <!-- Wave 3 - outer, most expansive -->
          <path d="M62 60 Q95 60, 135 70 Q170 80, 195 98" 
                stroke="url(#voiceWaveGradient)" stroke-width="3" stroke-linecap="round" fill="none">
            <animate attributeName="opacity" values="0.65;0.2;0.65" dur="3.5s" repeatCount="indefinite" begin="0.6s"/>
            <animate attributeName="d" 
                     values="M62 60 Q95 60, 135 70 Q170 80, 195 98;M62 60 Q100 56, 142 64 Q178 72, 205 88;M62 60 Q95 60, 135 70 Q170 80, 195 98" 
                     dur="3.5s" repeatCount="indefinite" begin="0.6s"/>
          </path>
        </g>
      </g>
      
      <!-- CENTER: The Wisdom Tree - organic and alive -->
      <g transform="translate(175, 25)">
        <!-- Tree shadow for grounding -->
        <ellipse cx="45" cy="220" rx="35" ry="8" fill="${p.fig1}" opacity="0.08"/>
        
        <!-- Trunk - organic, flowing form -->
        <path d="M45 215 
                 Q44 195, 42 175 
                 Q38 155, 42 135 
                 Q48 115, 44 95 
                 Q40 80, 45 65 
                 Q52 50, 45 35" 
              stroke="url(#trunkGradient)" stroke-width="12" stroke-linecap="round" fill="none" filter="url(#softShadow)"/>
        
        <!-- Main branches -->
        <path d="M43 110 Q28 95, 12 82" stroke="url(#trunkGradient)" stroke-width="7" stroke-linecap="round" fill="none"/>
        <path d="M47 100 Q62 85, 82 75" stroke="url(#trunkGradient)" stroke-width="7" stroke-linecap="round" fill="none"/>
        <path d="M44 80 Q30 65, 18 50" stroke="url(#trunkGradient)" stroke-width="5" stroke-linecap="round" fill="none"/>
        <path d="M46 70 Q60 55, 78 45" stroke="url(#trunkGradient)" stroke-width="5" stroke-linecap="round" fill="none"/>
        <path d="M45 55 Q35 42, 28 28" stroke="url(#trunkGradient)" stroke-width="4" stroke-linecap="round" fill="none"/>
        <path d="M45 50 Q55 38, 68 28" stroke="url(#trunkGradient)" stroke-width="4" stroke-linecap="round" fill="none"/>
        `;
}

export function buildHeroDefsAndFigure(p: DigitalTwinHeroPalette): string {
  return `${part1(p)}
${part2(p)}`;
}
