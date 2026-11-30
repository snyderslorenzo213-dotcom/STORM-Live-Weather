import React, { useEffect, useId, useRef, useState } from 'react';

function hexToRgb(hex) {
  let h = String(hex || '#e8b79b').replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (h.length !== 6) h = 'e8b79b';
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function mix(hex, target, amount) {
  const [r, g, b] = hexToRgb(hex);
  const t = target === 'white' ? 255 : 0;
  const m = (v) => Math.round(v + (t - v) * amount);
  return `rgb(${m(r)}, ${m(g)}, ${m(b)})`;
}

/**
 * EVA's avatar: a live, layered vector portrait.
 * Facial expression, blinking, breathing, head tilt, gaze, lip movement and
 * state glows are all driven by real animation, never a static image.
 */
export default function Avatar({ state = 'idle', appearance = {}, size = 320, speakingLevel = 0, className = '' }) {
  const uid = useId().replace(/[:]/g, '');
  const [blinking, setBlinking] = useState(false);
  const lowerLipRef = useRef(null);
  const innerMouthRef = useRef(null);
  const hairRef = useRef(null);

  const skin = appearance.skin || '#e8b79b';
  const hair = appearance.hair || '#2a1c22';
  const eyes = appearance.eyes || '#3f7d8c';
  const outfit = appearance.outfit || '#1c1b2b';
  const accent = appearance.accent || '#a855f7';

  const skinLight = mix(skin, 'white', 0.3);
  const skinDark = mix(skin, 'black', 0.16);
  const hairLight = mix(hair, 'white', 0.22);
  const hairDark = mix(hair, 'black', 0.35);
  const lip = mix(skin, '#b3405a', 0.42);
  const lipLight = mix(skin, '#c95a72', 0.3);
  const outfitLight = mix(outfit, 'white', 0.14);

  // Natural blinking at a human rhythm.
  useEffect(() => {
    let timer;
    const schedule = () => {
      timer = setTimeout(() => {
        setBlinking(true);
        setTimeout(() => setBlinking(false), 110);
        schedule();
      }, 2600 + Math.random() * 3800);
    };
    schedule();
    return () => clearTimeout(timer);
  }, []);

  // Lip movement while speaking — driven by the voice amplitude, with a
  // natural fallback oscillation so EVA never looks frozen mid-sentence.
  useEffect(() => {
    const lower = lowerLipRef.current;
    const inner = innerMouthRef.current;
    if (!lower || !inner) return undefined;
    if (state !== 'speaking') {
      lower.setAttribute('transform', 'translate(0 0)');
      inner.setAttribute('ry', '1.4');
      return undefined;
    }
    let raf;
    const start = performance.now();
    const tick = (t) => {
      const phase = (t - start) / 1000;
      const wave = 0.5 + 0.5 * Math.sin(phase * 12.5) * 0.75 + 0.25 * Math.sin(phase * 5.1);
      const openness = Math.min(1, Math.max(0.05, wave * (0.45 + speakingLevel * 0.85)));
      lower.setAttribute('transform', `translate(0 ${(openness * 6).toFixed(2)})`);
      inner.setAttribute('ry', (1.2 + openness * 5.4).toFixed(2));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state, speakingLevel]);

  // Gentle hair sway while thinking / listening.
  useEffect(() => {
    if (!hairRef.current) return undefined;
    const el = hairRef.current;
    if (state === 'idle') {
      el.removeAttribute('style');
      return undefined;
    }
    el.style.animation = 'hairSway 5.5s ease-in-out infinite';
    return () => {
      el.style.animation = '';
    };
  }, [state]);

  const gaze = state === 'thinking' ? { x: -2.2, y: -2.2 } : state === 'listening' ? { x: 1.6, y: 0 } : { x: 0, y: 0.6 };
  const browLift = state === 'thinking' ? -2 : state === 'listening' ? -1 : 0;

  if (appearance.customImageFileId) {
    return (
      <div className={`avatar-stage ${className}`} data-state={state} style={{ width: size }}>
        <div className="avatar-glow" />
        <div className="avatar-ring" />
        <div className="avatar-orbit">
          <span />
          <span />
          <span />
        </div>
        <img className="avatar-custom" src={`/api/files/${appearance.customImageFileId}/download`} alt="EVA" />
      </div>
    );
  }

  return (
    <div className={`avatar-stage ${className}`} data-state={state} style={{ width: size }}>
      <div className="avatar-glow" />
      <div className="avatar-ring" />
      <div className="avatar-orbit">
        <span />
        <span />
        <span />
      </div>
      <svg className="avatar-svg" viewBox="0 0 300 360" role="img" aria-label="EVA avatar">
        <defs>
          <radialGradient id={`skin-${uid}`} cx="36%" cy="24%" r="78%">
            <stop offset="0%" stopColor={skinLight} />
            <stop offset="62%" stopColor={skin} />
            <stop offset="100%" stopColor={skinDark} />
          </radialGradient>
          <linearGradient id={`hair-${uid}`} x1="0" y1="0" x2="0.6" y2="1">
            <stop offset="0%" stopColor={hairLight} />
            <stop offset="45%" stopColor={hair} />
            <stop offset="100%" stopColor={hairDark} />
          </linearGradient>
          <linearGradient id={`outfit-${uid}`} x1="0" y1="0" x2="0.3" y2="1">
            <stop offset="0%" stopColor={outfitLight} />
            <stop offset="100%" stopColor={outfit} />
          </linearGradient>
          <radialGradient id={`iris-${uid}`} cx="38%" cy="32%" r="72%">
            <stop offset="0%" stopColor={mix(eyes, 'white', 0.5)} />
            <stop offset="55%" stopColor={eyes} />
            <stop offset="100%" stopColor={mix(eyes, 'black', 0.55)} />
          </radialGradient>
          <linearGradient id={`lip-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={lipLight} />
            <stop offset="100%" stopColor={lip} />
          </linearGradient>
          <radialGradient id={`cheek-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#e8798f" stopOpacity="0.5" />
            <stop offset="100%" stopColor="#e8798f" stopOpacity="0" />
          </radialGradient>
          <filter id={`soft-${uid}`} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
          <clipPath id={`eyeL-${uid}`}>
            <ellipse cx="122" cy="150" rx="15.5" ry="9.6" />
          </clipPath>
          <clipPath id={`eyeR-${uid}`}>
            <ellipse cx="178" cy="150" rx="15.5" ry="9.6" />
          </clipPath>
        </defs>

        {/* shoulders / outfit */}
        <path
          d="M150 258 C 116 258 92 272 74 296 C 58 318 52 342 52 360 L 248 360 C 248 342 242 318 226 296 C 208 272 184 258 150 258 Z"
          fill={`url(#outfit-${uid})`}
        />
        <path d="M150 258 C 116 258 92 272 74 296" fill="none" stroke={accent} strokeOpacity="0.45" strokeWidth="1.6" />
        <path d="M150 258 C 184 258 208 272 226 296" fill="none" stroke={accent} strokeOpacity="0.45" strokeWidth="1.6" />
        <path d="M128 262 L150 292 L172 262" fill="none" stroke={accent} strokeWidth="1.8" strokeOpacity="0.8" />
        <circle cx="150" cy="312" r="3" fill={accent} opacity="0.85" />
        <circle cx="150" cy="312" r="8" fill={accent} opacity="0.16" />

        {/* neck */}
        <path d="M130 214 h40 v34 c0 12 -8 18 -20 18 s-20 -6 -20 -18 Z" fill={skinDark} />
        <ellipse cx="150" cy="232" rx="21" ry="10" fill="#000" opacity="0.18" filter={`url(#soft-${uid})`} />

        {/* hair behind */}
        <g ref={hairRef} style={{ transformBox: 'fill-box', transformOrigin: 'center top' }}>
          <path
            d="M150 30 C 92 30 60 74 65 138 C 68 184 58 224 45 260 C 80 274 105 250 112 214 L 112 150 C 112 104 127 76 150 76 C 173 76 188 104 188 150 L 188 214 C 195 250 220 274 255 260 C 242 224 232 184 235 138 C 240 74 208 30 150 30 Z"
            fill={`url(#hair-${uid})`}
          />
          <path d="M78 150 C 72 196 66 226 54 252" fill="none" stroke={hairDark} strokeWidth="2" opacity="0.5" />
          <path d="M222 150 C 228 196 234 226 246 252" fill="none" stroke={hairDark} strokeWidth="2" opacity="0.5" />
        </g>

        {/* ears */}
        <ellipse cx="89" cy="156" rx="8" ry="13" fill={skinDark} />
        <ellipse cx="211" cy="156" rx="8" ry="13" fill={skinDark} />
        <circle cx="88" cy="178" r="2.6" fill={accent} opacity="0.9" />
        <circle cx="212" cy="178" r="2.6" fill={accent} opacity="0.9" />

        {/* face */}
        <path
          d="M150 62 C 110 62 88 96 88 142 C 88 198 116 240 150 240 C 184 240 212 198 212 142 C 212 96 190 62 150 62 Z"
          fill={`url(#skin-${uid})`}
        />
        {/* face shading */}
        <path d="M88 142 C 88 198 116 240 150 240 C 128 232 108 200 104 154 Z" fill="#000" opacity="0.07" />
        <ellipse cx="150" cy="96" rx="34" ry="14" fill="#fff" opacity="0.07" filter={`url(#soft-${uid})`} />

        {/* brows */}
        <g style={{ transform: `translateY(${browLift}px)`, transition: 'transform .4s ease' }}>
          <path d="M105 129 C 114 122 131 121 140 126" fill="none" stroke={hairDark} strokeWidth="3" strokeLinecap="round" />
          <path d="M160 126 C 169 121 186 122 195 129" fill="none" stroke={hairDark} strokeWidth="3" strokeLinecap="round" />
        </g>

        {/* eyes */}
        <g style={{ transform: blinking ? 'scaleY(0.08)' : 'scaleY(1)', transformBox: 'fill-box', transformOrigin: 'center', transition: 'transform 80ms ease' }}>
          <ellipse cx="122" cy="150" rx="15.5" ry="9.6" fill="#fdf8f6" />
          <ellipse cx="178" cy="150" rx="15.5" ry="9.6" fill="#fdf8f6" />
          <g style={{ transform: `translate(${gaze.x}px, ${gaze.y}px)`, transition: 'transform .6s ease' }}>
            <circle cx="122" cy="150" r="7" fill={`url(#iris-${uid})`} />
            <circle cx="178" cy="150" r="7" fill={`url(#iris-${uid})`} />
            <circle cx="122" cy="150" r="3.1" fill="#120c12" />
            <circle cx="178" cy="150" r="3.1" fill="#120c12" />
            <circle cx="119.8" cy="147.6" r="1.9" fill="#fff" opacity="0.92" />
            <circle cx="175.8" cy="147.6" r="1.9" fill="#fff" opacity="0.92" />
            <circle cx="124.4" cy="152.4" r="0.9" fill="#fff" opacity="0.55" />
            <circle cx="180.4" cy="152.4" r="0.9" fill="#fff" opacity="0.55" />
          </g>
          <path d="M107 146 C 112 140 133 139 138 145" fill="none" stroke={hairDark} strokeWidth="1.5" opacity="0.65" />
          <path d="M162 145 C 167 139 188 140 193 146" fill="none" stroke={hairDark} strokeWidth="1.5" opacity="0.65" />
        </g>

        {/* nose */}
        <path d="M150 158 C 147.5 168 145 174 150 177.5 C 152.5 178.6 155.5 177.4 157 175" fill="none" stroke={skinDark} strokeWidth="1.5" strokeLinecap="round" opacity="0.65" />
        <ellipse cx="145.5" cy="176.5" rx="1.4" ry="1" fill={skinDark} opacity="0.5" />
        <ellipse cx="154.5" cy="176.5" rx="1.4" ry="1" fill={skinDark} opacity="0.5" />

        {/* cheeks */}
        <ellipse cx="111" cy="177" rx="17" ry="10" fill={`url(#cheek-${uid})`} />
        <ellipse cx="189" cy="177" rx="17" ry="10" fill={`url(#cheek-${uid})`} />

        {/* lips */}
        <g transform="translate(150 198)">
          <ellipse ref={innerMouthRef} cx="0" cy="1" rx="8.4" ry="1.4" fill="#3a1220" />
          <path d="M-17 -3 C -10 -9.5 -5 -7.5 0 -4 C 5 -7.5 10 -9.5 17 -3 C 10 1.4 -10 1.4 -17 -3 Z" fill={`url(#lip-${uid})`} />
          <g ref={lowerLipRef}>
            <path d="M-17 -2 C -10 9 10 9 17 -2 C 10 4 -10 4 -17 -2 Z" fill={`url(#lip-${uid})`} />
          </g>
          <path d="M-9 -3.4 C -4 -5.4 4 -5.4 9 -3.4" fill="none" stroke="#fff" strokeOpacity="0.22" strokeWidth="1" />
        </g>

        {/* front hair */}
        <path
          d="M92 112 C 92 74 116 50 150 50 C 184 50 208 74 208 112 C 197 93 179 84 161 88 C 151 71 131 71 119 86 C 107 92 98 101 92 112 Z"
          fill={`url(#hair-${uid})`}
        />
        <path d="M118 86 C 128 78 142 78 151 86" fill="none" stroke={hairLight} strokeWidth="1.4" opacity="0.35" />
        <path d="M170 90 C 182 92 193 99 200 108" fill="none" stroke={hairLight} strokeWidth="1.4" opacity="0.3" />
        <path d="M96 122 C 94 150 96 182 100 204" fill="none" stroke={hairDark} strokeWidth="2.2" opacity="0.35" />
        <path d="M204 122 C 206 150 204 182 200 204" fill="none" stroke={hairDark} strokeWidth="2.2" opacity="0.35" />
      </svg>
      <style>{`@keyframes hairSway { 0%,100% { transform: rotate(0deg);} 50% { transform: rotate(0.7deg);} }`}</style>
    </div>
  );
}
