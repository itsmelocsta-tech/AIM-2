import { useEffect, useRef } from 'react';

const SIZE = 720;
const TURN = 2 * Math.PI;
const GOLD = '#ffcf81';
const TURQUOISE = '#55e4db';
const AMETHYST = '#b493ff';

function drawPetals(ctx: CanvasRenderingContext2D, radius: number, depth: number) {
  const gradient = ctx.createLinearGradient(0, 0, 0, -radius);
  gradient.addColorStop(0, '#8c69ff88');
  gradient.addColorStop(.48, '#24378220');
  gradient.addColorStop(.82, '#38d9e04d');
  gradient.addColorStop(1, '#e4feff90');

  for (let petal = 0; petal < 6; petal++) {
    ctx.save();
    ctx.rotate(petal * TURN / 6);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-radius * .52, -radius * .3, -radius * .2, -radius * .84, 0, -radius);
    ctx.bezierCurveTo(radius * .2, -radius * .84, radius * .52, -radius * .3, 0, 0);
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = petal % 2 === 0 ? TURQUOISE : AMETHYST;
    ctx.lineWidth = depth > 0 ? 1.25 : .65;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -radius * .12);
    ctx.quadraticCurveTo(radius * .14, -radius * .42, 0, -radius * .92);
    ctx.strokeStyle = '#ffe2aaa0';
    ctx.stroke();

    // At each tip, repeat the same form at a smaller scale.
    if (depth > 0) {
      ctx.translate(0, -radius * .88);
      ctx.rotate(Math.PI / 6);
      ctx.globalAlpha *= .77;
      drawPetals(ctx, radius * .31, depth - 1);
    }
    ctx.restore();
  }
}

function drawFractal(ctx: CanvasRenderingContext2D, depth: number) {
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.save();
  ctx.translate(SIZE / 2, SIZE / 2);

  const halo = ctx.createRadialGradient(0, 0, 18, 0, 0, 340);
  halo.addColorStop(0, '#9d70fba8');
  halo.addColorStop(.35, '#5435bc68');
  halo.addColorStop(.65, '#2045a93b');
  halo.addColorStop(1, '#2f287a00');
  ctx.fillStyle = halo;
  ctx.fillRect(-360, -360, SIZE, SIZE);

  for (const [radius, color] of [[219, '#cab3ff3d'], [241, '#f1cf8966'], [252, '#e0be7940'], [292, '#7b8ff03b']] as const) {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TURN);
    ctx.lineWidth = 1;
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  for (let index = 0; index < 72; index++) {
    const major = index % 6 === 0;
    ctx.save();
    ctx.rotate(index * TURN / 72);
    ctx.fillStyle = major ? GOLD : '#cbac6d88';
    ctx.fillRect(-.6, -252, 1.2, major ? 11 : 5);
    if (major) {
      ctx.translate(0, -272);
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = GOLD;
      ctx.strokeRect(-3, -3, 6, 6);
    }
    ctx.restore();
  }

  ctx.save();
  ctx.rotate(Math.PI / 6);
  ctx.globalAlpha = .32;
  drawPetals(ctx, 118, 0);
  ctx.restore();
  drawPetals(ctx, 178, depth);

  const jewel = ctx.createRadialGradient(0, 0, 1, 0, 0, 19);
  jewel.addColorStop(0, '#fff1c6');
  jewel.addColorStop(.35, GOLD);
  jewel.addColorStop(1, '#ffbf6d00');
  ctx.fillStyle = jewel;
  ctx.fillRect(-19, -19, 38, 38);
  ctx.restore();
}

/** A decorative blue-lotus-inspired fractal drawn once, with no animation loop. */
export function RoyalFractal({ className, depth = 2 }: { className?: string; depth?: 0 | 1 | 2 }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (context) drawFractal(context, depth);
  }, [depth]);

  return <canvas ref={canvas} className={className} width={SIZE} height={SIZE} aria-hidden="true" data-royal-fractal />;
}
