import { useCallback, useRef, useState } from 'react';
import { Application, extend, useApplication } from '@pixi/react';
import { Container, FederatedPointerEvent, Graphics, Sprite, Text } from 'pixi.js';
import { MAP_HEIGHT, MAP_WIDTH } from '../config';
import { useSessionStore } from '../stores/useSessionStore';
import type { Token } from '../interfaces/Token';
import type { MapTool } from './MapToolbar';

extend({ Container, Graphics, Sprite, Text });

const GRID_SIZE = 50;
const FEET_PER_CELL = 5;
const TOKEN_RADIUS = 20;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export interface PingMarker {
  id: number;
  x: number;
  y: number;
  senderName: string;
}

interface RulerAnchor {
  x: number;
  y: number;
}

function makeDrawGrid(visible: boolean) {
  return (g: Graphics) => {
    g.clear();

    // Map background is always drawn so we have a non-transparent hit surface.
    g.rect(0, 0, MAP_WIDTH, MAP_HEIGHT).fill({ color: 0x2a2f3a });

    if (!visible) return;

    for (let x = 0; x <= MAP_WIDTH; x += GRID_SIZE) {
      g.moveTo(x, 0).lineTo(x, MAP_HEIGHT);
    }
    for (let y = 0; y <= MAP_HEIGHT; y += GRID_SIZE) {
      g.moveTo(0, y).lineTo(MAP_WIDTH, y);
    }

    g.stroke({ width: 1, color: 0xffffff, alpha: 0.15 });
  };
}

// D&D 5e "every square = 5ft" (Chebyshev / king-move distance).
function distanceInFeet(a: RulerAnchor, b: RulerAnchor) {
  const cellDx = Math.abs(b.x - a.x) / GRID_SIZE;
  const cellDy = Math.abs(b.y - a.y) / GRID_SIZE;
  return Math.round(Math.max(cellDx, cellDy)) * FEET_PER_CELL;
}

type MoveHandler = (tokenId: number, x: number, y: number) => Promise<void>;

function TokenView({
  token,
  draggable,
  onMove,
}: {
  token: Token;
  draggable: boolean;
  onMove: MoveHandler;
}) {
  const { app } = useApplication();
  const containerRef = useRef<Container>(null);
  // Local position while dragging; null when not dragging
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);

  // If the token is tied to a character, surface that character's current name/HP
  // so renaming or taking damage updates the map in real time.
  const linkedCharacter = useSessionStore((s) =>
    token.characterId !== null
      ? s.characters.find((c) => c.characterId === token.characterId) ?? null
      : null
  );

  const displayLabel = linkedCharacter?.name ?? token.label;
  const downed = linkedCharacter !== null && linkedCharacter.hitPoints <= 0;

  const drawCircle = useCallback(
    (g: Graphics) => {
      g.clear();
      const fillColor = downed ? 0x4b4b4b : parseInt(token.color.replace('#', ''), 16);
      g.circle(0, 0, TOKEN_RADIUS)
        .fill({ color: fillColor })
        .stroke({ width: 2, color: 0x000000, alpha: 0.6 });
      if (downed) {
        // A faint X marks a downed/0-HP token so it reads clearly at a glance.
        const r = TOKEN_RADIUS * 0.6;
        g.moveTo(-r, -r).lineTo(r, r);
        g.moveTo(r, -r).lineTo(-r, r);
        g.stroke({ width: 2, color: 0x000000, alpha: 0.7 });
      }
    },
    [token.color, downed]
  );

  const handlePointerDown = useCallback(
    (e: FederatedPointerEvent) => {
      const parent = containerRef.current?.parent;
      if (!draggable || !parent) return;

      const start = parent.toLocal(e.global);
      const offsetX = start.x - token.x;
      const offsetY = start.y - token.y;
      let last = { x: token.x, y: token.y };

      const onPointerMove = (ev: FederatedPointerEvent) => {
        const p = parent.toLocal(ev.global);
        last = {
          x: clamp(p.x - offsetX, 0, MAP_WIDTH),
          y: clamp(p.y - offsetY, 0, MAP_HEIGHT),
        };
        setDragPos(last);
      };

      const onPointerUp = async () => {
        app.stage.off('globalpointermove', onPointerMove);
        app.stage.off('pointerup', onPointerUp);
        app.stage.off('pointerupoutside', onPointerUp);
        try {
          await onMove(token.tokenId, last.x, last.y);
        } finally {
          setDragPos(null);
        }
      };

      app.stage.eventMode = 'static';
      app.stage.hitArea = app.screen;
      app.stage.on('globalpointermove', onPointerMove);
      app.stage.on('pointerup', onPointerUp);
      app.stage.on('pointerupoutside', onPointerUp);

      setDragPos(last);
    },
    [app, draggable, onMove, token.tokenId, token.x, token.y]
  );

  const pos = dragPos ?? token;

  return (
    <pixiContainer
      ref={containerRef}
      x={pos.x}
      y={pos.y}
      alpha={dragPos ? 0.7 : downed ? 0.45 : 1}
      eventMode="static"
      cursor={draggable ? 'grab' : 'default'}
      onPointerDown={handlePointerDown}
    >
      <pixiGraphics draw={drawCircle} />
      <pixiText
        text={displayLabel}
        anchor={0.5}
        y={TOKEN_RADIUS + 12}
        style={{ fill: downed ? 0xaaaaaa : 0xffffff, fontSize: 14 }}
      />
    </pixiContainer>
  );
}

function PingView({ ping }: { ping: PingMarker }) {
  const draw = useCallback(
    (g: Graphics) => {
      g.clear();
      g.circle(0, 0, 28).stroke({ width: 3, color: 0x3b82f6, alpha: 0.9 });
      g.circle(0, 0, 18).stroke({ width: 2, color: 0x60a5fa, alpha: 0.7 });
      g.circle(0, 0, 6).fill({ color: 0x60a5fa });
    },
    []
  );
  return (
    <pixiContainer x={ping.x} y={ping.y}>
      <pixiGraphics draw={draw} />
      <pixiText text={ping.senderName} anchor={0.5} y={-38} style={{ fill: 0x93c5fd, fontSize: 12 }} />
    </pixiContainer>
  );
}

function RulerView({ anchor, hover }: { anchor: RulerAnchor; hover: RulerAnchor | null }) {
  const draw = useCallback(
    (g: Graphics) => {
      g.clear();
      if (!hover) return;
      g.moveTo(anchor.x, anchor.y).lineTo(hover.x, hover.y);
      g.stroke({ width: 2, color: 0x60a5fa, alpha: 0.9 });
      g.circle(anchor.x, anchor.y, 4).fill({ color: 0x60a5fa });
      g.circle(hover.x, hover.y, 4).fill({ color: 0x60a5fa });
    },
    [anchor.x, anchor.y, hover]
  );
  const label = hover ? `${distanceInFeet(anchor, hover)} ft` : "";
  const labelPos = hover ?? anchor;
  return (
    <pixiContainer>
      <pixiGraphics draw={draw} />
      {hover && (
        <pixiText
          text={label}
          x={labelPos.x + 10}
          y={labelPos.y - 18}
          style={{ fill: 0xffffff, fontSize: 14, fontWeight: 'bold' as const }}
        />
      )}
    </pixiContainer>
  );
}

interface Props {
  canDrag: boolean;
  onTokenMove: MoveHandler;
  tool: MapTool;
  gridVisible: boolean;
  pings: PingMarker[];
  onPing: (x: number, y: number) => void;
}

export default function MapCanvas({ canDrag, onTokenMove, tool, gridVisible, pings, onPing }: Props) {
  const tokens = useSessionStore((s) => s.tokens);
  const [rulerAnchor, setRulerAnchor] = useState<RulerAnchor | null>(null);
  const [rulerHover, setRulerHover] = useState<RulerAnchor | null>(null);

  const draggable = canDrag && tool === 'pointer';

  // A transparent interactive surface sized to the map captures clicks for the
  // ruler/ping tools. Tokens render above it; in pointer mode we disable it so
  // token drag isn't intercepted.
  const surfaceRef = useRef<Container>(null);

  const surfaceDraw = useCallback((g: Graphics) => {
    g.clear();
    g.rect(0, 0, MAP_WIDTH, MAP_HEIGHT).fill({ color: 0x000000, alpha: 0.001 });
  }, []);

  const handleSurfacePointerDown = useCallback(
    (e: FederatedPointerEvent) => {
      if (tool === 'pointer') return;
      const parent = surfaceRef.current;
      if (!parent) return;
      const p = parent.toLocal(e.global);
      const x = clamp(p.x, 1, MAP_WIDTH - 1);
      const y = clamp(p.y, 1, MAP_HEIGHT - 1);

      if (tool === 'ping') {
        onPing(x, y);
      } else if (tool === 'ruler') {
        if (!rulerAnchor) {
          setRulerAnchor({ x, y });
          setRulerHover({ x, y });
        } else {
          // Second click resets — click again to re-anchor.
          setRulerAnchor(null);
          setRulerHover(null);
        }
      }
    },
    [tool, onPing, rulerAnchor]
  );

  const handleSurfacePointerMove = useCallback(
    (e: FederatedPointerEvent) => {
      if (tool !== 'ruler' || !rulerAnchor) return;
      const parent = surfaceRef.current;
      if (!parent) return;
      const p = parent.toLocal(e.global);
      setRulerHover({ x: clamp(p.x, 0, MAP_WIDTH), y: clamp(p.y, 0, MAP_HEIGHT) });
    },
    [tool, rulerAnchor]
  );

  const drawGrid = makeDrawGrid(gridVisible);

  return (
    <Application width={MAP_WIDTH} height={MAP_HEIGHT} backgroundColor={0x111111}>
      <pixiGraphics draw={drawGrid} />

      <pixiContainer
        ref={surfaceRef}
        eventMode={tool === 'pointer' ? 'none' : 'static'}
        cursor={tool === 'pointer' ? 'default' : 'crosshair'}
        onPointerDown={handleSurfacePointerDown}
        onPointerMove={handleSurfacePointerMove}
      >
        <pixiGraphics draw={surfaceDraw} />
      </pixiContainer>

      {tokens.map((t) => (
        <TokenView key={t.tokenId} token={t} draggable={draggable} onMove={onTokenMove} />
      ))}

      {pings.map((p) => (
        <PingView key={p.id} ping={p} />
      ))}

      {tool === 'ruler' && rulerAnchor && (
        <RulerView anchor={rulerAnchor} hover={rulerHover} />
      )}
    </Application>
  );
}
