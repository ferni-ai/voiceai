/**
 * Digital Twin Hero SVG Wisdom Tree & Past-Self Portal
 *
 * Verbatim SVG illustration extracted from the original monolith with hex
 * stops supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ui/digital-twin/hero-scene
 */

import type { DigitalTwinHeroPalette } from './types.js';

function part1(p: DigitalTwinHeroPalette): string {
  return `        <!-- Roots - connecting to ground/past -->
        <g opacity="0.5">
          <path d="M45 215 Q30 225, 15 232" stroke="url(#trunkGradient)" stroke-width="5" stroke-linecap="round" fill="none"/>
          <path d="M45 215 Q55 228, 70 235" stroke="url(#trunkGradient)" stroke-width="4" stroke-linecap="round" fill="none"/>
          <path d="M45 215 Q40 230, 38 245" stroke="url(#trunkGradient)" stroke-width="3" stroke-linecap="round" fill="none"/>
        </g>
        
        <!-- Leaves - the canopy (each leaf = a journal entry) -->
        <g class="leaves" filter="url(#leafGlow)">
          <!-- Layer 1: Background leaves (deepest) -->
          <ellipse cx="5" cy="70" rx="16" ry="11" fill="url(#leafGradientC)" opacity="0.6" transform="rotate(-35 5 70)">
            <animate attributeName="opacity" values="0.5;0.7;0.5" dur="6s" repeatCount="indefinite"/>
          </ellipse>
          <ellipse cx="85" cy="65" rx="14" ry="10" fill="url(#leafGradientC)" opacity="0.6" transform="rotate(30 85 65)">
            <animate attributeName="opacity" values="0.55;0.75;0.55" dur="5.5s" repeatCount="indefinite"/>
          </ellipse>
          
          <!-- Layer 2: Mid leaves -->
          <ellipse cx="15" cy="55" rx="18" ry="12" fill="url(#leafGradientA)" opacity="0.75" transform="rotate(-25 15 55)">
            <animate attributeName="opacity" values="0.7;0.9;0.7" dur="5s" repeatCount="indefinite"/>
          </ellipse>
          <ellipse cx="35" cy="25" rx="20" ry="13" fill="url(#leafGradientB)" opacity="0.8" transform="rotate(10 35 25)">
            <animate attributeName="opacity" values="0.75;0.95;0.75" dur="4.5s" repeatCount="indefinite"/>
          </ellipse>
          <ellipse cx="60" cy="35" rx="17" ry="11" fill="url(#leafGradientA)" opacity="0.75" transform="rotate(-8 60 35)">
            <animate attributeName="opacity" values="0.7;0.88;0.7" dur="5.2s" repeatCount="indefinite"/>
          </ellipse>
          <ellipse cx="75" cy="55" rx="19" ry="12" fill="url(#leafGradientB)" opacity="0.78" transform="rotate(20 75 55)">
            <animate attributeName="opacity" values="0.72;0.92;0.72" dur="4.8s" repeatCount="indefinite"/>
          </ellipse>
          
          <!-- Layer 3: Front leaves (most vibrant) -->
          <ellipse cx="25" cy="42" rx="16" ry="10" fill="url(#leafGradientB)" opacity="0.85" transform="rotate(-15 25 42)">
            <animate attributeName="opacity" values="0.8;1;0.8" dur="4s" repeatCount="indefinite"/>
          </ellipse>
          <ellipse cx="50" cy="18" rx="14" ry="9" fill="url(#leafGradientA)" opacity="0.88" transform="rotate(5 50 18)">
            <animate attributeName="opacity" values="0.82;0.98;0.82" dur="3.8s" repeatCount="indefinite"/>
          </ellipse>
          <ellipse cx="65" cy="48" rx="15" ry="10" fill="url(#leafGradientB)" opacity="0.82" transform="rotate(25 65 48)">
            <animate attributeName="opacity" values="0.78;0.95;0.78" dur="4.2s" repeatCount="indefinite"/>
          </ellipse>
          <ellipse cx="8" cy="85" rx="14" ry="9" fill="url(#leafGradientA)" opacity="0.7" transform="rotate(-40 8 85)">
            <animate attributeName="opacity" values="0.65;0.85;0.65" dur="5.5s" repeatCount="indefinite"/>
          </ellipse>
          <ellipse cx="82" cy="80" rx="15" ry="10" fill="url(#leafGradientB)" opacity="0.72" transform="rotate(35 82 80)">
            <animate attributeName="opacity" values="0.68;0.88;0.68" dur="5.8s" repeatCount="indefinite"/>
          </ellipse>
          
          <!-- Floating leaves - recent entries drifting in -->
          <g class="floating-leaves">
            <ellipse cx="105" cy="90" rx="10" ry="6" fill="url(#leafGradientA)" opacity="0.45" transform="rotate(50 105 90)">
              <animate attributeName="cy" values="90;82;90" dur="7s" repeatCount="indefinite"/>
              <animate attributeName="cx" values="105;100;105" dur="7s" repeatCount="indefinite"/>
              <animate attributeName="opacity" values="0.45;0.25;0.45" dur="7s" repeatCount="indefinite"/>
            </ellipse>
            <ellipse cx="-12" cy="45" rx="9" ry="5" fill="url(#leafGradientB)" opacity="0.4" transform="rotate(-45 -12 45)">
              <animate attributeName="cy" values="45;38;45" dur="8s" repeatCount="indefinite"/>
              <animate attributeName="cx" values="-12;-8;-12" dur="8s" repeatCount="indefinite"/>
              <animate attributeName="opacity" values="0.4;0.2;0.4" dur="8s" repeatCount="indefinite"/>
            </ellipse>
            <ellipse cx="95" cy="35" rx="8" ry="5" fill="url(#leafGradientC)" opacity="0.35" transform="rotate(60 95 35)">
              <animate attributeName="cy" values="35;28;35" dur="9s" repeatCount="indefinite"/>
              <animate attributeName="opacity" values="0.35;0.15;0.35" dur="9s" repeatCount="indefinite"/>
            </ellipse>
          </g>
        </g>
      </g>
      
      <!-- RIGHT: Mirror/Portal to Past Self -->
      <g transform="translate(305, 65)">
        <!-- Ethereal mirror glow -->
        <ellipse cx="40" cy="70" rx="50" ry="75" fill="url(#mirrorGradient)">
          <animate attributeName="opacity" values="0.6;0.8;0.6" dur="6s" repeatCount="indefinite"/>
        </ellipse>
        
        <!-- Mirror frame - delicate oval -->
        <ellipse cx="40" cy="70" rx="45" ry="68" fill="none" stroke="${p.mirrorFrame}" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.5">
          <animate attributeName="stroke-dashoffset" values="0;20" dur="8s" repeatCount="indefinite"/>
        </ellipse>
        
        <!-- Past self figure - ethereal, softer -->
        <g filter="url(#etherealBlur)" opacity="0.5">
          <!-- Body silhouette -->
          <path d="M40 85 Q40 105, 33 125 Q30 138, 27 150" 
                stroke="${p.pastBody}" stroke-width="4" stroke-linecap="round" fill="none" opacity="0.5"/>
          <path d="M40 85 Q40 105, 47 125 Q50 138, 54 150" 
                stroke="${p.pastBody}" stroke-width="4" stroke-linecap="round" fill="none" opacity="0.5"/>
          
          <!-- Head -->
          <ellipse cx="40" cy="60" rx="16" ry="20" fill="${p.pastHead}" opacity="0.4"/>`;
}

function part2(p: DigitalTwinHeroPalette): string {
  return `        </g>
        
        <!-- Connection wisps - linking present to past -->
        <g class="connection-wisps" opacity="0.4">
          <path d="M-30 70 Q-10 65, 5 68 Q15 72, 25 70" 
                stroke="${p.wave0}" stroke-width="1.5" stroke-linecap="round" fill="none" stroke-dasharray="4 3">
            <animate attributeName="stroke-dashoffset" values="0;14" dur="3s" repeatCount="indefinite"/>
            <animate attributeName="opacity" values="0.4;0.2;0.4" dur="3s" repeatCount="indefinite"/>
          </path>
          <path d="M-25 85 Q-5 82, 10 86 Q22 90, 30 88" 
                stroke="${p.wave0}" stroke-width="1" stroke-linecap="round" fill="none" stroke-dasharray="3 3">
            <animate attributeName="stroke-dashoffset" values="0;12" dur="4s" repeatCount="indefinite"/>
            <animate attributeName="opacity" values="0.35;0.15;0.35" dur="4s" repeatCount="indefinite"/>
          </path>
        </g>
      </g>
      
      <!-- Ambient sparkles - wisdom/insights emerging (more prominent) -->
      <g class="sparkles">
        <!-- Large sparkle near voice waves -->
        <g transform="translate(145, 55)">
          <circle r="3.5" fill="${p.glow}" opacity="0">
            <animate attributeName="opacity" values="0;0.85;0" dur="4s" repeatCount="indefinite"/>
            <animate attributeName="r" values="2;4;2" dur="4s" repeatCount="indefinite"/>
          </circle>
          <!-- Cross sparkle effect -->
          <line x1="-6" y1="0" x2="6" y2="0" stroke="${p.glow}" stroke-width="1" opacity="0">
            <animate attributeName="opacity" values="0;0.6;0" dur="4s" repeatCount="indefinite"/>
          </line>
          <line x1="0" y1="-6" x2="0" y2="6" stroke="${p.glow}" stroke-width="1" opacity="0">
            <animate attributeName="opacity" values="0;0.6;0" dur="4s" repeatCount="indefinite"/>
          </line>
        </g>
        
        <!-- Sparkle near tree top -->
        <circle cx="255" cy="45" r="3" fill="${p.glow}" opacity="0">
          <animate attributeName="opacity" values="0;0.75;0" dur="5s" repeatCount="indefinite" begin="1s"/>
          <animate attributeName="r" values="1.5;3.5;1.5" dur="5s" repeatCount="indefinite" begin="1s"/>
        </circle>
        
        <!-- Sparkle near mirror -->
        <circle cx="345" cy="90" r="2.5" fill="${p.glow}" opacity="0">
          <animate attributeName="opacity" values="0;0.65;0" dur="4.5s" repeatCount="indefinite" begin="2s"/>
          <animate attributeName="r" values="1.5;3;1.5" dur="4.5s" repeatCount="indefinite" begin="2s"/>
        </circle>
        
        <!-- Sparkle on timeline -->
        <circle cx="335" cy="250" r="3" fill="${p.glow}" opacity="0">
          <animate attributeName="opacity" values="0;0.7;0" dur="5.5s" repeatCount="indefinite" begin="0.5s"/>
          <animate attributeName="r" values="2;4;2" dur="5.5s" repeatCount="indefinite" begin="0.5s"/>
        </circle>
        
        <!-- Small ambient sparkles -->
        <circle cx="95" cy="130" r="2" fill="${p.glow}" opacity="0">
          <animate attributeName="opacity" values="0;0.5;0" dur="6s" repeatCount="indefinite" begin="3s"/>
        </circle>
        <circle cx="175" cy="200" r="1.5" fill="${p.glow}" opacity="0">
          <animate attributeName="opacity" values="0;0.45;0" dur="7s" repeatCount="indefinite" begin="1.5s"/>
        </circle>
      </g>
      
      <!-- Timeline at bottom - elegant journey visualization -->
      <g transform="translate(50, 250)">
        <!-- Soft glow behind timeline -->
        <ellipse cx="150" cy="0" rx="140" ry="12" fill="url(#glowGradient)" opacity="0.3"/>
        
        <!-- Connecting line - organic curve -->
        <path d="M10 0 Q80 -3, 150 0 Q220 3, 290 0" stroke="${p.trunk2}" stroke-width="2" opacity="0.2" fill="none"/>
        
        <!-- Time dots - growing toward present with varied sizes -->
        <circle cx="15" cy="0" r="4" fill="${p.trunk2}" opacity="0.28"/>
        <circle cx="50" cy="-1" r="4.5" fill="${p.trunk2}" opacity="0.35"/>
        <circle cx="85" cy="0" r="5" fill="${p.trunk2}" opacity="0.45"/>
        <circle cx="120" cy="1" r="5.5" fill="${p.trunk2}" opacity="0.55"/>
        <circle cx="160" cy="0" r="6" fill="${p.trunk2}" opacity="0.65"/>
        <circle cx="200" cy="-1" r="6.5" fill="${p.trunk2}" opacity="0.75"/>
        <circle cx="240" cy="0" r="7.5" fill="${p.trunk2}" opacity="0.88"/>
        
        <!-- Present moment - pulsing, prominent -->
        <circle cx="285" cy="0" r="9" fill="${p.trunk2}">
          <animate attributeName="r" values="9;11;9" dur="2.5s" repeatCount="indefinite"/>
          <animate attributeName="opacity" values="1;0.85;1" dur="2.5s" repeatCount="indefinite"/>
        </circle>
        <!-- Glow ring around present -->
        <circle cx="285" cy="0" r="14" fill="none" stroke="${p.trunk2}" stroke-width="1.5" opacity="0">
          <animate attributeName="opacity" values="0;0.4;0" dur="2.5s" repeatCount="indefinite"/>
          <animate attributeName="r" values="12;18;12" dur="2.5s" repeatCount="indefinite"/>
        </circle>
      </g>
    </svg>
  `;
}

export function buildHeroTreeAndPortal(p: DigitalTwinHeroPalette): string {
  return `${part1(p)}
${part2(p)}`;
}
