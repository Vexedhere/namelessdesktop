import { useEffect, useRef } from 'react';
import type { AccentTheme } from '../types';

interface ParticleFieldProps {
  enabled: boolean;
  density: number;
  cursorReactivity: boolean;
  stormTrigger: number;
  isActiveResponse: boolean;
  reducedMotionOverride: boolean;
  accentTheme: AccentTheme;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  tint: number; // 0 = primary, 1 = secondary, 2 = neutral white
}

interface EnergyWave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
}

const ACCENT_RGB: Record<AccentTheme, { primary: string; secondary: string }> = {
  violet: { primary: '124, 108, 246', secondary: '91, 141, 239' },
  sapphire: { primary: '91, 141, 239', secondary: '56, 189, 248' },
  ice: { primary: '147, 197, 253', secondary: '196, 181, 253' },
  emerald: { primary: '52, 211, 153', secondary: '45, 212, 191' },
  crimson: { primary: '248, 113, 113', secondary: '251, 146, 60' },
  amber: { primary: '251, 191, 36', secondary: '249, 115, 22' },
  rose: { primary: '244, 114, 182', secondary: '232, 121, 249' },
  cyan: { primary: '34, 211, 238', secondary: '56, 189, 248' },
  nord: { primary: '136, 192, 208', secondary: '129, 161, 193' },
  midnight: { primary: '167, 139, 250', secondary: '96, 165, 250' },
  paper: { primary: '180, 116, 66', secondary: '120, 138, 111' },
  mono: { primary: '220, 220, 230', secondary: '150, 155, 170' },
};

export function ParticleField({
  enabled,
  density,
  cursorReactivity,
  stormTrigger,
  isActiveResponse,
  reducedMotionOverride,
  accentTheme,
}: ParticleFieldProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({
    x: -9999,
    y: -9999,
    active: false,
  });
  const wavesRef = useRef<EnergyWave[]>([]);
  const stormBoostRef = useRef<number>(0);
  const isActiveRef = useRef<boolean>(isActiveResponse);
  isActiveRef.current = isActiveResponse;

  useEffect(() => {
    if (stormTrigger <= 0 || !enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    wavesRef.current.push({
      x: rect.width * 0.5,
      y: rect.height * 0.52,
      radius: 24,
      maxRadius: Math.max(rect.width, rect.height) * 0.72,
      alpha: 0.36,
    });
    stormBoostRef.current = 1.0;
  }, [stormTrigger, enabled]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const prefersReduced = reducedMotionOverride || mediaQuery.matches;

    if (!enabled) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let particles: Particle[] = [];
    let rafId = 0;

    const palette = ACCENT_RGB[accentTheme] || ACCENT_RGB.violet;

    const seedParticles = () => {
      const count = Math.max(18, Math.min(130, Math.round(density)));
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.24,
        vy: (Math.random() - 0.5) * 0.24,
        radius: Math.random() * 1.45 + 0.55,
        alpha: Math.random() * 0.38 + 0.14,
        tint: Math.random() < 0.45 ? 0 : Math.random() < 0.75 ? 1 : 2,
      }));
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (particles.length === 0) {
        seedParticles();
      }
    };

    resize();
    seedParticles();

    const handlePointerMove = (e: PointerEvent) => {
      pointerRef.current.x = e.clientX;
      pointerRef.current.y = e.clientY;
      pointerRef.current.active = true;
    };

    const handlePointerLeave = () => {
      pointerRef.current.active = false;
    };

    window.addEventListener('resize', resize);
    if (cursorReactivity) {
      window.addEventListener('pointermove', handlePointerMove, { passive: true });
      window.addEventListener('pointerleave', handlePointerLeave);
    }

    const drawStaticFrame = () => {
      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        const rgb =
          p.tint === 0 ? palette.primary : p.tint === 1 ? palette.secondary : '235, 240, 250';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${rgb}, ${p.alpha * 0.75})`;
        ctx.fill();
      }
    };

    if (prefersReduced) {
      drawStaticFrame();
      return () => {
        window.removeEventListener('resize', resize);
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerleave', handlePointerLeave);
      };
    }

    const render = () => {
      ctx.clearRect(0, 0, width, height);

      // Decay storm boost smoothly
      if (stormBoostRef.current > 0.005) {
        stormBoostRef.current *= 0.968;
      } else {
        stormBoostRef.current = 0;
      }

      const activeMultiplier = isActiveRef.current ? 1.55 : 1.0;
      const speedScale = activeMultiplier + stormBoostRef.current * 2.8;
      const pointer = pointerRef.current;

      // Render subtle energy waves triggered when assistant begins responding
      for (let i = wavesRef.current.length - 1; i >= 0; i--) {
        const wave = wavesRef.current[i];
        wave.radius += 7.5;
        wave.alpha *= 0.962;

        if (wave.radius >= wave.maxRadius || wave.alpha < 0.01) {
          wavesRef.current.splice(i, 1);
          continue;
        }

        const grad = ctx.createRadialGradient(
          wave.x,
          wave.y,
          Math.max(0, wave.radius - 48),
          wave.x,
          wave.y,
          wave.radius
        );
        grad.addColorStop(0, `rgba(${palette.primary}, 0)`);
        grad.addColorStop(0.75, `rgba(${palette.primary}, ${wave.alpha * 0.45})`);
        grad.addColorStop(1, `rgba(${palette.secondary}, 0)`);

        ctx.beginPath();
        ctx.arc(wave.x, wave.y, wave.radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${palette.primary}, ${wave.alpha * 0.5})`;
        ctx.lineWidth = 1.25;
        ctx.stroke();

        ctx.fillStyle = grad;
        ctx.fill();
      }

      // Soft cursor spotlight illumination
      if (cursorReactivity && pointer.active) {
        const glow = ctx.createRadialGradient(
          pointer.x,
          pointer.y,
          0,
          pointer.x,
          pointer.y,
          170
        );
        glow.addColorStop(0, `rgba(${palette.primary}, 0.065)`);
        glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(pointer.x - 170, pointer.y - 170, 340, 340);
      }

      // Update & draw particles
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        if (stormBoostRef.current > 0.15) {
          const cx = width * 0.5;
          const cy = height * 0.52;
          const dx = p.x - cx;
          const dy = p.y - cy;
          const dist = Math.hypot(dx, dy) || 1;
          p.vx += (dx / dist) * 0.045 * stormBoostRef.current;
          p.vy += (dy / dist) * 0.045 * stormBoostRef.current;
        }

        if (cursorReactivity && pointer.active) {
          const dx = p.x - pointer.x;
          const dy = p.y - pointer.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < 18000 && distSq > 1) {
            const dist = Math.sqrt(distSq);
            const force = (134 - dist) / 134;
            p.vx += (dx / dist) * force * 0.055;
            p.vy += (dy / dist) * force * 0.055;
          }
        }

        // Gentle velocity damping back to ambient drift
        p.vx *= 0.985;
        p.vy *= 0.985;
        if (Math.abs(p.vx) < 0.05) p.vx += (Math.random() - 0.5) * 0.03;
        if (Math.abs(p.vy) < 0.05) p.vy += (Math.random() - 0.5) * 0.03;

        p.x += p.vx * speedScale;
        p.y += p.vy * speedScale;

        if (p.x < -12) p.x = width + 12;
        if (p.x > width + 12) p.x = -12;
        if (p.y < -12) p.y = height + 12;
        if (p.y > height + 12) p.y = -12;

        const rgb =
          p.tint === 0 ? palette.primary : p.tint === 1 ? palette.secondary : '235, 240, 250';
        const dynamicAlpha = Math.min(
          0.85,
          p.alpha + (isActiveRef.current ? 0.14 : 0) + stormBoostRef.current * 0.28
        );

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${rgb}, ${dynamicAlpha})`;
        ctx.fill();

        // Subtle filament connections only for nearby particles
        for (let j = i + 1; j < particles.length; j++) {
          const q = particles[j];
          const dx = p.x - q.x;
          const dy = p.y - q.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < 10500) {
            const lineAlpha = (1 - Math.sqrt(distSq) / 102) * (0.065 + stormBoostRef.current * 0.09);
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = `rgba(${palette.primary}, ${lineAlpha})`;
            ctx.lineWidth = 0.7;
            ctx.stroke();
          }
        }
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
    };
  }, [enabled, density, cursorReactivity, reducedMotionOverride, accentTheme]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0"
    />
  );
}
